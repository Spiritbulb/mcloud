package heartbeat

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

type vector struct {
	PublicKeyPEM string `json:"publicKeyPem"`
	ServerUUID   string `json:"serverUuid"`
	Timestamp    int64  `json:"timestamp"`
	Body         string `json:"body"`
	Canonical    string `json:"canonical"`
	Signature    string `json:"signature"`
}

func readVector(t *testing.T) vector {
	b, err := os.ReadFile(filepath.Join("..", "..", "..", "..", "packages", "agent-protocol", "vectors", "heartbeat.json"))
	if err != nil {
		t.Fatal(err)
	}
	var v vector
	json.Unmarshal(b, &v)
	return v
}

func verify(t *testing.T, pubPEM, canonical, sig string) bool {
	t.Helper()
	block, _ := pem.Decode([]byte(pubPEM))
	k, err := x509.ParsePKIXPublicKey(block.Bytes)
	if err != nil {
		t.Fatal(err)
	}
	raw, err := base64.RawURLEncoding.DecodeString(sig)
	if err != nil {
		return false
	}
	sum := sha256.Sum256([]byte(canonical))
	return ecdsa.VerifyASN1(k.(*ecdsa.PublicKey), sum[:], raw)
}

func TestCanonicalMatchesThePlatform(t *testing.T) {
	v := readVector(t)
	if got := Canonical(v.ServerUUID, v.Timestamp, []byte(v.Body)); got != v.Canonical {
		t.Fatalf("got %q want %q", got, v.Canonical)
	}
	if !verify(t, v.PublicKeyPEM, v.Canonical, v.Signature) {
		t.Fatal("the platform's vector signature does not verify in Go")
	}
}

func TestSignProducesAVerifiableDERSignature(t *testing.T) {
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	der, _ := x509.MarshalPKIXPublicKey(&key.PublicKey)
	pub := string(pem.EncodeToMemory(&pem.Block{Type: "PUBLIC KEY", Bytes: der}))
	sig, err := Sign(key, "u", 5, []byte("{}"))
	if err != nil || !verify(t, pub, Canonical("u", 5, []byte("{}")), sig) {
		t.Fatalf("sig %q err %v", sig, err)
	}
}

type platform struct {
	mu       sync.Mutex
	requests []*http.Request
	bodies   []string
	status   int
	answer   string
}

func (p *platform) handler(w http.ResponseWriter, r *http.Request) {
	b, _ := io.ReadAll(r.Body)
	p.mu.Lock()
	p.requests = append(p.requests, r)
	p.bodies = append(p.bodies, string(b))
	p.mu.Unlock()
	if p.status != 0 {
		w.WriteHeader(p.status)
	}
	io.WriteString(w, p.answer)
}

func TestBeatPostsASignedStatus(t *testing.T) {
	p := &platform{answer: `{"ok":true}`}
	srv := httptest.NewTLSServer(http.HandlerFunc(p.handler))
	defer srv.Close()
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	der, _ := x509.MarshalPKIXPublicKey(&key.PublicKey)
	pub := string(pem.EncodeToMemory(&pem.Block{Type: "PUBLIC KEY", Bytes: der}))
	var got []byte
	s := &Sender{
		PlatformURL: srv.URL, ServerUUID: "00aa11bb-2222-4333-8444-555566667777", Key: key, Version: "0.3.0",
		StartedAt: time.Now().Add(-time.Hour), Client: srv.Client(),
		DockerRunning: func(context.Context) bool { return true },
		OnResponse:    func(b []byte) { got = b },
	}
	if err := s.Beat(context.Background()); err != nil {
		t.Fatal(err)
	}
	r := p.requests[0]
	if r.Method != "POST" || r.URL.Path != "/api/agent/heartbeat" {
		t.Fatalf("%s %s", r.Method, r.URL.Path)
	}
	var body map[string]any
	json.Unmarshal([]byte(p.bodies[0]), &body)
	if body["serverUuid"] != s.ServerUUID || body["version"] != "0.3.0" || body["uptimeSeconds"].(float64) < 3599 || body["docker"].(map[string]any)["running"] != true {
		t.Fatalf("body %v", body)
	}
	ts, _ := strconv.ParseInt(r.Header.Get("x-mcloud-agent-timestamp"), 10, 64)
	if !verify(t, pub, Canonical(s.ServerUUID, ts, []byte(p.bodies[0])), r.Header.Get("x-mcloud-agent-signature")) {
		t.Fatal("signature does not verify")
	}
	if string(got) != `{"ok":true}` {
		t.Fatalf("OnResponse got %q", got)
	}
}

func TestBeatRefusesRedirectsAndNonHTTPS(t *testing.T) {
	p := &platform{}
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "https://elsewhere.example/", http.StatusFound)
	}))
	defer srv.Close()
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	s := &Sender{PlatformURL: srv.URL, ServerUUID: "u", Key: key, Client: srv.Client(), DockerRunning: func(context.Context) bool { return true }}
	if err := s.Beat(context.Background()); err == nil {
		t.Fatal("redirect followed")
	}
	s.PlatformURL = "http://platform.example"
	if err := s.Beat(context.Background()); err == nil || !strings.Contains(err.Error(), "https") {
		t.Fatalf("got %v", err)
	}
	_ = p
}

func TestFailuresAreLoggedAtMostOncePerTenMinutes(t *testing.T) {
	var logs []string
	now := time.Date(2026, 12, 2, 9, 0, 0, 0, time.UTC)
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	s := &Sender{
		PlatformURL: "https://127.0.0.1:1", ServerUUID: "u", Key: key,
		DockerRunning: func(context.Context) bool { return false },
		Logf:          func(f string, a ...any) { logs = append(logs, f) },
		Now:           func() time.Time { return now },
	}
	for i := 0; i < 5; i++ {
		s.report(errors.New("down"))
		now = now.Add(time.Minute)
	}
	if len(logs) != 1 {
		t.Fatalf("logged %d times", len(logs))
	}
	now = now.Add(10 * time.Minute)
	s.report(errors.New("down"))
	if len(logs) != 2 {
		t.Fatalf("logged %d times after 10 minutes", len(logs))
	}
}

func TestTheRelayURLInTheAnswerIsPassedOn(t *testing.T) {
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	for answer, want := range map[string]string{
		`{"ok":true,"relayUrl":"https://relay.mcloud.co.ke"}`: "https://relay.mcloud.co.ke",
		`{"ok":true}`: "",
		`not json`:    "",
	} {
		p := &platform{answer: answer}
		srv := httptest.NewTLSServer(http.HandlerFunc(p.handler))
		got := "unset"
		s := &Sender{
			PlatformURL: srv.URL, ServerUUID: "00aa11bb-2222-4333-8444-555566667777", Key: key, Version: "0.4.0",
			Client: srv.Client(), DockerRunning: func(context.Context) bool { return true },
			OnRelayURL: func(u string) { got = u },
		}
		if err := s.Beat(context.Background()); err != nil {
			t.Fatal(err)
		}
		srv.Close()
		if want == "" && got != "unset" || want != "" && got != want {
			t.Errorf("%s: OnRelayURL got %q", answer, got)
		}
	}
}
