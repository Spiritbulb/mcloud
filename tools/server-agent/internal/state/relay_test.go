package state

import (
	"os"
	"path/filepath"
	"testing"
)

func TestRelayURLFileRoundTrip(t *testing.T) {
	dir := t.TempDir()
	if got := LoadRelay(dir); got != "" {
		t.Fatalf("no file: %q", got)
	}
	if err := SaveRelay(dir, "https://relay.mcloud.co.ke"); err != nil {
		t.Fatal(err)
	}
	if got := LoadRelay(dir); got != "https://relay.mcloud.co.ke" {
		t.Fatalf("got %q", got)
	}
	fi, _ := os.Stat(filepath.Join(dir, "relay.json"))
	if fi.Mode().Perm() != 0o600 {
		t.Fatalf("mode %v", fi.Mode().Perm())
	}
	if v := read(t, filepath.Join(dir, "relay.json")); v["relayUrl"] != "https://relay.mcloud.co.ke" {
		t.Fatalf("json: %v", v)
	}
	os.WriteFile(filepath.Join(dir, "relay.json"), []byte("not json"), 0o600)
	if got := LoadRelay(dir); got != "" {
		t.Fatalf("garbage: %q", got)
	}
}
