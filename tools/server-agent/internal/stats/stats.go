// Package stats reads host statistics from /proc and statfs, sampled once a minute.
package stats

import (
	"context"
	"errors"
	"math"
	"os"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/protocol"
	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/state"
)

const historyLen = 30

type CPUTimes struct{ Idle, Total int64 }

func ParseCPUTimes(procStat string) (CPUTimes, error) {
	for _, line := range strings.Split(procStat, "\n") {
		if !strings.HasPrefix(line, "cpu ") {
			continue
		}
		f := strings.Fields(line)[1:]
		var v [8]int64
		for i := 0; i < 8 && i < len(f); i++ {
			v[i], _ = strconv.ParseInt(f[i], 10, 64)
		}
		var total int64
		for _, x := range v {
			total += x
		}
		return CPUTimes{Idle: v[3] + v[4], Total: total}, nil
	}
	return CPUTimes{}, errors.New("no cpu line")
}

func CPUPercent(a, b CPUTimes) int {
	total := b.Total - a.Total
	if total <= 0 {
		return 0
	}
	p := math.Round((1 - float64(b.Idle-a.Idle)/float64(total)) * 100)
	return int(min(100, max(0, p)))
}

var memRE = map[string]*regexp.Regexp{
	"MemTotal":     regexp.MustCompile(`(?m)^MemTotal:\s+(\d+)`),
	"MemAvailable": regexp.MustCompile(`(?m)^MemAvailable:\s+(\d+)`),
}

func ParseMeminfo(text string) (used, total int64, err error) {
	kb := func(key string) (int64, error) {
		m := memRE[key].FindStringSubmatch(text)
		if m == nil {
			return 0, errors.New("no " + key)
		}
		return strconv.ParseInt(m[1], 10, 64)
	}
	t, err := kb("MemTotal")
	if err != nil {
		return 0, 0, err
	}
	a, err := kb("MemAvailable")
	if err != nil {
		return 0, 0, err
	}
	return (t - a) * 1024, t * 1024, nil
}

// DefaultInterface is the interface of the default route, or "" when there is none.
func DefaultInterface(procNetRoute string) string {
	lines := strings.Split(procNetRoute, "\n")
	for _, l := range lines[min(1, len(lines)):] {
		c := strings.Fields(l)
		if len(c) > 7 && c[1] == "00000000" && c[7] == "00000000" {
			return c[0]
		}
	}
	return ""
}

func ParseTxBytes(procNetDev, iface string) (int64, bool) {
	for _, line := range strings.Split(procNetDev, "\n") {
		name, rest, ok := strings.Cut(line, ":")
		if !ok || strings.TrimSpace(name) != iface {
			continue
		}
		c := strings.Fields(rest)
		if len(c) < 9 {
			return 0, false
		}
		n, err := strconv.ParseInt(c[8], 10, 64)
		return n, err == nil
	}
	return 0, false
}

// NextNet adds the traffic since the last sample. A smaller counter means a reboot, so the new
// counter is all new traffic; a new month starts from zero.
func NextNet(prev *state.Net, tx int64, month string) state.Net {
	if prev == nil || prev.Month != month {
		return state.Net{Month: month, LastTx: tx}
	}
	delta := tx
	if tx >= prev.LastTx {
		delta = tx - prev.LastTx
	}
	return state.Net{Month: month, LastTx: tx, OutBytesMonth: prev.OutBytesMonth + delta}
}

type IO interface {
	ReadFile(path string) (string, error)
	Statfs(path string) (blocks, bavail, bsize uint64, err error)
	Cores() int
	LoadNet() *state.Net
	SaveNet(state.Net)
	Now() time.Time
}

type Sampler struct {
	io      IO
	mu      sync.Mutex
	lastCPU *CPUTimes
	cpu     int
	net     *state.Net
	cpuHist []int
	memHist []int
}

func NewSampler(io IO) *Sampler { return &Sampler{io: io, net: io.LoadNet()} }

func pct(used, total int64) int {
	if total <= 0 {
		return 0
	}
	return int(math.Round(float64(used) / float64(total) * 100))
}

func push(h []int, v int) []int {
	h = append(h, v)
	if len(h) > historyLen {
		h = h[len(h)-historyLen:]
	}
	return h
}

func (s *Sampler) Sample(context.Context) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.sampleLocked()
}

func (s *Sampler) sampleLocked() error {
	text, err := s.io.ReadFile("/proc/stat")
	if err != nil {
		return err
	}
	times, err := ParseCPUTimes(text)
	if err != nil {
		return err
	}
	s.cpu = 0
	if s.lastCPU != nil {
		s.cpu = CPUPercent(*s.lastCPU, times)
	}
	s.lastCPU = &times
	mem, err := s.io.ReadFile("/proc/meminfo")
	if err != nil {
		return err
	}
	used, total, err := ParseMeminfo(mem)
	if err != nil {
		return err
	}
	s.cpuHist = push(s.cpuHist, s.cpu)
	s.memHist = push(s.memHist, pct(used, total))
	s.readNet()
	return nil
}

// readNet is best effort: a missing route or counter leaves the month's total as it was.
func (s *Sampler) readNet() {
	route, err := s.io.ReadFile("/proc/net/route")
	if err != nil {
		return
	}
	iface := DefaultInterface(route)
	if iface == "" {
		return
	}
	dev, err := s.io.ReadFile("/proc/net/dev")
	if err != nil {
		return
	}
	tx, ok := ParseTxBytes(dev, iface)
	if !ok {
		return
	}
	n := NextNet(s.net, tx, s.io.Now().UTC().Format("2006-01"))
	s.net = &n
	s.io.SaveNet(n)
}

func (s *Sampler) Snapshot(context.Context) (protocol.Stats, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var out protocol.Stats
	if s.lastCPU == nil {
		if err := s.sampleLocked(); err != nil {
			return out, err
		}
	}
	mem, err := s.io.ReadFile("/proc/meminfo")
	if err != nil {
		return out, err
	}
	used, total, err := ParseMeminfo(mem)
	if err != nil {
		return out, err
	}
	blocks, bavail, bsize, err := s.io.Statfs("/")
	if err != nil {
		return out, err
	}
	out.CPU.Percent = s.cpu
	out.CPU.Cores = s.io.Cores()
	out.Memory = protocol.UsedTotal{UsedBytes: used, TotalBytes: total}
	out.Disk = protocol.UsedTotal{UsedBytes: int64((blocks - bavail) * bsize), TotalBytes: int64(blocks * bsize)}
	if s.net != nil {
		out.Network.OutBytesMonth = s.net.OutBytesMonth
	}
	out.History.CPU = append([]int{}, s.cpuHist...)
	out.History.Memory = append([]int{}, s.memHist...)
	return out, nil
}

// HostIO is the real IO: /proc, statfs and the state directory.
type HostIO struct {
	Dir  string
	Logf func(string, ...any)
}

func (h HostIO) ReadFile(p string) (string, error) {
	b, err := os.ReadFile(p)
	return string(b), err
}

func (h HostIO) Statfs(p string) (uint64, uint64, uint64, error) {
	var st syscall.Statfs_t
	if err := syscall.Statfs(p, &st); err != nil {
		return 0, 0, 0, err
	}
	return st.Blocks, st.Bavail, uint64(st.Bsize), nil
}

func (h HostIO) Cores() int          { return runtime.NumCPU() }
func (h HostIO) LoadNet() *state.Net { return state.LoadNet(h.Dir) }
func (h HostIO) Now() time.Time      { return time.Now() }
func (h HostIO) SaveNet(n state.Net) {
	if err := state.SaveNet(h.Dir, n); err != nil && h.Logf != nil {
		h.Logf("[mcloud-agent] could not save net.json: %v", err)
	}
}
