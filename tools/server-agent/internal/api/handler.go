package api

import (
	"context"
	"errors"
	"fmt"
	"io"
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
	Action(ctx context.Context, name, action string) error
	Remove(ctx context.Context, name string) error
	Logs(ctx context.Context, name string, tail int) ([]string, error)
}

type StatsSource interface {
	Snapshot(ctx context.Context) (protocol.Stats, error)
}

// Deps is everything the handler needs. Auth is nil until the agent has enrolled; SetAuth swaps it
// in while the server is running.
type Deps struct {
	Version   string
	StartedAt time.Time
	Features  []string
	Docker    DockerClient
	Stats     StatsSource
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

func NewHandler(d *Deps) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if p := recover(); p != nil {
				log.Printf("agent: panic: %v", p)
				writeError(w, errors.New("panic"))
			}
		}()
		if err := serve(d, w, r); err != nil {
			writeError(w, err)
		}
	})
}

func serve(d *Deps, w http.ResponseWriter, r *http.Request) error {
	// Refuse what can be refused from the headers before reading a byte of the body. Closing the
	// connection matters: otherwise net/http reads and discards an unread body (up to 256 KB)
	// before it sends the answer.
	refuse := func(e *HTTPError) error {
		w.Header().Set("Connection", "close")
		return e
	}
	auth := d.auth.Load()
	if auth == nil {
		return refuse(errUnauthorized)
	}
	if r.ContentLength > MaxBodyBytes {
		return refuse(errTooLarge)
	}
	if !auth.Precheck(r.Header) {
		return refuse(errUnauthorized)
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, MaxBodyBytes))
	if err != nil {
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) {
			return refuse(errTooLarge)
		}
		return Invalid("The request body could not be read.")
	}
	// The signature covers the path and query exactly as sent.
	uri := r.RequestURI
	if !auth.Verify(r.Method, uri, r.Header, body) {
		return errUnauthorized
	}
	res, err := route(r.Context(), d, r.Method, uri, body)
	if err != nil {
		return err
	}
	if res.Status == http.StatusNoContent || res.Status == http.StatusAccepted && res.Body == nil {
		w.WriteHeader(res.Status)
		return nil
	}
	writeJSON(w, res.Status, res.Body)
	return nil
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
	if res, err := containerRoutes(ctx, d.Docker, method, path, query, body); res != nil || err != nil {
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
	return protocol.Health{
		Version:       d.Version,
		Features:      features,
		UptimeSeconds: int64(time.Since(d.StartedAt).Seconds()),
		Docker:        dh,
	}, nil
}
