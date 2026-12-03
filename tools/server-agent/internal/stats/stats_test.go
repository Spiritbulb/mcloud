package stats

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"testing"
	"time"

	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/state"
)

func fx(t *testing.T, n string) string {
	b, err := os.ReadFile(filepath.Join("testdata", n))
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestParseCPUTimes(t *testing.T) {
	got, err := ParseCPUTimes(fx(t, "proc-stat.txt"))
	if err != nil || got != (CPUTimes{Idle: 22399142, Total: 25495971}) {
		t.Fatalf("%+v %v", got, err)
	}
}

func TestCPUPercent(t *testing.T) {
	a := CPUTimes{Idle: 100, Total: 200}
	for _, c := range []struct {
		b    CPUTimes
		want int
	}{{a, 0}, {CPUTimes{125, 300}, 75}, {CPUTimes{100, 300}, 100}} {
		if got := CPUPercent(a, c.b); got != c.want {
			t.Errorf("got %d want %d", got, c.want)
		}
	}
}

func TestParseMeminfo(t *testing.T) {
	used, total, err := ParseMeminfo(fx(t, "proc-meminfo.txt"))
	if err != nil || used != 4104204*1024 || total != 7454764*1024 {
		t.Fatalf("%d %d %v", used, total, err)
	}
}

func TestDefaultInterfaceAndTxBytes(t *testing.T) {
	if got := DefaultInterface(fx(t, "proc-net-route.txt")); got != "wlp4s0" {
		t.Fatalf("%q", got)
	}
	if got := DefaultInterface("Iface\tDestination\tGateway\tFlags\tRefCnt\tUse\tMetric\tMask\n"); got != "" {
		t.Fatalf("%q", got)
	}
	dev := fx(t, "proc-net-dev.txt")
	if n, ok := ParseTxBytes(dev, "wlp4s0"); !ok || n != 265248552 {
		t.Fatal(n)
	}
	if n, ok := ParseTxBytes(dev, "lo"); !ok || n != 218758954 {
		t.Fatal(n)
	}
	if _, ok := ParseTxBytes(dev, "eth9"); ok {
		t.Fatal("eth9 found")
	}
}

func TestNextNet(t *testing.T) {
	first := NextNet(nil, 1000, "2026-11")
	if first != (state.Net{Month: "2026-11", LastTx: 1000}) {
		t.Fatalf("%+v", first)
	}
	grown := NextNet(&first, 1500, "2026-11")
	if grown.OutBytesMonth != 500 {
		t.Fatal(grown)
	}
	rebooted := NextNet(&grown, 200, "2026-11")
	if rebooted != (state.Net{Month: "2026-11", LastTx: 200, OutBytesMonth: 700}) {
		t.Fatalf("%+v", rebooted)
	}
	next := NextNet(&rebooted, 900, "2026-12")
	if next != (state.Net{Month: "2026-12", LastTx: 900}) {
		t.Fatalf("%+v", next)
	}
	if n := NextNet(&next, 1000, "2026-12"); n.OutBytesMonth != 100 {
		t.Fatal(n)
	}
}

type fakeIO struct {
	t      *testing.T
	stat   func() string
	loaded *state.Net
	saved  []state.Net
}

func (f *fakeIO) ReadFile(p string) (string, error) {
	switch p {
	case "/proc/stat":
		if f.stat != nil {
			return f.stat(), nil
		}
		return fx(f.t, "proc-stat.txt"), nil
	case "/proc/meminfo":
		return fx(f.t, "proc-meminfo.txt"), nil
	case "/proc/net/route":
		return fx(f.t, "proc-net-route.txt"), nil
	case "/proc/net/dev":
		return fx(f.t, "proc-net-dev.txt"), nil
	}
	return "", fmt.Errorf("no %s", p)
}
func (f *fakeIO) Statfs(string) (blocks, bavail, bsize uint64, err error) {
	return 1000, 250, 4096, nil
}
func (f *fakeIO) Cores() int          { return 4 }
func (f *fakeIO) LoadNet() *state.Net { return f.loaded }
func (f *fakeIO) SaveNet(n state.Net) { f.saved = append(f.saved, n) }
func (f *fakeIO) Now() time.Time      { return time.Date(2026, 11, 28, 0, 0, 0, 0, time.UTC) }

func TestSnapshot(t *testing.T) {
	io := &fakeIO{t: t, loaded: &state.Net{Month: "2026-11", LastTx: 265000000, OutBytesMonth: 5}}
	s := NewSampler(io)
	snap, err := s.Snapshot(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if snap.Disk.UsedBytes != 750*4096 || snap.Disk.TotalBytes != 1000*4096 {
		t.Fatalf("disk %+v", snap.Disk)
	}
	if snap.Memory.UsedBytes != 4104204*1024 || snap.Memory.TotalBytes != 7454764*1024 || snap.CPU.Cores != 4 {
		t.Fatalf("%+v", snap)
	}
	if snap.Network.OutBytesMonth != 5+248552 || len(io.saved) != 1 {
		t.Fatalf("net %d saved %d", snap.Network.OutBytesMonth, len(io.saved))
	}
	if !reflect.DeepEqual(snap.History.Memory, []int{55}) {
		t.Fatalf("history %v", snap.History.Memory)
	}
}

func TestHistoryKeeps30Samples(t *testing.T) {
	n := 0
	io := &fakeIO{t: t, stat: func() string {
		n++
		idle := n * (n - 1) / 2
		return fmt.Sprintf("cpu  %d 0 0 %d 0 0 0 0\n", n*100-idle, idle)
	}}
	s := NewSampler(io)
	for i := 0; i < 31; i++ {
		if err := s.Sample(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	snap, _ := s.Snapshot(context.Background())
	if len(snap.History.CPU) != 30 || len(snap.History.Memory) != 30 || snap.History.CPU[0] != 99 || snap.History.CPU[29] != 70 {
		t.Fatalf("%v", snap.History.CPU)
	}
}
