// Package state reads and writes the agent's files in its state directory (mode 0700, files 0600):
// config.json (platform URL and the one-time token), state.json (server uuid and trusted platform
// keys, written once at enrolment), net.json (the month's traffic counter, rewritten every minute)
// and relay.json (the relay URL the platform gave the agent). Every write is atomic and fsynced, because losing state.json strands the server.
package state

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
)

type Config struct {
	PlatformURL string `json:"platformUrl"`
	EnrolToken  string `json:"enrolToken,omitempty"`
	// Protected names containers the panel may not stop, restart or remove, for ones started
	// outside Swarm. Edited by hand on the server; the install script keeps it across reinstalls.
	Protected []string `json:"protected,omitempty"`
}

type State struct {
	ServerUUID         string   `json:"serverUuid"`
	PlatformPublicKeys []string `json:"platformPublicKeys"`
}

type Net struct {
	Month         string `json:"month"`
	LastTx        int64  `json:"lastTx"`
	OutBytesMonth int64  `json:"outBytesMonth"`
}

// ExitConfig (EX_CONFIG) is the exit status for problems that restarting cannot fix. The systemd
// unit lists it in RestartPreventExitStatus.
const ExitConfig = 78

// ConfigError is a problem that needs someone to fix the agent's files.
type ConfigError struct{ Msg string }

func (e *ConfigError) Error() string { return e.Msg }

func ExitCodeFor(err error) int {
	var ce *ConfigError
	if errors.As(err, &ce) {
		return ExitConfig
	}
	return 1
}

// ExitCode is ExitCodeFor, except that a configuration error exits 1 while an update is on
// probation (update-pending exists): systemd then restarts the agent and the preflight script can
// count the failed start and roll back, instead of the new binary stopping for good.
func ExitCode(err error, updatePending bool) int {
	if updatePending {
		return 1
	}
	return ExitCodeFor(err)
}

var uuidRE = regexp.MustCompile(`(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

func configPath(dir string) string { return filepath.Join(dir, "config.json") }
func statePath(dir string) string  { return filepath.Join(dir, "state.json") }
func netPath(dir string) string    { return filepath.Join(dir, "net.json") }

// WriteAtomic writes JSON to a temp file, fsyncs it, renames it over the target, then fsyncs the
// directory.
func WriteAtomic(path string, v any) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	tmp := path + ".tmp"
	f, err := os.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o600)
	if err != nil {
		return err
	}
	if _, err := f.Write(b); err != nil {
		f.Close()
		return err
	}
	if err := f.Sync(); err != nil {
		f.Close()
		return err
	}
	if err := f.Close(); err != nil {
		return err
	}
	if err := os.Chmod(tmp, 0o600); err != nil {
		return err
	}
	if err := os.Rename(tmp, path); err != nil {
		return err
	}
	if d, err := os.Open(dir); err == nil {
		d.Sync() // some filesystems cannot fsync a directory; the rename is still atomic
		d.Close()
	}
	return nil
}

func readJSON(path string, v any) bool {
	b, err := os.ReadFile(path)
	if err != nil {
		return false
	}
	return json.Unmarshal(b, v) == nil
}

func LoadConfig(dir string) *Config {
	var c Config
	if !readJSON(configPath(dir), &c) || c.PlatformURL == "" {
		return nil
	}
	return &c
}

// LoadState returns the saved enrolment, or nil when there is none or it is unusable (logged).
func LoadState(dir string, logf func(string, ...any)) *State {
	b, err := os.ReadFile(statePath(dir))
	if err != nil {
		return nil
	}
	var raw struct {
		ServerUUID any `json:"serverUuid"`
		Keys       any `json:"platformPublicKeys"`
	}
	json.Unmarshal(b, &raw)
	uuid, _ := raw.ServerUUID.(string)
	list, _ := raw.Keys.([]any)
	keys := make([]string, 0, len(list))
	for _, k := range list {
		if s, ok := k.(string); ok && s != "" {
			keys = append(keys, s)
		}
	}
	if !uuidRE.MatchString(uuid) || len(list) == 0 || len(keys) != len(list) {
		logf("[mcloud-agent] %s is unreadable or incomplete (needs a server uuid and the platform keys); ignoring it", statePath(dir))
		return nil
	}
	return &State{ServerUUID: uuid, PlatformPublicKeys: keys}
}

// SaveState is called at enrolment only.
func SaveState(dir string, s State) error { return WriteAtomic(statePath(dir), s) }

func validNet(n *Net) bool { return n != nil && n.Month != "" }

// LoadNet reads net.json or, once, the net field an older agent kept in state.json.
func LoadNet(dir string) *Net {
	var raw map[string]any
	if readJSON(netPath(dir), &raw) {
		if n := netFrom(raw); n != nil {
			return n
		}
	}
	var legacy struct {
		Net map[string]any `json:"net"`
	}
	if readJSON(statePath(dir), &legacy) && legacy.Net != nil {
		return netFrom(legacy.Net)
	}
	return nil
}

func netFrom(m map[string]any) *Net {
	month, ok1 := m["month"].(string)
	last, ok2 := m["lastTx"].(float64)
	out, ok3 := m["outBytesMonth"].(float64)
	if !ok1 || !ok2 || !ok3 {
		return nil
	}
	return &Net{Month: month, LastTx: int64(last), OutBytesMonth: int64(out)}
}

func SaveNet(dir string, n Net) error { return WriteAtomic(netPath(dir), n) }

// ClearToken removes the single-use enrolment token from config.json, keeping the platform URL.
func ClearToken(dir string) error {
	c := LoadConfig(dir)
	if c == nil {
		return nil
	}
	return WriteAtomic(configPath(dir), Config{PlatformURL: c.PlatformURL})
}

// StartupPlan: serve with saved state, enrol with a token, otherwise nothing to do.
func StartupPlan(c *Config, s *State) string {
	switch {
	case s != nil:
		return "serve"
	case c != nil && c.EnrolToken != "":
		return "enrol"
	}
	return "nothing"
}

func relayPath(dir string) string { return filepath.Join(dir, "relay.json") }

type relayFile struct {
	RelayURL string `json:"relayUrl"`
}

// LoadRelay returns the relay URL the platform last gave the agent, or "" when there is none yet.
// It lives in its own file because state.json is written once, at enrolment.
func LoadRelay(dir string) string {
	var r relayFile
	if !readJSON(relayPath(dir), &r) {
		return ""
	}
	return r.RelayURL
}

func SaveRelay(dir, url string) error { return WriteAtomic(relayPath(dir), relayFile{RelayURL: url}) }
