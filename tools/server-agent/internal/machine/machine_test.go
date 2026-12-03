package machine

import (
	"errors"
	"net"
	"testing"
)

type fakeHost struct {
	hostname string
	files    map[string]string
	cpus     int
	addrs    []Addr
	addrErr  error
}

func (f fakeHost) Hostname() (string, error) {
	if f.hostname == "" {
		return "", errors.New("no hostname")
	}
	return f.hostname, nil
}

func (f fakeHost) ReadFile(path string) ([]byte, error) {
	s, ok := f.files[path]
	if !ok {
		return nil, errors.New("missing " + path)
	}
	return []byte(s), nil
}

func (f fakeHost) NumCPU() int            { return f.cpus }
func (f fakeHost) GOOS() string           { return "linux" }
func (f fakeHost) Addrs() ([]Addr, error) { return f.addrs, f.addrErr }

func addr(iface, ip string) Addr { return Addr{Interface: iface, IP: net.ParseIP(ip)} }

func TestReadReportsTheHost(t *testing.T) {
	h := fakeHost{
		hostname: "reverb",
		files: map[string]string{
			"/etc/os-release": "NAME=\"Ubuntu\"\nPRETTY_NAME=\"Ubuntu 24.04.1 LTS\"\nID=ubuntu\n",
			"/proc/meminfo":   "MemTotal:       16384000 kB\nMemFree:  1 kB\n",
		},
		cpus: 8,
		addrs: []Addr{
			addr("lo", "127.0.0.1"),
			addr("docker0", "172.17.0.1"),
			addr("br-1a2b3c", "172.18.0.1"),
			addr("veth12ab", "169.254.3.4"),
			addr("enp3s0", "fe80::1"),
			addr("enp3s0", "192.168.1.20"),
			addr("wlan0", "192.168.1.21"),
		},
	}
	got := Read(h)
	if got.Hostname != "reverb" || got.OS != "Ubuntu 24.04.1 LTS" || got.Cores != 8 ||
		got.MemoryBytes != 16384000*1024 || got.IP != "192.168.1.20" {
		t.Fatalf("%+v", got)
	}
}

func TestReadFallsBackWhenFactsAreMissing(t *testing.T) {
	got := Read(fakeHost{cpus: 2, addrs: []Addr{addr("lo", "127.0.0.1"), addr("docker0", "172.17.0.1")}})
	if got.Hostname != "" || got.OS != "linux" || got.Cores != 2 || got.MemoryBytes != 0 || got.IP != "" {
		t.Fatalf("%+v", got)
	}
	if Read(fakeHost{addrErr: errors.New("boom")}).IP != "" {
		t.Fatal("an address error must leave the IP out")
	}
}

func TestPrettyName(t *testing.T) {
	for in, want := range map[string]string{
		"PRETTY_NAME=\"Debian GNU/Linux 12 (bookworm)\"\n": "Debian GNU/Linux 12 (bookworm)",
		"PRETTY_NAME='Alpine Linux v3.20'":                 "Alpine Linux v3.20",
		"PRETTY_NAME=Arch Linux\n":                         "Arch Linux",
		"# PRETTY_NAME=\"no\"\nNAME=x":                     "",
		"PRETTY_NAME=\"\"":                                 "",
	} {
		if got := PrettyName(in); got != want {
			t.Errorf("PrettyName(%q) = %q, want %q", in, got, want)
		}
	}
}
