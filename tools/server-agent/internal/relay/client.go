// Package relay is the agent's side of the relay (tools/agent-relay): the agent dials out over a
// WebSocket, runs each platform request that arrives through the same checks and routes as before
// (api.Dispatch) and sends back a reply signed with its TLS key, so the relay cannot forge or alter an
// answer. Design: docs/superpowers/specs/2026-12-03-agent-relay-design.md.
package relay

import (
	"context"
	"crypto"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	mrand "math/rand/v2"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/coder/websocket"

	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/protocol"
	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/state"
)

const (
	// MaxFrameBytes is the largest reply frame sent whole; a bigger reply goes as chunk frames, each
	// carrying at most this many bytes of the reply's JSON.
	MaxFrameBytes = 512 * 1024
	// A request frame can be up to ~1.5 MB (a 1 MB body, base64).
	readLimit    = 2 << 20
	pingInterval = 60 * time.Second
	dialTimeout  = 30 * time.Second
	writeTimeout = 30 * time.Second
	// A request runs at most its envelope's timeoutMs (capped like the relay caps it, defaulted like the
	// platform defaults it) plus this grace: past that nobody is waiting for its reply.
	maxRequestTimeout     = 180 * time.Second
	defaultRequestTimeout = 15 * time.Second
	requestGrace          = 5 * time.Second
)

// The relay answers this exact text with a pong without waking up (WebSocket auto-response), so it
// must stay byte-for-byte the same.
var (
	keepAlive = []byte(`{"type":"ping"}`)
	pong      = []byte(`{"type":"pong"}`)
)

// Client keeps the agent connected to the relay at URL (https, no trailing slash) and answers
// requests with Handle, each in its own goroutine.
type Client struct {
	URL      string
	ServerID string
	Key      crypto.Signer
	// Handle runs a request and returns its status, body and the request nonce it checked ("" when
	// it has none or the envelope was refused for colliding header names); the reply is signed over
	// exactly that nonce.
	Handle func(context.Context, protocol.RelayRequest) (status int, body []byte, nonce string)
	Logf   func(string, ...any)

	delay     func(attempt int) time.Duration // reconnect wait; Backoff when nil
	pingEvery time.Duration                   // pingInterval when zero
	grace     time.Duration                   // requestGrace when zero
}

// requestDeadline is how long a request with this timeoutMs may run: min(timeoutMs, 180 s) (15 s when
// it is not positive) plus grace.
func requestDeadline(timeoutMs int, grace time.Duration) time.Duration {
	d := defaultRequestTimeout
	if timeoutMs > 0 {
		d = min(time.Duration(timeoutMs)*time.Millisecond, maxRequestTimeout)
	}
	return d + grace
}

func (c *Client) logf(format string, a ...any) {
	if c.Logf != nil {
		c.Logf(format, a...)
	}
}

func (c *Client) wait(attempt int) time.Duration {
	if c.delay != nil {
		return c.delay(attempt)
	}
	return Backoff(attempt, mrand.Float64)
}

// Run stays connected until ctx ends, reconnecting with Backoff after every refusal or drop. It
// returns a *state.ConfigError only when the relay answers 410 removed (the platform deleted the
// server), and nil when ctx ends.
func (c *Client) Run(ctx context.Context) error {
	attempt := 0
	for {
		connected, err := c.session(ctx)
		var ce *state.ConfigError
		if errors.As(err, &ce) {
			return err
		}
		if ctx.Err() != nil {
			return nil
		}
		if connected {
			attempt = 0
		}
		d := c.wait(attempt)
		attempt++
		c.logf("[mcloud-agent] relay: %v; reconnecting in %s", err, d.Round(time.Second))
		select {
		case <-time.After(d):
		case <-ctx.Done():
			return nil
		}
	}
}

func sign(key crypto.Signer, canonical string) (string, error) {
	sum := sha256.Sum256([]byte(canonical))
	sig, err := key.Sign(rand.Reader, sum[:], crypto.SHA256)
	if err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(sig), nil
}

// session connects once and serves the socket until it drops or ctx ends. connected reports whether
// the relay accepted the socket.
func (c *Client) session(ctx context.Context) (connected bool, err error) {
	ts := time.Now().Unix()
	sig, err := sign(c.Key, protocol.ConnectCanonical(c.ServerID, ts))
	if err != nil {
		return false, err
	}
	h := http.Header{}
	h.Set("x-mcloud-server", c.ServerID)
	h.Set("x-mcloud-agent-timestamp", strconv.FormatInt(ts, 10))
	h.Set("x-mcloud-agent-signature", sig)
	client := &http.Client{
		Timeout:       dialTimeout, // bounds the handshake only
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	conn, res, err := websocket.Dial(ctx, strings.TrimRight(c.URL, "/")+"/v1/connect", &websocket.DialOptions{HTTPClient: client, HTTPHeader: h})
	if err != nil {
		if res == nil {
			return false, errors.New("could not reach the relay")
		}
		if res.StatusCode == http.StatusGone && removed(res.Body) {
			return false, &state.ConfigError{Msg: "the relay says this server was removed from the platform (410 removed); the agent stops"}
		}
		return false, fmt.Errorf("the relay answered HTTP %d", res.StatusCode)
	}
	defer conn.CloseNow()
	conn.SetReadLimit(readLimit)
	c.logf("[mcloud-agent] connected to the relay")

	sctx, cancel := context.WithCancel(ctx)
	defer cancel()
	var wmu sync.Mutex
	write := func(b []byte) error {
		wmu.Lock()
		defer wmu.Unlock()
		wctx, done := context.WithTimeout(sctx, writeTimeout)
		defer done()
		return conn.Write(wctx, websocket.MessageText, b)
	}

	// Keep-alive, and a watchdog: the relay answers every ping, so a socket that has been silent
	// for three intervals is dead even if TCP has not noticed.
	every := c.pingEvery
	if every == 0 {
		every = pingInterval
	}
	var lastRead atomic.Int64
	lastRead.Store(time.Now().UnixNano())
	go func() {
		t := time.NewTicker(every)
		defer t.Stop()
		for {
			select {
			case <-t.C:
				if time.Since(time.Unix(0, lastRead.Load())) > 3*every || write(keepAlive) != nil {
					conn.CloseNow()
					return
				}
			case <-sctx.Done():
				return
			}
		}
	}()

	for {
		_, data, err := conn.Read(sctx)
		if err != nil {
			if ctx.Err() != nil {
				return true, nil // shutting down; the deferred CloseNow drops the socket
			}
			return true, errors.New("the relay socket closed")
		}
		lastRead.Store(time.Now().UnixNano())
		var f protocol.RelayFrame
		if json.Unmarshal(data, &f) != nil {
			continue
		}
		switch f.Type {
		case "request":
			if f.Request != nil {
				// The request runs on ctx, not sctx: if the socket drops, it still finishes and only
				// its reply is lost (the write fails on the closed socket).
				go c.answer(ctx, *f.Request, write)
			}
		case "ping":
			go write(pong)
		}
	}
}

// removed reports whether a refusal's body is {"code":"removed"}.
func removed(body io.Reader) bool {
	if body == nil {
		return false
	}
	var b struct {
		Code string `json:"code"`
	}
	raw, _ := io.ReadAll(io.LimitReader(body, 1024))
	return json.Unmarshal(raw, &b) == nil && b.Code == "removed"
}

func (c *Client) answer(ctx context.Context, req protocol.RelayRequest, write func([]byte) error) {
	grace := c.grace
	if grace == 0 {
		grace = requestGrace
	}
	rctx, cancel := context.WithTimeout(ctx, requestDeadline(req.TimeoutMs, grace))
	defer cancel()
	status, body, nonce := c.Handle(rctx, req)
	sig, err := sign(c.Key, protocol.ReplyCanonical(c.ServerID, nonce, status, body))
	if err != nil {
		c.logf("[mcloud-agent] relay: could not sign a reply: %v", err)
		return
	}
	frames, err := replyFrames(protocol.RelayReply{ID: req.ID, Status: status, Body: base64.StdEncoding.EncodeToString(body), Signature: sig})
	if err != nil {
		c.logf("[mcloud-agent] relay: could not encode a reply: %v", err)
		return
	}
	for _, f := range frames {
		if write(f) != nil {
			c.logf("[mcloud-agent] relay: the socket closed before a reply was sent; discarded it")
			return
		}
	}
}

// replyFrames is one reply frame, or chunk frames when that would be over MaxFrameBytes: the
// base64-decoded data of the chunks, in seq order, is the reply's JSON.
func replyFrames(r protocol.RelayReply) ([][]byte, error) {
	whole, err := json.Marshal(protocol.RelayFrame{Type: "reply", Reply: &r})
	if err != nil || len(whole) <= MaxFrameBytes {
		return [][]byte{whole}, err
	}
	raw, err := json.Marshal(r)
	if err != nil {
		return nil, err
	}
	var out [][]byte
	for seq := 0; ; seq++ {
		n := min(MaxFrameBytes, len(raw))
		last := n == len(raw)
		f, err := json.Marshal(protocol.RelayFrame{Type: "chunk", RelayChunk: &protocol.RelayChunk{
			ID: r.ID, Seq: seq, Last: last, Data: base64.StdEncoding.EncodeToString(raw[:n]),
		}})
		if err != nil {
			return nil, err
		}
		out = append(out, f)
		raw = raw[n:]
		if last {
			return out, nil
		}
	}
}
