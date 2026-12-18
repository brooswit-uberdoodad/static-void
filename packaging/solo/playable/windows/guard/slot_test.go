package main

import (
	"bytes"
	"crypto/sha256"
	"testing"
)

// No Windows calls, files or real vault. A map of opaque test handles
// checks how records move, not DPAPI's security.
type memory struct {
	data                     []byte
	blobs                    map[string][]byte
	keys                     map[string][32]byte
	dirty, badClose, noVault bool
	failFile                 string
}

func newMemory() *memory                { return &memory{blobs: map[string][]byte{}, keys: map[string][32]byte{}} }
func (m *memory) read() ([]byte, error) { return bytes.Clone(m.data), nil }
func (m *memory) replace(old, b []byte) error {
	if m.dirty || !bytes.Equal(old, m.data) {
		return denied
	}
	m.data = bytes.Clone(b)
	return nil
}
func (m *memory) protect(data []byte, seal bool) ([]byte, error) {
	if m.noVault {
		return nil, denied
	}
	if seal {
		d := sha256.Sum256(data)
		m.blobs[string(d[:])] = bytes.Clone(data)
		return d[:], nil
	}
	b, ok := m.blobs[string(data)]
	if !ok {
		return nil, denied
	}
	return bytes.Clone(b), nil
}
func (m *memory) temporary(name string, data []byte) (func() error, error) {
	if name == m.failFile {
		return nil, denied
	}
	m.keys[name] = sha256.Sum256(data)
	return func() error {
		delete(m.keys, name)
		if m.badClose {
			return denied
		}
		return nil
	}, nil
}

func TestOneSealedSlot(t *testing.T) {
	d := newMemory()
	s := &slot{disk: d, fresh: true}
	if r, e := s.load(); e != nil || r != "FRESH" {
		t.Fatal("create")
	}
	if s.command("SIGN") != nil || len(d.keys) != 2 {
		t.Fatal("startup inputs")
	}
	fingerprint := d.keys["signer.pem"]
	if s.command("STAGE YWJj") == nil || s.command("CLEAR") != nil || len(d.keys) != 0 {
		t.Fatal("clear before storage")
	}
	if s.command("COMMIT ZGVm") == nil || s.command("STAGE YWJj") != nil {
		t.Fatal("staging order")
	}
	if _, e := (&slot{disk: d}).load(); e == nil {
		t.Fatal("reopened incomplete enrollment")
	}
	if s.command("COMMIT ZGVm") != nil || s.command("COMMIT YWJj") == nil {
		t.Fatal("commit exactly once")
	}
	if _, e := (&slot{disk: d, fresh: true}).load(); e == nil {
		t.Fatal("overwrote slot")
	}
	next := &slot{disk: d}
	if r, e := next.load(); e != nil || r != "EXISTING ZGVm" {
		t.Fatal("reopen")
	}
	if next.command("SIGN") != nil || d.keys["signer.pem"] != fingerprint || next.command("CLEAR") != nil {
		t.Fatal("rotated signer")
	}
	if next.command("STAGE YWJj") == nil || next.command("COMMIT YWJj") != nil {
		t.Fatal("re-enrolled")
	}
}
func TestFailureKeepsRecord(t *testing.T) {
	for _, why := range []string{"foreign", "missing", "conflict", "failed-write", "corrupt"} {
		d := newMemory()
		s := &slot{disk: d, fresh: true}
		for _, line := range []string{"SIGN", "CLEAR", "STAGE YWJj", "COMMIT ZGVm"} {
			if s.command(line) != nil {
				t.Fatal("setup")
			}
		}
		next := &slot{disk: d}
		switch why {
		case "foreign":
			d.noVault = true
		case "corrupt":
			d.data[0] ^= 255
		case "missing":
			d.data = nil
		}
		if why == "conflict" || why == "failed-write" {
			if _, e := next.load(); e != nil || next.command("SIGN") != nil || next.command("CLEAR") != nil {
				t.Fatal("setup")
			}
			if why == "conflict" {
				d.data[0] ^= 1
			} else {
				d.dirty = true
			}
			before := bytes.Clone(d.data)
			if next.command("COMMIT Z2hp") == nil || !bytes.Equal(before, d.data) {
				t.Fatal(why)
			}
		} else if _, e := next.load(); e == nil {
			t.Fatal(why)
		}
	}
}
func TestNoTemporaryFallback(t *testing.T) {
	for _, why := range []string{"signer.pem", "public.pem", "clear", "vault", "pipe-close"} {
		d := newMemory()
		s := &slot{disk: d, fresh: true}
		d.failFile = why
		d.badClose = why == "clear"
		d.noVault = why == "vault"
		e := s.command("SIGN")
		if why == "clear" {
			if e != nil || s.command("CLEAR") == nil {
				t.Fatal("unconfirmed removal")
			}
		} else if why == "pipe-close" {
			if e != nil || s.closeKeys() != nil {
				t.Fatal("cleanup")
			}
		} else if e == nil {
			t.Fatal(why)
		}
		if len(d.keys) != 0 || s.command("STAGE YWJj") == nil || d.data != nil {
			t.Fatal("residue or unauthorized write")
		}
	}
}
