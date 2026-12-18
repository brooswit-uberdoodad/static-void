package main

import (
	"encoding/binary"
	"errors"
	"strconv"
)

var denied = errors.New("private child unavailable")

// Win64 TCP_TABLE_OWNER_MODULE_ALL: 8-byte alignment incl. header padding.
// Use the listener's creation timestamp, not a reusable PID alone. For IPv6
// we only need OWNER_PID_LISTENER: any listener on this port is a conflict.
const (
	maxBytes    = 4 << 20
	port        = 3000
	loopback    = 0x0100007f
	listen      = 2
	established = 5
)

type observation struct {
	stamp    uint64
	accepted bool
}

func count(b []byte, offset, stride int) (int, error) {
	if len(b) < 4 || len(b) > maxBytes {
		return 0, denied
	}
	n := int(binary.LittleEndian.Uint32(b))
	if n == 0 && len(b) == 4 {
		return 0, nil
	}
	if len(b) < offset || n > (len(b)-offset)/stride {
		return 0, denied
	}
	return n, nil
}

func inspect(v4, v6 []byte, pid uint32, peer uint16) (observation, error) {
	var out observation
	be, le := binary.BigEndian, binary.LittleEndian
	m, err := count(v6, 4, 56)
	if err != nil {
		return out, err
	}
	for i := 0; i < m; i++ {
		if be.Uint16(v6[4+i*56+20:]) == port {
			return out, denied
		}
	}
	n, err := count(v4, 8, 152)
	if err != nil {
		return out, err
	}
	for i := 0; i < n; i++ {
		r := v4[8+i*152:]
		if be.Uint16(r[8:]) != port {
			continue
		}
		state, addr, owner := le.Uint32(r), le.Uint32(r[4:]), le.Uint32(r[20:])
		switch state {
		case listen:
			stamp := le.Uint64(r[24:])
			if pid == 0 || addr != loopback || owner != pid || out.stamp != 0 || stamp == 0 || stamp>>63 != 0 {
				return observation{}, denied
			}
			out.stamp = stamp
		case established:
			if peer == 0 || be.Uint16(r[16:]) != peer {
				continue
			}
			if out.accepted || pid == 0 || owner != pid || addr != loopback || le.Uint32(r[12:]) != loopback {
				return observation{}, denied
			}
			out.accepted = true
		}
	}
	if out.accepted && out.stamp == 0 {
		return observation{}, denied
	}
	return out, nil
}

// The helper accepts only a port observation or orderly stop on its inherited
// pipe. No address, executable path, module, grant, or shell command.
func parsePort(s string) (uint16, error) {
	n, err := strconv.ParseUint(s, 10, 16)
	if err != nil || strconv.FormatUint(n, 10) != s || n == port {
		return 0, denied
	}
	return uint16(n), nil
}
