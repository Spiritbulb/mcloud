// Package docker talks to the Docker Engine API over the local unix socket. Engine error messages
// can contain paths, so they are never forwarded: each status gets our own wording.
package docker

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/api"
	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/protocol"
)

const (
	preferredAPI   = "1.41"
	defaultMinAPI  = "1.24"
	managedLabel   = "mcloud.managed"
	appLabel       = "mcloud.app"
	defaultTimeout = 15 * time.Second
	pullTimeout    = 170 * time.Second
	actionTimeout  = 60 * time.Second
	listWorkers    = 8
)

func unavailable() *api.HTTPError {
	return &api.HTTPError{Status: 503, Code: "docker_unavailable", Message: "Docker is not running on this server."}
}

func unsupported() *api.HTTPError {
	return &api.HTTPError{Status: 503, Code: "docker_unavailable", Message: "The version of Docker on this server isn't supported by the panel."}
}

func failure(status int) *api.HTTPError {
	switch status {
	case 404:
		return api.NotFound("That container was not found.")
	case 409:
		return api.Conflict("That name is already in use, or the container is in a state that does not allow this.")
	case 403:
		// The Docker filter in front of the socket refused the call (docs/server-agent.md).
		return &api.HTTPError{Status: 502, Code: "internal", Message: "This server's Docker filter refused that request."}
	}
	return &api.HTTPError{Status: 502, Code: "internal", Message: "Docker could not complete that request."}
}

var apiRE = regexp.MustCompile(`^(\d+)\.(\d+)$`)

func parseAPI(v string) (int, int, bool) {
	m := apiRE.FindStringSubmatch(strings.TrimSpace(v))
	if m == nil {
		return 0, 0, false
	}
	a, _ := strconv.Atoi(m[1])
	b, _ := strconv.Atoi(m[2])
	return a, b, true
}

func compareAPI(a, b string) int {
	a1, a2, _ := parseAPI(a)
	b1, b2, _ := parseAPI(b)
	if a1 != b1 {
		return a1 - b1
	}
	return a2 - b2
}

// NegotiateAPIVersion picks our preferred 1.41, raised to the Engine's minimum and capped at its
// maximum. ok is false when no version satisfies both ends.
func NegotiateAPIVersion(apiVersion, minAPIVersion string) (string, bool) {
	min := defaultMinAPI
	if _, _, ok := parseAPI(minAPIVersion); ok {
		min = strings.TrimSpace(minAPIVersion)
	}
	chosen := preferredAPI
	if compareAPI(min, chosen) > 0 {
		chosen = min
	}
	if _, _, ok := parseAPI(apiVersion); ok && compareAPI(chosen, apiVersion) > 0 {
		chosen = strings.TrimSpace(apiVersion)
	}
	if compareAPI(chosen, min) < 0 {
		return "", false
	}
	return chosen, true
}

type Summary struct {
	ID     string   `json:"Id"`
	Names  []string `json:"Names"`
	Image  string   `json:"Image"`
	State  string   `json:"State"`
	Status string   `json:"Status"`
	Ports  []struct {
		IP          string `json:"IP"`
		PrivatePort int    `json:"PrivatePort"`
		PublicPort  int    `json:"PublicPort"`
		Type        string `json:"Type"`
	} `json:"Ports"`
	Labels map[string]string `json:"Labels"`
}

type usage struct {
	CPUPercent  float64
	MemoryBytes int64
}

var states = map[string]bool{"running": true, "restarting": true, "paused": true, "created": true, "exited": true}

func toContainer(s Summary, u *usage, restarts int) protocol.Container {
	seen := map[string]bool{}
	ports := []protocol.Port{}
	for _, p := range s.Ports {
		if p.PublicPort == 0 {
			continue
		}
		proto := "tcp"
		if p.Type == "udp" {
			proto = "udp"
		}
		key := fmt.Sprintf("%d/%d/%s", p.PublicPort, p.PrivatePort, proto)
		if seen[key] {
			continue
		}
		seen[key] = true
		ports = append(ports, protocol.Port{Host: p.PublicPort, Container: p.PrivatePort, Protocol: proto})
	}
	id := s.ID
	if len(id) > 12 {
		id = id[:12]
	}
	name := s.ID
	if len(s.Names) > 0 {
		name = s.Names[0]
	}
	state := s.State
	if !states[state] {
		state = "exited"
	}
	c := protocol.Container{
		ID: id, Name: strings.TrimPrefix(name, "/"), Image: s.Image, State: state, Status: s.Status,
		Ports: ports, RestartCount: restarts, App: s.Labels[appLabel], Labels: s.Labels,
	}
	if u != nil {
		c.CPUPercent, c.MemoryBytes = u.CPUPercent, u.MemoryBytes
	}
	return c
}

type hostConfig struct {
	PortBindings  map[string][]map[string]string `json:"PortBindings"`
	RestartPolicy map[string]string              `json:"RestartPolicy"`
}

// createRequest has no field for privileged mode, host networking, mounts or capabilities, on purpose.
type createRequest struct {
	Image        string              `json:"Image"`
	Env          []string            `json:"Env"`
	Labels       map[string]string   `json:"Labels"`
	ExposedPorts map[string]struct{} `json:"ExposedPorts"`
	HostConfig   hostConfig          `json:"HostConfig"`
}

func createBody(in protocol.RunContainerInput) createRequest {
	exposed := map[string]struct{}{}
	bindings := map[string][]map[string]string{}
	for _, p := range in.Ports {
		key := fmt.Sprintf("%d/tcp", p.Container)
		exposed[key] = struct{}{}
		bindings[key] = append(bindings[key], map[string]string{"HostPort": strconv.Itoa(p.Host)})
	}
	keys := make([]string, 0, len(in.Env))
	for k := range in.Env {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	env := make([]string, 0, len(keys))
	for _, k := range keys {
		env = append(env, k+"="+in.Env[k])
	}
	return createRequest{
		Image: in.Image, Env: env, Labels: map[string]string{managedLabel: "1"}, ExposedPorts: exposed,
		HostConfig: hostConfig{PortBindings: bindings, RestartPolicy: map[string]string{"Name": "unless-stopped"}},
	}
}

func splitLines(text string) []string {
	lines := strings.Split(text, "\n")
	if len(lines) > 0 && lines[len(lines)-1] == "" {
		lines = lines[:len(lines)-1]
	}
	for i, l := range lines {
		lines[i] = strings.TrimSuffix(l, "\r")
	}
	return lines
}

// DemuxLogs splits Docker's 8-byte-header frames (stdout/stderr) into lines; a TTY container sends
// plain text.
func DemuxLogs(buf []byte) []string {
	if len(buf) == 0 {
		return []string{}
	}
	framed := len(buf) >= 8 && buf[0] <= 2 && buf[1] == 0 && buf[2] == 0 && buf[3] == 0
	if !framed {
		return splitLines(string(buf))
	}
	lines := []string{}
	for off := 0; off+8 <= len(buf); {
		size := int(uint32(buf[off+4])<<24 | uint32(buf[off+5])<<16 | uint32(buf[off+6])<<8 | uint32(buf[off+7]))
		end := min(off+8+size, len(buf))
		lines = append(lines, splitLines(string(buf[off+8:end]))...)
		off = end
	}
	return lines
}

// ParseImageRef splits "reg.io:5000/org/app:1.2@sha256:..." into the repository and the tag (or
// digest) the Engine expects.
func ParseImageRef(ref string) (repo, tag string) {
	rest, digest, hasDigest := strings.Cut(ref, "@")
	colon := strings.LastIndex(rest, ":")
	repo, tag = rest, "latest"
	if colon > strings.LastIndex(rest, "/") {
		repo, tag = rest[:colon], rest[colon+1:]
	}
	if hasDigest {
		tag = digest
	}
	return repo, tag
}

type statsBody struct {
	CPU struct {
		Usage struct {
			Total uint64 `json:"total_usage"`
		} `json:"cpu_usage"`
		System uint64 `json:"system_cpu_usage"`
		Online int    `json:"online_cpus"`
	} `json:"cpu_stats"`
	PreCPU struct {
		Usage struct {
			Total uint64 `json:"total_usage"`
		} `json:"cpu_usage"`
		System uint64 `json:"system_cpu_usage"`
	} `json:"precpu_stats"`
	Memory struct {
		Usage uint64            `json:"usage"`
		Stats map[string]uint64 `json:"stats"`
	} `json:"memory_stats"`
}

func (s statsBody) usage() usage {
	var u usage
	hasPrevious := s.PreCPU.System > 0 && s.PreCPU.Usage.Total > 0
	cpuDelta := float64(s.CPU.Usage.Total) - float64(s.PreCPU.Usage.Total)
	sysDelta := float64(s.CPU.System) - float64(s.PreCPU.System)
	cpus := s.CPU.Online
	if cpus == 0 {
		cpus = 1
	}
	if hasPrevious && cpuDelta > 0 && sysDelta > 0 {
		u.CPUPercent = math.Round(cpuDelta/sysDelta*float64(cpus)*1000) / 10
	}
	cache, ok := s.Memory.Stats["inactive_file"]
	if !ok {
		cache = s.Memory.Stats["total_inactive_file"]
	}
	if s.Memory.Usage > cache {
		u.MemoryBytes = int64(s.Memory.Usage - cache)
	}
	return u
}

type reply struct {
	status int
	body   []byte
}

// socketError means the socket is missing, refused, reset or timed out.
type socketError struct{ err error }

func (e socketError) Error() string { return "docker socket: " + e.err.Error() }

type Client struct {
	socket string
	http   *http.Client
	now    func() time.Time

	mu     sync.Mutex
	prefix string // the negotiated "/v1.xx", cleared after a socket error

	smu     sync.Mutex
	samples map[string]cpuSample // last CPU reading per running container id, for the fast list
}

func New(socket string) *Client {
	tr := &http.Transport{
		DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
			var d net.Dialer
			return d.DialContext(ctx, "unix", socket)
		},
		MaxIdleConns: 4,
	}
	return &Client{socket: socket, http: &http.Client{Transport: tr}, now: time.Now, samples: map[string]cpuSample{}}
}

func (c *Client) request(ctx context.Context, method, path string, body any, timeout time.Duration) (reply, error) {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	var rd io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rd = bytes.NewReader(b)
	}
	req, err := http.NewRequestWithContext(ctx, method, "http://docker"+path, rd)
	if err != nil {
		return reply{}, err
	}
	if body != nil {
		req.Header.Set("content-type", "application/json")
	}
	res, err := c.http.Do(req)
	if err != nil {
		return reply{}, socketError{err}
	}
	defer res.Body.Close()
	b, err := io.ReadAll(res.Body)
	if err != nil {
		return reply{}, socketError{err}
	}
	return reply{res.StatusCode, b}, nil
}

type versionInfo struct {
	Version       string `json:"Version"`
	APIVersion    string `json:"ApiVersion"`
	MinAPIVersion string `json:"MinAPIVersion"`
}

func (c *Client) readVersion(ctx context.Context, timeout time.Duration) (int, *versionInfo, error) {
	r, err := c.request(ctx, "GET", "/version", nil, timeout)
	if err != nil {
		return 0, nil, err
	}
	if r.status != 200 {
		return r.status, nil, nil
	}
	var v versionInfo
	if json.Unmarshal(r.body, &v) != nil {
		return 200, nil, nil
	}
	return 200, &v, nil
}

func (c *Client) remember(v *versionInfo) string {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.prefix = ""
	if v != nil {
		if chosen, ok := NegotiateAPIVersion(v.APIVersion, v.MinAPIVersion); ok {
			c.prefix = "/v" + chosen
		}
	}
	return c.prefix
}

func (c *Client) forget() {
	c.mu.Lock()
	c.prefix = ""
	c.mu.Unlock()
}

func (c *Client) apiPrefix(ctx context.Context) (string, error) {
	c.mu.Lock()
	p := c.prefix
	c.mu.Unlock()
	if p != "" {
		return p, nil
	}
	status, v, err := c.readVersion(ctx, defaultTimeout)
	if err != nil {
		return "", err
	}
	if status != 200 {
		return "", unavailable()
	}
	if p = c.remember(v); p == "" {
		return "", unsupported()
	}
	return p, nil
}

var tooOldRE = regexp.MustCompile(`(?i)client version .* is too (old|new)`)

func (c *Client) call(ctx context.Context, method, path string, body any, timeout time.Duration) (reply, error) {
	r, err := func() (reply, error) {
		prefix, err := c.apiPrefix(ctx)
		if err != nil {
			return reply{}, err
		}
		return c.request(ctx, method, prefix+path, body, timeout)
	}()
	var se socketError
	if errors.As(err, &se) {
		c.forget()
		return reply{}, unavailable()
	}
	if err != nil {
		return reply{}, err
	}
	// The Engine refused the negotiated version anyway (it changed under us): start over next time.
	if r.status == 400 && tooOldRE.Match(r.body) {
		c.forget()
		return reply{}, unsupported()
	}
	return r, nil
}

func (c *Client) Version(ctx context.Context) (*api.DockerVersion, error) {
	if _, err := os.Stat(c.socket); err != nil {
		return nil, nil
	}
	status, v, err := c.readVersion(ctx, 3*time.Second)
	if err != nil || status != 200 {
		c.forget()
		return &api.DockerVersion{Running: false}, nil
	}
	c.remember(v)
	out := &api.DockerVersion{Running: true}
	if v != nil {
		out.Version = v.Version
	}
	return out, nil
}

func (c *Client) List(ctx context.Context) ([]protocol.Container, error) {
	r, err := c.call(ctx, "GET", "/containers/json?all=1", nil, defaultTimeout)
	if err != nil {
		return nil, err
	}
	if r.status != 200 {
		return nil, failure(r.status)
	}
	var summaries []Summary
	if json.Unmarshal(r.body, &summaries) != nil {
		return nil, failure(500)
	}
	out := make([]protocol.Container, len(summaries))
	sem := make(chan struct{}, listWorkers)
	var wg sync.WaitGroup
	running := map[string]bool{}
	for i, s := range summaries {
		if s.State == "running" {
			running[s.ID] = true
		}
		wg.Add(1)
		go func() {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			out[i] = toContainer(s, c.usageOf(ctx, s), c.restartsOf(ctx, s.ID))
		}()
	}
	wg.Wait()
	c.forgetSamplesExcept(running)
	return out, nil
}

// cpuSample is the last raw CPU reading taken of a container, so the next list can work out the
// percentage from the time in between instead of waiting for Docker to take a second sample.
type cpuSample struct {
	total, system uint64
	online        int
	percent       float64
	at            time.Time
}

// samplesMinGap: two readings closer than this are too noisy to divide, so the earlier percentage
// stands and the earlier reading is kept, giving the next list a longer window.
const samplesMinGap = 2 * time.Second

func (c *Client) sample(id string) (cpuSample, bool) {
	c.smu.Lock()
	defer c.smu.Unlock()
	s, ok := c.samples[id]
	return s, ok
}

func (c *Client) keepSample(id string, s cpuSample) {
	c.smu.Lock()
	c.samples[id] = s
	c.smu.Unlock()
}

// forgetSamplesExcept drops readings of containers that are gone or no longer running.
func (c *Client) forgetSamplesExcept(running map[string]bool) {
	c.smu.Lock()
	defer c.smu.Unlock()
	for id := range c.samples {
		if !running[id] {
			delete(c.samples, id)
		}
	}
}

// usageOf reads a running container's CPU and memory. The first time it sees a container it asks
// for stats with stream=false (not one-shot), so the Engine includes a previous CPU sample and the
// percentage is real; that takes the Engine a second or two. After that it asks for one-shot stats,
// which answer at once, and works out CPU from the reading it kept last time. A container that
// restarted starts its counters again, so its CPU shows 0 until the next list. Failures leave it empty.
func (c *Client) usageOf(ctx context.Context, s Summary) *usage {
	if s.State != "running" {
		return nil
	}
	prev, seen := c.sample(s.ID)
	path := "/containers/" + url.PathEscape(s.ID) + "/stats?stream=false"
	if seen {
		path += "&one-shot=true"
	}
	r, err := c.call(ctx, "GET", path, nil, defaultTimeout)
	if err != nil || r.status != 200 {
		return nil
	}
	var st statsBody
	if json.Unmarshal(r.body, &st) != nil {
		return nil
	}
	u := st.usage()
	now := c.now()
	cur := cpuSample{total: st.CPU.Usage.Total, system: st.CPU.System, online: st.CPU.Online, at: now}
	hasPrevious := st.PreCPU.System > 0 && st.PreCPU.Usage.Total > 0
	switch {
	case !seen || hasPrevious:
		// A full sample (an Engine older than API 1.41 ignores one-shot and sends one too).
		cur.percent = u.CPUPercent
	case cur.system <= prev.system || cur.total < prev.total:
		// Counters went back: the container restarted since the last reading.
		cur.percent = 0
	case now.Sub(prev.at) < samplesMinGap:
		u.CPUPercent = prev.percent
		return &u
	default:
		cur.percent = cpuPercentBetween(prev, cur)
	}
	u.CPUPercent = cur.percent
	c.keepSample(s.ID, cur)
	return &u
}

// cpuPercentBetween is Docker's own formula, over the time between two readings.
func cpuPercentBetween(prev, cur cpuSample) float64 {
	cpuDelta := float64(cur.total) - float64(prev.total)
	sysDelta := float64(cur.system) - float64(prev.system)
	cpus := cur.online
	if cpus == 0 {
		cpus = 1
	}
	if cpuDelta <= 0 || sysDelta <= 0 {
		return 0
	}
	return math.Round(cpuDelta/sysDelta*float64(cpus)*1000) / 10
}

func (c *Client) restartsOf(ctx context.Context, id string) int {
	r, err := c.call(ctx, "GET", "/containers/"+url.PathEscape(id)+"/json", nil, defaultTimeout)
	if err != nil || r.status != 200 {
		return 0
	}
	var v struct {
		RestartCount int `json:"RestartCount"`
	}
	json.Unmarshal(r.body, &v)
	return v.RestartCount
}

func (c *Client) pull(ctx context.Context, image string) error {
	repo, tag := ParseImageRef(image)
	q := url.Values{"fromImage": {repo}, "tag": {tag}}
	r, err := c.call(ctx, "POST", "/images/create?"+q.Encode(), nil, pullTimeout)
	failed := &api.HTTPError{Status: 502, Code: "internal", Message: "Couldn't download that image."}
	if err != nil {
		return err
	}
	if r.status != 200 {
		return failed
	}
	sc := bufio.NewScanner(bytes.NewReader(r.body))
	sc.Buffer(make([]byte, 64*1024), 4*1024*1024)
	for sc.Scan() {
		var msg struct {
			Error       any `json:"error"`
			ErrorDetail any `json:"errorDetail"`
		}
		if json.Unmarshal(sc.Bytes(), &msg) == nil && (msg.Error != nil || msg.ErrorDetail != nil) {
			return failed
		}
	}
	return nil
}

var portTakenRE = regexp.MustCompile(`(?i)port is already allocated|address already in use`)

func (c *Client) summaryByID(ctx context.Context, id string) (Summary, error) {
	f, _ := json.Marshal(map[string][]string{"id": {id}})
	r, err := c.call(ctx, "GET", "/containers/json?all=1&filters="+url.QueryEscape(string(f)), nil, defaultTimeout)
	if err != nil {
		return Summary{}, err
	}
	if r.status != 200 {
		return Summary{}, failure(r.status)
	}
	var list []Summary
	if json.Unmarshal(r.body, &list) != nil || len(list) == 0 {
		return Summary{}, failure(404)
	}
	return list[0], nil
}

func (c *Client) Run(ctx context.Context, in protocol.RunContainerInput) (protocol.Container, error) {
	if in.Name == "" {
		return protocol.Container{}, api.Invalid("A container name is required.")
	}
	if err := c.pull(ctx, in.Image); err != nil {
		return protocol.Container{}, err
	}
	created, err := c.call(ctx, "POST", "/containers/create?name="+url.QueryEscape(in.Name), createBody(in), defaultTimeout)
	if err != nil {
		return protocol.Container{}, err
	}
	if created.status != 201 {
		return protocol.Container{}, failure(created.status)
	}
	var id struct {
		ID string `json:"Id"`
	}
	if json.Unmarshal(created.body, &id) != nil || id.ID == "" {
		return protocol.Container{}, failure(500)
	}
	started, err := c.call(ctx, "POST", "/containers/"+url.PathEscape(id.ID)+"/start", nil, defaultTimeout)
	if err != nil {
		return protocol.Container{}, err
	}
	if started.status != 204 && started.status != 304 {
		c.call(ctx, "DELETE", "/containers/"+url.PathEscape(id.ID)+"?force=true", nil, defaultTimeout)
		if portTakenRE.Match(started.body) {
			return protocol.Container{}, api.Conflict("One of the ports is already in use on this server.")
		}
		return protocol.Container{}, failure(started.status)
	}
	s, err := c.summaryByID(ctx, id.ID)
	if err != nil {
		return protocol.Container{}, err
	}
	return toContainer(s, nil, 0), nil
}

func (c *Client) Inspect(ctx context.Context, ref string) (api.ContainerInfo, error) {
	r, err := c.call(ctx, "GET", "/containers/"+url.PathEscape(ref)+"/json", nil, defaultTimeout)
	if err != nil {
		return api.ContainerInfo{}, err
	}
	if r.status != 200 {
		return api.ContainerInfo{}, failure(r.status)
	}
	var v struct {
		ID     string `json:"Id"`
		Name   string `json:"Name"`
		Config struct {
			Labels map[string]string `json:"Labels"`
		} `json:"Config"`
	}
	if json.Unmarshal(r.body, &v) != nil || v.ID == "" {
		return api.ContainerInfo{}, failure(500)
	}
	return api.ContainerInfo{ID: v.ID, Name: strings.TrimPrefix(v.Name, "/"), Labels: v.Config.Labels}, nil
}

func (c *Client) Action(ctx context.Context, name, action string) error {
	r, err := c.call(ctx, "POST", "/containers/"+url.PathEscape(name)+"/"+action, nil, actionTimeout)
	if err != nil {
		return err
	}
	if r.status != 204 && r.status != 304 {
		return failure(r.status)
	}
	return nil
}

func (c *Client) Remove(ctx context.Context, name string) error {
	r, err := c.call(ctx, "DELETE", "/containers/"+url.PathEscape(name)+"?force=true", nil, actionTimeout)
	if err != nil {
		return err
	}
	if r.status != 204 {
		return failure(r.status)
	}
	return nil
}

func (c *Client) Logs(ctx context.Context, name string, tail int) ([]string, error) {
	r, err := c.call(ctx, "GET", fmt.Sprintf("/containers/%s/logs?stdout=1&stderr=1&tail=%d", url.PathEscape(name), tail), nil, defaultTimeout)
	if err != nil {
		return nil, err
	}
	if r.status != 200 {
		return nil, failure(r.status)
	}
	return DemuxLogs(r.body), nil
}

var _ api.DockerClient = (*Client)(nil)
