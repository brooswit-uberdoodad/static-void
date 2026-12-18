//go:build windows && amd64

package main

import (
	"bytes"
	"io"
	"os"
	"path/filepath"
	"syscall"
	"unsafe"
)

func (v *vault) read() ([]byte, error) {
	file := filepath.Join(v.root, "owner.sealed")
	h, e := v.open(file, false, true, syscall.GENERIC_READ, syscall.FILE_SHARE_READ, syscall.OPEN_EXISTING, 0)
	if e == syscall.ERROR_FILE_NOT_FOUND {
		return nil, nil
	}
	if e != nil {
		return nil, denied
	}
	f := os.NewFile(uintptr(h), file)
	defer f.Close()
	b, e := io.ReadAll(io.LimitReader(f, (256<<10)+1))
	if e != nil || len(b) == 0 || len(b) > 256<<10 {
		return nil, denied
	}
	return b, nil
}

func (v *vault) replace(prior, next []byte) error {
	file := filepath.Join(v.root, "next.sealed")
	h, e := v.open(file, false, true, syscall.GENERIC_WRITE, 0, syscall.CREATE_NEW, 0)
	if e != nil {
		return denied
	}
	f := os.NewFile(uintptr(h), file)
	n, e := f.Write(next)
	flushed := f.Sync()
	if f.Close() != nil || e != nil || n != len(next) || flushed != nil {
		return denied
	}
	old, e := v.read()
	if e != nil || !bytes.Equal(old, prior) {
		return denied
	}
	from, _ := syscall.UTF16PtrFromString(file)
	to, _ := syscall.UTF16PtrFromString(filepath.Join(v.root, "owner.sealed"))
	flags := uintptr(8) // MOVEFILE_WRITE_THROUGH; same directory, no copy fallback
	if prior != nil {
		flags |= 1
	}
	ok, _, _ := kernel.NewProc("MoveFileExW").Call(uintptr(unsafe.Pointer(from)), uintptr(unsafe.Pointer(to)), flags)
	if ok == 0 {
		return denied
	}
	actual, e := v.read()
	if e != nil || !bytes.Equal(actual, next) {
		return denied
	}
	return nil
}

func (v *vault) temporary(name string, value []byte) (func() error, error) {
	if name != "signer.pem" && name != "public.pem" {
		return nil, denied
	}
	file := filepath.Join(v.root, "in-use", name)
	h, e := v.open(file, false, true, syscall.GENERIC_WRITE|0x10000, syscall.FILE_SHARE_READ, syscall.CREATE_NEW, temporaryFile|deleteOnClose)
	if e != nil {
		return nil, denied
	}
	var n uint32
	if syscall.WriteFile(h, value, &n, nil) != nil || int(n) != len(value) {
		syscall.CloseHandle(h)
		return nil, denied
	}
	return func() error {
		if syscall.CloseHandle(h) != nil {
			return denied
		}
		if _, e := os.Lstat(file); !os.IsNotExist(e) {
			return denied
		}
		return nil
	}, nil
}
