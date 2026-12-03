// Package machine reports what the host is (hostname, OS, cores, memory, address) for the health
// answer. The panel shows these for own servers, which have no UpCloud record. Host access goes
// through Host so tests never read the real machine.
package machine

import (
	"net"
	"os"
	"regexp"
	"runtime"
	"strconv"
	"strings"

	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/protocol"
)

// Addr is one address on one network interface.
type Addr struct {
	Interface string
	IP        net.IP
}

// Host is the part of the machine Read looks at.
type Host interface {
	Hostname() (string, error)
	ReadFile(path string) ([]byte, error)
	NumCPU() int
	GOOS() string
	Addrs() ([]Addr, error)
}

// Read gathers the facts; a fact it cannot read is left empty (zero) rather than failing health.
func Read(h Host) protocol.Machine {
	m := protocol.Machine{Cores: h.NumCPU()}
	m.Hostname, _ = h.Hostname()
	if b, err := h.ReadFile("/etc/os-release"); err == nil {
		m.OS = PrettyName(string(b))
	}
	if m.OS == "" {
		m.OS = h.GOOS()
	}
	if b, err := h.ReadFile("/proc/meminfo"); err == nil {
		m.MemoryBytes = memTotal(string(b))
	}
	if addrs, err := h.Addrs(); err == nil {
		m.IP = pickIPv4(addrs)
	}
	return m
}

var prettyRE = regexp.MustCompile(`(?m)^PRETTY_NAME=(.*)$`)

// PrettyName is os-release's PRETTY_NAME, unquoted, or "" when it has none.
func PrettyName(osRelease string) string {
	m := prettyRE.FindStringSubmatch(osRelease)
	if m == nil {
		return ""
	}
	v := strings.TrimSpace(m[1])
	if len(v) >= 2 && (v[0] == '"' || v[0] == '\'') && v[len(v)-1] == v[0] {
		v = v[1 : len(v)-1]
	}
	return strings.TrimSpace(v)
}

var memTotalRE = regexp.MustCompile(`(?m)^MemTotal:\s+(\d+)\s*kB`)

func memTotal(meminfo string) int64 {
	m := memTotalRE.FindStringSubmatch(meminfo)
	if m == nil {
		return 0
	}
	kb, err := strconv.ParseInt(m[1], 10, 64)
	if err != nil {
		return 0
	}
	return kb * 1024
}

// Docker's bridges and the veth ends of its containers; their addresses are not the host's.
func dockerInterface(name string) bool {
	return name == "docker0" || name == "docker_gwbridge" || strings.HasPrefix(name, "br-") || strings.HasPrefix(name, "veth")
}

// pickIPv4 is the first global IPv4 that is not on loopback or a Docker interface ("" if none).
// Private addresses count: a home server's address is often one.
func pickIPv4(addrs []Addr) string {
	for _, a := range addrs {
		if dockerInterface(a.Interface) {
			continue
		}
		ip4 := a.IP.To4()
		if ip4 == nil || !ip4.IsGlobalUnicast() {
			continue
		}
		return ip4.String()
	}
	return ""
}

// System is the real host.
type System struct{}

func (System) Hostname() (string, error)            { return os.Hostname() }
func (System) ReadFile(path string) ([]byte, error) { return os.ReadFile(path) }
func (System) NumCPU() int                          { return runtime.NumCPU() }
func (System) GOOS() string                         { return runtime.GOOS }

func (System) Addrs() ([]Addr, error) {
	ifaces, err := net.Interfaces()
	if err != nil {
		return nil, err
	}
	var out []Addr
	for _, iface := range ifaces {
		if iface.Flags&net.FlagLoopback != 0 || iface.Flags&net.FlagUp == 0 {
			continue
		}
		addrs, err := iface.Addrs()
		if err != nil {
			continue
		}
		for _, a := range addrs {
			if n, ok := a.(*net.IPNet); ok {
				out = append(out, Addr{Interface: iface.Name, IP: n.IP})
			}
		}
	}
	return out, nil
}
