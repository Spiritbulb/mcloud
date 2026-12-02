package api

import (
	"crypto/ed25519"
	"net/http"
	"testing"
	"time"
)

var testNow = time.Date(2026, 12, 2, 9, 0, 0, 0, time.UTC)

func authFor(keys ...ed25519.PublicKey) *Authenticator {
	return NewAuthenticator(testUUID, keys, func() time.Time { return testNow })
}

func TestValidRequestPassesAndARepeatedNonceFails(t *testing.T) {
	pub, priv := newKey()
	a := authFor(pub)
	h := signHeaders(priv, testUUID, "GET", "/v1/health", "", testNow)
	if !a.Verify("GET", "/v1/health", h, nil) {
		t.Fatal("valid request refused")
	}
	if a.Verify("GET", "/v1/health", h, nil) {
		t.Fatal("replayed nonce accepted")
	}
}

func TestWrongServerStaleAndTamperedFail(t *testing.T) {
	pub, priv := newKey()
	a := authFor(pub)
	if a.Verify("GET", "/v1/health", signHeaders(priv, "other", "GET", "/v1/health", "", testNow), nil) {
		t.Error("wrong server accepted")
	}
	if a.Verify("GET", "/v1/health", signHeaders(priv, testUUID, "GET", "/v1/health", "", testNow.Add(-61*time.Second)), nil) {
		t.Error("stale timestamp accepted")
	}
	if a.Verify("POST", "/v1/containers", signHeaders(priv, testUUID, "POST", "/v1/containers", `{"a":1}`, testNow), []byte(`{"a":2}`)) {
		t.Error("changed body accepted")
	}
	if a.Verify("GET", "/v1/health", http.Header{}, nil) {
		t.Error("unsigned accepted")
	}
}

func TestSecondTrustedKeyPasses(t *testing.T) {
	pub1, _ := newKey()
	pub2, priv2 := newKey()
	if !authFor(pub1, pub2).Verify("GET", "/v1/health", signHeaders(priv2, testUUID, "GET", "/v1/health", "", testNow), nil) {
		t.Fatal("second key refused")
	}
}

func TestFailedVerifyDoesNotBurnTheNonce(t *testing.T) {
	pub, priv := newKey()
	a := authFor(pub)
	h := signHeaders(priv, testUUID, "POST", "/v1/containers", "x", testNow)
	if a.Verify("POST", "/v1/containers", h, []byte("y")) {
		t.Fatal("tampered accepted")
	}
	if !a.Verify("POST", "/v1/containers", h, []byte("x")) {
		t.Fatal("a failed attempt must not consume the nonce")
	}
}

func TestPrecheck(t *testing.T) {
	pub, priv := newKey()
	a := authFor(pub)
	ok := signHeaders(priv, testUUID, "GET", "/v1/health", "", testNow)
	if !a.Precheck(ok) {
		t.Fatal("good headers failed precheck")
	}
	mod := func(k, v string) http.Header {
		h := ok.Clone()
		if v == "" {
			h.Del(k)
		} else {
			h.Set(k, v)
		}
		return h
	}
	for name, h := range map[string]http.Header{
		"empty":        {},
		"other server": mod("x-mcloud-server", "other"),
		"stale":        signHeaders(priv, testUUID, "GET", "/v1/health", "", testNow.Add(-61*time.Second)),
		"bad ts":       mod("x-mcloud-timestamp", "soon"),
		"short nonce":  mod("x-mcloud-nonce", "short"),
		"no signature": mod("x-mcloud-signature", ""),
	} {
		if a.Precheck(h) {
			t.Errorf("%s passed precheck", name)
		}
	}
	if a.Verify("GET", "/v1/health", mod("x-mcloud-signature", "AAAA"), nil) {
		t.Error("precheck-passing bad signature verified")
	}
}

func TestOldNoncesArePruned(t *testing.T) {
	pub, priv := newKey()
	now := testNow
	a := NewAuthenticator(testUUID, []ed25519.PublicKey{pub}, func() time.Time { return now })
	a.Verify("GET", "/v1/health", signHeaders(priv, testUUID, "GET", "/v1/health", "", now), nil)
	now = now.Add(121 * time.Second)
	a.Verify("GET", "/v1/health", signHeaders(priv, testUUID, "GET", "/v1/health", "", now), nil)
	if n := a.nonceCount(); n != 1 {
		t.Fatalf("expected 1 remembered nonce after pruning, got %d", n)
	}
}
