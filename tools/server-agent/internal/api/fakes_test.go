package api

import (
	"context"
	"fmt"
	"strings"

	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/protocol"
)

type fakeDocker struct {
	version    *DockerVersion
	versionErr error
	containers []protocol.Container
	calls      []string
	inspectErr error
}

func (f *fakeDocker) Version(context.Context) (*DockerVersion, error) { return f.version, f.versionErr }
func (f *fakeDocker) List(context.Context) ([]protocol.Container, error) {
	return f.containers, nil
}
func (f *fakeDocker) Run(_ context.Context, in protocol.RunContainerInput) (protocol.Container, error) {
	f.calls = append(f.calls, "run "+in.Name)
	return protocol.Container{ID: "c1", Name: in.Name, Image: in.Image, State: "running", Ports: []protocol.Port{}}, nil
}

// Inspect resolves a name, the full id or any id prefix, like Docker does.
func (f *fakeDocker) Inspect(_ context.Context, ref string) (ContainerInfo, error) {
	if f.inspectErr != nil {
		return ContainerInfo{}, f.inspectErr
	}
	for _, c := range f.containers {
		if c.Name == ref {
			return ContainerInfo{ID: c.ID, Name: c.Name, Labels: c.Labels}, nil
		}
	}
	for _, c := range f.containers {
		if ref != "" && strings.HasPrefix(c.ID, ref) {
			return ContainerInfo{ID: c.ID, Name: c.Name, Labels: c.Labels}, nil
		}
	}
	return ContainerInfo{}, NotFound("That container was not found.")
}
func (f *fakeDocker) Action(_ context.Context, name, action string) error {
	f.calls = append(f.calls, action+" "+name)
	return nil
}
func (f *fakeDocker) Remove(_ context.Context, name string) error {
	f.calls = append(f.calls, "remove "+name)
	return nil
}
func (f *fakeDocker) Logs(_ context.Context, name string, tail int) ([]string, error) {
	f.calls = append(f.calls, fmt.Sprintf("logs %s %d", name, tail))
	return []string{"a"}, nil
}

type fakeStats struct{ s protocol.Stats }

func (f fakeStats) Snapshot(context.Context) (protocol.Stats, error) { return f.s, nil }

var webContainer = protocol.Container{
	ID: "abc", Name: "web", Image: "nginx", State: "running", Status: "Up",
	Ports: []protocol.Port{{Host: 8080, Container: 80, Protocol: "tcp"}},
}
