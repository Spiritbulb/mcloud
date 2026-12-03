package relay

import "net/url"

// ValidURL reports whether a relay URL from the platform is usable: https with a host. Anything
// else is ignored, so a bad answer cannot point the agent's signed connect at plain HTTP.
func ValidURL(u string) bool {
	p, err := url.Parse(u)
	return err == nil && p.Scheme == "https" && p.Host != "" && p.User == nil && p.RawQuery == "" && p.Fragment == ""
}
