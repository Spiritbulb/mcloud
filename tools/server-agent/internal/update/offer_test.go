package update

import (
	"crypto/ed25519"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/protocol"
)

type updateVectors struct {
	PublicKeyPEM string `json:"publicKeyPem"`
	ServerUUID   string `json:"serverUuid"`
	Canonical    string `json:"canonical"`
	Offer        Offer  `json:"offer"`
	VersionCases []struct {
		A     string `json:"a"`
		B     string `json:"b"`
		Newer bool   `json:"newer"`
	} `json:"versionCases"`
}

func readUpdateVectors(t *testing.T) updateVectors {
	b, err := os.ReadFile(filepath.Join("..", "..", "..", "..", "packages", "agent-protocol", "vectors", "update.json"))
	if err != nil {
		t.Fatal(err)
	}
	var v updateVectors
	if err := json.Unmarshal(b, &v); err != nil {
		t.Fatal(err)
	}
	return v
}

func TestVersionCasesMatchThePlatform(t *testing.T) {
	for _, c := range readUpdateVectors(t).VersionCases {
		if got := Newer(c.A, c.B); got != c.Newer {
			t.Errorf("Newer(%s, %s) = %v, platform says %v", c.A, c.B, got, c.Newer)
		}
	}
}

func TestOfferSignedByThePlatformVerifies(t *testing.T) {
	v := readUpdateVectors(t)
	pub, err := protocol.ParsePublicKeyPEM(v.PublicKeyPEM)
	if err != nil {
		t.Fatal(err)
	}
	if got := OfferCanonical(v.ServerUUID, v.Offer.Request); got != v.Canonical {
		t.Fatalf("canonical %q", got)
	}
	keys := []ed25519.PublicKey{pub}
	if !VerifyOffer(keys, v.ServerUUID, v.Offer) {
		t.Fatal("platform offer does not verify")
	}
	bad := v.Offer
	bad.URL += "x"
	if VerifyOffer(keys, v.ServerUUID, bad) {
		t.Fatal("changed url verified")
	}
	if VerifyOffer(keys, "11aa11bb-2222-4333-8444-555566667777", v.Offer) {
		t.Fatal("offer for another server verified")
	}
	other, _, _ := ed25519.GenerateKey(nil)
	if VerifyOffer([]ed25519.PublicKey{other}, v.ServerUUID, v.Offer) {
		t.Fatal("verified with another key")
	}
}

func TestParseHeartbeatAnswer(t *testing.T) {
	if o := OfferFromHeartbeat([]byte(`{"ok":true}`)); o != nil {
		t.Fatal("no offer expected")
	}
	if o := OfferFromHeartbeat([]byte(`not json`)); o != nil {
		t.Fatal("no offer expected")
	}
	o := OfferFromHeartbeat([]byte(`{"ok":true,"update":{"version":"0.3.0","url":"https://x/a","sha256":"aa","signature":"sig"}}`))
	if o == nil || o.Version != "0.3.0" || o.Signature != "sig" {
		t.Fatalf("%+v", o)
	}
}
