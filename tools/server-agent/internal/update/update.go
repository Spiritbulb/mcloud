// Package update replaces the agent's binary when the platform asks (POST /v1/update) and lets the
// preflight script roll it back if the new one never starts (docs/server-agent.md, "Self-update").
// The platform pins the hash; the agent refuses anything that does not match it.
package update

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/api"
)

// MaxBinaryBytes caps a download; the release binary is about 8 MB.
const MaxBinaryBytes = 50 << 20

type Request struct {
	Version string `json:"version"`
	URL     string `json:"url"`
	SHA256  string `json:"sha256"`
}

type Paths struct {
	Binary, New, Previous string
	StateDir, Marker      string
	// Rejected lists the sha256 of binaries the preflight script rolled back, one per line.
	Rejected string
}

func PathsIn(binary, stateDir string) Paths {
	return Paths{
		Binary: binary, New: binary + ".new", Previous: binary + ".previous",
		StateDir: stateDir, Marker: filepath.Join(stateDir, "update-pending"),
		Rejected: filepath.Join(stateDir, "update-rejected"),
	}
}

// applying lets one update run at a time, whether it came from the panel or a heartbeat offer.
var applying sync.Mutex

// Rejected reports whether a binary with this hash was rolled back here before. Such a release is
// never installed again from an offer: it would crash, roll back and be offered again, forever.
func Rejected(p Paths, sha256 string) bool {
	b, err := os.ReadFile(p.Rejected)
	if err != nil {
		return false
	}
	for _, line := range strings.Split(string(b), "\n") {
		if strings.TrimSpace(line) == sha256 {
			return true
		}
	}
	return false
}

// PreflightScript is installed next to the agent; the agent offers updates only when it is there,
// because without it a broken update could not be rolled back.
const PreflightScript = "/usr/local/lib/mcloud/agent-preflight.sh"

var (
	hashRE = regexp.MustCompile(`^[0-9a-f]{64}$`)
	// Dotted numbers with an optional semver pre-release (0.5.0-rc.1), as semantic-release cuts them on staging.
	versionRE = regexp.MustCompile(`^(\d+(?:\.\d+)*)(?:-([0-9A-Za-z]+(?:\.[0-9A-Za-z]+)*))?$`)
	numericRE = regexp.MustCompile(`^\d+$`)
	errFailed = &api.HTTPError{Status: 502, Code: "internal", Message: "Couldn't download the agent update."}
)

// Newer reports whether version a is newer than b, by semver precedence: 0.5.0-rc.1 > 0.4.0,
// 0.5.0-rc.2 > 0.5.0-rc.1, 0.5.0 > 0.5.0-rc.9. Anything that isn't a version (such as "dev") is never
// newer, and any real version is newer than "dev". The platform's isNewerVersion follows the same
// table (vectors/update.json).
func Newer(a, b string) bool {
	ma := versionRE.FindStringSubmatch(a)
	if ma == nil {
		return false
	}
	mb := versionRE.FindStringSubmatch(b)
	if mb == nil {
		return true
	}
	if c := compareNumbers(strings.Split(ma[1], "."), strings.Split(mb[1], ".")); c != 0 {
		return c > 0
	}
	switch {
	case ma[2] == "":
		return mb[2] != "" // a release is newer than its own pre-releases
	case mb[2] == "":
		return false
	}
	return comparePrerelease(strings.Split(ma[2], "."), strings.Split(mb[2], ".")) > 0
}

func compareNumbers(a, b []string) int {
	for i := 0; i < max(len(a), len(b)); i++ {
		var x, y int
		if i < len(a) {
			x, _ = strconv.Atoi(a[i])
		}
		if i < len(b) {
			y, _ = strconv.Atoi(b[i])
		}
		if x != y {
			if x > y {
				return 1
			}
			return -1
		}
	}
	return 0
}

// comparePrerelease follows semver: numeric identifiers compare as numbers and rank below text ones,
// and a shorter list ranks below a longer one that shares its prefix.
func comparePrerelease(a, b []string) int {
	for i := 0; i < max(len(a), len(b)); i++ {
		if i >= len(a) {
			return -1
		}
		if i >= len(b) {
			return 1
		}
		x, y := a[i], b[i]
		xn, yn := numericRE.MatchString(x), numericRE.MatchString(y)
		switch {
		case xn && yn:
			if c := compareNumbers([]string{x}, []string{y}); c != 0 {
				return c
			}
		case xn != yn:
			if xn {
				return -1
			}
			return 1
		case x != y:
			if x > y {
				return 1
			}
			return -1
		}
	}
	return 0
}

func download(ctx context.Context, req Request, dest string, client *http.Client) error {
	c := http.Client{Timeout: 5 * time.Minute}
	if client != nil {
		c = *client
	}
	c.CheckRedirect = func(r *http.Request, via []*http.Request) error {
		if r.URL.Scheme != "https" || len(via) > 5 {
			return errors.New("refusing a redirect that is not https")
		}
		return nil
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()
	r, err := http.NewRequestWithContext(ctx, "GET", req.URL, nil)
	if err != nil {
		return errFailed
	}
	res, err := c.Do(r)
	if err != nil {
		return errFailed
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return errFailed
	}
	f, err := os.OpenFile(dest, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o700)
	if err != nil {
		return err
	}
	h := sha256.New()
	n, err := io.Copy(io.MultiWriter(f, h), io.LimitReader(res.Body, MaxBinaryBytes+1))
	if err == nil {
		err = f.Sync()
	}
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err != nil || n > MaxBinaryBytes || hex.EncodeToString(h.Sum(nil)) != req.SHA256 {
		return errFailed
	}
	return os.Chmod(dest, 0o755)
}

// Apply downloads, checks and installs the new binary, keeping the current one as .previous and
// writing the marker the preflight script counts. The running process keeps its old file open; the
// caller exits afterwards so systemd starts the new one. On any failure the binary is untouched.
func Apply(ctx context.Context, req Request, ownVersion string, p Paths, client *http.Client) error {
	u, err := url.Parse(req.URL)
	if err != nil || u.Scheme != "https" || u.Host == "" {
		return api.Invalid("The update URL must be https.")
	}
	if !hashRE.MatchString(req.SHA256) {
		return api.Invalid("The update hash must be 64 lowercase hex characters.")
	}
	if !Newer(req.Version, ownVersion) {
		return api.Conflict("This agent is already on that version or newer.")
	}
	if Rejected(p, req.SHA256) {
		return api.Conflict("This version failed to start on this server before and was rolled back. Reinstall the agent to try it again.")
	}
	if !applying.TryLock() {
		return api.Conflict("An agent update is already in progress.")
	}
	defer applying.Unlock()
	if err := download(ctx, req, p.New, client); err != nil {
		os.Remove(p.New)
		return err
	}
	if err := os.Rename(p.Binary, p.Previous); err != nil {
		os.Remove(p.New)
		return err
	}
	if err := os.Rename(p.New, p.Binary); err != nil {
		os.Rename(p.Previous, p.Binary)
		os.Remove(p.New)
		return err
	}
	if d, err := os.Open(filepath.Dir(p.Binary)); err == nil {
		d.Sync()
		d.Close()
	}
	tmp := p.Marker + ".tmp"
	if err := os.WriteFile(tmp, []byte("0\n"), 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, p.Marker)
}

// ConfirmHealthy is called once the new binary has run for a while: it is good, so stop counting.
func ConfirmHealthy(p Paths) { os.Remove(p.Marker) }

// Available reports whether this host can take updates (the rollback script is installed).
func Available() bool {
	_, err := os.Stat(PreflightScript)
	return err == nil
}

// Route serves POST /v1/update. onApplied runs after a successful update; the caller restarts the
// agent once the 202 has been sent.
func Route(ownVersion string, p Paths, client *http.Client, onApplied func()) func(context.Context, string, string, url.Values, []byte) (*api.Result, error) {
	return func(ctx context.Context, method, path string, _ url.Values, body []byte) (*api.Result, error) {
		if path != "/v1/update" || method != "POST" {
			return nil, nil
		}
		var req Request
		if err := jsonStrict(body, &req); err != nil {
			return nil, api.Invalid("The request must be {version, url, sha256}.")
		}
		if err := Apply(ctx, req, ownVersion, p, client); err != nil {
			return nil, err
		}
		onApplied()
		return &api.Result{Status: 202}, nil
	}
}
