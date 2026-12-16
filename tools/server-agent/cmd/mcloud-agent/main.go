// Command mcloud-agent is the server agent: it enrols once, then dials out to the relay and answers
// the platform's signed v1 requests there, signing every reply (docs/server-agent.md). It listens on
// no port.
package main

import (
	"context"
	"crypto"
	"crypto/ed25519"
	"log"
	"os"
	"os/signal"
	"path/filepath"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/api"
	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/certs"
	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/docker"
	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/dockerproxy"
	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/enrol"
	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/heartbeat"
	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/machine"
	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/protocol"
	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/relay"
	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/state"
	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/stats"
	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/update"
)

// version is set at build time: -ldflags "-X main.version=1.2.3".
var version = "dev"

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

// dockerSocket is where the agent reaches Docker: the filter's socket when the unit names it
// (MCLOUD_DOCKER_SOCKET, docs/server-agent.md "Running without root"), else Docker's own socket, as
// on servers installed before the agent had its own user.
func dockerSocket() string {
	if s := os.Getenv("MCLOUD_DOCKER_SOCKET"); s != "" {
		return s
	}
	return "/var/run/docker.sock"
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
	key, _ := pair.PrivateKey.(crypto.Signer)
	// fatal carries the errors that end the agent: a failed enrolment save, or the relay's 410.
	fatal := make(chan error, 1)
	stop := func(err error) {
		select {
		case fatal <- err:
		default:
		}
	}

	sampler := stats.NewSampler(stats.HostIO{Dir: dir, Logf: logf})
	deps := &api.Deps{
		Version:   version,
		StartedAt: time.Now(),
		Features:  []string{"stats", "containers"},
		Docker:    docker.New(dockerSocket()),
		Stats:     sampler,
		Machine:   func() protocol.Machine { return machine.Read(machine.System{}) },
	}
	if config != nil {
		deps.Protected = config.Protected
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

	// The relay URL: relay.json, else the enrolment answer; heartbeat answers update it. setRelay
	// saves a new one and hands it to the relay loop, which reconnects there.
	relayURLs := make(chan string, 1)
	var relayMu sync.Mutex
	setRelay := func(u string) {
		if !relay.ValidURL(u) {
			logf("[mcloud-agent] ignored a relay URL that is not https")
			return
		}
		relayMu.Lock()
		defer relayMu.Unlock()
		if u != state.LoadRelay(dir) {
			if err := state.SaveRelay(dir, u); err != nil {
				logf("[mcloud-agent] could not save relay.json: %v", err)
			}
		}
		select {
		case <-relayURLs: // keep only the latest
		default:
		}
		relayURLs <- u
	}
	handle := func(ctx context.Context, req protocol.RelayRequest) (int, []byte, string) {
		return api.Dispatch(ctx, deps, req)
	}
	startRelay := func(serverUUID string) {
		if key == nil {
			logf("[mcloud-agent] tls.key cannot sign; not connecting to the relay")
			return
		}
		go func() {
			url := state.LoadRelay(dir)
			if !relay.ValidURL(url) {
				url = ""
				logf("[mcloud-agent] no relay URL yet; waiting for the platform to send one")
			}
			for {
				for url == "" {
					select {
					case url = <-relayURLs:
					case <-ctx.Done():
						return
					}
				}
				rctx, cancel := context.WithCancel(ctx)
				done := make(chan error, 1)
				c := &relay.Client{URL: url, ServerID: serverUUID, Key: key, Handle: handle, Logf: logf}
				go func() { done <- c.Run(rctx) }()
				next := url
				for next == url {
					select {
					case err := <-done:
						cancel()
						if err != nil {
							stop(err)
						}
						return
					case next = <-relayURLs:
					}
				}
				logf("[mcloud-agent] the relay URL changed; reconnecting")
				cancel()
				<-done
				url = next
			}
		}()
	}

	startHeartbeat := func(serverUUID string, keys []ed25519.PublicKey) {
		c := state.LoadConfig(dir)
		if c == nil || key == nil {
			logf("[mcloud-agent] no platform URL in config.json; not sending heartbeats")
			return
		}
		s := &heartbeat.Sender{
			PlatformURL: c.PlatformURL, ServerUUID: serverUUID, Key: key, Version: version, Features: deps.Features, StartedAt: deps.StartedAt,
			OnResponse: func(body []byte) { applyOffer(keys, serverUUID, body) },
			OnRelayURL: setRelay,
			DockerRunning: func(ctx context.Context) bool {
				v, err := dockerClient.Version(ctx)
				return err == nil && v != nil && v.Running
			},
			Logf: logf,
		}
		go s.Run(ctx, time.Minute)
	}
	if os.Geteuid() == 0 {
		logf("[mcloud-agent] %s started as root; reinstall the agent so it runs as its own user", version)
	} else {
		logf("[mcloud-agent] %s started", version)
	}
	if saved != nil {
		startRelay(saved.ServerUUID)
		startHeartbeat(saved.ServerUUID, platformKeys(saved))
	}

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
				stop(err)
				return
			}
			if err := state.ClearToken(dir); err != nil {
				logf("[mcloud-agent] could not clear the token from config.json: %v", err)
			}
			a, err := authFor(&s)
			if err != nil {
				stop(err)
				return
			}
			deps.SetAuth(a)
			logf("[mcloud-agent] enrolled")
			if res.RelayURL != "" {
				setRelay(res.RelayURL)
			}
			startRelay(s.ServerUUID)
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
	case err := <-fatal:
		return err
	case <-ctx.Done():
		return nil
	}
}

func main() {
	log.SetFlags(0)
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	// The Docker filter is the same binary, installed as a separate root-owned copy and started by
	// mcloud-docker-filter.service: the agent can replace its own binary, so root never runs that one.
	if len(os.Args) > 1 && os.Args[1] == "docker-filter" {
		o := dockerproxy.OptionsFromEnv()
		o.Logf = logf
		if err := dockerproxy.Serve(ctx, o); err != nil {
			log.Printf("[docker-filter] fatal: %v", err)
			os.Exit(1)
		}
		return
	}
	if err := run(ctx); err != nil {
		log.Printf("[mcloud-agent] fatal: %v", err)
		_, pending := os.Stat(filepath.Join(agentDir(), "update-pending"))
		os.Exit(state.ExitCode(err, pending == nil))
	}
}
