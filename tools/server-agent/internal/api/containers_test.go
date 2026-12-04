package api

import (
	"context"

	"errors"
	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/protocol"
	"net/url"
	"reflect"
	"strings"
	"testing"
)

func routesWith() (*fakeDocker, func(method, path, query, body string) (*Result, error)) {
	return routesProtecting(nil, webContainer)
}

func routesProtecting(protected []string, cs ...protocol.Container) (*fakeDocker, func(method, path, query, body string) (*Result, error)) {
	d := &fakeDocker{containers: cs}
	return d, func(method, path, query, body string) (*Result, error) {
		q, _ := url.ParseQuery(query)
		return containerRoutes(context.Background(), d, protected, method, path, q, []byte(body))
	}
}

func wantHTTPError(t *testing.T, err error, status int, code string) *HTTPError {
	t.Helper()
	var he *HTTPError
	if !errors.As(err, &he) {
		t.Fatalf("want HTTPError %d, got %v", status, err)
	}
	if he.Status != status || (code != "" && he.Code != code) {
		t.Fatalf("want %d %s, got %d %s (%s)", status, code, he.Status, he.Code, he.Message)
	}
	return he
}

func TestNonContainerPathsAreNotHandled(t *testing.T) {
	_, routes := routesWith()
	if r, err := routes("GET", "/v1/health", "", ""); r != nil || err != nil {
		t.Fatalf("handled: %v %v", r, err)
	}
}

func TestListReturnsContainers(t *testing.T) {
	_, routes := routesWith()
	r, err := routes("GET", "/v1/containers", "", "")
	if err != nil || r.Status != 200 || !reflect.DeepEqual(r.Body, map[string]any{"containers": []protocol.Container{webContainer}}) {
		t.Fatalf("got %+v %v", r, err)
	}
}

func TestRunRules(t *testing.T) {
	_, routes := routesWith()
	_, err := routes("POST", "/v1/containers", "", `{"image":"nginx","ports":[{"host":22,"container":22}],"env":{}}`)
	wantHTTPError(t, err, 400, "invalid")
	_, err = routes("POST", "/v1/containers", "", `{"image":"nginx","name":"other","ports":[{"host":8080,"container":80}],"env":{}}`)
	if he := wantHTTPError(t, err, 409, "conflict"); !strings.Contains(he.Message, "web") {
		t.Errorf("conflict should name the owner: %s", he.Message)
	}
	_, err = routes("POST", "/v1/containers", "", `{"image":"nginx","name":"web","ports":[],"env":{}}`)
	wantHTTPError(t, err, 409, "conflict")
	_, err = routes("POST", "/v1/containers", "", `{"image":"nginx","name":"-x","ports":[],"env":{}}`)
	wantHTTPError(t, err, 400, "invalid")
	for _, body := range []string{"not json", "[]", `{"image":5}`, `{"image":"nginx","env":{"A":1}}`, `{"image":"nginx","ports":"x"}`, `{"image":"nginx","env":{"1A":"x"}}`, `{"image":"nginx","ports":[{"host":"8080","container":80}]}`} {
		_, err = routes("POST", "/v1/containers", "", body)
		wantHTTPError(t, err, 400, "invalid")
	}
}

func TestValidRunDefaultsTheNameFromTheImage(t *testing.T) {
	d, routes := routesWith()
	r, err := routes("POST", "/v1/containers", "", `{"image":"ghcr.io/org/app:1","ports":[{"host":9000,"container":80}],"env":{"A":"b"}}`)
	if err != nil || r.Status != 200 {
		t.Fatalf("got %+v %v", r, err)
	}
	if !reflect.DeepEqual(d.calls, []string{"run app"}) {
		t.Fatalf("calls %v", d.calls)
	}
}

func TestSlugFromImage(t *testing.T) {
	for in, want := range map[string]string{
		"nginx:alpine":      "nginx",
		"ghcr.io/org/app:1": "app",
		"reg.io:5000/org/My_App@sha256:" + strings.Repeat("a", 64): "my_app",
		"library/" + strings.Repeat("x", 100):                      strings.Repeat("x", 63),
		"--":                                                       "app",
	} {
		if got := slugFromImage(in); got != want {
			t.Errorf("slugFromImage(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestActionsAndDelete(t *testing.T) {
	d, routes := routesWith()
	for _, a := range []string{"start", "stop", "restart"} {
		if r, err := routes("POST", "/v1/containers/web/"+a, "", ""); err != nil || r.Status != 204 {
			t.Fatalf("%s: %+v %v", a, r, err)
		}
	}
	if r, err := routes("DELETE", "/v1/containers/web", "", ""); err != nil || r.Status != 204 {
		t.Fatalf("delete: %+v %v", r, err)
	}
	if !reflect.DeepEqual(d.calls, []string{"start web", "stop abc", "restart abc", "remove abc"}) {
		t.Fatalf("calls %v", d.calls)
	}
}

func TestLogsTail(t *testing.T) {
	d, routes := routesWith()
	if r, _ := routes("GET", "/v1/containers/web/logs", "", ""); r.Status != 200 {
		t.Fatal("logs failed")
	}
	routes("GET", "/v1/containers/web/logs", "tail=1000", "")
	if !reflect.DeepEqual(d.calls, []string{"logs abc 200", "logs abc 1000"}) {
		t.Fatalf("calls %v", d.calls)
	}
	for _, tail := range []string{"5000", "0", "-1", "abc", "1.5", ""} {
		_, err := routes("GET", "/v1/containers/web/logs", "tail="+tail, "")
		wantHTTPError(t, err, 400, "invalid")
	}
}

func TestBadNameInPathIs400(t *testing.T) {
	_, routes := routesWith()
	_, err := routes("DELETE", "/v1/containers/-x", "", "")
	wantHTTPError(t, err, 400, "invalid")
	_, err = routes("DELETE", "/v1/containers/%zz", "", "")
	wantHTTPError(t, err, 400, "invalid")
}

const protectedMessage = "This container keeps the server running and can't be changed from the panel."
const protectedLogsMessage = "This container keeps the server running, and its logs can hold secrets, so they aren't shown in the panel."

var swarmContainer = protocol.Container{
	ID: "s1", Name: "dokploy", Image: "dokploy/dokploy", State: "running", Ports: []protocol.Port{},
	Labels: map[string]string{"com.docker.swarm.service.name": "dokploy"},
}

var listedContainer = protocol.Container{ID: "f00dfeedcafe0123456789", Name: "stagingweb", Ports: []protocol.Port{}}

func TestProtectedIsRefusedHoweverItIsAddressed(t *testing.T) {
	swarm := swarmContainer
	swarm.ID = "8dfafdbc3a40deadbeef0123"
	refs := map[string][]string{
		"dokploy":    {swarm.Name, swarm.ID, swarm.ID[:12], swarm.ID[:3]},
		"stagingweb": {listedContainer.Name, listedContainer.ID, listedContainer.ID[:12], listedContainer.ID[:4]},
	}
	for name, list := range refs {
		for _, ref := range list {
			for _, req := range [][2]string{{"POST", "/stop"}, {"POST", "/restart"}, {"DELETE", ""}} {
				d, routes := routesProtecting([]string{"stagingweb"}, swarm, listedContainer)
				_, err := routes(req[0], "/v1/containers/"+ref+req[1], "", "")
				if he := wantHTTPError(t, err, 409, "conflict"); he.Message != protectedMessage {
					t.Fatalf("%s via %q %v: %q", name, ref, req, he.Message)
				}
				if len(d.calls) != 0 {
					t.Fatalf("%s via %q %v: docker was called: %v", name, ref, req, d.calls)
				}
			}
		}
	}
}

func TestInspectErrorFailsClosed(t *testing.T) {
	d, routes := routesProtecting(nil, webContainer)
	d.inspectErr = errors.New("socket closed")
	for _, req := range [][2]string{{"POST", "/stop"}, {"POST", "/restart"}, {"DELETE", ""}} {
		if _, err := routes(req[0], "/v1/containers/web"+req[1], "", ""); err == nil {
			t.Fatalf("%v acted without being able to check", req)
		}
	}
	if len(d.calls) != 0 {
		t.Fatalf("docker was called: %v", d.calls)
	}
}

func TestUnprotectedByPrefixActsOnTheFullID(t *testing.T) {
	c := protocol.Container{ID: "abcdef0123456789abcdef", Name: "plain", Ports: []protocol.Port{}}
	d, routes := routesProtecting([]string{"other"}, c)
	if _, err := routes("POST", "/v1/containers/abcdef/stop", "", ""); err != nil {
		t.Fatal(err)
	}
	if _, err := routes("DELETE", "/v1/containers/abcd", "", ""); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(d.calls, []string{"stop " + c.ID, "remove " + c.ID}) {
		t.Fatalf("calls %v", d.calls)
	}
}

func TestChangeOfUnknownContainerIs404(t *testing.T) {
	_, routes := routesWith()
	_, err := routes("POST", "/v1/containers/nope/stop", "", "")
	wantHTTPError(t, err, 404, "not_found")
}

func TestSwarmContainerIsProtected(t *testing.T) {
	if !isProtected(swarmContainer, swarmContainer.Labels, nil) {
		t.Fatal("a Swarm task must be protected")
	}
	if isProtected(webContainer, nil, nil) {
		t.Fatal("a plain container must not be")
	}
}

func TestConfigListedContainerIsProtected(t *testing.T) {
	if !isProtected(webContainer, nil, []string{"db", "web"}) {
		t.Fatal("a listed name must be protected")
	}
	if isProtected(webContainer, nil, []string{"web2"}) {
		t.Fatal("only exact names count")
	}
}

func TestListMarksProtectedContainers(t *testing.T) {
	_, routes := routesProtecting([]string{"web"}, webContainer, swarmContainer, protocol.Container{ID: "o", Name: "other", Ports: []protocol.Port{}})
	r, err := routes("GET", "/v1/containers", "", "")
	if err != nil {
		t.Fatal(err)
	}
	got := r.Body.(map[string]any)["containers"].([]protocol.Container)
	if !got[0].Protected || !got[1].Protected || got[2].Protected {
		t.Fatalf("protected flags %v %v %v", got[0].Protected, got[1].Protected, got[2].Protected)
	}
}

func TestStopProtectedIs409(t *testing.T) {
	d, routes := routesProtecting(nil, swarmContainer)
	_, err := routes("POST", "/v1/containers/dokploy/stop", "", "")
	if he := wantHTTPError(t, err, 409, "conflict"); he.Message != protectedMessage {
		t.Fatalf("message %q", he.Message)
	}
	if len(d.calls) != 0 {
		t.Fatalf("docker was called: %v", d.calls)
	}
}

func TestRestartProtectedIs409(t *testing.T) {
	d, routes := routesProtecting([]string{"web"}, webContainer)
	_, err := routes("POST", "/v1/containers/web/restart", "", "")
	if he := wantHTTPError(t, err, 409, "conflict"); he.Message != protectedMessage {
		t.Fatalf("message %q", he.Message)
	}
	if len(d.calls) != 0 {
		t.Fatalf("docker was called: %v", d.calls)
	}
}

func TestDeleteProtectedIs409(t *testing.T) {
	d, routes := routesProtecting(nil, swarmContainer)
	_, err := routes("DELETE", "/v1/containers/dokploy", "", "")
	if he := wantHTTPError(t, err, 409, "conflict"); he.Message != protectedMessage {
		t.Fatalf("message %q", he.Message)
	}
	if len(d.calls) != 0 {
		t.Fatalf("docker was called: %v", d.calls)
	}
}

// Logs of a protected container (the server's own Dokploy, its database, staging) can hold secrets,
// so they are refused like changes are; starting one is still allowed (owner's decision, 2026-12-04).
func TestLogsOfProtectedRefusedStartAllowed(t *testing.T) {
	d, routes := routesProtecting(nil, swarmContainer)
	_, err := routes("GET", "/v1/containers/dokploy/logs", "", "")
	if he := wantHTTPError(t, err, 409, "conflict"); he.Message != protectedLogsMessage {
		t.Fatalf("message %q", he.Message)
	}
	if r, err := routes("POST", "/v1/containers/dokploy/start", "", ""); err != nil || r.Status != 204 {
		t.Fatalf("start %+v %v", r, err)
	}
	if !reflect.DeepEqual(d.calls, []string{"start dokploy"}) {
		t.Fatalf("calls %v", d.calls)
	}
}

func TestUnprotectedStopStillWorks(t *testing.T) {
	d, routes := routesProtecting([]string{"other"}, webContainer)
	if r, err := routes("POST", "/v1/containers/web/stop", "", ""); err != nil || r.Status != 204 {
		t.Fatalf("%+v %v", r, err)
	}
	if !reflect.DeepEqual(d.calls, []string{"stop abc"}) {
		t.Fatalf("calls %v", d.calls)
	}
}
