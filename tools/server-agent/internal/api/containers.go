package api

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/url"
	"regexp"
	"strconv"
	"strings"

	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/protocol"
)

var (
	containerPathRE = regexp.MustCompile(`^/v1/containers/([^/]+)(?:/(start|stop|restart|logs))?$`)
	slugBadRE       = regexp.MustCompile(`[^a-z0-9_.-]`)
	slugLeadRE      = regexp.MustCompile(`^[^a-z0-9]+`)
	tailRE          = regexp.MustCompile(`^\d+$`)
)

// slugFromImage turns "ghcr.io/org/app:1" into "app"; the result always passes ValidateContainerName.
func slugFromImage(image string) string {
	noDigest, _, _ := strings.Cut(image, "@")
	last := noDigest[strings.LastIndex(noDigest, "/")+1:]
	noTag, _, _ := strings.Cut(last, ":")
	slug := slugLeadRE.ReplaceAllString(slugBadRE.ReplaceAllString(strings.ToLower(noTag), "-"), "")
	if len(slug) > 63 {
		slug = slug[:63]
	}
	if slug == "" {
		return "app"
	}
	return slug
}

func wholeNumber(raw json.RawMessage) (int, bool) {
	var f float64
	if err := json.Unmarshal(raw, &f); err != nil {
		return 0, false
	}
	if f != math.Trunc(f) || math.Abs(f) > 1e9 {
		return 0, false // a fraction or a huge number: not a usable port
	}
	return int(f), true
}

func parseRunBody(raw []byte) (protocol.RunContainerInput, error) {
	var in protocol.RunContainerInput
	var d map[string]json.RawMessage
	if err := json.Unmarshal(raw, &d); err != nil {
		var anything any
		if json.Unmarshal(raw, &anything) == nil {
			return in, Invalid("The request must be a JSON object.")
		}
		return in, Invalid("The request was not valid JSON.")
	}
	if d == nil {
		return in, Invalid("The request must be a JSON object.")
	}
	if json.Unmarshal(d["image"], &in.Image) != nil || d["image"] == nil {
		return in, Invalid("Enter an image name, such as nginx:alpine.")
	}
	if n, ok := d["name"]; ok && json.Unmarshal(n, &in.Name) != nil {
		return in, Invalid("The container name must be text.")
	}
	in.Ports = []protocol.PortMapping{}
	if p, ok := d["ports"]; ok && string(p) != "null" {
		var ports []map[string]json.RawMessage
		if json.Unmarshal(p, &ports) != nil {
			return in, Invalid("Ports must be a list.")
		}
		for _, port := range ports {
			host, okH := wholeNumber(port["host"])
			cont, okC := wholeNumber(port["container"])
			if port == nil || port["host"] == nil || port["container"] == nil || !isJSONNumber(port["host"]) || !isJSONNumber(port["container"]) {
				return in, Invalid("Each port needs a host and a container number.")
			}
			if !okH || !okC {
				return in, Invalid("Ports are numbers from 1 to 65535.")
			}
			in.Ports = append(in.Ports, protocol.PortMapping{Host: host, Container: cont})
		}
	}
	in.Env = map[string]string{}
	if e, ok := d["env"]; ok && string(e) != "null" {
		var env map[string]json.RawMessage
		if json.Unmarshal(e, &env) != nil || env == nil {
			return in, Invalid("Environment variables must be an object.")
		}
		if len(env) > 100 {
			return in, Invalid("Set at most 100 environment variables.")
		}
		for k, v := range env {
			if !protocol.ValidEnvName(k) {
				short := []rune(k)
				if len(short) > 40 {
					short = short[:40]
				}
				return in, Invalid(fmt.Sprintf("%q is not a valid environment variable name.", string(short)))
			}
			var s string
			if json.Unmarshal(v, &s) != nil {
				return in, Invalid("Environment variable values must be text.")
			}
			in.Env[k] = s
		}
	}
	in.Image = strings.TrimSpace(in.Image)
	return in, nil
}

func isJSONNumber(raw json.RawMessage) bool {
	var f float64
	return json.Unmarshal(raw, &f) == nil
}

func runContainer(ctx context.Context, docker DockerClient, raw []byte) (*Result, error) {
	in, err := parseRunBody(raw)
	if err != nil {
		return nil, err
	}
	if p := protocol.ValidateRunInput(in); p != "" {
		return nil, Invalid(p)
	}
	if in.Name == "" {
		in.Name = slugFromImage(in.Image)
	}
	if p := protocol.ValidateContainerName(in.Name); p != "" {
		return nil, Invalid(p)
	}
	existing, err := docker.List(ctx)
	if err != nil {
		return nil, err
	}
	for _, c := range existing {
		if c.Name == in.Name {
			return nil, Conflict(fmt.Sprintf("The name %q is already in use.", in.Name))
		}
	}
	for _, p := range in.Ports {
		for _, c := range existing {
			for _, q := range c.Ports {
				if q.Host == p.Host {
					return nil, Conflict(fmt.Sprintf("Port %d is already used by %q.", p.Host, c.Name))
				}
			}
		}
	}
	c, err := docker.Run(ctx, in)
	if err != nil {
		return nil, err
	}
	return &Result{200, map[string]any{"container": c}}, nil
}

func parseTail(q url.Values) (int, error) {
	raw, ok := q["tail"]
	if !ok {
		return 200, nil
	}
	bad := Invalid("tail must be a whole number from 1 to 1000.")
	if !tailRE.MatchString(raw[0]) {
		return 0, bad
	}
	n, err := strconv.Atoi(raw[0])
	if err != nil || n < 1 || n > 1000 {
		return 0, bad
	}
	return n, nil
}

func checkName(encoded string) (string, error) {
	name, err := url.PathUnescape(encoded)
	if err != nil || protocol.ValidateContainerName(name) != "" {
		return "", Invalid("That is not a valid container name.")
	}
	return name, nil
}

const swarmLabel = "com.docker.swarm.service.name"

// isProtected is true for a container Docker Swarm manages (the server's own Dokploy and its
// database) and for any name listed in config.json. The agent decides this at request time from
// Docker's live labels; the platform never does.
func isProtected(c protocol.Container, labels map[string]string, protected []string) bool {
	if _, ok := labels[swarmLabel]; ok {
		return true
	}
	for _, name := range protected {
		if name == c.Name {
			return true
		}
	}
	return false
}

// resolveForChange inspects whatever the caller named (a name, an id or an id prefix, all of which
// Docker accepts), refuses it when protected, and returns the full id to act on, so the check and
// the action cannot resolve to different containers. Any inspect error fails closed.
func resolveForChange(ctx context.Context, docker DockerClient, protected []string, ref string) (string, error) {
	info, err := docker.Inspect(ctx, ref)
	if err != nil {
		return "", err
	}
	if isProtected(protocol.Container{Name: info.Name}, info.Labels, protected) {
		return "", Conflict("This container keeps the server running and can't be changed from the panel.")
	}
	return info.ID, nil
}

// containerRoutes returns (nil, nil) for paths it does not handle.
func containerRoutes(ctx context.Context, docker DockerClient, protected []string, method, path string, q url.Values, body []byte) (*Result, error) {
	if path == "/v1/containers" {
		switch method {
		case "GET":
			list, err := docker.List(ctx)
			if err != nil {
				return nil, err
			}
			list = append([]protocol.Container{}, list...)
			for i := range list {
				list[i].Protected = isProtected(list[i], list[i].Labels, protected)
			}
			return &Result{200, map[string]any{"containers": list}}, nil
		case "POST":
			return runContainer(ctx, docker, body)
		}
		return nil, nil
	}
	m := containerPathRE.FindStringSubmatch(path)
	if m == nil {
		return nil, nil
	}
	name, err := checkName(m[1])
	if err != nil {
		return nil, err
	}
	switch sub := m[2]; {
	case sub == "" && method == "DELETE":
		id, err := resolveForChange(ctx, docker, protected, name)
		if err != nil {
			return nil, err
		}
		if err := docker.Remove(ctx, id); err != nil {
			return nil, err
		}
		return &Result{Status: 204}, nil
	case (sub == "start" || sub == "stop" || sub == "restart") && method == "POST":
		target := name
		if sub != "start" {
			id, err := resolveForChange(ctx, docker, protected, name)
			if err != nil {
				return nil, err
			}
			target = id
		}
		if err := docker.Action(ctx, target, sub); err != nil {
			return nil, err
		}
		return &Result{Status: 204}, nil
	case sub == "logs" && method == "GET":
		tail, err := parseTail(q)
		if err != nil {
			return nil, err
		}
		// A protected container's logs (Dokploy, its database, staging apps) can hold secrets.
		info, err := docker.Inspect(ctx, name)
		if err != nil {
			return nil, err
		}
		if isProtected(protocol.Container{Name: info.Name}, info.Labels, protected) {
			return nil, Conflict("This container keeps the server running, and its logs can hold secrets, so they aren't shown in the panel.")
		}
		lines, err := docker.Logs(ctx, info.ID, tail)
		if err != nil {
			return nil, err
		}
		if lines == nil {
			lines = []string{}
		}
		return &Result{200, map[string]any{"lines": lines}}, nil
	}
	return nil, nil
}
