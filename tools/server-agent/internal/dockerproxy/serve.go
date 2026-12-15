package dockerproxy

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/user"
	"strconv"
	"time"
)

// Options for Serve. Defaults suit the units in tools/server-agent (docs/server-agent.md).
type Options struct {
	Upstream  string // Docker's socket, default /var/run/docker.sock
	Listen    string // used when systemd did not pass a socket, default /run/mcloud/docker.sock
	AgentUser string // the only non-root user allowed in, default mcloud-agent
	Logf      func(format string, a ...any)
}

func env(name, def string) string {
	if v := os.Getenv(name); v != "" {
		return v
	}
	return def
}

// OptionsFromEnv reads MCLOUD_DOCKER_UPSTREAM, MCLOUD_DOCKER_SOCKET and MCLOUD_AGENT_USER.
func OptionsFromEnv() Options {
	return Options{
		Upstream:  env("MCLOUD_DOCKER_UPSTREAM", "/var/run/docker.sock"),
		Listen:    env("MCLOUD_DOCKER_SOCKET", "/run/mcloud/docker.sock"),
		AgentUser: env("MCLOUD_AGENT_USER", "mcloud-agent"),
	}
}

// listener takes the socket systemd opened (socket activation, mcloud-docker-filter.socket), or
// opens one itself: mode 0660, group of the agent user.
func listener(o Options) (net.Listener, error) {
	if os.Getenv("LISTEN_PID") == strconv.Itoa(os.Getpid()) && os.Getenv("LISTEN_FDS") == "1" {
		os.Unsetenv("LISTEN_PID")
		os.Unsetenv("LISTEN_FDS")
		os.Unsetenv("LISTEN_FDNAMES")
		f := os.NewFile(3, "docker-filter.sock")
		l, err := net.FileListener(f)
		f.Close()
		return l, err
	}
	if err := os.Remove(o.Listen); err != nil && !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}
	l, err := net.Listen("unix", o.Listen)
	if err != nil {
		return nil, err
	}
	gid := -1
	if u, err := user.Lookup(o.AgentUser); err == nil {
		gid, _ = strconv.Atoi(u.Gid)
	}
	if err := os.Chmod(o.Listen, 0o660); err != nil {
		l.Close()
		return nil, err
	}
	if gid >= 0 {
		if err := os.Chown(o.Listen, 0, gid); err != nil {
			l.Close()
			return nil, err
		}
	}
	return l, nil
}

// allowed lets in root and the agent user. The uid is looked up on each connection, so a
// reinstall that recreates the user needs no restart.
func allowed(agentUser string) func(int) bool {
	return func(uid int) bool {
		if uid == 0 {
			return true
		}
		u, err := user.Lookup(agentUser)
		if err != nil {
			return false
		}
		return u.Uid == strconv.Itoa(uid)
	}
}

// Serve runs the filter until ctx ends.
func Serve(ctx context.Context, o Options) error {
	if o.Logf == nil {
		o.Logf = func(string, ...any) {}
	}
	l, err := listener(o)
	if err != nil {
		return fmt.Errorf("docker filter: %w", err)
	}
	h := &Handler{Upstream: o.Upstream, Allowed: allowed(o.AgentUser), Logf: o.Logf}
	srv := &http.Server{Handler: h, ConnContext: ConnContext, ReadHeaderTimeout: 10 * time.Second}
	go func() {
		<-ctx.Done()
		sctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		srv.Shutdown(sctx)
	}()
	o.Logf("[docker-filter] forwarding allowed calls to %s", o.Upstream)
	if err := srv.Serve(l); err != nil && !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}
