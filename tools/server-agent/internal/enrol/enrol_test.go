package enrol

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

const uuid = "00000000-0000-0000-0000-000000000001"
const token = "tok-very-secret-123"

func pubPEM(k any) string {
	der, _ := x509.MarshalPKIXPublicKey(k)
	return string(pem.EncodeToMemory(&pem.Block{Type: "PUBLIC KEY", Bytes: der}))
}

var edPub, _, _ = ed25519.GenerateKey(rand.Reader)
var goodBody = fmt.Sprintf(`{"serverUuid":%q,"publicKeys":[%q]}`, uuid, pubPEM(edPub))

// platform answers each call with the next (status, body); it records what it received.
type platform struct {
	srv     *httptest.Server
	answers []func(w http.ResponseWriter, r *http.Request)
	seen    []map[string]string
	paths   []string
}

func newPlatform(t *testing.T, answers ...func(w http.ResponseWriter, r *http.Request)) *platform {
	p := &platform{answers: answers}
	i := 0
	p.srv = httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		var m map[string]string
		json.Unmarshal(b, &m)
		p.seen = append(p.seen, m)
		p.paths = append(p.paths, r.Method+" "+r.URL.Path)
		a := p.answers[min(i, len(p.answers)-1)]
		i++
		a(w, r)
	}))
	t.Cleanup(p.srv.Close)
	return p
}

func reply(status int, body string) func(http.ResponseWriter, *http.Request) {
	return func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(status); io.WriteString(w, body) }
}

func (p *platform) opts() Options {
	return Options{PlatformURL: p.srv.URL, Token: token, CertPEM: "CERT", Version: "dev", Client: p.srv.Client()}
}

func TestSuccessPostsToTheEnrolRoute(t *testing.T) {
	p := newPlatform(t, reply(200, goodBody))
	res, err := Once(context.Background(), p.opts())
	if err != nil || res.ServerUUID != uuid || len(res.PublicKeys) != 1 {
		t.Fatalf("%+v %v", res, err)
	}
	if p.paths[0] != "POST /api/agent/enrol" || p.seen[0]["token"] != token || p.seen[0]["certPem"] != "CERT" || p.seen[0]["version"] != "dev" {
		t.Fatalf("%v %v", p.paths, p.seen)
	}
}

func TestRefusesANonHTTPSPlatformURL(t *testing.T) {
	o := Options{PlatformURL: "http://platform.example", Token: token}
	if _, err := Once(context.Background(), o); err == nil || !strings.Contains(err.Error(), "https") {
		t.Fatalf("got %v", err)
	}
}

func TestRejectsMalformedResponses(t *testing.T) {
	rsaKey, _ := rsa.GenerateKey(rand.Reader, 2048)
	for _, body := range []string{
		`{}`,
		fmt.Sprintf(`{"serverUuid":"nope","publicKeys":[%q]}`, pubPEM(edPub)),
		fmt.Sprintf(`{"serverUuid":%q,"publicKeys":[]}`, uuid),
		fmt.Sprintf(`{"serverUuid":%q,"publicKeys":["not a key"]}`, uuid),
		fmt.Sprintf(`{"serverUuid":%q,"publicKeys":[%q]}`, uuid, pubPEM(&rsaKey.PublicKey)),
		fmt.Sprintf(`{"serverUuid":%q,"publicKeys":[5]}`, uuid),
		`not json`,
	} {
		p := newPlatform(t, reply(200, body))
		if _, err := Once(context.Background(), p.opts()); err == nil || !strings.Contains(err.Error(), "malformed") {
			t.Errorf("%s: got %v", body, err)
		}
	}
}

func TestRefusesRedirects(t *testing.T) {
	p := newPlatform(t, func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "https://elsewhere.example/steal", http.StatusTemporaryRedirect)
	})
	if _, err := Once(context.Background(), p.opts()); err == nil {
		t.Fatal("redirect followed")
	} else if strings.Contains(err.Error(), token) {
		t.Fatal("error leaks the token")
	}
	if len(p.seen) != 1 {
		t.Fatalf("token sent %d times", len(p.seen))
	}
}

func TestUntilDoneRetriesWithGrowingSleepsAndNeverLogsTheToken(t *testing.T) {
	p := newPlatform(t, reply(401, `{"error":"`+token+`"}`), reply(500, `{}`), reply(200, goodBody))
	var sleeps []time.Duration
	var logs []string
	res, err := UntilDone(context.Background(), p.opts(),
		func(d time.Duration) { sleeps = append(sleeps, d) },
		func(f string, a ...any) { logs = append(logs, fmt.Sprintf(f, a...)) },
		nil)
	if err != nil || res.ServerUUID != uuid {
		t.Fatalf("%+v %v", res, err)
	}
	if fmt.Sprint(sleeps) != "[5s 10s]" || len(logs) != 2 {
		t.Fatalf("sleeps %v logs %v", sleeps, logs)
	}
	if !strings.Contains(logs[0], "refused the enrolment token (already used or expired)") || !strings.Contains(logs[0], "config.json") || !strings.Contains(logs[1], "500") {
		t.Fatalf("logs %v", logs)
	}
	for _, l := range logs {
		if strings.Contains(l, token) {
			t.Fatal("token logged")
		}
	}
}

func TestBackoffCapsAtFiveMinutes(t *testing.T) {
	answers := []func(http.ResponseWriter, *http.Request){}
	for i := 0; i < 11; i++ {
		answers = append(answers, reply(500, "{}"))
	}
	p := newPlatform(t, append(answers, reply(200, goodBody))...)
	var max time.Duration
	UntilDone(context.Background(), p.opts(), func(d time.Duration) {
		if d > max {
			max = d
		}
	}, func(string, ...any) {}, nil)
	if max != 5*time.Minute {
		t.Fatalf("max sleep %v", max)
	}
}

func TestAChangedTokenIsUsedOnTheNextAttempt(t *testing.T) {
	p := newPlatform(t, func(w http.ResponseWriter, r *http.Request) {}) // replaced below
	var tokens []string
	p.answers = []func(http.ResponseWriter, *http.Request){func(w http.ResponseWriter, r *http.Request) {
		tok := p.seen[len(p.seen)-1]["token"]
		tokens = append(tokens, tok)
		if tok == "fresh-token" {
			io.WriteString(w, goodBody)
			return
		}
		w.WriteHeader(401)
	}}
	current := token
	if _, err := UntilDone(context.Background(), p.opts(), func(time.Duration) { current = "fresh-token" }, func(string, ...any) {}, func() string { return current }); err != nil {
		t.Fatal(err)
	}
	if fmt.Sprint(tokens) != "[tok-very-secret-123 fresh-token]" {
		t.Fatalf("%v", tokens)
	}
}

func TestUntilDoneStopsWhenTheContextEnds(t *testing.T) {
	p := newPlatform(t, reply(500, "{}"))
	ctx, cancel := context.WithCancel(context.Background())
	_, err := UntilDone(ctx, p.opts(), func(time.Duration) { cancel() }, func(string, ...any) {}, nil)
	if err == nil {
		t.Fatal("expected the context error")
	}
}

func TestTheRelayURLIsKeptWhenTheAnswerHasOne(t *testing.T) {
	withRelay := fmt.Sprintf(`{"serverUuid":%q,"publicKeys":[%q],"relayUrl":"https://relay.mcloud.co.ke"}`, uuid, pubPEM(edPub))
	res, err := Once(context.Background(), newPlatform(t, reply(200, withRelay)).opts())
	if err != nil || res.RelayURL != "https://relay.mcloud.co.ke" {
		t.Fatalf("%+v %v", res, err)
	}
	res, err = Once(context.Background(), newPlatform(t, reply(200, goodBody)).opts())
	if err != nil || res.RelayURL != "" {
		t.Fatalf("%+v %v", res, err)
	}
}
