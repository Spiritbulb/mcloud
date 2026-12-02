// Package protocol is the Go side of the agent contract (docs/server-agent.md, v1): request
// signing, input validation and the JSON shapes. The TypeScript side in packages/agent-protocol is
// the source of truth; vectors_test.go checks this package against vectors generated from it.
package protocol

import (
	"crypto/ed25519"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/hex"
	"encoding/pem"
	"errors"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const (
	Protocol            = "mcloud-agent-v1"
	MaxClockSkewSeconds = 60
)

// AuthHeaders are the four x-mcloud-* request headers.
type AuthHeaders struct {
	Server, Timestamp, Nonce, Signature string
}

var (
	timestampRE = regexp.MustCompile(`^\d{1,12}$`)
	nonceRE     = regexp.MustCompile(`^[A-Za-z0-9]{16,64}$`)
)

// CanonicalRequest is the string the platform signs: seven lines joined by \n.
func CanonicalRequest(serverUUID string, ts int64, nonce, method, path string, body []byte) string {
	sum := sha256.Sum256(body)
	return strings.Join([]string{
		Protocol, serverUUID, strconv.FormatInt(ts, 10), nonce, strings.ToUpper(method), path, hex.EncodeToString(sum[:]),
	}, "\n")
}

// HeadersWellFormed reports whether every header is present and shaped right (no signature check).
func HeadersWellFormed(h AuthHeaders) bool {
	return h.Server != "" && h.Signature != "" && timestampRE.MatchString(h.Timestamp) && nonceRE.MatchString(h.Nonce)
}

// WithinSkew reports whether the timestamp header is inside the allowed clock skew of now.
func WithinSkew(ts string, now time.Time) bool {
	n, err := strconv.ParseInt(ts, 10, 64)
	if err != nil {
		return false
	}
	d := now.Unix() - n
	if d < 0 {
		d = -d
	}
	return d <= MaxClockSkewSeconds
}

// Verify checks one request against one public key. The reason is one of bad_headers,
// wrong_server, stale or bad_signature, matching verifyAgentRequest in signing.ts.
// Nonce memory is the caller's job.
func Verify(pub ed25519.PublicKey, expectedServer string, h AuthHeaders, method, path string, body []byte, now time.Time) (bool, string) {
	if !HeadersWellFormed(h) {
		return false, "bad_headers"
	}
	if h.Server != expectedServer {
		return false, "wrong_server"
	}
	if !WithinSkew(h.Timestamp, now) {
		return false, "stale"
	}
	ts, _ := strconv.ParseInt(h.Timestamp, 10, 64)
	sig, err := base64.RawURLEncoding.DecodeString(strings.TrimRight(h.Signature, "="))
	if err != nil || len(pub) != ed25519.PublicKeySize {
		return false, "bad_signature"
	}
	if !ed25519.Verify(pub, []byte(CanonicalRequest(h.Server, ts, h.Nonce, method, path, body)), sig) {
		return false, "bad_signature"
	}
	return true, ""
}

// ParsePublicKeyPEM reads an Ed25519 public key in SPKI PEM form.
func ParsePublicKeyPEM(s string) (ed25519.PublicKey, error) {
	block, _ := pem.Decode([]byte(s))
	if block == nil || block.Type != "PUBLIC KEY" {
		return nil, errors.New("not a PEM public key")
	}
	k, err := x509.ParsePKIXPublicKey(block.Bytes)
	if err != nil {
		return nil, err
	}
	pub, ok := k.(ed25519.PublicKey)
	if !ok {
		return nil, errors.New("not an Ed25519 key")
	}
	return pub, nil
}
