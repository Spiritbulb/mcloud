package protocol

import (
	"fmt"
	"math"
	"regexp"
	"strings"
)

// Port 7443 was the agent's before it dialled out to the relay and stays reserved; with 22, 80 and
// 443 these belong to the server, never to a container.
const AgentPort = 7443

var ReservedHostPorts = []int{22, 80, 443, AgentPort}

const nameComponent = `[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*`

var (
	imageRefRE      = regexp.MustCompile(`^` + nameComponent + `(?::\d{1,5})?(?:/` + nameComponent + `)*(?::[A-Za-z0-9_][A-Za-z0-9_.-]{0,127})?(?:@sha256:[a-f0-9]{64})?$`)
	containerNameRE = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$`)
	envNameRE       = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`)
)

// Each Validate* returns a customer-facing message, or "" when the input is fine.

func ValidateImageRef(input string) string {
	ref := strings.TrimSpace(input)
	if ref == "" {
		return "Enter an image name, such as nginx:alpine."
	}
	if len([]rune(ref)) > 255 {
		return "That image name is too long."
	}
	if !imageRefRE.MatchString(ref) {
		return "That does not look like a Docker image name. Use lowercase names such as nginx:alpine or ghcr.io/owner/app:1.2."
	}
	return ""
}

func ValidateContainerName(input string) string {
	if !containerNameRE.MatchString(input) {
		return "Container names use letters, numbers, dots, dashes and underscores, and start with a letter or number."
	}
	return ""
}

func ValidEnvName(name string) bool { return envNameRE.MatchString(name) }

// portNumber accepts JSON numbers (float64) and Go integers; anything else is not a port.
func portNumber(v any) (int, bool) {
	var f float64
	switch n := v.(type) {
	case float64:
		f = n
	case int:
		f = float64(n)
	case int64:
		f = float64(n)
	default:
		return 0, false
	}
	if f != math.Trunc(f) || f < 1 || f > 65535 {
		return 0, false
	}
	return int(f), true
}

func IsValidPort(v any) bool { _, ok := portNumber(v); return ok }

func ValidateHostPort(v any) string {
	p, ok := portNumber(v)
	if !ok {
		return "Ports are numbers from 1 to 65535."
	}
	for _, r := range ReservedHostPorts {
		if p == r {
			return fmt.Sprintf("Port %d is used by the server itself. Pick another one.", p)
		}
	}
	return ""
}

func ValidateRunInput(in RunContainerInput) string {
	if e := ValidateImageRef(in.Image); e != "" {
		return e
	}
	if in.Name != "" {
		if e := ValidateContainerName(in.Name); e != "" {
			return e
		}
	}
	if len(in.Ports) > 20 {
		return "Publish at most 20 ports."
	}
	seen := map[int]bool{}
	for _, p := range in.Ports {
		if !IsValidPort(p.Container) {
			return "Ports are numbers from 1 to 65535."
		}
		if e := ValidateHostPort(p.Host); e != "" {
			return e
		}
		if seen[p.Host] {
			return fmt.Sprintf("Port %d is used twice.", p.Host)
		}
		seen[p.Host] = true
	}
	return ""
}
