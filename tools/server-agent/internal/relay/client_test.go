package relay

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/protocol"
	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/state"
)

const serverID = "00aa11bb-2222-4333-8444-555566667777"

func newKey(t *testing.T) *ecdsa.PrivateKey {
	t.Helper()
	k, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	return k
}

func verifies(pub *ecdsa.PublicKey, canonical, sig string) bool {
	raw, err := base64.RawURLEncoding.DecodeString(sig)
	if err != nil {
		return false
	}
	sum := sha256.Sum256([]byte(canonical))
	return ecdsa.VerifyASN1(pub, sum[:], raw)
}

// testRelay is a WebSocket server that hands each accepted socket to onConn. refuse, when set,
// answers the upgrade instead (status and body).
type testRelay struct {
	srv      *httptest.Server
	connects atomic.Int32
	headers  chan http.Header
}

func newRelay(t *testing.T, refuse func(n int32) (int, string), onConn func(ctx context.Context, c *websocket.Conn)) *testRelay {
	t.Helper()
	r := &testRelay{headers: make(chan http.Header, 16)}
	r.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		n := r.connects.Add(1)
		if req.URL.Path != "/v1/connect" {
			http.NotFound(w, req)
			return
		}
		select {
		case r.headers <- req.Header.Clone():
		default:
		}
		if refuse != nil {
			if status, body := refuse(n); status != 0 {
				w.Header().Set("content-type", "application/json")
				w.WriteHeader(status)
				w.Write([]byte(body))
				return
			}
		}
		c, err := websocket.Accept(w, req, nil)
		if err != nil {
			return
		}
		c.SetReadLimit(4 << 20)
		defer c.CloseNow()
		onConn(req.Context(), c)
	}))
	t.Cleanup(r.srv.Close)
	return r
}

func newClient(t *testing.T, url string, key *ecdsa.PrivateKey, handle func(context.Context, protocol.RelayRequest) (int, []byte, string)) *Client {
	t.Helper()
	return &Client{
		URL: url, ServerID: serverID, Key: key, Handle: handle, Logf: t.Logf,
		delay: func(int) time.Duration { return 10 * time.Millisecond },
	}
}

// start runs the client until the test ends and returns Run's result channel.
func start(t *testing.T, c *Client) (chan error, context.CancelFunc) {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- c.Run(ctx) }()
	t.Cleanup(func() {
		cancel()
		select {
		case <-done:
		case <-time.After(5 * time.Second):
			t.Error("Run did not return after cancel")
		}
	})
	return done, cancel
}

func send(t *testing.T, ctx context.Context, c *websocket.Conn, v any) {
	t.Helper()
	b, _ := json.Marshal(v)
	if err := c.Write(ctx, websocket.MessageText, b); err != nil {
		t.Errorf("write: %v", err)
	}
}

func request(id, nonce string) protocol.RelayFrame {
	return protocol.RelayFrame{Type: "request", Request: &protocol.RelayRequest{
		ID: id, Method: "GET", Path: "/v1/health", Headers: map[string]string{"x-mcloud-nonce": nonce}, TimeoutMs: 5000,
	}}
}

// readReply reads frames until a whole reply arrives (directly or as chunks), skipping pings.
func readReply(ctx context.Context, c *websocket.Conn, chunks *[]protocol.RelayFrame) (protocol.RelayReply, error) {
	var buf []byte
	for {
		_, b, err := c.Read(ctx)
		if err != nil {
			return protocol.RelayReply{}, err
		}
		if len(b) > 1<<20 {
			return protocol.RelayReply{}, errors.New("a message over 1 MiB")
		}
		var f protocol.RelayFrame
		if err := json.Unmarshal(b, &f); err != nil {
			return protocol.RelayReply{}, err
		}
		switch f.Type {
		case "reply":
			return *f.Reply, nil
		case "chunk":
			if chunks != nil {
				*chunks = append(*chunks, f)
			}
			part, err := base64.StdEncoding.DecodeString(f.Data)
			if err != nil {
				return protocol.RelayReply{}, err
			}
			buf = append(buf, part...)
			if f.Last {
				var r protocol.RelayReply
				err := json.Unmarshal(buf, &r)
				return r, err
			}
		}
	}
}

func TestClientSignsConnectHeaders(t *testing.T) {
	key := newKey(t)
	r := newRelay(t, nil, func(ctx context.Context, c *websocket.Conn) { <-ctx.Done() })
	before := time.Now().Unix()
	start(t, newClient(t, r.srv.URL, key, nil))
	var h http.Header
	select {
	case h = <-r.headers:
	case <-time.After(5 * time.Second):
		t.Fatal("the client never connected")
	}
	ts, err := strconv.ParseInt(h.Get("x-mcloud-agent-timestamp"), 10, 64)
	if err != nil || ts < before || ts > time.Now().Unix() {
		t.Fatalf("timestamp %q", h.Get("x-mcloud-agent-timestamp"))
	}
	if h.Get("x-mcloud-server") != serverID {
		t.Fatalf("server %q", h.Get("x-mcloud-server"))
	}
	if !verifies(&key.PublicKey, protocol.ConnectCanonical(serverID, ts), h.Get("x-mcloud-agent-signature")) {
		t.Fatal("the connect signature does not verify over ConnectCanonical")
	}
}

func TestClientSignsReply(t *testing.T) {
	key := newKey(t)
	got := make(chan protocol.RelayReply, 1)
	r := newRelay(t, nil, func(ctx context.Context, c *websocket.Conn) {
		send(t, ctx, c, request("req-1", "nonce-abc"))
		reply, err := readReply(ctx, c, nil)
		if err != nil {
			t.Error(err)
			return
		}
		got <- reply
		<-ctx.Done()
	})
	var seen protocol.RelayRequest
	start(t, newClient(t, r.srv.URL, key, func(_ context.Context, req protocol.RelayRequest) (int, []byte, string) {
		seen = req
		return 201, []byte(`{"ok":true}`), "nonce-abc"
	}))
	var reply protocol.RelayReply
	select {
	case reply = <-got:
	case <-time.After(5 * time.Second):
		t.Fatal("no reply")
	}
	body, _ := base64.StdEncoding.DecodeString(reply.Body)
	if reply.ID != "req-1" || reply.Status != 201 || string(body) != `{"ok":true}` || seen.Path != "/v1/health" {
		t.Fatalf("reply %+v body %s seen %+v", reply, body, seen)
	}
	if !verifies(&key.PublicKey, protocol.ReplyCanonical(serverID, "nonce-abc", 201, body), reply.Signature) {
		t.Fatal("the reply signature does not verify over ReplyCanonical with the request nonce")
	}
	if verifies(&key.PublicKey, protocol.ReplyCanonical(serverID, "other-nonce", 201, body), reply.Signature) {
		t.Fatal("the reply signature is not bound to the nonce")
	}
}

func TestClientChunksLargeReply(t *testing.T) {
	key := newKey(t)
	big := []byte(`{"lines":["` + strings.Repeat("x", 1500*1024) + `"]}`)
	type result struct {
		reply  protocol.RelayReply
		chunks []protocol.RelayFrame
	}
	got := make(chan result, 1)
	r := newRelay(t, nil, func(ctx context.Context, c *websocket.Conn) {
		send(t, ctx, c, request("big-1", "n1"))
		var chunks []protocol.RelayFrame
		reply, err := readReply(ctx, c, &chunks)
		if err != nil {
			t.Error(err)
			return
		}
		got <- result{reply, chunks}
		<-ctx.Done()
	})
	start(t, newClient(t, r.srv.URL, key, func(context.Context, protocol.RelayRequest) (int, []byte, string) { return 200, big, "n1" }))
	var res result
	select {
	case res = <-got:
	case <-time.After(10 * time.Second):
		t.Fatal("no reply")
	}
	if len(res.chunks) < 3 {
		t.Fatalf("%d chunks; a reply of %d bytes should take at least 3", len(res.chunks), len(big))
	}
	for i, f := range res.chunks {
		part, _ := base64.StdEncoding.DecodeString(f.Data)
		if f.ID != "big-1" || f.Seq != i || f.Last != (i == len(res.chunks)-1) || len(part) > MaxFrameBytes {
			t.Fatalf("chunk %d: id %q seq %d last %v %d bytes", i, f.ID, f.Seq, f.Last, len(part))
		}
	}
	body, _ := base64.StdEncoding.DecodeString(res.reply.Body)
	if res.reply.ID != "big-1" || res.reply.Status != 200 || string(body) != string(big) {
		t.Fatalf("reassembled reply id %q status %d, %d body bytes", res.reply.ID, res.reply.Status, len(body))
	}
	if !verifies(&key.PublicKey, protocol.ReplyCanonical(serverID, "n1", 200, body), res.reply.Signature) {
		t.Fatal("chunked reply signature does not verify")
	}
}

func TestClientSmallReplyIsOneFrame(t *testing.T) {
	key := newKey(t)
	got := make(chan []byte, 1)
	r := newRelay(t, nil, func(ctx context.Context, c *websocket.Conn) {
		send(t, ctx, c, request("s-1", "n1"))
		for {
			_, b, err := c.Read(ctx)
			if err != nil {
				return
			}
			if !strings.Contains(string(b), `"ping"`) {
				got <- b
				return
			}
		}
	})
	start(t, newClient(t, r.srv.URL, key, func(context.Context, protocol.RelayRequest) (int, []byte, string) { return 204, nil, "n1" }))
	select {
	case b := <-got:
		var f protocol.RelayFrame
		json.Unmarshal(b, &f)
		if f.Type != "reply" || f.Reply == nil || f.Reply.Status != 204 || f.Reply.Body != "" {
			t.Fatalf("frame %s", b)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("no reply")
	}
}

func TestClient410IsConfigError(t *testing.T) {
	r := newRelay(t, func(int32) (int, string) { return 410, `{"code":"removed"}` }, nil)
	done, _ := start(t, newClient(t, r.srv.URL, newKey(t), nil))
	select {
	case err := <-done:
		var ce *state.ConfigError
		if !errors.As(err, &ce) {
			t.Fatalf("Run returned %v, want a *state.ConfigError", err)
		}
		done <- nil // for the cleanup
	case <-time.After(5 * time.Second):
		t.Fatal("Run kept going after 410 removed")
	}
	if n := r.connects.Load(); n != 1 {
		t.Fatalf("%d connects after 410", n)
	}
}

func TestClient410WithoutRemovedRetries(t *testing.T) {
	r := newRelay(t, func(n int32) (int, string) {
		if n < 3 {
			return 410, `{"code":"gone"}`
		}
		return 0, ""
	}, func(ctx context.Context, c *websocket.Conn) { <-ctx.Done() })
	start(t, newClient(t, r.srv.URL, newKey(t), nil))
	deadline := time.Now().Add(5 * time.Second)
	for r.connects.Load() < 3 && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	if n := r.connects.Load(); n < 3 {
		t.Fatalf("%d connects", n)
	}
}

func TestClient401Retries(t *testing.T) {
	connected := make(chan struct{}, 1)
	r := newRelay(t, func(n int32) (int, string) {
		if n <= 2 {
			return 401, `{"code":"unauthorized"}`
		}
		return 0, ""
	}, func(ctx context.Context, c *websocket.Conn) {
		connected <- struct{}{}
		<-ctx.Done()
	})
	var mu sync.Mutex
	var attempts []int
	c := newClient(t, r.srv.URL, newKey(t), nil)
	c.delay = func(a int) time.Duration {
		mu.Lock()
		attempts = append(attempts, a)
		mu.Unlock()
		return 10 * time.Millisecond
	}
	done, _ := start(t, c)
	select {
	case <-connected:
	case err := <-done:
		t.Fatalf("Run returned %v after a 401", err)
	case <-time.After(5 * time.Second):
		t.Fatal("the client never got through")
	}
	mu.Lock()
	defer mu.Unlock()
	if len(attempts) != 2 || attempts[0] != 0 || attempts[1] != 1 {
		t.Fatalf("backoff attempts %v, want [0 1]", attempts)
	}
}

func TestClientSendsKeepAlivePingAndAnswersPing(t *testing.T) {
	got := make(chan string, 4)
	r := newRelay(t, nil, func(ctx context.Context, c *websocket.Conn) {
		c.Write(ctx, websocket.MessageText, []byte(`{"type":"ping"}`))
		for {
			_, b, err := c.Read(ctx)
			if err != nil {
				return
			}
			got <- string(b)
		}
	})
	c := newClient(t, r.srv.URL, newKey(t), nil)
	c.pingEvery = 20 * time.Millisecond
	start(t, c)
	seen := map[string]bool{}
	timeout := time.After(5 * time.Second)
	for !seen[`{"type":"ping"}`] || !seen[`{"type":"pong"}`] {
		select {
		case m := <-got:
			seen[m] = true
		case <-timeout:
			t.Fatalf("saw %v; want exactly {\"type\":\"ping\"} and {\"type\":\"pong\"}", seen)
		}
	}
}

func TestClientHandlesRequestsConcurrently(t *testing.T) {
	release := make(chan struct{})
	got := make(chan string, 2)
	r := newRelay(t, nil, func(ctx context.Context, c *websocket.Conn) {
		send(t, ctx, c, request("slow", "n1"))
		send(t, ctx, c, request("fast", "n2"))
		for i := 0; i < 2; i++ {
			reply, err := readReply(ctx, c, nil)
			if err != nil {
				return
			}
			got <- reply.ID
			if reply.ID == "fast" {
				close(release)
			}
		}
		<-ctx.Done()
	})
	start(t, newClient(t, r.srv.URL, newKey(t), func(_ context.Context, req protocol.RelayRequest) (int, []byte, string) {
		if req.ID == "slow" {
			<-release
		}
		return 200, []byte(`{}`), ""
	}))
	var order []string
	for len(order) < 2 {
		select {
		case id := <-got:
			order = append(order, id)
		case <-time.After(5 * time.Second):
			t.Fatalf("replies so far %v; the slow request blocked the fast one", order)
		}
	}
	if order[0] != "fast" || order[1] != "slow" {
		t.Fatalf("order %v", order)
	}
}

func TestClientDiscardsAReplyWhoseSocketDropped(t *testing.T) {
	release := make(chan struct{})
	handled := make(chan struct{})
	second := make(chan string, 4)
	r := newRelay(t, nil, func(ctx context.Context, c *websocket.Conn) {
		select {
		case <-release:
			// second connection: everything it receives is reported
			for {
				_, b, err := c.Read(ctx)
				if err != nil {
					return
				}
				second <- string(b)
			}
		default:
		}
		send(t, ctx, c, request("lost", "n1"))
		time.Sleep(50 * time.Millisecond)
		close(release)
		c.Close(websocket.StatusGoingAway, "bye")
	})
	c := newClient(t, r.srv.URL, newKey(t), func(_ context.Context, req protocol.RelayRequest) (int, []byte, string) {
		<-release
		time.Sleep(100 * time.Millisecond) // the client has reconnected by now
		close(handled)
		return 200, []byte(`{}`), ""
	})
	c.pingEvery = time.Hour
	start(t, c)
	select {
	case <-handled:
	case <-time.After(5 * time.Second):
		t.Fatal("the request was not finished after its socket dropped")
	}
	select {
	case m := <-second:
		t.Fatalf("the new connection got %s", m)
	case <-time.After(300 * time.Millisecond):
	}
	if n := r.connects.Load(); n < 2 {
		t.Fatalf("%d connects; the client should have reconnected", n)
	}
}

// The reply is signed over the nonce the handler verified, never one looked up again in the
// envelope's headers (which the relay controls).
func TestClientSignsTheNonceTheHandlerVerified(t *testing.T) {
	key := newKey(t)
	got := make(chan protocol.RelayReply, 1)
	r := newRelay(t, nil, func(ctx context.Context, c *websocket.Conn) {
		f := request("r-1", "header-nonce")
		f.Request.Headers["X-Mcloud-Nonce"] = "other-nonce"
		send(t, ctx, c, f)
		reply, err := readReply(ctx, c, nil)
		if err == nil {
			got <- reply
		}
		<-ctx.Done()
	})
	start(t, newClient(t, r.srv.URL, key, func(context.Context, protocol.RelayRequest) (int, []byte, string) {
		return 401, []byte(`{}`), ""
	}))
	select {
	case reply := <-got:
		body, _ := base64.StdEncoding.DecodeString(reply.Body)
		if !verifies(&key.PublicKey, protocol.ReplyCanonical(serverID, "", 401, body), reply.Signature) {
			t.Fatal("the reply is not signed over the handler's (empty) nonce")
		}
	case <-time.After(5 * time.Second):
		t.Fatal("no reply")
	}
}

// Remove from mcloud: the relay closes the socket with 4410 and forgets the certificate. The agent
// must reconnect at once (normal backoff), get 410 removed and stop.
func TestClientReconnectsAfterRemovedCloseAndStopsOn410(t *testing.T) {
	r := newRelay(t, func(n int32) (int, string) {
		if n >= 2 {
			return 410, `{"code":"removed"}`
		}
		return 0, ""
	}, func(ctx context.Context, c *websocket.Conn) {
		c.Close(websocket.StatusCode(4410), "removed")
	})
	done, _ := start(t, newClient(t, r.srv.URL, newKey(t), nil))
	select {
	case err := <-done:
		var ce *state.ConfigError
		if !errors.As(err, &ce) {
			t.Fatalf("Run returned %v, want a *state.ConfigError", err)
		}
		done <- nil // for the cleanup
	case <-time.After(5 * time.Second):
		t.Fatal("Run kept going after the removed close and 410")
	}
	if n := r.connects.Load(); n != 2 {
		t.Fatalf("%d connects, want 2 (the closed socket, then the 410)", n)
	}
}

func TestRequestDeadline(t *testing.T) {
	cases := []struct {
		ms   int
		want time.Duration
	}{
		{5000, 10 * time.Second},
		{180000, 185 * time.Second},
		{999999, 185 * time.Second},
		{0, 20 * time.Second},
		{-1, 20 * time.Second},
	}
	for _, c := range cases {
		if got := requestDeadline(c.ms, 5*time.Second); got != c.want {
			t.Errorf("requestDeadline(%d) = %s, want %s", c.ms, got, c.want)
		}
	}
}

// A handler that blocks on its context is cut off once the request's deadline passes, and its reply
// (whatever it makes of the cancellation) still goes back.
func TestClientRequestRunsUnderADeadline(t *testing.T) {
	got := make(chan protocol.RelayReply, 1)
	r := newRelay(t, nil, func(ctx context.Context, c *websocket.Conn) {
		f := request("blocked", "n1")
		f.Request.TimeoutMs = 50
		send(t, ctx, c, f)
		reply, err := readReply(ctx, c, nil)
		if err == nil {
			got <- reply
		}
		<-ctx.Done()
	})
	returned := make(chan time.Duration, 1)
	c := newClient(t, r.srv.URL, newKey(t), func(ctx context.Context, _ protocol.RelayRequest) (int, []byte, string) {
		start := time.Now()
		<-ctx.Done()
		returned <- time.Since(start)
		return 504, []byte(`{}`), ""
	})
	c.grace = 50 * time.Millisecond
	start(t, c)
	select {
	case d := <-returned:
		if d < 90*time.Millisecond || d > 3*time.Second {
			t.Fatalf("the handler returned after %s, want about 100ms", d)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the handler was never cut off")
	}
	select {
	case reply := <-got:
		if reply.ID != "blocked" || reply.Status != 504 {
			t.Fatalf("reply %+v", reply)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("no reply")
	}
}
