package protocol

import (
	"crypto/sha256"
	"encoding/hex"
	"strconv"
	"strings"
)

// The relay wire format (packages/agent-protocol/src/relay-wire.ts is the source of truth).
const (
	ConnectProtocol = "mcloud-agent-connect-v1"
	ReplyProtocol   = "mcloud-agent-reply-v1"
)

// RelayRequest is the platform's v1 request carried through the relay. Body is base64.
type RelayRequest struct {
	ID        string            `json:"id"`
	Method    string            `json:"method"`
	Path      string            `json:"path"`
	Headers   map[string]string `json:"headers"`
	Body      string            `json:"body"`
	TimeoutMs int               `json:"timeoutMs"`
}

// RelayReply is the agent's answer. Body is base64; Signature is base64url, over ReplyCanonical.
type RelayReply struct {
	ID        string `json:"id"`
	Status    int    `json:"status"`
	Body      string `json:"body"`
	Signature string `json:"signature"`
}

// RelayFrame is one WebSocket message. Type is request, reply, chunk, ping or pong; only the fields
// of that type are set.
type RelayFrame struct {
	Type    string        `json:"type"`
	Request *RelayRequest `json:"request,omitempty"`
	Reply   *RelayReply   `json:"reply,omitempty"`
	ID      string        `json:"id,omitempty"`
	Seq     int           `json:"seq,omitempty"`
	Last    bool          `json:"last,omitempty"`
	Data    string        `json:"data,omitempty"`
}

// ConnectCanonical is what the agent signs, with its TLS key, to open the relay socket.
func ConnectCanonical(serverID string, ts int64) string {
	return strings.Join([]string{ConnectProtocol, serverID, strconv.FormatInt(ts, 10)}, "\n")
}

// ReplyCanonical is what the agent signs, with its TLS key, over each reply. nonce is the request's
// x-mcloud-nonce, so a recorded reply cannot answer another request.
func ReplyCanonical(serverID, nonce string, status int, body []byte) string {
	sum := sha256.Sum256(body)
	return strings.Join([]string{ReplyProtocol, serverID, nonce, strconv.Itoa(status), hex.EncodeToString(sum[:])}, "\n")
}
