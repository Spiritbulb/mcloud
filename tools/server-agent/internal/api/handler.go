package api

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"strings"
	"sync/atomic"
	"time"

	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/protocol"
)

const MaxBodyBytes = 1 << 20

// DockerVersion is nil when Docker is not installed.
type DockerVersion struct {
	Running bool
	Version string
}

type DockerClient interface {
	Version(ctx context.Context) (*DockerVersion, error)
	List(ctx context.Context) ([]protocol.Container, error)
	Run(ctx context.Context, in protocol.RunContainerInput) (protocol.Container, error)
	// Inspect resolves a name, id or id prefix to the one container Docker means.
	Inspect(ctx context.Context, ref string) (ContainerInfo, error)
	Action(ctx context.Context, name, action string) error
	Remove(ctx context.Context, name string) error
	Logs(ctx context.Context, name string, tail int) ([]string, error)
}

// ContainerInfo is what the protection check needs: the resolved container's full id, name (no
// leading slash) and Docker labels.
type ContainerInfo struct {
	ID     string
	Name   string
	Labels map[string]string
}

type StatsSource interface {
	Snapshot(ctx context.Context) (protocol.Stats, error)
}

// Deps is everything Dispatch needs. Auth is nil until the agent has enrolled; SetAuth swaps it in
// while the agent is running.
type Deps struct {
	Version   string
	StartedAt time.Time
	Features  []string
	Docker    DockerClient
	Stats     StatsSource
	// Machine reports the host's facts for health. Nil leaves them out.
	Machine func() protocol.Machine
	// Protected is config.json's list of container names the panel may not stop, restart or remove.
	Protected []string
	// Extra handles routes added by later features (update). Nil means none. It returns a nil
	// result when it does not handle the path.
	Extra func(ctx context.Context, method, path string, query url.Values, body []byte) (*Result, error)

	auth atomic.Pointer[Authenticator]
}

func (d *Deps) SetAuth(a *Authenticator) { d.auth.Store(a) }

// Result is a handled route's answer: status 204 sends no body.
type Result struct {
	Status int
	Body   any
}

// Dispatch runs one platform request carried by the relay: the same checks the HTTPS server ran
// (enrolled, headers, 1 MB body cap, signature and nonce), then the route. It always answers; the
// body is empty for 204 (and for a 202 with nothing to say), otherwise JSON. nonce is the request's
// x-mcloud-nonce (the value that is verified), "" when it has none or its header names collide: the
// reply, refusals included, is signed over exactly this value, never one read again from the envelope.
func Dispatch(ctx context.Context, d *Deps, req protocol.RelayRequest) (status int, body []byte, nonce string) {
	defer func() {
		if p := recover(); p != nil {
			log.Printf("agent: panic: %v", p)
			status, body = errorReply(errors.New("panic"))
		}
	}()
	res, err := dispatch(ctx, d, req, &nonce)
	if err != nil {
		status, body = errorReply(err)
		return status, body, nonce
	}
	if res.Status == http.StatusNoContent || res.Status == http.StatusAccepted && res.Body == nil {
		return res.Status, nil, nonce
	}
	status, body = jsonReply(res.Status, res.Body)
	return status, body, nonce
}

// dispatch sets *nonce to the request's nonce once the header names are known not to collide.
func dispatch(ctx context.Context, d *Deps, req protocol.RelayRequest, nonce *string) (*Result, error) {
	// Header names that differ only in case are refused: which value would win depends on map
	// order, so the nonce that was verified could differ from the one the relay meant.
	h := http.Header{}
	for k, v := range req.Headers {
		if _, dup := h[http.CanonicalHeaderKey(k)]; dup {
			return nil, errUnauthorized
		}
		h.Set(k, v)
	}
	*nonce = h.Get("x-mcloud-nonce")
	// Refuse what can be refused from the headers before decoding a byte of the body.
	auth := d.auth.Load()
	if auth == nil || !auth.Precheck(h) {
		return nil, errUnauthorized
	}
	if base64.StdEncoding.DecodedLen(len(req.Body)) > MaxBodyBytes+2 {
		return nil, errTooLarge
	}
	body, err := base64.StdEncoding.DecodeString(req.Body)
	if err != nil {
		return nil, Invalid("The request body could not be read.")
	}
	if len(body) > MaxBodyBytes {
		return nil, errTooLarge
	}
	// The signature covers the path and query exactly as sent.
	if !auth.Verify(req.Method, req.Path, h, body) {
		return nil, errUnauthorized
	}
	return route(ctx, d, req.Method, req.Path, body)
}

func route(ctx context.Context, d *Deps, method, uri string, body []byte) (*Result, error) {
	path, rawQuery, _ := strings.Cut(uri, "?")
	query, err := url.ParseQuery(rawQuery)
	if err != nil {
		return nil, Invalid("The query string is not valid.")
	}
	switch {
	case method == "GET" && path == "/v1/health":
		h, err := health(ctx, d)
		if err != nil {
			return nil, err
		}
		return &Result{200, h}, nil
	case method == "GET" && path == "/v1/stats":
		s, err := d.Stats.Snapshot(ctx)
		if err != nil {
			return nil, err
		}
		return &Result{200, s}, nil
	case method == "GET" && path == "/v1/apps":
		return &Result{200, map[string]any{"apps": []any{}}}, nil
	}
	if res, err := containerRoutes(ctx, d.Docker, d.Protected, method, path, query, body); res != nil || err != nil {
		return res, err
	}
	if d.Extra != nil {
		if res, err := d.Extra(ctx, method, path, query, body); res != nil || err != nil {
			return res, err
		}
	}
	return nil, NotFound("Not found.")
}

func health(ctx context.Context, d *Deps) (protocol.Health, error) {
	v, err := d.Docker.Version(ctx)
	if err != nil {
		return protocol.Health{}, fmt.Errorf("docker version: %w", err)
	}
	dh := protocol.DockerHealth{}
	if v != nil {
		dh.Installed = true
		dh.Running = v.Running
		if v.Running {
			dh.Version = v.Version
		}
	}
	features := d.Features
	if features == nil {
		features = []string{}
	}
	h := protocol.Health{
		Version:       d.Version,
		Features:      features,
		UptimeSeconds: int64(time.Since(d.StartedAt).Seconds()),
		Docker:        dh,
	}
	if d.Machine != nil {
		m := d.Machine()
		h.Machine = &m
	}
	return h, nil
}
