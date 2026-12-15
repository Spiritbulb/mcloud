package dockerproxy

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/protocol"
)

func check(t *testing.T, method, target, body string) (*Checked, *Refusal) {
	t.Helper()
	r := httptest.NewRequest(method, "http://docker"+target, strings.NewReader(body))
	return Check(r)
}

// The calls internal/docker/client.go makes all go through.
func TestAgentCallsPass(t *testing.T) {
	for _, c := range []struct{ method, target string }{
		{"GET", "/version"},
		{"GET", "/_ping"},
		{"GET", "/v1.41/containers/json?all=1"},
		{"GET", "/v1.41/containers/json?all=1&filters=%7B%22id%22%3A%5B%22abc%22%5D%7D"},
		{"GET", "/v1.41/containers/abc123/stats?stream=false"},
		{"GET", "/v1.41/containers/web-1/json"},
		{"POST", "/v1.41/images/create?fromImage=nginx&tag=alpine"},
		{"POST", "/v1.41/containers/abc123/start"},
		{"POST", "/v1.41/containers/web.1/stop"},
		{"POST", "/v1.41/containers/web_1/restart"},
		{"DELETE", "/v1.41/containers/web?force=true"},
		{"GET", "/v1.41/containers/web/logs?stdout=1&stderr=1&tail=200"},
	} {
		if _, no := check(t, c.method, c.target, ""); no != nil {
			t.Errorf("%s %s refused: %s", c.method, c.target, no.Reason)
		}
	}
}

// The body the agent sends (docker.createBody) passes and is forwarded unchanged in meaning.
func TestAgentCreatePasses(t *testing.T) {
	body := `{"Image":"nginx:alpine","Env":["A=1"],"Labels":{"mcloud.managed":"1"},"ExposedPorts":{"80/tcp":{}},` +
		`"HostConfig":{"PortBindings":{"80/tcp":[{"HostPort":"8080"}]},"RestartPolicy":{"Name":"unless-stopped"}}}`
	c, no := check(t, "POST", "/v1.41/containers/create?name=web", body)
	if no != nil {
		t.Fatalf("refused: %s", no.Reason)
	}
	var got, want map[string]any
	json.Unmarshal(c.Body, &got)
	json.Unmarshal([]byte(body), &want)
	gb, _ := json.Marshal(got)
	wb, _ := json.Marshal(want)
	if string(gb) != string(wb) {
		t.Fatalf("forwarded %s, want %s", gb, wb)
	}
	if c.Path != "/v1.41/containers/create" || c.Query != "name=web" {
		t.Fatalf("forwarded %s?%s", c.Path, c.Query)
	}
}

// Empty values that Docker's own CLI sends change nothing and are dropped.
func TestEmptySettingsAreDropped(t *testing.T) {
	body := `{"Image":"nginx","HostConfig":{"Privileged":false,"Binds":null,"CapAdd":[],"Mounts":[],"ConsoleSize":[0,0],"NetworkMode":"default"},"NetworkingConfig":{}}`
	c, no := check(t, "POST", "/containers/create", body)
	if no != nil {
		t.Fatalf("refused: %s", no.Reason)
	}
	s := string(c.Body)
	for _, gone := range []string{"Privileged", "Binds", "CapAdd", "Mounts", "ConsoleSize", "NetworkingConfig"} {
		if strings.Contains(s, gone) {
			t.Errorf("%s forwarded: %s", gone, s)
		}
	}
}

func TestDangerousCreatesAreRefused(t *testing.T) {
	for name, body := range map[string]string{
		"privileged":            `{"Image":"x","HostConfig":{"Privileged":true}}`,
		"host bind":             `{"Image":"x","HostConfig":{"Binds":["/:/host"]}}`,
		"bind mount":            `{"Image":"x","HostConfig":{"Mounts":[{"Type":"bind","Source":"/","Target":"/host"}]}}`,
		"volume on a host path": `{"Image":"x","HostConfig":{"Mounts":[{"Type":"volume","Target":"/h","VolumeOptions":{"DriverConfig":{"Name":"local","Options":{"type":"none","o":"bind","device":"/"}}}}]}}`,
		"volumes from":          `{"Image":"x","HostConfig":{"VolumesFrom":["other"]}}`,
		"device":                `{"Image":"x","HostConfig":{"Devices":[{"PathOnHost":"/dev/sda"}]}}`,
		"cap add":               `{"Image":"x","HostConfig":{"CapAdd":["SYS_ADMIN"]}}`,
		"security opt":          `{"Image":"x","HostConfig":{"SecurityOpt":["apparmor=unconfined"]}}`,
		"host network":          `{"Image":"x","HostConfig":{"NetworkMode":"host"}}`,
		"another's network":     `{"Image":"x","HostConfig":{"NetworkMode":"container:abc"}}`,
		"host pid":              `{"Image":"x","HostConfig":{"PidMode":"host"}}`,
		"host ipc":              `{"Image":"x","HostConfig":{"IpcMode":"host"}}`,
		"host uts":              `{"Image":"x","HostConfig":{"UTSMode":"host"}}`,
		"host userns":           `{"Image":"x","HostConfig":{"UsernsMode":"host"}}`,
		"host cgroupns":         `{"Image":"x","HostConfig":{"CgroupnsMode":"host"}}`,
		"cgroup parent":         `{"Image":"x","HostConfig":{"CgroupParent":"/"}}`,
		"runtime":               `{"Image":"x","HostConfig":{"Runtime":"other"}}`,
		"sysctls":               `{"Image":"x","HostConfig":{"Sysctls":{"kernel.x":"1"}}}`,
		"networking config":     `{"Image":"x","NetworkingConfig":{"EndpointsConfig":{"host":{}}}}`,
		"legacy top-level":      `{"Image":"x","Privileged":true,"Binds":["/:/host"]}`,
		"lowercase key":         `{"Image":"x","hostconfig":{"Privileged":true}}`,
		"lowercase inner key":   `{"Image":"x","HostConfig":{"privileged":true}}`,
		"unicode folded key":    `{"Image":"x","HostConfig":{"Bindſ":["/:/host"]}}`,
		"empty-looking mount":   `{"Image":"x","HostConfig":{"Mounts":[{"Type":"","Source":""}]}}`,
		"log driver":            `{"Image":"x","HostConfig":{"LogConfig":{"Type":"","Config":{}}}}`,
		"not an object":         `["x"]`,
		"trailing data":         `{"Image":"x"}{"HostConfig":{"Privileged":true}}`,
	} {
		if _, no := check(t, "POST", "/v1.41/containers/create", body); no == nil {
			t.Errorf("%s: let through", name)
		}
	}
}

// A duplicate key collapses to one value here, and the body Docker gets is the one the filter wrote,
// so Docker never sees the other.
func TestDuplicateKeysCannotSmuggle(t *testing.T) {
	body := `{"Image":"x","HostConfig":{"PortBindings":{}},"HostConfig":{"Privileged":true}}`
	if _, no := check(t, "POST", "/containers/create", body); no == nil {
		t.Fatal("let through")
	}
	body = `{"Image":"x","HostConfig":{"Privileged":true},"HostConfig":{}}`
	c, no := check(t, "POST", "/containers/create", body)
	if no == nil && strings.Contains(string(c.Body), "Privileged") {
		t.Fatalf("forwarded %s", c.Body)
	}
}

func TestOtherCallsAreRefused(t *testing.T) {
	for _, c := range []struct{ method, target, body string }{
		{"POST", "/v1.41/containers/web/exec", `{"Cmd":["sh"]}`},
		{"POST", "/v1.41/exec/abc/start", ""},
		{"POST", "/v1.41/containers/web/attach", ""},
		{"POST", "/v1.41/containers/web/update", `{"Privileged":true}`},
		{"PUT", "/v1.41/containers/web/archive?path=/", ""},
		{"GET", "/v1.41/containers/web/archive?path=/", ""},
		{"POST", "/v1.41/build", ""},
		{"POST", "/v1.41/volumes/create", `{}`},
		{"POST", "/v1.41/networks/create", `{}`},
		{"POST", "/v1.41/images/create?fromSrc=-", ""},
		{"POST", "/v1.41/images/create", ""},
		{"POST", "/v1.41/swarm/init", "{}"},
		{"POST", "/v1.41/plugins/pull?remote=x", ""},
		{"GET", "/v1.41/containers/web/logs?follow=1", ""},
		{"POST", "/v1.23/containers/web/start", `{"Privileged":true}`},
		{"POST", "/v1.41/containers/web/start", `{"Privileged":true}`},
		{"GET", "/v1.41/containers/../exec", ""},
		{"GET", "/v1.41/containers/%2e%2e/json", ""},
		{"GET", "/v1.41//containers/json", ""},
		{"DELETE", "/v1.41/images/nginx", ""},
	} {
		if _, no := check(t, c.method, c.target, c.body); no == nil {
			t.Errorf("%s %s: let through", c.method, c.target)
		}
	}
}

func TestUpgradeRefused(t *testing.T) {
	r := httptest.NewRequest("GET", "http://docker/version", nil)
	r.Header.Set("Connection", "Upgrade")
	r.Header.Set("Upgrade", "tcp")
	if _, no := Check(r); no == nil {
		t.Fatal("let through")
	}
}

// The filter allows exactly what the agent can ask for: a protocol.RunContainerInput has no field
// for anything refused above (a compile-time reminder to update both together).
var _ = protocol.RunContainerInput{}
