package protocol

import (
	"crypto/ecdsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"testing"
)

type relayVectors struct {
	Connect struct {
		PublicKeyPEM string `json:"publicKeyPem"`
		ServerID     string `json:"serverId"`
		Timestamp    int64  `json:"timestamp"`
		Canonical    string `json:"canonical"`
		Signature    string `json:"signature"`
	} `json:"connect"`
	Reply struct {
		PublicKeyPEM string `json:"publicKeyPem"`
		ServerID     string `json:"serverId"`
		Nonce        string `json:"nonce"`
		Status       int    `json:"status"`
		Body         string `json:"body"`
		Canonical    string `json:"canonical"`
		Signature    string `json:"signature"`
	} `json:"reply"`
}

func readRelay(t *testing.T) relayVectors {
	t.Helper()
	var v relayVectors
	readVectors(t, "relay.json", &v)
	return v
}

func verifyECDSA(t *testing.T, pubPEM, canonical, sig string) bool {
	t.Helper()
	block, _ := pem.Decode([]byte(pubPEM))
	k, err := x509.ParsePKIXPublicKey(block.Bytes)
	if err != nil {
		t.Fatal(err)
	}
	raw, err := base64.RawURLEncoding.DecodeString(sig)
	if err != nil {
		return false
	}
	sum := sha256.Sum256([]byte(canonical))
	return ecdsa.VerifyASN1(k.(*ecdsa.PublicKey), sum[:], raw)
}

func TestConnectCanonicalVector(t *testing.T) {
	v := readRelay(t).Connect
	if got := ConnectCanonical(v.ServerID, v.Timestamp); got != v.Canonical {
		t.Fatalf("connect canonical %q, want %q", got, v.Canonical)
	}
}

func TestReplyCanonicalVector(t *testing.T) {
	v := readRelay(t).Reply
	body, err := base64.StdEncoding.DecodeString(v.Body)
	if err != nil {
		t.Fatal(err)
	}
	if got := ReplyCanonical(v.ServerID, v.Nonce, v.Status, body); got != v.Canonical {
		t.Fatalf("reply canonical %q, want %q", got, v.Canonical)
	}
}

func TestReplyVectorVerifies(t *testing.T) {
	r := readRelay(t)
	if !verifyECDSA(t, r.Connect.PublicKeyPEM, r.Connect.Canonical, r.Connect.Signature) {
		t.Fatal("the connect signature does not verify over the connect canonical string")
	}
	if !verifyECDSA(t, r.Reply.PublicKeyPEM, r.Reply.Canonical, r.Reply.Signature) {
		t.Fatal("the reply signature does not verify over the reply canonical string")
	}
	if verifyECDSA(t, r.Reply.PublicKeyPEM, ReplyCanonical(r.Reply.ServerID, r.Reply.Nonce, 500, nil), r.Reply.Signature) {
		t.Fatal("a different status must not verify")
	}
}

func TestRelayFrameJSONTags(t *testing.T) {
	req := RelayRequest{ID: "r1", Method: "GET", Path: "/v1/health", Headers: map[string]string{"a": "b"}, Body: "", TimeoutMs: 5000}
	b, err := json.Marshal(RelayFrame{Type: "request", Request: &req})
	if err != nil {
		t.Fatal(err)
	}
	want := `{"type":"request","request":{"id":"r1","method":"GET","path":"/v1/health","headers":{"a":"b"},"body":"","timeoutMs":5000}}`
	if string(b) != want {
		t.Fatalf("got %s, want %s", b, want)
	}
	b, _ = json.Marshal(RelayFrame{Type: "ping"})
	if string(b) != `{"type":"ping"}` {
		t.Fatalf("ping marshals as %s", b)
	}
}

func TestChunkFrameAlwaysCarriesSeqAndLast(t *testing.T) {
	const wire = `{"type":"chunk","id":"r1","seq":0,"last":false,"data":"AA=="}`
	b, err := json.Marshal(RelayFrame{Type: "chunk", RelayChunk: &RelayChunk{ID: "r1", Seq: 0, Last: false, Data: "AA=="}})
	if err != nil {
		t.Fatal(err)
	}
	if string(b) != wire {
		t.Fatalf("got %s, want %s", b, wire)
	}
	var f RelayFrame
	if err := json.Unmarshal([]byte(wire), &f); err != nil {
		t.Fatal(err)
	}
	if f.Type != "chunk" || f.RelayChunk == nil || f.ID != "r1" || f.Seq != 0 || f.Last || f.Data != "AA==" {
		t.Fatalf("round trip lost fields: %+v", f)
	}
	again, _ := json.Marshal(f)
	if string(again) != wire {
		t.Fatalf("re-marshal %s, want %s", again, wire)
	}
}
