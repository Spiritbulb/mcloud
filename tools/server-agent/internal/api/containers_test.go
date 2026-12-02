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
	d := &fakeDocker{containers: []protocol.Container{webContainer}}
	return d, func(method, path, query, body string) (*Result, error) {
		q, _ := url.ParseQuery(query)
		return containerRoutes(context.Background(), d, method, path, q, []byte(body))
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
	if !reflect.DeepEqual(d.calls, []string{"start web", "stop web", "restart web", "remove web"}) {
		t.Fatalf("calls %v", d.calls)
	}
}

func TestLogsTail(t *testing.T) {
	d, routes := routesWith()
	if r, _ := routes("GET", "/v1/containers/web/logs", "", ""); r.Status != 200 {
		t.Fatal("logs failed")
	}
	routes("GET", "/v1/containers/web/logs", "tail=1000", "")
	if !reflect.DeepEqual(d.calls, []string{"logs web 200", "logs web 1000"}) {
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
