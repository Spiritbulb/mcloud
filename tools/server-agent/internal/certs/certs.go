// Package certs owns the agent's self-signed TLS certificate. The platform pins it at enrolment,
// so after enrolment it is never regenerated.
package certs

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/pem"
	"errors"
	"math/big"
	"os"
	"path/filepath"
	"time"

	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/state"
)

// Ensure loads tls.key and tls.crt from dir, creating them first when missing and not yet enrolled.
func Ensure(dir string, enrolled bool) (tls.Certificate, string, error) {
	keyFile := filepath.Join(dir, "tls.key")
	certFile := filepath.Join(dir, "tls.crt")
	_, kerr := os.Stat(keyFile)
	_, cerr := os.Stat(certFile)
	if kerr != nil || cerr != nil {
		if enrolled {
			return tls.Certificate{}, "", &state.ConfigError{Msg: "certificate missing after enrolment; the platform will not trust a new one — reinstall the agent from the panel"}
		}
		if err := generate(dir, keyFile, certFile); err != nil {
			return tls.Certificate{}, "", err
		}
	}
	certPEM, err := os.ReadFile(certFile)
	if err != nil {
		return tls.Certificate{}, "", err
	}
	keyPEM, err := os.ReadFile(keyFile)
	if err != nil {
		return tls.Certificate{}, "", err
	}
	pair, err := tls.X509KeyPair(certPEM, keyPEM)
	if err != nil {
		return tls.Certificate{}, "", errors.New("the agent's certificate files are unreadable")
	}
	return pair, string(certPEM), nil
}

// generate makes an ECDSA P-256 certificate valid for 10 years. It is its own CA (as openssl req
// -x509 makes it) because the platform trusts exactly this certificate as the only root.
func generate(dir, keyFile, certFile string) error {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return err
	}
	serial, err := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 127))
	if err != nil {
		return err
	}
	now := time.Now()
	tmpl := &x509.Certificate{
		SerialNumber:          serial,
		Subject:               pkix.Name{CommonName: "mcloud-agent"},
		NotBefore:             now.Add(-time.Hour),
		NotAfter:              now.AddDate(10, 0, 0),
		KeyUsage:              x509.KeyUsageDigitalSignature | x509.KeyUsageCertSign,
		ExtKeyUsage:           []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
		BasicConstraintsValid: true,
		IsCA:                  true,
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &key.PublicKey, key)
	if err != nil {
		return err
	}
	keyDER, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		return err
	}
	if err := os.WriteFile(keyFile, pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: keyDER}), 0o600); err != nil {
		return err
	}
	if err := os.Chmod(keyFile, 0o600); err != nil {
		return err
	}
	return os.WriteFile(certFile, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), 0o644)
}
