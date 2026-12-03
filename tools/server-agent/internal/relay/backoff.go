package relay

import "time"

// Backoff is the wait before reconnect attempt n (0-based): 1 s doubling to 60 s, then ±20% jitter.
// rnd returns a number in [0, 1); 0.5 means no jitter.
func Backoff(attempt int, rnd func() float64) time.Duration {
	d := time.Minute
	if attempt < 6 {
		d = time.Second << max(attempt, 0)
	}
	return time.Duration(float64(d) * (0.8 + 0.4*rnd()))
}
