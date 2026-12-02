package certs

import (
	"crypto/x509"
	"encoding/pem"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestCreatesA10YearCertificateAndReusesIt(t *testing.T) {
	dir := t.TempDir()
	_, certPEM, err := Ensure(dir, false)
	if err != nil {
		t.Fatal(err)
	}
	block, _ := pem.Decode([]byte(certPEM))
	c, err := x509.ParseCertificate(block.Bytes)
	if err != nil {
		t.Fatal(err)
	}
	if c.Subject.CommonName != "mcloud-agent" || c.NotAfter.Before(time.Now().AddDate(9, 11, 0)) {
		t.Fatalf("cn=%s notAfter=%v", c.Subject.CommonName, c.NotAfter)
	}
	fi, _ := os.Stat(filepath.Join(dir, "tls.key"))
	if fi.Mode().Perm() != 0o600 {
		t.Fatalf("key mode %v", fi.Mode().Perm())
	}
	_, again, err := Ensure(dir, true)
	if err != nil || again != certPEM {
		t.Fatal("certificate was not reused")
	}
}

func TestRefusesToCreateACertificateAfterEnrolment(t *testing.T) {
	if _, _, err := Ensure(t.TempDir(), true); err == nil {
		t.Fatal("expected a config error")
	}
}
