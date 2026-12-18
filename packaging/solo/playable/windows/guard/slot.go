package main

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"errors"
	"strings"
)

var denied = errors.New("private profile unavailable")

type disk interface {
	// Both operations are under one exclusive lock. Replace verifies the
	// original sealed bytes, not just their pathname or a missing marker.
	read() ([]byte, error)
	replace(prior, next []byte) error
	protect(data []byte, seal bool) ([]byte, error)
	temporary(name string, value []byte) (func() error, error)
}

type record struct {
	Signer    []byte
	Owner     []byte
	Committed bool
}

type slot struct {
	disk
	fresh, opened, cleared, staged, committed bool
	prior                                     []byte
	sealedSigner                              []byte
	cleanup                                   []func() error
}

func bounded(b []byte) bool { return len(b) > 0 && len(b) <= 65536 }
func (s *slot) load() (string, error) {
	old, e := s.read()
	if e != nil {
		return "", denied
	}
	if s.fresh {
		if old != nil {
			return "", denied
		}
		return "FRESH", nil
	}
	if len(old) == 0 {
		return "", denied
	}
	raw, e := s.protect(old, false)
	if e != nil {
		return "", denied
	}
	defer clear(raw)
	var r record
	if json.Unmarshal(raw, &r) != nil || !r.Committed || !bounded(r.Owner) || !bounded(r.Signer) {
		return "", denied
	}
	s.prior = old
	s.sealedSigner = r.Signer
	return "EXISTING " + base64.StdEncoding.EncodeToString(r.Owner), nil
}

func (s *slot) closeKeys() error {
	var fail error
	for _, close := range s.cleanup {
		if close() != nil {
			fail = denied
		}
	}
	s.cleanup = nil
	return fail
}
func (s *slot) signer() error {
	if s.opened {
		return denied
	}
	s.opened = true
	if s.fresh {
		key, e := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
		if e != nil {
			return denied
		}
		der, e := x509.MarshalPKCS8PrivateKey(key)
		if e != nil {
			return denied
		}
		defer clear(der)
		s.sealedSigner, e = s.protect(der, true)
		if e != nil || !bounded(s.sealedSigner) || bytes.Contains(s.sealedSigner, der) {
			return denied
		}
	}
	der, e := s.protect(s.sealedSigner, false)
	if e != nil {
		return denied
	}
	defer clear(der)
	key, e := x509.ParsePKCS8PrivateKey(der)
	ec, ok := key.(*ecdsa.PrivateKey)
	if e != nil || !ok || ec.Curve != elliptic.P256() {
		return denied
	}
	pub, e := x509.MarshalPKIXPublicKey(&ec.PublicKey)
	if e != nil {
		return denied
	}
	for _, k := range []struct {
		name, kind string
		data       []byte
	}{
		{"public.pem", "PUBLIC KEY", pub}, {"signer.pem", "PRIVATE KEY", der},
	} {
		b := pem.EncodeToMemory(&pem.Block{Type: k.kind, Bytes: k.data})
		close, e := s.temporary(k.name, b)
		clear(b)
		if e != nil {
			s.closeKeys()
			return denied
		}
		s.cleanup = append(s.cleanup, close)
	}
	return nil
}
func (s *slot) save(encoded string, commit bool) error {
	if !s.cleared || s.committed || (!commit && (!s.fresh || s.staged)) || (commit && s.fresh && !s.staged) {
		return denied
	}
	owner, e := base64.StdEncoding.Strict().DecodeString(encoded)
	if e != nil || !bounded(owner) || base64.StdEncoding.EncodeToString(owner) != encoded {
		return denied
	}
	raw, e := json.Marshal(record{s.sealedSigner, owner, commit})
	if e != nil {
		return denied
	}
	defer clear(raw)
	sealed, e := s.protect(raw, true)
	if e != nil || len(sealed) == 0 || bytes.Contains(sealed, raw) {
		return denied
	}
	check, e := s.protect(sealed, false)
	defer clear(check)
	if e != nil || !bytes.Equal(raw, check) || s.replace(s.prior, sealed) != nil {
		return denied
	}
	s.prior = sealed
	s.staged = true
	s.committed = commit
	return nil
}

// Invalid input terminates the guard. Never retry a write on a lost response.
func (s *slot) command(line string) error {
	switch {
	case line == "SIGN":
		return s.signer()
	case line == "CLEAR" && s.opened && !s.cleared && len(s.cleanup) == 2:
		if s.closeKeys() != nil {
			return denied
		}
		s.cleared = true
		return nil
	case strings.HasPrefix(line, "STAGE "):
		return s.save(line[6:], false)
	case strings.HasPrefix(line, "COMMIT "):
		return s.save(line[7:], true)
	}
	return denied
}
