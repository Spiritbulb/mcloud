// Package heartbeat posts the agent's status to the platform every minute, signed with the agent's
// TLS key, so the platform knows the agent is alive even when the relay socket is down
// (docs/server-agent.md, "Heartbeat"). The answer may carry the relay URL and an update offer.
package heartbeat

import (
	"bytes"
	"context"
	"crypto"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"
)

const Protocol = "mcloud-agent-heartbeat-v1"

// Canonical is the string the agent signs: four lines joined by \n.
func Canonical(serverUUID string, ts int64, body []byte) string {
	sum := sha256.Sum256(body)
	return strings.Join([]string{Protocol, serverUUID, strconv.FormatInt(ts, 10), hex.EncodeToString(sum[:])}, "\n")
}

// Sign returns the base64url ASN.1 ECDSA-SHA256 signature of the canonical string.
func Sign(key crypto.Signer, serverUUID string, ts int64, body []byte) (string, error) {
	sum := sha256.Sum256([]byte(Canonical(serverUUID, ts, body)))
	sig, err := key.Sign(rand.Reader, sum[:], crypto.SHA256)
	if err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(sig), nil
}

type Sender struct {
	PlatformURL   string
	ServerUUID    string
	Key           crypto.Signer
	Version       string
	Features      []string
	StartedAt     time.Time
	Client        *http.Client
	DockerRunning func(context.Context) bool
	// OnResponse gets the platform's answer to a successful heartbeat (it may offer an update).
	OnResponse func(body []byte)
	// OnRelayURL gets the relay URL when the platform's answer carries one.
	OnRelayURL func(url string)
	Logf       func(string, ...any)
	Now        func() time.Time

	mu         sync.Mutex
	lastLogged time.Time
}

func (s *Sender) now() time.Time {
	if s.Now != nil {
		return s.Now()
	}
	return time.Now()
}

// report logs a failure at most once every 10 minutes, so a platform outage does not flood the journal.
func (s *Sender) report(err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.now()
	if !s.lastLogged.IsZero() && now.Sub(s.lastLogged) < 10*time.Minute {
		return
	}
	s.lastLogged = now
	if s.Logf != nil {
		s.Logf("[mcloud-agent] heartbeat failed: %v", err)
	}
}

func (s *Sender) Beat(ctx context.Context) error {
	base, err := url.Parse(s.PlatformURL)
	if err != nil || base.Scheme != "https" || base.Host == "" {
		return errors.New("platformUrl must be an https URL")
	}
	body, _ := json.Marshal(map[string]any{
		"serverUuid":    s.ServerUUID,
		"version":       s.Version,
		"uptimeSeconds": int64(s.now().Sub(s.StartedAt).Seconds()),
		"docker":        map[string]bool{"running": s.DockerRunning(ctx)},
		"features":      s.Features,
	})
	ts := s.now().Unix()
	sig, err := Sign(s.Key, s.ServerUUID, ts, body)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, "POST", base.ResolveReference(&url.URL{Path: "/api/agent/heartbeat"}).String(), bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("content-type", "application/json")
	req.Header.Set("x-mcloud-agent-timestamp", strconv.FormatInt(ts, 10))
	req.Header.Set("x-mcloud-agent-signature", sig)
	client := http.Client{}
	if s.Client != nil {
		client = *s.Client
	}
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	res, err := client.Do(req)
	if err != nil {
		return errors.New("could not reach the platform")
	}
	defer res.Body.Close()
	answer, _ := io.ReadAll(io.LimitReader(res.Body, 64*1024))
	if res.StatusCode != 200 {
		return fmt.Errorf("the platform answered HTTP %d", res.StatusCode)
	}
	if s.OnResponse != nil {
		s.OnResponse(answer)
	}
	if s.OnRelayURL != nil {
		var a struct {
			RelayURL string `json:"relayUrl"`
		}
		if json.Unmarshal(answer, &a) == nil && a.RelayURL != "" {
			s.OnRelayURL(a.RelayURL)
		}
	}
	return nil
}

// Run beats now and then every interval until ctx ends.
func (s *Sender) Run(ctx context.Context, interval time.Duration) {
	t := time.NewTicker(interval)
	defer t.Stop()
	for {
		if err := s.Beat(ctx); err != nil && ctx.Err() == nil {
			s.report(err)
		}
		select {
		case <-t.C:
		case <-ctx.Done():
			return
		}
	}
}
