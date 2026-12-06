// Command contract-agent is a test build of the agent for apps/web/lib/server-agent/
// agent-contract.test.ts: the real relay client, request pipeline, routes and certificate code,
// dialing the test's relay stand-in (--relay-url), with an in-memory Docker and fixed stats. It is
// never released or installed.
package main

import (
	"context"
	"crypto"
	"crypto/ed25519"
	"flag"
	"fmt"
	"log"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/api"
	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/certs"
	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/protocol"
	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/relay"
)

type memDocker struct {
	mu   sync.Mutex
	list []protocol.Container
}

func (m *memDocker) Version(context.Context) (*api.DockerVersion, error) {
	return &api.DockerVersion{Running: true, Version: "27.0.1"}, nil
}

func (m *memDocker) List(context.Context) ([]protocol.Container, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return append([]protocol.Container{}, m.list...), nil
}

func (m *memDocker) Run(_ context.Context, in protocol.RunContainerInput) (protocol.Container, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	ports := []protocol.Port{}
	for _, p := range in.Ports {
		ports = append(ports, protocol.Port{Host: p.Host, Container: p.Container, Protocol: "tcp"})
	}
	c := protocol.Container{ID: fmt.Sprintf("id-%d", len(m.list)+1), Name: in.Name, Image: in.Image, State: "running", Status: "Up", Ports: ports}
	m.list = append(m.list, c)
	return c, nil
}

func (m *memDocker) find(name string) int {
	for i, c := range m.list {
		if c.Name == name || c.ID == name {
			return i
		}
	}
	return -1
}

func (m *memDocker) Inspect(_ context.Context, ref string) (api.ContainerInfo, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if ref == BigLogs {
		return api.ContainerInfo{ID: BigLogs, Name: BigLogs}, nil
	}
	i := m.find(ref)
	if i < 0 {
		return api.ContainerInfo{}, api.NotFound("That container was not found.")
	}
	return api.ContainerInfo{ID: m.list[i].ID, Name: m.list[i].Name}, nil
}

func (m *memDocker) Action(_ context.Context, name, action string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	i := m.find(name)
	if i < 0 {
		return api.NotFound("That container was not found.")
	}
	m.list[i].State = "running"
	if action == "stop" {
		m.list[i].State = "exited"
	}
	return nil
}

func (m *memDocker) Remove(_ context.Context, name string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	i := m.find(name)
	if i < 0 {
		return api.NotFound("That container was not found.")
	}
	m.list = append(m.list[:i], m.list[i+1:]...)
	return nil
}

// BigLogs is a container whose logs make a reply of about 4 MB, so the relay chunks it.
const BigLogs = "big-logs"

// Logs takes a name or an id, like Docker, and the lines name the container either way.
func (m *memDocker) Logs(_ context.Context, ref string, _ int) ([]string, error) {
	if ref == BigLogs {
		lines := make([]string, 4096)
		for i := range lines {
			lines[i] = fmt.Sprintf("%04d ", i) + strings.Repeat("x", 995)
		}
		return lines, nil
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	i := m.find(ref)
	if i < 0 {
		return nil, api.NotFound("That container was not found.")
	}
	return []string{"started " + m.list[i].Name}, nil
}

type fixedStats struct{}

func (fixedStats) Snapshot(context.Context) (protocol.Stats, error) {
	var s protocol.Stats
	s.CPU.Percent, s.CPU.Cores = 12, 4
	s.Memory = protocol.UsedTotal{UsedBytes: 1024, TotalBytes: 4096}
	s.Disk = protocol.UsedTotal{UsedBytes: 2048, TotalBytes: 8192}
	s.Network.OutBytesMonth = 777
	s.History.CPU, s.History.Memory = []int{1, 2}, []int{3, 4}
	return s, nil
}

func main() {
	uuid := flag.String("server-uuid", "", "server uuid the agent answers for")
	keyFile := flag.String("public-key-file", "", "platform public key (SPKI PEM)")
	dir := flag.String("dir", "", "directory for tls.key and tls.crt")
	relayURL := flag.String("relay-url", "", "relay base URL to dial (the test's relay stand-in)")
	flag.Parse()
	pemBytes, err := os.ReadFile(*keyFile)
	if err != nil {
		log.Fatal(err)
	}
	pub, err := protocol.ParsePublicKeyPEM(string(pemBytes))
	if err != nil {
		log.Fatal(err)
	}
	pair, _, err := certs.Ensure(*dir, false)
	if err != nil {
		log.Fatal(err)
	}
	deps := &api.Deps{Version: "contract", StartedAt: time.Now(), Features: []string{"stats", "containers"}, Docker: &memDocker{}, Stats: fixedStats{},
		Machine: func() protocol.Machine {
			return protocol.Machine{Hostname: "contract-host", OS: "Contract Linux", Cores: 4, MemoryBytes: 4096 << 20, IP: "192.0.2.10"}
		}}
	deps.SetAuth(api.NewAuthenticator(*uuid, []ed25519.PublicKey{pub}, time.Now))
	c := &relay.Client{
		URL: *relayURL, ServerID: *uuid, Key: pair.PrivateKey.(crypto.Signer), Logf: log.Printf,
		Handle: func(ctx context.Context, req protocol.RelayRequest) (int, []byte, string) {
			return api.Dispatch(ctx, deps, req)
		},
	}
	fmt.Println("dialing the relay")
	log.Fatal(c.Run(context.Background()))
}
