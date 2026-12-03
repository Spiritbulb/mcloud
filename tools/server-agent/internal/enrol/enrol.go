// Package enrol trades the one-time token for the server uuid and the platform's public keys.
// Errors carry the HTTP status at most: never the token or the response body.
package enrol

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"time"

	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/protocol"
)

type Options struct {
	PlatformURL string
	Token       string
	CertPEM     string
	Version     string
	// Client defaults to a fresh client. Redirects are always refused: one would re-send the token.
	Client *http.Client
}

var uuidRE = regexp.MustCompile(`(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

var errMalformed = errors.New("enrolment response was malformed")

func parseResponse(b []byte) (protocol.EnrolResponse, error) {
	var raw struct {
		ServerUUID string `json:"serverUuid"`
		PublicKeys []any  `json:"publicKeys"`
		RelayURL   string `json:"relayUrl"`
	}
	if json.Unmarshal(b, &raw) != nil || !uuidRE.MatchString(raw.ServerUUID) || len(raw.PublicKeys) == 0 {
		return protocol.EnrolResponse{}, errMalformed
	}
	keys := make([]string, 0, len(raw.PublicKeys))
	for _, k := range raw.PublicKeys {
		s, ok := k.(string)
		if !ok {
			return protocol.EnrolResponse{}, errMalformed
		}
		if _, err := protocol.ParsePublicKeyPEM(s); err != nil {
			return protocol.EnrolResponse{}, errMalformed
		}
		keys = append(keys, s)
	}
	return protocol.EnrolResponse{ServerUUID: raw.ServerUUID, PublicKeys: keys, RelayURL: raw.RelayURL}, nil
}

// Once makes one enrolment attempt.
func Once(ctx context.Context, o Options) (protocol.EnrolResponse, error) {
	base, err := url.Parse(o.PlatformURL)
	if err != nil || base.Host == "" {
		return protocol.EnrolResponse{}, errors.New("platformUrl is not a valid URL")
	}
	if base.Scheme != "https" {
		return protocol.EnrolResponse{}, errors.New("platformUrl must use https")
	}
	target := base.ResolveReference(&url.URL{Path: "/api/agent/enrol"})
	body, _ := json.Marshal(protocol.EnrolRequest{Token: o.Token, CertPEM: o.CertPEM, Version: o.Version})

	client := http.Client{Timeout: 30 * time.Second}
	if o.Client != nil {
		client = *o.Client
		client.Timeout = 30 * time.Second
	}
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }

	req, err := http.NewRequestWithContext(ctx, "POST", target.String(), bytes.NewReader(body))
	if err != nil {
		return protocol.EnrolResponse{}, errors.New("could not build the enrolment request")
	}
	req.Header.Set("content-type", "application/json")
	res, err := client.Do(req)
	if err != nil {
		return protocol.EnrolResponse{}, errors.New("could not reach the platform")
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(res.Body, 64*1024))
	switch {
	case res.StatusCode >= 300 && res.StatusCode < 400:
		return protocol.EnrolResponse{}, fmt.Errorf("the platform answered with a redirect (HTTP %d); refusing to follow it", res.StatusCode)
	case res.StatusCode == 401:
		return protocol.EnrolResponse{}, errors.New("the platform refused the enrolment token (already used or expired); a new token is needed in /var/lib/mcloud/agent/config.json")
	case res.StatusCode != 200:
		return protocol.EnrolResponse{}, fmt.Errorf("enrolment refused with HTTP %d", res.StatusCode)
	}
	return parseResponse(b)
}

// UntilDone retries with a backoff from 5 s doubling to 5 minutes, re-reading the token before each
// attempt so a fresh one in config.json is picked up. It returns an error only when ctx ends.
func UntilDone(ctx context.Context, o Options, sleep func(time.Duration), logf func(string, ...any), readToken func() string) (protocol.EnrolResponse, error) {
	delay := 5 * time.Second
	for {
		if readToken != nil {
			if t := readToken(); t != "" {
				o.Token = t
			}
		}
		res, err := Once(ctx, o)
		if err == nil {
			return res, nil
		}
		if ctx.Err() != nil {
			return protocol.EnrolResponse{}, ctx.Err()
		}
		logf("%s; retrying in %s", err.Error(), delay)
		sleep(delay)
		if ctx.Err() != nil {
			return protocol.EnrolResponse{}, ctx.Err()
		}
		delay = min(delay*2, 5*time.Minute)
	}
}
