package state

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const uuid = "00aa11bb-2222-4333-8444-555566667777"

func read(t *testing.T, p string) map[string]any {
	t.Helper()
	b, err := os.ReadFile(p)
	if err != nil {
		t.Fatal(err)
	}
	var v map[string]any
	json.Unmarshal(b, &v)
	return v
}

func TestStateRoundTripsWithMode0600(t *testing.T) {
	dir := t.TempDir()
	s := State{ServerUUID: uuid, PlatformPublicKeys: []string{"KEY"}}
	if err := SaveState(dir, s); err != nil {
		t.Fatal(err)
	}
	got := LoadState(dir, t.Logf)
	if got == nil || got.ServerUUID != uuid || got.PlatformPublicKeys[0] != "KEY" {
		t.Fatalf("got %+v", got)
	}
	fi, _ := os.Stat(filepath.Join(dir, "state.json"))
	if fi.Mode().Perm() != 0o600 {
		t.Fatalf("mode %v", fi.Mode().Perm())
	}
	if v := read(t, filepath.Join(dir, "state.json")); v["serverUuid"] != uuid || v["platformPublicKeys"] == nil {
		t.Fatalf("json keys: %v", v)
	}
}

func TestNetGoesToNetJSONAndNeverRewritesState(t *testing.T) {
	dir := t.TempDir()
	SaveState(dir, State{ServerUUID: uuid, PlatformPublicKeys: []string{"KEY"}})
	before, _ := os.ReadFile(filepath.Join(dir, "state.json"))
	n := Net{Month: "2026-12", LastTx: 10, OutBytesMonth: 5}
	if err := SaveNet(dir, n); err != nil {
		t.Fatal(err)
	}
	after, _ := os.ReadFile(filepath.Join(dir, "state.json"))
	if string(before) != string(after) {
		t.Fatal("state.json changed")
	}
	if got := LoadNet(dir); got == nil || *got != n {
		t.Fatalf("got %+v", got)
	}
	if v := read(t, filepath.Join(dir, "net.json")); v["month"] != "2026-12" || v["outBytesMonth"] != float64(5) {
		t.Fatalf("net.json %v", v)
	}
}

func TestLegacyNetFieldSeedsTheCounterOnce(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "state.json"), []byte(`{"serverUuid":"`+uuid+`","platformPublicKeys":["K"],"net":{"month":"2026-11","lastTx":7,"outBytesMonth":3}}`), 0o600)
	if got := LoadNet(dir); got == nil || got.OutBytesMonth != 3 || got.LastTx != 7 {
		t.Fatalf("got %+v", got)
	}
	SaveNet(dir, Net{Month: "2026-11", LastTx: 9, OutBytesMonth: 5})
	if got := LoadNet(dir); got.OutBytesMonth != 5 {
		t.Fatalf("net.json should win: %+v", got)
	}
}

func TestLoadNetNilWhenMissingOrMalformed(t *testing.T) {
	dir := t.TempDir()
	if LoadNet(dir) != nil {
		t.Fatal("expected nil")
	}
	os.WriteFile(filepath.Join(dir, "net.json"), []byte(`{"month":5}`), 0o600)
	if LoadNet(dir) != nil {
		t.Fatal("expected nil for malformed")
	}
}

func TestLoadStateRefusesUnusableFilesAndSaysSo(t *testing.T) {
	for name, body := range map[string]string{
		"not json":   "{",
		"no uuid":    `{"platformPublicKeys":["K"]}`,
		"bad uuid":   `{"serverUuid":"x","platformPublicKeys":["K"]}`,
		"no keys":    `{"serverUuid":"` + uuid + `","platformPublicKeys":[]}`,
		"empty key":  `{"serverUuid":"` + uuid + `","platformPublicKeys":[""]}`,
		"keys wrong": `{"serverUuid":"` + uuid + `","platformPublicKeys":[5]}`,
	} {
		dir := t.TempDir()
		os.WriteFile(filepath.Join(dir, "state.json"), []byte(body), 0o600)
		var logged []string
		if s := LoadState(dir, func(f string, a ...any) { logged = append(logged, f) }); s != nil {
			t.Errorf("%s: accepted %+v", name, s)
		}
		if len(logged) != 1 {
			t.Errorf("%s: expected one log line, got %v", name, logged)
		}
	}
	if LoadState(t.TempDir(), t.Logf) != nil {
		t.Fatal("missing file should be nil")
	}
}

func TestWriteAtomicLeavesNoTempFile(t *testing.T) {
	dir := t.TempDir()
	p := filepath.Join(dir, "x.json")
	WriteAtomic(p, map[string]int{"a": 1})
	WriteAtomic(p, map[string]int{"a": 2})
	if v := read(t, p); v["a"] != float64(2) {
		t.Fatalf("%v", v)
	}
	entries, _ := os.ReadDir(dir)
	if len(entries) != 1 {
		t.Fatalf("leftover files: %v", entries)
	}
}

func TestClearTokenKeepsPlatformURL(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "config.json"), []byte(`{"platformUrl":"https://p.example","enrolToken":"secret"}`), 0o600)
	c := LoadConfig(dir)
	if c == nil || c.EnrolToken != "secret" {
		t.Fatalf("%+v", c)
	}
	if err := ClearToken(dir); err != nil {
		t.Fatal(err)
	}
	b, _ := os.ReadFile(filepath.Join(dir, "config.json"))
	if strings.Contains(string(b), "secret") || LoadConfig(dir).PlatformURL != "https://p.example" {
		t.Fatalf("%s", b)
	}
	SaveState(dir, State{ServerUUID: uuid, PlatformPublicKeys: []string{"K"}})
	s, _ := os.ReadFile(filepath.Join(dir, "state.json"))
	if strings.Contains(string(s), "secret") {
		t.Fatal("token in state.json")
	}
}

func TestStartupPlan(t *testing.T) {
	st := &State{ServerUUID: uuid, PlatformPublicKeys: []string{"K"}}
	cases := []struct {
		c    *Config
		s    *State
		want string
	}{
		{nil, st, "serve"},
		{&Config{PlatformURL: "x", EnrolToken: "t"}, st, "serve"},
		{&Config{PlatformURL: "x", EnrolToken: "t"}, nil, "enrol"},
		{&Config{PlatformURL: "x"}, nil, "nothing"},
		{nil, nil, "nothing"},
	}
	for _, c := range cases {
		if got := StartupPlan(c.c, c.s); got != c.want {
			t.Errorf("got %s want %s", got, c.want)
		}
	}
}

func TestConfigProblemsExit78(t *testing.T) {
	if ExitCodeFor(&ConfigError{"x"}) != 78 || ExitConfig != 78 {
		t.Fatal("config errors must exit 78")
	}
	if ExitCodeFor(errors.New("other")) != 1 {
		t.Fatal("other errors exit 1")
	}
}

// Finding 5: while an update is on probation, a config error must let systemd restart the agent, so
// the preflight script can count the failed start and roll back.
func TestExitCodeWhileAnUpdateIsPending(t *testing.T) {
	if ExitCode(&ConfigError{"x"}, true) != 1 {
		t.Fatal("a pending update must not exit 78")
	}
	if ExitCode(&ConfigError{"x"}, false) != 78 {
		t.Fatal("without an update, config errors exit 78")
	}
	if ExitCode(errors.New("other"), true) != 1 {
		t.Fatal("other errors exit 1")
	}
}
