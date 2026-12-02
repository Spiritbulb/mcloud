// Command mcloud-agent is the server agent: it enrols once, then serves the signed HTTPS API on
// 7443 (docs/server-agent.md).
package main

import (
	"context"
	"crypto"
	"crypto/ed25519"
	"crypto/tls"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/api"
	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/certs"
	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/docker"
	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/enrol"
	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/heartbeat"
	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/protocol"
	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/state"
	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/stats"
	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/update"
)

// version is set at build time: -ldflags "-X main.version=1.2.3".
var version = "dev"

const port = ":7443"

func logf(format string, a ...any) { log.Printf(format, a...) }

func platformKeys(s *state.State) []ed25519.PublicKey {
	keys := make([]ed25519.PublicKey, 0, len(s.PlatformPublicKeys))
	for _, p := range s.PlatformPublicKeys {
		k, err := protocol.ParsePublicKeyPEM(p)
		if err != nil {
			continue // an unusable key never authenticates anything
		}
		keys = append(keys, k)
	}
	return keys
}

func authFor(s *state.State) (*api.Authenticator, error) {
	keys := platformKeys(s)
	if len(keys) == 0 {
		return nil, &state.ConfigError{Msg: "state.json holds no usable platform key"}
	}
	return api.NewAuthenticator(s.ServerUUID, keys, time.Now), nil
}

func agentDir() string {
	if d := os.Getenv("MCLOUD_AGENT_DIR"); d != "" {
		return d
	}
	return "/var/lib/mcloud/agent"
}

func run(ctx context.Context) error {
	dir := agentDir()
	config := state.LoadConfig(dir)
	saved := state.LoadState(dir, logf)
	plan := state.StartupPlan(config, saved)
	if plan == "nothing" {
		return &state.ConfigError{Msg: "no enrolment token and no usable saved state; nothing to do until config.json has a token"}
	}
	pair, certPEM, err := certs.Ensure(dir, saved != nil)
	if err != nil {
		return err
	}

	sampler := stats.NewSampler(stats.HostIO{Dir: dir, Logf: logf})
	deps := &api.Deps{
		Version:   version,
		StartedAt: time.Now(),
		Features:  []string{"stats", "containers"},
		Docker:    docker.New("/var/run/docker.sock"),
		Stats:     sampler,
	}
	if saved != nil {
		a, err := authFor(saved)
		if err != nil {
			return err
		}
		deps.SetAuth(a)
	}

	// Self-update, only where the rollback script is installed (docs/server-agent.md, "Self-update").
	var updatePaths *update.Paths
	var updating atomic.Bool
	restartSoon := func() {
		logf("[mcloud-agent] updated; restarting")
		time.AfterFunc(time.Second, func() { os.Exit(0) })
	}
	exe, err := os.Executable()
	if err == nil {
		exe, err = filepath.EvalSymlinks(exe)
	}
	if err == nil && update.Available() {
		paths := update.PathsIn(exe, dir)
		updatePaths = &paths
		deps.Features = append(deps.Features, "update")
		deps.Extra = update.Route(version, paths, nil, restartSoon)
		go func() {
			select {
			case <-time.After(30 * time.Second):
				update.ConfirmHealthy(paths)
			case <-ctx.Done():
			}
		}()
	}

	dockerClient := deps.Docker
	// An update offered in the heartbeat answer, signed by the platform, is applied once.
	applyOffer := func(keys []ed25519.PublicKey, serverUUID string, body []byte) {
		o := update.OfferFromHeartbeat(body)
		if o == nil || updatePaths == nil || !update.Newer(o.Version, version) || update.Rejected(*updatePaths, o.SHA256) {
			return
		}
		if !update.VerifyOffer(keys, serverUUID, *o) {
			logf("[mcloud-agent] ignored an update offer with a bad signature")
			return
		}
		if !updating.CompareAndSwap(false, true) {
			return
		}
		go func() {
			defer updating.Store(false)
			if err := update.Apply(ctx, o.Request, version, *updatePaths, nil); err != nil {
				logf("[mcloud-agent] update to %s failed: %v", o.Version, err)
				return
			}
			restartSoon()
		}()
	}

	startHeartbeat := func(serverUUID string, keys []ed25519.PublicKey) {
		c := state.LoadConfig(dir)
		key, ok := pair.PrivateKey.(crypto.Signer)
		if c == nil || !ok {
			logf("[mcloud-agent] no platform URL in config.json; not sending heartbeats")
			return
		}
		s := &heartbeat.Sender{
			PlatformURL: c.PlatformURL, ServerUUID: serverUUID, Key: key, Version: version, Features: deps.Features, StartedAt: deps.StartedAt,
			OnResponse: func(body []byte) { applyOffer(keys, serverUUID, body) },
			DockerRunning: func(ctx context.Context) bool {
				v, err := dockerClient.Version(ctx)
				return err == nil && v != nil && v.Running
			},
			Logf: logf,
		}
		go s.Run(ctx, time.Minute)
	}
	if saved != nil {
		startHeartbeat(saved.ServerUUID, platformKeys(saved))
	}

	srv := &http.Server{
		Addr:              port,
		Handler:           api.NewHandler(deps),
		TLSConfig:         &tls.Config{Certificates: []tls.Certificate{pair}, MinVersion: tls.VersionTLS12},
		ReadHeaderTimeout: 15 * time.Second,
		ReadTimeout:       30 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	serveErr := make(chan error, 1)
	go func() { serveErr <- srv.ListenAndServeTLS("", "") }()
	logf("[mcloud-agent] %s listening on %s", version, port)

	if plan == "enrol" {
		go func() {
			res, err := enrol.UntilDone(ctx, enrol.Options{PlatformURL: config.PlatformURL, Token: config.EnrolToken, CertPEM: certPEM, Version: version},
				func(d time.Duration) {
					select {
					case <-time.After(d):
					case <-ctx.Done():
					}
				},
				func(f string, a ...any) { logf("[mcloud-agent] "+f, a...) },
				func() string {
					if c := state.LoadConfig(dir); c != nil {
						return c.EnrolToken
					}
					return ""
				})
			if err != nil {
				return
			}
			s := state.State{ServerUUID: res.ServerUUID, PlatformPublicKeys: res.PublicKeys}
			if err := state.SaveState(dir, s); err != nil {
				serveErr <- err
				return
			}
			if err := state.ClearToken(dir); err != nil {
				logf("[mcloud-agent] could not clear the token from config.json: %v", err)
			}
			a, err := authFor(&s)
			if err != nil {
				serveErr <- err
				return
			}
			deps.SetAuth(a)
			logf("[mcloud-agent] enrolled")
			startHeartbeat(s.ServerUUID, platformKeys(&s))
		}()
	}

	go func() {
		tick := time.NewTicker(time.Minute)
		defer tick.Stop()
		for {
			sampler.Sample(ctx)
			select {
			case <-tick.C:
			case <-ctx.Done():
				return
			}
		}
	}()

	select {
	case err := <-serveErr:
		if errors.Is(err, http.ErrServerClosed) {
			return nil
		}
		return err
	case <-ctx.Done():
		shutdown, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		return srv.Shutdown(shutdown)
	}
}

func main() {
	log.SetFlags(0)
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	if err := run(ctx); err != nil {
		log.Printf("[mcloud-agent] fatal: %v", err)
		_, pending := os.Stat(filepath.Join(agentDir(), "update-pending"))
		os.Exit(state.ExitCode(err, pending == nil))
	}
}
