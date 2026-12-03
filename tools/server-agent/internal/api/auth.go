// Package api is the agent's v1 API: request authentication, the error envelope and routing. Requests
// arrive through the relay (internal/relay) and go through Dispatch.
package api

import (
	"crypto/ed25519"
	"net/http"
	"sync"
	"time"

	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/protocol"
)

// Authenticator checks the platform's signature against every trusted key and refuses repeated
// nonces inside twice the skew window.
type Authenticator struct {
	serverUUID string
	keys       []ed25519.PublicKey
	now        func() time.Time

	mu   sync.Mutex
	seen map[string]time.Time
}

func NewAuthenticator(serverUUID string, keys []ed25519.PublicKey, now func() time.Time) *Authenticator {
	if now == nil {
		now = time.Now
	}
	return &Authenticator{serverUUID: serverUUID, keys: keys, now: now, seen: map[string]time.Time{}}
}

func headersOf(h http.Header) protocol.AuthHeaders {
	return protocol.AuthHeaders{
		Server:    h.Get("x-mcloud-server"),
		Timestamp: h.Get("x-mcloud-timestamp"),
		Nonce:     h.Get("x-mcloud-nonce"),
		Signature: h.Get("x-mcloud-signature"),
	}
}

// Precheck runs the checks that need no body: headers well formed, this server, inside the skew
// window. Passing it proves nothing; Verify still runs after the body is read.
func (a *Authenticator) Precheck(h http.Header) bool {
	ah := headersOf(h)
	return protocol.HeadersWellFormed(ah) && ah.Server == a.serverUUID && protocol.WithinSkew(ah.Timestamp, a.now())
}

// Verify is the full check. A nonce is remembered only when the request verifies.
func (a *Authenticator) Verify(method, path string, h http.Header, body []byte) bool {
	now := a.now()
	ah := headersOf(h)
	a.mu.Lock()
	defer a.mu.Unlock()
	window := 2 * protocol.MaxClockSkewSeconds * time.Second
	for n, at := range a.seen {
		if now.Sub(at) > window {
			delete(a.seen, n)
		}
	}
	if ah.Nonce == "" {
		return false
	}
	if _, dup := a.seen[ah.Nonce]; dup {
		return false
	}
	for _, k := range a.keys {
		if ok, _ := protocol.Verify(k, a.serverUUID, ah, method, path, body, now); ok {
			a.seen[ah.Nonce] = now
			return true
		}
	}
	return false
}

func (a *Authenticator) nonceCount() int {
	a.mu.Lock()
	defer a.mu.Unlock()
	return len(a.seen)
}
