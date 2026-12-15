package docker

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"path/filepath"
	"reflect"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/api"
	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/protocol"
)

var ctx = context.Background()

var summary = map[string]any{
	"Id":     "8dfafdbc3a40a2f1d4c0b1e0c9e6b5a4d3c2b1a09f8e7d6c5b4a39281706f5e4",
	"Names":  []string{"/web"},
	"Image":  "nginx:alpine",
	"State":  "running",
	"Status": "Up 3 hours",
	"Ports": []map[string]any{
		{"IP": "0.0.0.0", "PrivatePort": 80, "PublicPort": 8080, "Type": "tcp"},
		{"IP": "::", "PrivatePort": 80, "PublicPort": 8080, "Type": "tcp"},
		{"PrivatePort": 443, "Type": "tcp"},
	},
	"Labels": map[string]string{"mcloud.app": "nginx", "mcloud.managed": "1"},
}

type seen struct{ method, url, body string }

type engine struct {
	mu       sync.Mutex
	seen     []seen
	versions map[string]string
	over     func(w http.ResponseWriter, r *http.Request, body string) bool
	list     []map[string]any
	sock     string
	srv      *http.Server
}

func (e *engine) stop() { e.srv.Close() }

func (e *engine) calls() []seen {
	e.mu.Lock()
	defer e.mu.Unlock()
	return append([]seen{}, e.seen...)
}

var versionPrefix = regexp.MustCompile(`^/v\d+\.\d+/`)

func frame(t byte, s string) []byte {
	h := make([]byte, 8)
	h[0] = t
	binary.BigEndian.PutUint32(h[4:], uint32(len(s)))
	return append(h, s...)
}

func startEngine(t *testing.T, e *engine) *engine {
	t.Helper()
	if e.versions == nil {
		e.versions = map[string]string{"ApiVersion": "1.41", "MinAPIVersion": "1.12"}
	}
	if e.list == nil {
		e.list = []map[string]any{summary}
	}
	if e.sock == "" {
		e.sock = filepath.Join(t.TempDir(), "docker.sock")
	}
	l, err := net.Listen("unix", e.sock)
	if err != nil {
		t.Fatal(err)
	}
	srv := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		e.mu.Lock()
		e.seen = append(e.seen, seen{r.Method, r.RequestURI, string(b)})
		e.mu.Unlock()
		if e.over != nil && e.over(w, r, string(b)) {
			return
		}
		send := func(status int, v any) {
			w.Header().Set("content-type", "application/json")
			w.WriteHeader(status)
			if v != nil {
				json.NewEncoder(w).Encode(v)
			}
		}
		p := "/" + versionPrefix.ReplaceAllString(r.URL.Path, "")
		if r.URL.Path == "/version" {
			v := map[string]any{"Version": "27.0.1"}
			for k, x := range e.versions {
				v[k] = x
			}
			send(200, v)
			return
		}
		p = strings.TrimPrefix(p, "/")
		p = "/" + p
		switch {
		case p == "/containers/json":
			send(200, e.list)
		case strings.HasSuffix(p, "/stats"):
			send(200, map[string]any{
				"cpu_stats":    map[string]any{"cpu_usage": map[string]any{"total_usage": 300}, "system_cpu_usage": 2000, "online_cpus": 2},
				"precpu_stats": map[string]any{"cpu_usage": map[string]any{"total_usage": 100}, "system_cpu_usage": 1000},
				"memory_stats": map[string]any{"usage": 5000, "stats": map[string]any{"inactive_file": 1000}},
			})
		case strings.HasPrefix(p, "/containers/") && strings.HasSuffix(p, "/json"):
			send(200, map[string]any{"RestartCount": 3})
		case p == "/images/create":
			w.WriteHeader(200)
			io.WriteString(w, "{\"status\":\"Pulling from library/nginx\"}\r\n{\"status\":\"Download complete\"}\r\n")
		case p == "/containers/create":
			send(201, map[string]any{"Id": summary["Id"]})
		case strings.HasSuffix(p, "/start"):
			send(204, nil)
		case strings.HasSuffix(p, "/logs"):
			w.WriteHeader(200)
			w.Write(append(append(frame(1, "one\n"), frame(2, "oops\n")...), frame(1, "three\n")...))
		default:
			send(404, map[string]any{"message": "no such thing at /var/lib/docker/x"})
		}
	})}
	e.srv = srv
	go srv.Serve(l)
	t.Cleanup(func() { srv.Close() })
	return e
}

func httpErr(t *testing.T, err error, status int, code string) *api.HTTPError {
	t.Helper()
	var he *api.HTTPError
	if !errors.As(err, &he) || he.Status != status || he.Code != code {
		t.Fatalf("want %d %s, got %v", status, code, err)
	}
	if strings.Contains(he.Message, "/var") {
		t.Fatalf("message leaks a path: %s", he.Message)
	}
	return he
}

func TestToContainerMapsASummary(t *testing.T) {
	var s Summary
	b, _ := json.Marshal(summary)
	json.Unmarshal(b, &s)
	got := toContainer(s, &usage{CPUPercent: 6, MemoryBytes: 4000}, 2)
	want := protocol.Container{
		ID: "8dfafdbc3a40", Name: "web", Image: "nginx:alpine", State: "running", Status: "Up 3 hours",
		Ports: []protocol.Port{{Host: 8080, Container: 80, Protocol: "tcp"}}, CPUPercent: 6, MemoryBytes: 4000, RestartCount: 2, App: "nginx",
		Labels: map[string]string{"mcloud.app": "nginx", "mcloud.managed": "1"},
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %+v", got)
	}
	s.State, s.Labels = "dead", nil
	if c := toContainer(s, nil, 0); c.State != "exited" || c.CPUPercent != 0 || c.App != "" {
		t.Fatalf("%+v", c)
	}
}

func TestCreateBodyCarriesOnlyAllowedFields(t *testing.T) {
	b, _ := json.Marshal(createBody(protocol.RunContainerInput{Image: "nginx:alpine", Ports: []protocol.PortMapping{{Host: 8080, Container: 80}}, Env: map[string]string{"A": "b"}}))
	want := `{"Image":"nginx:alpine","Env":["A=b"],"Labels":{"mcloud.managed":"1"},"ExposedPorts":{"80/tcp":{}},"HostConfig":{"PortBindings":{"80/tcp":[{"HostPort":"8080"}]},"RestartPolicy":{"Name":"unless-stopped"}}}`
	if string(b) != want {
		t.Fatalf("got %s", b)
	}
}

func TestDemuxLogs(t *testing.T) {
	if got := DemuxLogs(append(frame(1, "a\nb\n"), frame(2, "c\n")...)); !reflect.DeepEqual(got, []string{"a", "b", "c"}) {
		t.Fatal(got)
	}
	if got := DemuxLogs([]byte("plain text\r\nline two\n")); !reflect.DeepEqual(got, []string{"plain text", "line two"}) {
		t.Fatal(got)
	}
	if got := DemuxLogs(nil); len(got) != 0 {
		t.Fatal(got)
	}
}

func TestParseImageRef(t *testing.T) {
	d := "sha256:" + strings.Repeat("a", 64)
	for in, want := range map[string][2]string{
		"nginx":                   {"nginx", "latest"},
		"nginx:alpine":            {"nginx", "alpine"},
		"localhost:5000/app":      {"localhost:5000/app", "latest"},
		"reg.io:5000/org/app:1.2": {"reg.io:5000/org/app", "1.2"},
		"ghcr.io/o/a@" + d:        {"ghcr.io/o/a", d},
		"ghcr.io/o/a:1@" + d:      {"ghcr.io/o/a", d},
	} {
		if r, tag := ParseImageRef(in); r != want[0] || tag != want[1] {
			t.Errorf("%s: %s %s", in, r, tag)
		}
	}
}

func TestVersionAndListWithRealCPUAndRestartCount(t *testing.T) {
	e := startEngine(t, &engine{})
	c := New(e.sock)
	v, err := c.Version(ctx)
	if err != nil || v == nil || !v.Running || v.Version != "27.0.1" {
		t.Fatalf("%+v %v", v, err)
	}
	list, err := c.List(ctx)
	if err != nil || len(list) != 1 {
		t.Fatalf("%v %v", list, err)
	}
	if list[0].Name != "web" || list[0].MemoryBytes != 4000 || list[0].CPUPercent != 40 || list[0].RestartCount != 3 {
		t.Fatalf("%+v", list[0])
	}
	var statsURL string
	for _, s := range e.calls() {
		if strings.Contains(s.url, "/stats") {
			statsURL = s.url
		}
	}
	if !strings.HasPrefix(statsURL, "/v1.41/containers/8dfafdbc3a40") || !strings.Contains(statsURL, "stream=false") || strings.Contains(statsURL, "one-shot") {
		t.Fatalf("stats url %q: must not be one-shot, or precpu_stats is empty", statsURL)
	}
}

func TestCPUPercentFromPrecpu(t *testing.T) {
	var s statsBody
	json.Unmarshal([]byte(`{"cpu_stats":{"cpu_usage":{"total_usage":300000000},"system_cpu_usage":4100000000,"online_cpus":2},"precpu_stats":{"cpu_usage":{"total_usage":100000000},"system_cpu_usage":100000000}}`), &s)
	if u := s.usage(); u.CPUPercent != 10 {
		t.Fatalf("cpu %v", u.CPUPercent)
	}
	json.Unmarshal([]byte(`{"cpu_stats":{"cpu_usage":{"total_usage":300},"system_cpu_usage":2000},"precpu_stats":{}}`), &s)
	if u := s.usage(); u.CPUPercent != 0 {
		t.Fatalf("no previous sample should be 0, got %v", u.CPUPercent)
	}
}

func TestInspectFailureLeavesRestartCountZero(t *testing.T) {
	e := startEngine(t, &engine{over: func(w http.ResponseWriter, r *http.Request, _ string) bool {
		if strings.HasSuffix(r.URL.Path, "/json") && !strings.HasSuffix(r.URL.Path, "containers/json") {
			w.WriteHeader(500)
			return true
		}
		return false
	}})
	list, err := New(e.sock).List(ctx)
	if err != nil || list[0].RestartCount != 0 {
		t.Fatalf("%+v %v", list, err)
	}
}

func TestStoppedContainersGetNoStatsRequest(t *testing.T) {
	stopped := map[string]any{}
	for k, v := range summary {
		stopped[k] = v
	}
	stopped["State"], stopped["Ports"] = "exited", []any{}
	e := startEngine(t, &engine{list: []map[string]any{stopped}})
	list, _ := New(e.sock).List(ctx)
	if list[0].CPUPercent != 0 || list[0].MemoryBytes != 0 {
		t.Fatalf("%+v", list[0])
	}
	for _, s := range e.calls() {
		if strings.Contains(s.url, "/stats") {
			t.Fatal("stats requested for a stopped container")
		}
	}
}

func TestListOfManyContainersRunsConcurrently(t *testing.T) {
	var many []map[string]any
	for i := 0; i < 20; i++ {
		c := map[string]any{}
		for k, v := range summary {
			c[k] = v
		}
		c["Id"] = strings.Repeat(string(rune('a'+i)), 64)
		c["Names"] = []string{"/c" + string(rune('a'+i))}
		many = append(many, c)
	}
	e := startEngine(t, &engine{list: many, over: func(w http.ResponseWriter, r *http.Request, _ string) bool {
		if strings.HasSuffix(r.URL.Path, "/stats") {
			time.Sleep(300 * time.Millisecond)
		}
		return false
	}})
	start := time.Now()
	list, err := New(e.sock).List(ctx)
	if err != nil || len(list) != 20 {
		t.Fatalf("%d %v", len(list), err)
	}
	if d := time.Since(start); d > 3*time.Second {
		t.Fatalf("list took %v; stats calls must run concurrently", d)
	}
}

func TestRunPullsCreatesWithAllowedFieldsThenStarts(t *testing.T) {
	e := startEngine(t, &engine{})
	c, err := New(e.sock).Run(ctx, protocol.RunContainerInput{Image: "nginx:alpine", Name: "web", Ports: []protocol.PortMapping{{Host: 8080, Container: 80}}, Env: map[string]string{"A": "b"}})
	if err != nil || c.Name != "web" {
		t.Fatalf("%+v %v", c, err)
	}
	var order []string
	var create seen
	for _, s := range e.calls() {
		order = append(order, s.method+" "+strings.Split(s.url, "?")[0])
		if strings.HasPrefix(s.url, "/v1.41/containers/create") {
			create = s
		}
		if strings.HasPrefix(s.url, "/v1.41/images/create") && s.url != "/v1.41/images/create?fromImage=nginx&tag=alpine" {
			t.Fatalf("pull url %s", s.url)
		}
	}
	idx := func(s string) int {
		for i, o := range order {
			if o == s {
				return i
			}
		}
		return -1
	}
	pull, cr, st := idx("POST /v1.41/images/create"), idx("POST /v1.41/containers/create"), idx("POST /v1.41/containers/"+summary["Id"].(string)+"/start")
	if !(pull >= 0 && cr > pull && st > cr) {
		t.Fatalf("order %v", order)
	}
	if create.url != "/v1.41/containers/create?name=web" {
		t.Fatal(create.url)
	}
	for _, bad := range []string{"Privileged", "NetworkMode", "Binds", "CapAdd"} {
		if strings.Contains(create.body, bad) {
			t.Fatalf("create body has %s", bad)
		}
	}
}

func TestPullErrorIsACustomerMessage(t *testing.T) {
	e := startEngine(t, &engine{over: func(w http.ResponseWriter, r *http.Request, _ string) bool {
		if strings.Contains(r.URL.Path, "images/create") {
			w.WriteHeader(200)
			io.WriteString(w, "{\"status\":\"Pulling\"}\n{\"error\":\"pull access denied at /var/lib/docker\",\"errorDetail\":{\"message\":\"x\"}}\n")
			return true
		}
		return false
	}})
	_, err := New(e.sock).Run(ctx, protocol.RunContainerInput{Image: "x", Name: "x"})
	if he := httpErr(t, err, 502, "internal"); he.Message != "Couldn't download that image." {
		t.Fatal(he.Message)
	}
	for _, s := range e.calls() {
		if strings.Contains(s.url, "containers/create") {
			t.Fatal("created after a failed pull")
		}
	}
}

func TestLogsDemux(t *testing.T) {
	e := startEngine(t, &engine{})
	lines, err := New(e.sock).Logs(ctx, "web", 50)
	if err != nil || !reflect.DeepEqual(lines, []string{"one", "oops", "three"}) {
		t.Fatal(lines, err)
	}
	found := false
	for _, s := range e.calls() {
		found = found || (strings.HasPrefix(s.url, "/v1.41/containers/web/logs") && strings.Contains(s.url, "tail=50"))
	}
	if !found {
		t.Fatal("logs not requested with tail=50")
	}
}

func TestActionsRemoveAnd404(t *testing.T) {
	e := startEngine(t, &engine{over: func(w http.ResponseWriter, r *http.Request, _ string) bool {
		switch {
		case strings.Contains(r.URL.Path, "/containers/stopped/stop"):
			w.WriteHeader(304)
		case strings.Contains(r.URL.Path, "/containers/gone"):
			w.WriteHeader(404)
			io.WriteString(w, `{"message":"No such container: gone at /var/lib/docker"}`)
		case r.Method == "DELETE":
			w.WriteHeader(204)
		default:
			return false
		}
		return true
	}})
	c := New(e.sock)
	if err := c.Action(ctx, "stopped", "stop"); err != nil {
		t.Fatal(err)
	}
	if err := c.Remove(ctx, "web"); err != nil {
		t.Fatal(err)
	}
	ok := false
	for _, s := range e.calls() {
		ok = ok || (s.method == "DELETE" && strings.HasPrefix(s.url, "/v1.41/containers/web?") && strings.Contains(s.url, "force=true"))
	}
	if !ok {
		t.Fatal("no forced delete")
	}
	httpErr(t, c.Action(ctx, "gone", "start"), 404, "not_found")
}

func TestA409OnCreateIsAConflict(t *testing.T) {
	e := startEngine(t, &engine{over: func(w http.ResponseWriter, r *http.Request, _ string) bool {
		if strings.Contains(r.URL.Path, "containers/create") {
			w.WriteHeader(409)
			io.WriteString(w, `{"message":"Conflict. The container name \"/web\" is already in use by container abc"}`)
			return true
		}
		return false
	}})
	_, err := New(e.sock).Run(ctx, protocol.RunContainerInput{Image: "nginx", Name: "web"})
	if he := httpErr(t, err, 409, "conflict"); strings.Contains(he.Message, "abc") {
		t.Fatal(he.Message)
	}
}

func TestMissingSocket(t *testing.T) {
	c := New(filepath.Join(t.TempDir(), "nope.sock"))
	if v, err := c.Version(ctx); v != nil || err != nil {
		t.Fatalf("%+v %v", v, err)
	}
	_, err := c.List(ctx)
	if he := httpErr(t, err, 503, "docker_unavailable"); he.Message != "Docker is not running on this server." {
		t.Fatal(he.Message)
	}
}

func TestSocketPresentButNotAnswering(t *testing.T) {
	sock := filepath.Join(t.TempDir(), "docker.sock")
	l, _ := net.Listen("unix", sock)
	defer l.Close()
	go func() {
		for {
			c, err := l.Accept()
			if err != nil {
				return
			}
			c.Close()
		}
	}()
	v, err := New(sock).Version(ctx)
	if err != nil || v == nil || v.Running {
		t.Fatalf("%+v %v", v, err)
	}
}

func TestNegotiateAPIVersion(t *testing.T) {
	for _, c := range []struct{ api, min, want string }{
		{"1.47", "1.44", "1.44"}, {"1.41", "1.12", "1.41"}, {"1.40", "1.12", "1.40"},
		{"1.43", "", "1.41"}, {"", "", "1.41"}, {"1.20", "", ""}, {"1.30", "1.44", ""},
	} {
		got, ok := NegotiateAPIVersion(c.api, c.min)
		if got != c.want || ok != (c.want != "") {
			t.Errorf("%s/%s: %q %v", c.api, c.min, got, ok)
		}
	}
	if compareAPI("1.9", "1.41") >= 0 || compareAPI("2.0", "1.99") <= 0 || compareAPI("1.41", "1.41") != 0 {
		t.Fatal("compareAPI")
	}
}

func TestPathsUseTheNegotiatedVersionAndNegotiateOnce(t *testing.T) {
	for _, c := range []struct {
		api, min, want string
	}{{"1.47", "1.44", "/v1.44/"}, {"1.41", "1.12", "/v1.41/"}, {"1.40", "1.12", "/v1.40/"}} {
		e := startEngine(t, &engine{versions: map[string]string{"ApiVersion": c.api, "MinAPIVersion": c.min}})
		d := New(e.sock)
		d.List(ctx)
		d.Logs(ctx, "web", 5)
		versionCalls := 0
		for _, s := range e.calls() {
			if s.url == "/version" {
				versionCalls++
			} else if !strings.HasPrefix(s.url, c.want) {
				t.Errorf("%s: %s", c.want, s.url)
			}
		}
		if versionCalls != 1 {
			t.Errorf("negotiated %d times", versionCalls)
		}
	}
}

func TestNoUsableVersionIs503(t *testing.T) {
	e := startEngine(t, &engine{versions: map[string]string{"ApiVersion": "1.30", "MinAPIVersion": "1.44"}})
	c := New(e.sock)
	if v, _ := c.Version(ctx); v == nil || !v.Running {
		t.Fatal("version should still report running")
	}
	_, err := c.List(ctx)
	if he := httpErr(t, err, 503, "docker_unavailable"); !strings.Contains(he.Message, "isn't supported") {
		t.Fatal(he.Message)
	}
}

func TestRefusedVersionIsRenegotiated(t *testing.T) {
	refuse := true
	e := startEngine(t, &engine{over: func(w http.ResponseWriter, r *http.Request, _ string) bool {
		if refuse && r.URL.Path != "/version" {
			w.WriteHeader(400)
			io.WriteString(w, `{"message":"client version 1.41 is too old. Minimum supported API version is 1.44, please upgrade your client to a newer version"}`)
			return true
		}
		return false
	}})
	c := New(e.sock)
	_, err := c.List(ctx)
	httpErr(t, err, 503, "docker_unavailable")
	refuse = false
	if _, err := c.List(ctx); err != nil {
		t.Fatal(err)
	}
	n := 0
	for _, s := range e.calls() {
		if s.url == "/version" {
			n++
		}
	}
	if n != 2 {
		t.Fatalf("version calls %d", n)
	}
}

func TestSocketErrorRenegotiates(t *testing.T) {
	sock := filepath.Join(t.TempDir(), "docker.sock")
	e1 := startEngine(t, &engine{sock: sock, list: []map[string]any{}})
	c := New(sock)
	if _, err := c.List(ctx); err != nil {
		t.Fatal(err)
	}
	// Docker goes away (closing its listener removes the socket file).
	e1.stop()
	if _, err := c.List(ctx); err == nil {
		t.Fatal("expected docker_unavailable")
	}
	e2 := startEngine(t, &engine{sock: sock, list: []map[string]any{}, versions: map[string]string{"ApiVersion": "1.47", "MinAPIVersion": "1.44"}})
	if _, err := c.List(ctx); err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(e1.calls()[1].url, "/v1.41/") || !strings.HasPrefix(e2.calls()[1].url, "/v1.44/") {
		t.Fatalf("%v / %v", e1.calls(), e2.calls())
	}
}

func TestToContainerKeepsLabels(t *testing.T) {
	c := toContainer(Summary{ID: "abc", Names: []string{"/x"}, State: "running", Labels: map[string]string{"com.docker.swarm.service.name": "x"}}, nil, 0)
	if c.Labels["com.docker.swarm.service.name"] != "x" {
		t.Fatalf("labels %v", c.Labels)
	}
}

func TestInspectReadsIDNameAndLabels(t *testing.T) {
	e := startEngine(t, &engine{over: func(w http.ResponseWriter, r *http.Request, _ string) bool {
		switch {
		case strings.HasSuffix(r.URL.Path, "/containers/8dfa/json"):
			io.WriteString(w, `{"Id":"8dfafdbc3a40full","Name":"/dokploy","Config":{"Labels":{"com.docker.swarm.service.name":"dokploy"}}}`)
		case strings.HasSuffix(r.URL.Path, "/containers/gone/json"):
			w.WriteHeader(404)
		default:
			return false
		}
		return true
	}})
	c := New(e.sock)
	info, err := c.Inspect(context.Background(), "8dfa")
	if err != nil || info.ID != "8dfafdbc3a40full" || info.Name != "dokploy" || info.Labels["com.docker.swarm.service.name"] != "dokploy" {
		t.Fatalf("got %+v %v", info, err)
	}
	_, err = c.Inspect(context.Background(), "gone")
	httpErr(t, err, 404, "not_found")
}

// statsSequence serves one-shot readings (no precpu) from cpu, one per call, and records the urls.
func statsSequence(cpu [][2]uint64) func(w http.ResponseWriter, r *http.Request, _ string) bool {
	var mu sync.Mutex
	n := 0
	return func(w http.ResponseWriter, r *http.Request, _ string) bool {
		if !strings.HasSuffix(r.URL.Path, "/stats") || r.URL.Query().Get("one-shot") != "true" {
			return false
		}
		mu.Lock()
		v := cpu[min(n, len(cpu)-1)]
		n++
		mu.Unlock()
		w.Header().Set("content-type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{
			"cpu_stats":    map[string]any{"cpu_usage": map[string]any{"total_usage": v[0]}, "system_cpu_usage": v[1], "online_cpus": 2},
			"precpu_stats": map[string]any{},
			"memory_stats": map[string]any{"usage": 9000, "stats": map[string]any{"inactive_file": 1000}},
		})
		return true
	}
}

func statsCalls(e *engine) (full, oneShot int) {
	for _, s := range e.calls() {
		if !strings.Contains(s.url, "/stats") {
			continue
		}
		if strings.Contains(s.url, "one-shot=true") {
			oneShot++
		} else {
			full++
		}
	}
	return
}

func clockAt(t *time.Time) func() time.Time { return func() time.Time { return *t } }

func TestLaterListsUseOneShotAndTheKeptReading(t *testing.T) {
	// First list: the full sample (300, 2000). Second: one-shot (1300, 12000), 30 s later.
	// (1300-300)/(12000-2000)*2 cores = 20%.
	e := startEngine(t, &engine{over: statsSequence([][2]uint64{{1300, 12000}})})
	clock := time.Unix(1_800_000_000, 0)
	c := New(e.sock)
	c.now = clockAt(&clock)
	first, err := c.List(ctx)
	if err != nil || first[0].CPUPercent != 40 {
		t.Fatalf("%+v %v", first, err)
	}
	clock = clock.Add(30 * time.Second)
	second, err := c.List(ctx)
	if err != nil || second[0].CPUPercent != 20 || second[0].MemoryBytes != 8000 {
		t.Fatalf("%+v %v", second, err)
	}
	if full, oneShot := statsCalls(e); full != 1 || oneShot != 1 {
		t.Fatalf("full %d one-shot %d: only the first list may wait for a full sample", full, oneShot)
	}
}

func TestListsCloseTogetherKeepThePreviousPercent(t *testing.T) {
	e := startEngine(t, &engine{over: statsSequence([][2]uint64{{301, 2001}, {1300, 12000}})})
	clock := time.Unix(1_800_000_000, 0)
	c := New(e.sock)
	c.now = clockAt(&clock)
	c.List(ctx)
	clock = clock.Add(500 * time.Millisecond)
	quick, _ := c.List(ctx)
	if quick[0].CPUPercent != 40 {
		t.Fatalf("a reading half a second later should keep 40%%, got %v", quick[0].CPUPercent)
	}
	// The kept reading is still the first one, so the window is the full 30.5 s.
	clock = clock.Add(30 * time.Second)
	later, _ := c.List(ctx)
	if later[0].CPUPercent != 20 {
		t.Fatalf("got %v", later[0].CPUPercent)
	}
}

func TestARestartedContainerShowsZeroUntilTheNextList(t *testing.T) {
	// Counters lower than the kept reading: the container restarted in between.
	e := startEngine(t, &engine{over: statsSequence([][2]uint64{{50, 1500}, {550, 6500}})})
	clock := time.Unix(1_800_000_000, 0)
	c := New(e.sock)
	c.now = clockAt(&clock)
	c.List(ctx)
	clock = clock.Add(10 * time.Second)
	restarted, _ := c.List(ctx)
	if restarted[0].CPUPercent != 0 {
		t.Fatalf("got %v", restarted[0].CPUPercent)
	}
	clock = clock.Add(10 * time.Second)
	next, _ := c.List(ctx)
	if next[0].CPUPercent != 20 {
		t.Fatalf("got %v", next[0].CPUPercent)
	}
}

func TestReadingsOfStoppedContainersAreDropped(t *testing.T) {
	e := startEngine(t, &engine{})
	c := New(e.sock)
	c.List(ctx)
	if _, ok := c.sample(summary["Id"].(string)); !ok {
		t.Fatal("no reading kept for the running container")
	}
	stopped := map[string]any{}
	for k, v := range summary {
		stopped[k] = v
	}
	stopped["State"] = "exited"
	e.mu.Lock()
	e.list = []map[string]any{stopped}
	e.mu.Unlock()
	c.List(ctx)
	if _, ok := c.sample(summary["Id"].(string)); ok {
		t.Fatal("reading kept for a stopped container")
	}
	// Started again: back to a full sample, not a stale one-shot delta.
	e.mu.Lock()
	e.list = []map[string]any{summary}
	e.mu.Unlock()
	c.List(ctx)
	if full, _ := statsCalls(e); full != 2 {
		t.Fatalf("full samples %d", full)
	}
}
