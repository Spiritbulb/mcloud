package api

import (
	"context"
	"crypto/ed25519"
	"encoding/json"
	"errors"
	"net/http"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/protocol"
)

type server struct {
	priv ed25519.PrivateKey
	deps *Deps
}

func newServer(t *testing.T, enrolled bool, d *fakeDocker) *server {
	t.Helper()
	pub, priv := newKey()
	if d == nil {
		d = &fakeDocker{version: &DockerVersion{Running: true, Version: "27.0.1"}}
	}
	deps := &Deps{
		Version:   "1.2.3",
		StartedAt: time.Now().Add(-5 * time.Second),
		Features:  []string{"stats", "containers"},
		Docker:    d,
		Stats:     fakeStats{},
	}
	if enrolled {
		deps.SetAuth(NewAuthenticator(testUUID, []ed25519.PublicKey{pub}, time.Now))
	}
	return &server{priv: priv, deps: deps}
}

func (s *server) do(t *testing.T, method, path, body string) (int, []byte) {
	t.Helper()
	return Dispatch(context.Background(), s.deps, signedRequest(s.priv, method, path, body))
}

func errorCode(t *testing.T, b []byte) string {
	t.Helper()
	var e protocol.ErrorBody
	if err := json.Unmarshal(b, &e); err != nil {
		t.Fatalf("not an error body: %s", b)
	}
	return e.Error.Code
}

func TestNotEnrolledEveryPathIs401(t *testing.T) {
	s := newServer(t, false, nil)
	for _, p := range []string{"/v1/health", "/v1/containers", "/nope"} {
		status, b := s.do(t, "GET", p, "")
		if status != 401 || errorCode(t, b) != "unauthorized" {
			t.Errorf("%s: %d %s", p, status, b)
		}
	}
}

func TestDispatchRefusesBadSignature(t *testing.T) {
	s := newServer(t, true, nil)
	unsigned := protocol.RelayRequest{ID: "r1", Method: "GET", Path: "/v1/health", Headers: map[string]string{}}
	a, ab := Dispatch(context.Background(), s.deps, unsigned)
	bad := signedRequest(s.priv, "GET", "/v1/health", "")
	bad.Headers["x-mcloud-signature"] = "AAAA"
	b, bb := Dispatch(context.Background(), s.deps, bad)
	if a != 401 || b != 401 || string(ab) != string(bb) || string(ab) != `{"error":{"code":"unauthorized","message":"Unauthorized."}}` {
		t.Fatalf("%d %s / %d %s", a, ab, b, bb)
	}
	// signed for another path
	other := signedRequest(s.priv, "GET", "/v1/stats", "")
	other.Path = "/v1/health"
	if status, _ := Dispatch(context.Background(), s.deps, other); status != 401 {
		t.Fatalf("path swap: %d", status)
	}
}

func TestDispatchRunsHealth(t *testing.T) {
	s := newServer(t, true, nil)
	status, b := s.do(t, "GET", "/v1/health", "")
	var h protocol.Health
	if status != 200 || json.Unmarshal(b, &h) != nil || h.Version != "1.2.3" {
		t.Fatalf("%d %s", status, b)
	}
}

func TestANonceIsAcceptedOnce(t *testing.T) {
	s := newServer(t, true, nil)
	req := signedRequest(s.priv, "GET", "/v1/health", "")
	if status, _ := Dispatch(context.Background(), s.deps, req); status != 200 {
		t.Fatalf("first: %d", status)
	}
	if status, _ := Dispatch(context.Background(), s.deps, req); status != 401 {
		t.Fatalf("replay: %d", status)
	}
}

func TestBodyOver1MBIs400(t *testing.T) {
	s := newServer(t, true, nil)
	big := strings.Repeat("x", 1024*1024+1)
	status, b := s.do(t, "POST", "/v1/containers", big)
	if status != 400 || errorCode(t, b) != "invalid" {
		t.Fatalf("%d %s", status, b)
	}
}

func TestBadBase64BodyIs400(t *testing.T) {
	s := newServer(t, true, nil)
	req := signedRequest(s.priv, "POST", "/v1/containers", "")
	req.Body = "%%%"
	if status, b := Dispatch(context.Background(), s.deps, req); status != 400 || errorCode(t, b) != "invalid" {
		t.Fatalf("%d %s", status, b)
	}
}

// Header checks run before the body is decoded: a refused request never gets as far as a body error.
func TestRefusalsHappenBeforeTheBodyIsRead(t *testing.T) {
	notEnrolled := newServer(t, false, nil)
	s := newServer(t, true, nil)
	for name, c := range map[string]struct {
		s *server
		h http.Header
	}{
		"not enrolled": {notEnrolled, http.Header{}},
		"wrong server": {s, signHeaders(s.priv, "other-server", "POST", "/v1/containers", "", time.Now())},
		"stale":        {s, signHeaders(s.priv, testUUID, "POST", "/v1/containers", "", time.Now().Add(-2*time.Minute))},
	} {
		req := protocol.RelayRequest{ID: "r", Method: "POST", Path: "/v1/containers", Headers: map[string]string{}, Body: "%%%"}
		for k := range c.h {
			req.Headers[strings.ToLower(k)] = c.h.Get(k)
		}
		if status, _ := Dispatch(context.Background(), c.s.deps, req); status != 401 {
			t.Errorf("%s: %d", name, status)
		}
	}
}

func TestAPanicIsAGeneric500(t *testing.T) {
	s := newServer(t, true, nil)
	s.deps.Stats = nil // a nil interface call panics
	status, b := s.do(t, "GET", "/v1/stats", "")
	if status != 500 || errorCode(t, b) != "internal" {
		t.Fatalf("%d %s", status, b)
	}
}

func TestHealth(t *testing.T) {
	s := newServer(t, true, nil)
	status, b := s.do(t, "GET", "/v1/health", "")
	var h protocol.Health
	json.Unmarshal(b, &h)
	if status != 200 || h.Version != "1.2.3" || h.UptimeSeconds < 5 ||
		!reflect.DeepEqual(h.Docker, protocol.DockerHealth{Installed: true, Running: true, Version: "27.0.1"}) ||
		!reflect.DeepEqual(h.Features, []string{"stats", "containers"}) {
		t.Fatalf("%d %s", status, b)
	}
	for _, c := range []struct {
		v    *DockerVersion
		want string
	}{
		{nil, `{"installed":false,"running":false}`},
		{&DockerVersion{Running: false}, `{"installed":true,"running":false}`},
	} {
		s := newServer(t, true, &fakeDocker{version: c.v})
		_, b := s.do(t, "GET", "/v1/health", "")
		var raw map[string]json.RawMessage
		json.Unmarshal(b, &raw)
		if string(raw["docker"]) != c.want {
			t.Errorf("docker = %s, want %s", raw["docker"], c.want)
		}
	}
}

func TestContainerRoutesAreWiredIn(t *testing.T) {
	s := newServer(t, true, nil)
	status, b := s.do(t, "GET", "/v1/containers", "")
	if status != 200 || string(b) != `{"containers":[]}` {
		t.Fatalf("list: %d %s", status, b)
	}
	status, b = s.do(t, "DELETE", "/v1/containers/web", "")
	if status != 204 || len(b) != 0 {
		t.Fatalf("delete: %d %q", status, b)
	}
	if status, _ = s.do(t, "GET", "/v1/containers/web/logs?tail=5000", ""); status != 400 {
		t.Fatalf("logs: %d", status)
	}
}

func TestAppsEmptyOthers404(t *testing.T) {
	s := newServer(t, true, nil)
	if _, b := s.do(t, "GET", "/v1/apps", ""); string(b) != `{"apps":[]}` {
		t.Fatalf("apps: %s", b)
	}
	for _, p := range []string{"/v1/domains", "/v1/firewall", "/v1/unknown"} {
		status, b := s.do(t, "GET", p, "")
		if status != 404 || errorCode(t, b) != "not_found" {
			t.Errorf("%s: %d %s", p, status, b)
		}
	}
}

func TestUnexpectedErrorIsAGeneric500(t *testing.T) {
	s := newServer(t, true, &fakeDocker{versionErr: errors.New("/var/secret")})
	status, b := s.do(t, "GET", "/v1/health", "")
	if status != 500 || strings.Contains(string(b), "/var") || errorCode(t, b) != "internal" {
		t.Fatalf("%d %s", status, b)
	}
}

func TestErrorMessagesAreCappedAt300(t *testing.T) {
	_, b := errorReply(&HTTPError{Status: 409, Code: "conflict", Message: strings.Repeat("é", 400)})
	var e protocol.ErrorBody
	json.Unmarshal(b, &e)
	if n := len([]rune(e.Error.Message)); n != 300 {
		t.Fatalf("message length %d", n)
	}
}

func TestStatsReturnsTheSnapshot(t *testing.T) {
	s := newServer(t, true, nil)
	st := protocol.Stats{}
	st.CPU.Percent, st.CPU.Cores = 18, 2
	s.deps.Stats = fakeStats{st}
	_, b := s.do(t, "GET", "/v1/stats", "")
	var got protocol.Stats
	json.Unmarshal(b, &got)
	if got.CPU.Percent != 18 || got.CPU.Cores != 2 {
		t.Fatalf("%s", b)
	}
}
