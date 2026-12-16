// Package dockerproxy is the filter in front of the Docker socket (docs/server-agent.md, "Running
// without root"). Anyone who can talk to the Docker socket can become root, so the agent never gets
// the socket itself: it talks to this filter, which runs as root, lets through only the calls the
// agent makes, and refuses any container that would reach the host (privileged mode, host
// networking or namespaces, host path mounts, devices, extra capabilities). The rules hold however
// the request is built, so a bug in the agent cannot get root through Docker.
//
// A container create body is never forwarded as sent. Docker decodes JSON keys case-insensitively and
// with Unicode folding ("Bindſ" fills Binds), so the filter reads the body with exact key names,
// refuses any key it does not know unless the value is empty, and forwards a body it wrote itself
// from the known keys alone.
package dockerproxy

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"path"
	"regexp"
	"strconv"
	"strings"
)

// MaxBodyBytes caps a container create body; the agent's are a few hundred bytes.
const MaxBodyBytes = 1 << 20

// minAPI is the oldest Engine API version let through. Older versions accepted host settings in
// places this filter does not read (such as the body of a start).
const minAPIMajor, minAPIMinor = 1, 24

// Refusal is why a request was not forwarded. Its text names the rule, never the request body.
type Refusal struct {
	Status int
	Reason string
}

func (r *Refusal) Error() string { return r.Reason }

func refuse(format string, a ...any) *Refusal {
	return &Refusal{Status: http.StatusForbidden, Reason: fmt.Sprintf(format, a...)}
}

// Checked is what the filter forwards: a clean path and query, and the body to send (nil for none).
type Checked struct {
	Method string
	Path   string
	Query  string
	Body   []byte
}

var (
	versionRE = regexp.MustCompile(`^/v(\d+)\.(\d+)(/.*)$`)
	// Container ids and names as Docker allows them: a letter or digit, then letters, digits, _ . -
	ref = `[A-Za-z0-9][A-Za-z0-9_.-]{0,254}`
)

type route struct {
	method string
	re     *regexp.Regexp
	query  map[string]bool // allowed query parameters
	body   func([]byte) ([]byte, *Refusal)
	check  func(url.Values) *Refusal
}

func params(names ...string) map[string]bool {
	m := map[string]bool{}
	for _, n := range names {
		m[n] = true
	}
	return m
}

// routes is every call the agent makes (internal/docker/client.go). Anything else is refused.
var routes = []route{
	{method: "GET", re: regexp.MustCompile(`^/_ping$`)},
	{method: "HEAD", re: regexp.MustCompile(`^/_ping$`)},
	{method: "GET", re: regexp.MustCompile(`^/version$`)},
	{method: "GET", re: regexp.MustCompile(`^/containers/json$`), query: params("all", "filters", "limit", "size")},
	{method: "GET", re: regexp.MustCompile(`^/containers/` + ref + `/json$`), query: params("size")},
	{method: "GET", re: regexp.MustCompile(`^/containers/` + ref + `/stats$`), query: params("stream", "one-shot")},
	{method: "GET", re: regexp.MustCompile(`^/containers/` + ref + `/logs$`), query: params("stdout", "stderr", "tail", "timestamps", "since", "until")},
	{method: "POST", re: regexp.MustCompile(`^/containers/` + ref + `/start$`)},
	{method: "POST", re: regexp.MustCompile(`^/containers/` + ref + `/(stop|restart)$`), query: params("t", "signal")},
	{method: "DELETE", re: regexp.MustCompile(`^/containers/` + ref + `$`), query: params("force", "v")},
	{method: "POST", re: regexp.MustCompile(`^/containers/create$`), query: params("name", "platform"), body: checkCreate},
	{method: "POST", re: regexp.MustCompile(`^/images/create$`), query: params("fromImage", "tag", "platform"), check: func(q url.Values) *Refusal {
		if q.Get("fromImage") == "" {
			return refuse("an image can only be pulled from a registry")
		}
		return nil
	}},
}

// Check decides whether a request may go to Docker, and returns what to forward.
func Check(r *http.Request) (*Checked, *Refusal) {
	if r.Header.Get("Upgrade") != "" || strings.Contains(strings.ToLower(r.Header.Get("Connection")), "upgrade") {
		return nil, refuse("connection upgrades (attach, exec) are not allowed")
	}
	p := r.URL.Path
	if r.URL.RawPath != "" || p == "" || path.Clean(p) != p {
		return nil, refuse("the path must be plain")
	}
	prefix := ""
	if m := versionRE.FindStringSubmatch(p); m != nil {
		major, _ := strconv.Atoi(m[1])
		minor, _ := strconv.Atoi(m[2])
		if major < minAPIMajor || (major == minAPIMajor && minor < minAPIMinor) {
			return nil, refuse("Docker API versions before %d.%d are not allowed", minAPIMajor, minAPIMinor)
		}
		prefix, p = fmt.Sprintf("/v%d.%d", major, minor), m[3]
	}
	var rt *route
	for i := range routes {
		if routes[i].method == r.Method && routes[i].re.MatchString(p) {
			rt = &routes[i]
			break
		}
	}
	if rt == nil {
		return nil, refuse("%s %s is not a call the panel agent makes", r.Method, p)
	}
	q, err := url.ParseQuery(r.URL.RawQuery)
	if err != nil {
		return nil, refuse("the query must be plain")
	}
	for k := range q {
		if !rt.query[k] {
			return nil, refuse("the query parameter %q is not allowed here", k)
		}
	}
	if rt.check != nil {
		if no := rt.check(q); no != nil {
			return nil, no
		}
	}
	var raw []byte
	if r.Body != nil {
		raw, err = io.ReadAll(io.LimitReader(r.Body, MaxBodyBytes+1))
		if err != nil {
			return nil, &Refusal{Status: http.StatusBadRequest, Reason: "the request body could not be read"}
		}
		if len(raw) > MaxBodyBytes {
			return nil, &Refusal{Status: http.StatusRequestEntityTooLarge, Reason: "the request body is too large"}
		}
	}
	out := &Checked{Method: r.Method, Path: prefix + p, Query: q.Encode()}
	if rt.body == nil {
		if len(bytes.TrimSpace(raw)) > 0 {
			return nil, refuse("%s %s takes no body", r.Method, p)
		}
		return out, nil
	}
	body, no := rt.body(raw)
	if no != nil {
		return nil, no
	}
	out.Body = body
	return out, nil
}

// Keys of a container create body (Docker's container.Config) that are let through as they are.
// They describe the container itself and cannot reach the host.
var configKeys = params("Hostname", "Domainname", "User", "AttachStdin", "AttachStdout", "AttachStderr",
	"ExposedPorts", "Tty", "OpenStdin", "StdinOnce", "Env", "Cmd", "Healthcheck", "ArgsEscaped", "Image",
	"Volumes", "WorkingDir", "Entrypoint", "NetworkDisabled", "MacAddress", "OnBuild", "Labels",
	"StopSignal", "StopTimeout", "Shell")

// Keys of HostConfig that are let through. Everything that reaches the host (Privileged, Binds,
// Mounts, VolumesFrom, Devices, CapAdd, SecurityOpt, PidMode, IpcMode, UTSMode, UsernsMode,
// CgroupnsMode, CgroupParent, Runtime, Sysctls and the rest) is not here, so it must be empty.
var hostConfigKeys = params("PortBindings", "RestartPolicy", "PublishAllPorts", "AutoRemove", "Init",
	"Memory", "MemoryReservation", "MemorySwap", "NanoCpus", "CpuShares", "PidsLimit", "CapDrop",
	"ReadonlyRootfs", "NetworkMode")

// Network modes allowed: Docker's default bridge. "host" and "container:<id>" share a namespace.
var networkModes = params("", "default", "bridge")

func checkCreate(raw []byte) ([]byte, *Refusal) {
	var top map[string]json.RawMessage
	if err := decode(raw, &top); err != nil || top == nil {
		return nil, &Refusal{Status: http.StatusBadRequest, Reason: "the container create body must be a JSON object"}
	}
	out := map[string]json.RawMessage{}
	for k, v := range top {
		switch {
		case configKeys[k]:
			out[k] = v
		case k == "HostConfig":
			hc, no := checkHostConfig(v)
			if no != nil {
				return nil, no
			}
			if hc != nil {
				out[k] = hc
			}
		case !isEmpty(v):
			// Includes NetworkingConfig (it can join the host network by name or id) and the old
			// top-level host settings Docker still reads when HostConfig is missing.
			return nil, refuse("the container setting %q is not allowed", k)
		}
	}
	b, err := json.Marshal(out)
	if err != nil {
		return nil, &Refusal{Status: http.StatusBadRequest, Reason: "the container create body could not be read"}
	}
	return b, nil
}

func checkHostConfig(raw json.RawMessage) (json.RawMessage, *Refusal) {
	if isEmpty(raw) {
		return nil, nil
	}
	var hc map[string]json.RawMessage
	if err := decode(raw, &hc); err != nil || hc == nil {
		return nil, &Refusal{Status: http.StatusBadRequest, Reason: "HostConfig must be a JSON object"}
	}
	out := map[string]json.RawMessage{}
	for k, v := range hc {
		switch {
		case k == "NetworkMode":
			var mode string
			if err := json.Unmarshal(v, &mode); err != nil && !isEmpty(v) {
				return nil, refuse("HostConfig.NetworkMode must be a string")
			}
			if !networkModes[mode] {
				return nil, refuse("the network mode %q is not allowed; containers use Docker's bridge network", mode)
			}
			out[k] = v
		case hostConfigKeys[k]:
			out[k] = v
		case !isEmpty(v):
			return nil, refuse("the host setting %q is not allowed", k)
		}
	}
	b, err := json.Marshal(out)
	if err != nil {
		return nil, &Refusal{Status: http.StatusBadRequest, Reason: "HostConfig could not be read"}
	}
	return b, nil
}

// decode reads exactly one JSON value.
func decode(raw []byte, v any) error {
	d := json.NewDecoder(bytes.NewReader(raw))
	d.UseNumber()
	if err := d.Decode(v); err != nil {
		return err
	}
	if _, err := d.Token(); err != io.EOF {
		return fmt.Errorf("trailing data")
	}
	return nil
}

// isEmpty reports whether a JSON value carries nothing: null, false, 0, "", {}, or an array of such
// values. Docker clients send many settings with empty values, and those change nothing. An object
// with any key is never empty, because in some settings the keys are the data (NetworkingConfig's
// EndpointsConfig is keyed by network name).
func isEmpty(raw json.RawMessage) bool {
	var v any
	if decode(raw, &v) != nil {
		return false
	}
	return emptyValue(v)
}

func emptyValue(v any) bool {
	switch x := v.(type) {
	case nil:
		return true
	case bool:
		return !x
	case string:
		return x == ""
	case json.Number:
		f, err := x.Float64()
		return err == nil && f == 0
	case []any:
		for _, e := range x {
			if !emptyValue(e) {
				return false
			}
		}
		return true
	case map[string]any:
		return len(x) == 0
	}
	return false
}
