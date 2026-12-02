package api

import (
	"bufio"
	"crypto/ed25519"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/protocol"
)

type server struct {
	base string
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
	ts := httptest.NewServer(NewHandler(deps))
	t.Cleanup(ts.Close)
	return &server{base: ts.URL, priv: priv, deps: deps}
}

func (s *server) do(t *testing.T, method, path, body string) (*http.Response, []byte) {
	t.Helper()
	res, err := http.DefaultClient.Do(signedRequest(s.priv, s.base, method, path, body))
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)
	return res, b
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
		res, b := s.do(t, "GET", p, "")
		if res.StatusCode != 401 || errorCode(t, b) != "unauthorized" {
			t.Errorf("%s: %d %s", p, res.StatusCode, b)
		}
	}
}

func TestUnsignedAndBadlySignedGetTheSame401(t *testing.T) {
	s := newServer(t, true, nil)
	a, _ := http.Get(s.base + "/v1/health")
	req := signedRequest(s.priv, s.base, "GET", "/v1/health", "")
	req.Header.Set("x-mcloud-signature", "AAAA")
	b, _ := http.DefaultClient.Do(req)
	ab, _ := io.ReadAll(a.Body)
	bb, _ := io.ReadAll(b.Body)
	if a.StatusCode != 401 || b.StatusCode != 401 || string(ab) != string(bb) {
		t.Fatalf("%d %s / %d %s", a.StatusCode, ab, b.StatusCode, bb)
	}
}

func TestBodyOver1MBIs400(t *testing.T) {
	s := newServer(t, true, nil)
	big := strings.Repeat("x", 1024*1024+1)
	res, b := s.do(t, "POST", "/v1/containers", big)
	if res.StatusCode != 400 || errorCode(t, b) != "invalid" {
		t.Fatalf("%d %s", res.StatusCode, b)
	}
	// chunked: no content-length to refuse up front
	req := signedRequest(s.priv, s.base, "POST", "/v1/containers", big)
	req.ContentLength = -1
	req.Body = io.NopCloser(strings.NewReader(big))
	res2, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	b2, _ := io.ReadAll(res2.Body)
	if res2.StatusCode != 400 || errorCode(t, b2) != "invalid" {
		t.Fatalf("chunked: %d %s", res2.StatusCode, b2)
	}
}

// rawWithoutBody sends headers that promise a body and never sends it. A handler that read the body
// before refusing would hang until the deadline.
func rawWithoutBody(t *testing.T, base string, h http.Header) (int, string) {
	t.Helper()
	conn, err := net.Dial("tcp", strings.TrimPrefix(base, "http://"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	conn.SetDeadline(time.Now().Add(3 * time.Second))
	fmt.Fprintf(conn, "POST /v1/containers HTTP/1.1\r\nHost: x\r\nContent-Length: 1000\r\n")
	for k, v := range h {
		fmt.Fprintf(conn, "%s: %s\r\n", k, v[0])
	}
	fmt.Fprint(conn, "\r\n")
	res, err := http.ReadResponse(bufio.NewReader(conn), nil)
	if err != nil {
		t.Fatalf("no answer before the body arrived: %v", err)
	}
	b, _ := io.ReadAll(io.LimitReader(res.Body, 4096))
	return res.StatusCode, string(b)
}

func TestRefusalsHappenBeforeTheBodyIsRead(t *testing.T) {
	notEnrolled := newServer(t, false, nil)
	if code, _ := rawWithoutBody(t, notEnrolled.base, http.Header{}); code != 401 {
		t.Errorf("not enrolled: %d", code)
	}
	s := newServer(t, true, nil)
	if code, _ := rawWithoutBody(t, s.base, signHeaders(s.priv, "other-server", "POST", "/v1/containers", "", time.Now())); code != 401 {
		t.Errorf("wrong server: %d", code)
	}
	if code, _ := rawWithoutBody(t, s.base, signHeaders(s.priv, testUUID, "POST", "/v1/containers", "", time.Now().Add(-2*time.Minute))); code != 401 {
		t.Errorf("stale: %d", code)
	}
}

func TestHealth(t *testing.T) {
	s := newServer(t, true, nil)
	res, b := s.do(t, "GET", "/v1/health", "")
	var h protocol.Health
	json.Unmarshal(b, &h)
	if res.StatusCode != 200 || h.Version != "1.2.3" || h.UptimeSeconds < 5 ||
		!reflect.DeepEqual(h.Docker, protocol.DockerHealth{Installed: true, Running: true, Version: "27.0.1"}) ||
		!reflect.DeepEqual(h.Features, []string{"stats", "containers"}) {
		t.Fatalf("%d %s", res.StatusCode, b)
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
	res, b := s.do(t, "GET", "/v1/containers", "")
	if res.StatusCode != 200 || string(b) != `{"containers":[]}` {
		t.Fatalf("list: %d %s", res.StatusCode, b)
	}
	res, b = s.do(t, "DELETE", "/v1/containers/web", "")
	if res.StatusCode != 204 || len(b) != 0 {
		t.Fatalf("delete: %d %q", res.StatusCode, b)
	}
	if res, _ = s.do(t, "GET", "/v1/containers/web/logs?tail=5000", ""); res.StatusCode != 400 {
		t.Fatalf("logs: %d", res.StatusCode)
	}
}

func TestAppsEmptyOthers404(t *testing.T) {
	s := newServer(t, true, nil)
	if _, b := s.do(t, "GET", "/v1/apps", ""); string(b) != `{"apps":[]}` {
		t.Fatalf("apps: %s", b)
	}
	for _, p := range []string{"/v1/domains", "/v1/firewall", "/v1/unknown"} {
		res, b := s.do(t, "GET", p, "")
		if res.StatusCode != 404 || errorCode(t, b) != "not_found" {
			t.Errorf("%s: %d %s", p, res.StatusCode, b)
		}
	}
}

func TestUnexpectedErrorIsAGeneric500(t *testing.T) {
	s := newServer(t, true, &fakeDocker{versionErr: errors.New("/var/secret")})
	res, b := s.do(t, "GET", "/v1/health", "")
	if res.StatusCode != 500 || strings.Contains(string(b), "/var") || errorCode(t, b) != "internal" {
		t.Fatalf("%d %s", res.StatusCode, b)
	}
}

func TestErrorMessagesAreCappedAt300(t *testing.T) {
	rec := httptest.NewRecorder()
	writeError(rec, &HTTPError{Status: 409, Code: "conflict", Message: strings.Repeat("é", 400)})
	var e protocol.ErrorBody
	json.Unmarshal(rec.Body.Bytes(), &e)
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
