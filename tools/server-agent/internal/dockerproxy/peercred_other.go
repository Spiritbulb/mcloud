//go:build !linux

package dockerproxy

import "net"

func peerUID(net.Conn) (int, bool) { return 0, false }
