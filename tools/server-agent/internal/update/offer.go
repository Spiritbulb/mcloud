package update

import (
	"crypto/ed25519"
	"encoding/base64"
	"encoding/json"
	"strings"
)

const OfferProtocol = "mcloud-agent-update-v1"

// Offer is an update the platform offers in its heartbeat answer, signed with its Ed25519 key.
type Offer struct {
	Request
	Signature string `json:"signature"`
}

func OfferCanonical(serverUUID string, r Request) string {
	return strings.Join([]string{OfferProtocol, serverUUID, r.Version, r.URL, r.SHA256}, "\n")
}

// VerifyOffer checks the offer against the platform keys the agent trusts.
func VerifyOffer(keys []ed25519.PublicKey, serverUUID string, o Offer) bool {
	sig, err := base64.RawURLEncoding.DecodeString(strings.TrimRight(o.Signature, "="))
	if err != nil {
		return false
	}
	msg := []byte(OfferCanonical(serverUUID, o.Request))
	for _, k := range keys {
		if len(k) == ed25519.PublicKeySize && ed25519.Verify(k, msg, sig) {
			return true
		}
	}
	return false
}

// OfferFromHeartbeat reads {"update": {...}} from the platform's heartbeat answer, or nil.
func OfferFromHeartbeat(body []byte) *Offer {
	var v struct {
		Update *Offer `json:"update"`
	}
	if json.Unmarshal(body, &v) != nil {
		return nil
	}
	return v.Update
}
