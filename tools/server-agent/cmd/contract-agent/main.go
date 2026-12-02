// Command contract-agent is a test build of the agent for apps/web/lib/server-agent/
// agent-contract.test.ts: the real request pipeline, routes and certificate code over HTTPS on
// 127.0.0.1, with an in-memory Docker and fixed stats. It is never released or installed.
package main

import (
	"context"
	"crypto/ed25519"
	"crypto/tls"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"sync"
	"time"

	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/api"
	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/certs"
	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/protocol"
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
		if c.Name == name {
			return i
		}
	}
	return -1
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

func (m *memDocker) Logs(_ context.Context, name string, _ int) ([]string, error) {
	return []string{"started " + name}, nil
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
	deps := &api.Deps{Version: "contract", StartedAt: time.Now(), Features: []string{"stats", "containers"}, Docker: &memDocker{}, Stats: fixedStats{}}
	deps.SetAuth(api.NewAuthenticator(*uuid, []ed25519.PublicKey{pub}, time.Now))
	l, err := tls.Listen("tcp", "127.0.0.1:0", &tls.Config{Certificates: []tls.Certificate{pair}})
	if err != nil {
		log.Fatal(err)
	}
	fmt.Printf("listening %d\n", l.Addr().(*net.TCPAddr).Port)
	log.Fatal(http.Serve(l, api.NewHandler(deps)))
}
