package dockerproxy

import (
	"context"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// fakeDocker records what reaches the "Docker" socket.
func fakeDocker(t *testing.T, dir string) (string, chan string) {
	t.Helper()
	sock := filepath.Join(dir, "docker.sock")
	l, err := net.Listen("unix", sock)
	if err != nil {
		t.Fatal(err)
	}
	seen := make(chan string, 10)
	srv := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		seen <- r.Method + " " + r.URL.RequestURI() + " " + string(b)
		w.Write([]byte(`{"ok":true}`))
	})}
	go srv.Serve(l)
	t.Cleanup(func() { srv.Close() })
	return sock, seen
}

func filterAt(t *testing.T, dir, upstream string, allow func(int) bool) *http.Client {
	t.Helper()
	sock := filepath.Join(dir, "filter.sock")
	l, err := net.Listen("unix", sock)
	if err != nil {
		t.Fatal(err)
	}
	srv := &http.Server{Handler: &Handler{Upstream: upstream, Allowed: allow, Logf: t.Logf}, ConnContext: ConnContext}
	go srv.Serve(l)
	t.Cleanup(func() { srv.Close() })
	return &http.Client{Timeout: 5 * time.Second, Transport: &http.Transport{DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		var d net.Dialer
		return d.DialContext(ctx, "unix", sock)
	}}}
}

func TestHandlerForwardsOnlyWhatPasses(t *testing.T) {
	dir := t.TempDir()
	up, seen := fakeDocker(t, dir)
	c := filterAt(t, dir, up, nil)

	res, err := c.Post("http://docker/v1.41/containers/create?name=web", "text/plain", strings.NewReader(`{"Image":"x","HostConfig":{"RestartPolicy":{"Name":"no"},"Privileged":false}}`))
	if err != nil || res.StatusCode != 200 {
		t.Fatalf("create: %v %v", err, res)
	}
	got := <-seen
	if got != `POST /v1.41/containers/create?name=web {"HostConfig":{"RestartPolicy":{"Name":"no"}},"Image":"x"}` {
		t.Fatalf("forwarded %q", got)
	}

	res, err = c.Post("http://docker/v1.41/containers/create", "application/json", strings.NewReader(`{"Image":"x","HostConfig":{"Privileged":true}}`))
	if err != nil {
		t.Fatal(err)
	}
	b, _ := io.ReadAll(res.Body)
	if res.StatusCode != 403 || !strings.Contains(string(b), "Privileged") {
		t.Fatalf("privileged: %d %s", res.StatusCode, b)
	}
	select {
	case s := <-seen:
		t.Fatalf("refused request reached Docker: %s", s)
	default:
	}
}

func TestHandlerChecksThePeer(t *testing.T) {
	dir := t.TempDir()
	up, _ := fakeDocker(t, dir)
	me := os.Getuid()
	c := filterAt(t, dir, up, func(uid int) bool { return uid != me })
	res, err := c.Get("http://docker/version")
	if err != nil || res.StatusCode != 403 {
		t.Fatalf("got %v %v, want 403", err, res)
	}
	c = filterAt(t, t.TempDir(), up, func(uid int) bool { return uid == me })
	res, err = c.Get("http://docker/version")
	if err != nil || res.StatusCode != 200 {
		t.Fatalf("got %v %v, want 200", err, res)
	}
}

// With Docker down the filter closes the connection, as the socket would, so the agent reports
// "Docker is not running" instead of a Docker error.
func TestDockerDownClosesTheConnection(t *testing.T) {
	dir := t.TempDir()
	c := filterAt(t, dir, filepath.Join(dir, "missing.sock"), nil)
	if res, err := c.Get("http://docker/version"); err == nil {
		t.Fatalf("got an answer: %d", res.StatusCode)
	}
}
