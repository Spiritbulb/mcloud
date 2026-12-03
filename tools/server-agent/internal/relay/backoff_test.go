package relay

import (
	"testing"
	"time"
)

func TestBackoffDoublesAndCaps(t *testing.T) {
	half := func() float64 { return 0.5 } // no jitter
	for _, c := range []struct {
		attempt int
		want    time.Duration
	}{
		{0, time.Second}, {1, 2 * time.Second}, {2, 4 * time.Second}, {5, 32 * time.Second},
		{6, time.Minute}, {7, time.Minute}, {63, time.Minute}, {1000, time.Minute}, {-1, time.Second},
	} {
		if got := Backoff(c.attempt, half); got != c.want {
			t.Errorf("Backoff(%d) = %s, want %s", c.attempt, got, c.want)
		}
	}
	if got := Backoff(3, func() float64 { return 0 }); got != 6400*time.Millisecond {
		t.Errorf("lowest jitter: %s", got)
	}
	if got := Backoff(3, func() float64 { return 1 }); got != 9600*time.Millisecond {
		t.Errorf("highest jitter: %s", got)
	}
	if got := Backoff(10, func() float64 { return 1 }); got != 72*time.Second {
		t.Errorf("jitter on the cap: %s", got)
	}
}
