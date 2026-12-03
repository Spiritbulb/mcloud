package relay

import "testing"

func TestValidURL(t *testing.T) {
	for u, want := range map[string]bool{
		"https://relay.mcloud.co.ke":         true,
		"https://relay-staging.mcloud.co.ke": true,
		"http://relay.mcloud.co.ke":          false,
		"wss://relay.mcloud.co.ke":           false,
		"https://":                           false,
		"https://user@relay.mcloud.co.ke":    false,
		"https://relay.mcloud.co.ke?x=1":     false,
		"":                                   false,
		"not a url":                          false,
	} {
		if got := ValidURL(u); got != want {
			t.Errorf("ValidURL(%q) = %v", u, got)
		}
	}
}
