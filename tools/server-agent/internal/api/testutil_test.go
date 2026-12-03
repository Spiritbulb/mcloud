package api

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/protocol"
)

const testUUID = "00aa11bb-2222-4333-8444-555566667777"

var nonceCounter int

func newKey() (ed25519.PublicKey, ed25519.PrivateKey) {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		panic(err)
	}
	return pub, priv
}

// signHeaders signs a request the way the platform does.
func signHeaders(priv ed25519.PrivateKey, server, method, path, body string, at time.Time) http.Header {
	nonceCounter++
	nonce := fmt.Sprintf("n%031d", nonceCounter)
	ts := at.Unix()
	sig := ed25519.Sign(priv, []byte(protocol.CanonicalRequest(server, ts, nonce, method, path, []byte(body))))
	h := http.Header{}
	h.Set("x-mcloud-server", server)
	h.Set("x-mcloud-timestamp", fmt.Sprint(ts))
	h.Set("x-mcloud-nonce", nonce)
	h.Set("x-mcloud-signature", base64.RawURLEncoding.EncodeToString(sig))
	return h
}

// signedRequest is a relay envelope signed the way the platform signs it (lower-case header names).
func signedRequest(priv ed25519.PrivateKey, method, path, body string) protocol.RelayRequest {
	h := signHeaders(priv, testUUID, method, path, body, time.Now())
	headers := map[string]string{}
	for k := range h {
		headers[strings.ToLower(k)] = h.Get(k)
	}
	return protocol.RelayRequest{ID: "req", Method: method, Path: path, Headers: headers, Body: base64.StdEncoding.EncodeToString([]byte(body)), TimeoutMs: 15000}
}
