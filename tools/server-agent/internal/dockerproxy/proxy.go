package dockerproxy

import (
	"bytes"
	"context"
	"encoding/json"
	"log"
	"net"
	"net/http"
	"net/http/httputil"
	"strconv"
)

// Handler forwards checked requests to the Docker socket at Upstream and refuses the rest.
type Handler struct {
	Upstream string
	// Allowed reports whether a peer may use the filter at all, by its uid (nil allows anyone who
	// can open the socket; the socket's file mode already limits that).
	Allowed func(uid int) bool
	Logf    func(format string, a ...any)

	proxy *httputil.ReverseProxy
}

type peerKey struct{}

// ConnContext stores the peer's uid on the request context (set it as http.Server.ConnContext).
func ConnContext(ctx context.Context, c net.Conn) context.Context {
	if uid, ok := peerUID(c); ok {
		return context.WithValue(ctx, peerKey{}, uid)
	}
	return ctx
}

func (h *Handler) logf(format string, a ...any) {
	if h.Logf != nil {
		h.Logf(format, a...)
	} else {
		log.Printf(format, a...)
	}
}

func (h *Handler) init() {
	if h.proxy != nil {
		return
	}
	upstream := h.Upstream
	tr := &http.Transport{
		DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
			var d net.Dialer
			return d.DialContext(ctx, "unix", upstream)
		},
		MaxIdleConns:       4,
		DisableCompression: true,
	}
	h.proxy = &httputil.ReverseProxy{
		Rewrite:       func(*httputil.ProxyRequest) {}, // the outgoing request is built in ServeHTTP
		Transport:     tr,
		FlushInterval: -1, // logs and pulls stream
		ErrorHandler: func(w http.ResponseWriter, r *http.Request, err error) {
			// Docker is not reachable. Close the connection without an answer, as the socket itself
			// would, so the agent reports "Docker is not running" rather than a Docker error.
			h.logf("[docker-filter] Docker is not reachable: %v", err)
			if hj, ok := w.(http.Hijacker); ok {
				if c, _, err := hj.Hijack(); err == nil {
					c.Close()
					return
				}
			}
			w.WriteHeader(http.StatusBadGateway)
		},
	}
}

func writeRefusal(w http.ResponseWriter, status int, reason string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	b, _ := json.Marshal(map[string]string{"message": "mcloud docker filter: " + reason})
	w.Write(b)
}

// copied request headers; the rest (including any the caller invents) are dropped.
var keepHeaders = []string{"Accept", "User-Agent", "X-Registry-Auth"}

func (h *Handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	h.init()
	if h.Allowed != nil {
		uid, ok := r.Context().Value(peerKey{}).(int)
		if !ok || !h.Allowed(uid) {
			h.logf("[docker-filter] refused a connection from uid %s", uidText(uid, ok))
			writeRefusal(w, http.StatusForbidden, "this user may not use the Docker filter")
			return
		}
	}
	c, no := Check(r)
	if no != nil {
		h.logf("[docker-filter] refused %s %s: %s", r.Method, r.URL.Path, no.Reason)
		writeRefusal(w, no.Status, no.Reason)
		return
	}
	out, err := http.NewRequestWithContext(r.Context(), c.Method, "http://docker"+c.Path, nil)
	if err != nil {
		writeRefusal(w, http.StatusBadRequest, "the request could not be read")
		return
	}
	out.URL.RawQuery = c.Query
	for _, k := range keepHeaders {
		if v := r.Header.Values(k); len(v) > 0 {
			out.Header[k] = v
		}
	}
	if c.Body != nil {
		out.Body = nopCloser{bytes.NewReader(c.Body)}
		out.ContentLength = int64(len(c.Body))
		out.Header.Set("Content-Type", "application/json")
	}
	h.proxy.ServeHTTP(w, out)
}

type nopCloser struct{ *bytes.Reader }

func (nopCloser) Close() error { return nil }

func uidText(uid int, ok bool) string {
	if !ok {
		return "unknown"
	}
	return strconv.Itoa(uid)
}
