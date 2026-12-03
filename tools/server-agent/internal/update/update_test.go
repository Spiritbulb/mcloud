package update

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/api"
)

var newBinary = []byte("#!/bin/sh\necho new\n")

func sum(b []byte) string { s := sha256.Sum256(b); return hex.EncodeToString(s[:]) }

func setup(t *testing.T, serve func(w http.ResponseWriter, r *http.Request)) (Paths, *httptest.Server) {
	t.Helper()
	dir := t.TempDir()
	p := PathsIn(filepath.Join(dir, "bin", "mcloud-agent"), filepath.Join(dir, "state"))
	os.MkdirAll(filepath.Dir(p.Binary), 0o755)
	os.MkdirAll(p.StateDir, 0o700)
	os.WriteFile(p.Binary, []byte("old"), 0o755)
	if serve == nil {
		serve = func(w http.ResponseWriter, r *http.Request) { w.Write(newBinary) }
	}
	srv := httptest.NewTLSServer(http.HandlerFunc(serve))
	t.Cleanup(srv.Close)
	return p, srv
}

func unchanged(t *testing.T, p Paths) {
	t.Helper()
	b, _ := os.ReadFile(p.Binary)
	if string(b) != "old" {
		t.Fatalf("binary changed: %q", b)
	}
	if _, err := os.Stat(p.Marker); err == nil {
		t.Fatal("marker written on a failed update")
	}
	if entries, _ := os.ReadDir(filepath.Dir(p.Binary)); len(entries) != 1 {
		t.Fatalf("leftover files: %v", entries)
	}
}

func httpStatus(t *testing.T, err error) int {
	t.Helper()
	var he *api.HTTPError
	if !errors.As(err, &he) {
		t.Fatalf("not an HTTPError: %v", err)
	}
	return he.Status
}

func TestApplyReplacesTheBinaryAndKeepsThePrevious(t *testing.T) {
	p, srv := setup(t, nil)
	err := Apply(context.Background(), Request{Version: "0.3.0", URL: srv.URL + "/agent", SHA256: sum(newBinary)}, "0.2.0", p, srv.Client())
	if err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(p.Binary); !bytes.Equal(b, newBinary) {
		t.Fatalf("binary %q", b)
	}
	if b, _ := os.ReadFile(p.Previous); string(b) != "old" {
		t.Fatalf("previous %q", b)
	}
	if fi, _ := os.Stat(p.Binary); fi.Mode().Perm() != 0o755 {
		t.Fatalf("mode %v", fi.Mode())
	}
	if m, _ := os.ReadFile(p.Marker); strings.TrimSpace(string(m)) != "0" {
		t.Fatalf("marker %q", m)
	}
	ConfirmHealthy(p)
	if _, err := os.Stat(p.Marker); err == nil {
		t.Fatal("marker not removed")
	}
}

func TestApplyRefusesBadRequestsAndLeavesTheBinaryAlone(t *testing.T) {
	cases := map[string]struct {
		req    func(base string) Request
		own    string
		serve  func(w http.ResponseWriter, r *http.Request)
		status int
	}{
		"hash mismatch": {func(b string) Request { return Request{"0.3.0", b + "/a", sum([]byte("other"))} }, "0.2.0", nil, 502},
		"oversize": {func(b string) Request { return Request{"0.3.0", b + "/a", sum(newBinary)} }, "0.2.0", func(w http.ResponseWriter, r *http.Request) {
			w.Write(make([]byte, MaxBinaryBytes+1))
		}, 502},
		"http url":        {func(b string) Request { return Request{"0.3.0", "http://x.example/a", sum(newBinary)} }, "0.2.0", nil, 400},
		"bad hash format": {func(b string) Request { return Request{"0.3.0", b + "/a", "ABC"} }, "0.2.0", nil, 400},
		"not newer":       {func(b string) Request { return Request{"0.2.0", b + "/a", sum(newBinary)} }, "0.2.0", nil, 409},
		"older":           {func(b string) Request { return Request{"0.1.9", b + "/a", sum(newBinary)} }, "0.2.0", nil, 409},
		"redirect to http": {func(b string) Request { return Request{"0.3.0", b + "/a", sum(newBinary)} }, "0.2.0", func(w http.ResponseWriter, r *http.Request) {
			http.Redirect(w, r, "http://plain.example/a", http.StatusFound)
		}, 502},
		"server error": {func(b string) Request { return Request{"0.3.0", b + "/a", sum(newBinary)} }, "0.2.0", func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(500)
		}, 502},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			p, srv := setup(t, c.serve)
			err := Apply(context.Background(), c.req(srv.URL), c.own, p, srv.Client())
			if got := httpStatus(t, err); got != c.status {
				t.Fatalf("status %d want %d (%v)", got, c.status, err)
			}
			unchanged(t, p)
		})
	}
}

func TestNewer(t *testing.T) {
	for _, c := range []struct {
		a, b string
		want bool
	}{
		{"0.3.0", "0.2.0", true}, {"0.10.0", "0.9.9", true}, {"1.0.0", "0.99.99", true},
		{"0.2.0", "0.2.0", false}, {"0.2.0", "0.3.0", false}, {"0.3.0", "dev", true}, {"dev", "0.1.0", false}, {"x", "0.1.0", false},
	} {
		if got := Newer(c.a, c.b); got != c.want {
			t.Errorf("Newer(%s, %s) = %v", c.a, c.b, got)
		}
	}
}

// The preflight script runs before every start (ExecStartPre). Three starts that never reached
// "healthy" after an update restore the previous binary.
func TestPreflightRollsBackAfterThreeFailedStarts(t *testing.T) {
	dir := t.TempDir()
	bin := filepath.Join(dir, "mcloud-agent")
	state := filepath.Join(dir, "state")
	os.MkdirAll(state, 0o700)
	os.WriteFile(bin, []byte("broken new"), 0o755)
	os.WriteFile(bin+".previous", []byte("good old"), 0o755)
	os.WriteFile(filepath.Join(state, "update-pending"), []byte("0\n"), 0o600)
	script, _ := filepath.Abs(filepath.Join("..", "..", "agent-preflight.sh"))
	run := func() {
		cmd := exec.Command("sh", script)
		cmd.Env = []string{"PATH=/usr/bin:/bin", "MCLOUD_AGENT_BIN=" + bin, "MCLOUD_AGENT_DIR=" + state}
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("preflight failed: %v %s", err, out)
		}
	}
	for i := 0; i < 3; i++ {
		run()
		if b, _ := os.ReadFile(bin); string(b) != "broken new" {
			t.Fatalf("rolled back too early, after start %d", i+1)
		}
	}
	run()
	if b, _ := os.ReadFile(bin); string(b) != "good old" {
		t.Fatalf("not rolled back: %q", b)
	}
	if _, err := os.Stat(filepath.Join(state, "update-pending")); err == nil {
		t.Fatal("marker left behind")
	}
	run() // no marker: nothing happens
	if b, _ := os.ReadFile(bin); string(b) != "good old" {
		t.Fatal("changed without a marker")
	}
}

func TestRouteAppliesAnUpdateAndThenAsksToRestart(t *testing.T) {
	p, srv := setup(t, nil)
	restarted := false
	route := Route("0.2.0", p, srv.Client(), func() { restarted = true })
	body := `{"version":"0.3.0","url":"` + srv.URL + `/a","sha256":"` + sum(newBinary) + `"}`
	res, err := route(context.Background(), "POST", "/v1/update", nil, []byte(body))
	if err != nil || res == nil || res.Status != 202 || !restarted {
		t.Fatalf("%+v %v restarted=%v", res, err, restarted)
	}
	if res, err := route(context.Background(), "GET", "/v1/other", nil, nil); res != nil || err != nil {
		t.Fatal("handled another path")
	}
	_, err = route(context.Background(), "POST", "/v1/update", nil, []byte("not json"))
	if httpStatus(t, err) != 400 {
		t.Fatal(err)
	}
}

// Finding 1: a release that was rolled back must not be installed again from the same offer.
func TestARejectedReleaseIsRefused(t *testing.T) {
	p, srv := setup(t, nil)
	os.WriteFile(filepath.Join(p.StateDir, "update-rejected"), []byte(sum(newBinary)+"\n"), 0o600)
	err := Apply(context.Background(), Request{Version: "0.3.0", URL: srv.URL + "/a", SHA256: sum(newBinary)}, "0.2.0", p, srv.Client())
	if httpStatus(t, err) != 409 {
		t.Fatal(err)
	}
	unchanged(t, p)
	if !Rejected(p, sum(newBinary)) || Rejected(p, sum([]byte("other"))) {
		t.Fatal("Rejected")
	}
}

// Finding 2: a second update while one is running is refused, never interleaved.
func TestAConcurrentUpdateIsRefused(t *testing.T) {
	p, srv := setup(t, nil)
	if !applying.TryLock() {
		t.Fatal("lock taken")
	}
	err := Apply(context.Background(), Request{Version: "0.3.0", URL: srv.URL + "/a", SHA256: sum(newBinary)}, "0.2.0", p, srv.Client())
	applying.Unlock()
	if httpStatus(t, err) != 409 {
		t.Fatal(err)
	}
	unchanged(t, p)
}

// Finding 1: on rollback the preflight script records the rejected binary's hash.
func TestPreflightRecordsTheRejectedHash(t *testing.T) {
	dir := t.TempDir()
	bin := filepath.Join(dir, "mcloud-agent")
	state := filepath.Join(dir, "state")
	os.MkdirAll(state, 0o700)
	os.WriteFile(bin, []byte("broken new"), 0o755)
	os.WriteFile(bin+".previous", []byte("good old"), 0o755)
	os.WriteFile(filepath.Join(state, "update-pending"), []byte("3\n"), 0o600)
	script, _ := filepath.Abs(filepath.Join("..", "..", "agent-preflight.sh"))
	cmd := exec.Command("sh", script)
	cmd.Env = []string{"PATH=/usr/bin:/bin", "MCLOUD_AGENT_BIN=" + bin, "MCLOUD_AGENT_DIR=" + state}
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("%v %s", err, out)
	}
	got, _ := os.ReadFile(filepath.Join(state, "update-rejected"))
	if strings.TrimSpace(string(got)) != sum([]byte("broken new")) {
		t.Fatalf("rejected %q", got)
	}
}
