//go:build windows && amd64

package main

import (
	"bufio"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

const runtimeHash = "e9ab45cc00bbe4e14f43c27e2c7e743d0dbb97986b3be3d8380c6a3576118189"

var tcp = syscall.NewLazyDLL(filepath.Join(system, "iphlpapi.dll")).NewProc("GetExtendedTcpTable")

func snapshot(family, class uintptr) ([]byte, error) {
	var size uint32
	if tcp.Find() != nil {
		return nil, denied
	}
	rc, _, _ := tcp.Call(0, uintptr(unsafe.Pointer(&size)), 0, family, class, 0)
	if rc != 122 || size < 4 || size > maxBytes {
		return nil, denied
	}
	b := make([]byte, size)
	rc, _, _ = tcp.Call(uintptr(unsafe.Pointer(&b[0])), uintptr(unsafe.Pointer(&size)), 0, family, class, 0)
	if rc != 0 || size > uint32(len(b)) {
		return nil, denied
	}
	return b[:size], nil
}
func observe(pid uint32, peer uint16) (observation, error) {
	v6, err := snapshot(syscall.AF_INET6, 3)
	if err != nil {
		return observation{}, err
	}
	v4, err := snapshot(syscall.AF_INET, 8)
	if err != nil {
		return observation{}, err
	}
	return inspect(v4, v6, pid, peer)
}

// Hold a deny-write/deny-delete handle from digest verification through exit.
func image(file string) (*os.File, error) {
	p, err := syscall.UTF16PtrFromString(file)
	if err != nil || !localPath(file) {
		return nil, denied
	}
	h, err := syscall.CreateFile(p, syscall.GENERIC_READ, syscall.FILE_SHARE_READ, nil, syscall.OPEN_EXISTING, syscall.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if err != nil {
		return nil, denied
	}
	f := os.NewFile(uintptr(h), file)
	hash := sha256.New()
	if _, err = io.Copy(hash, f); err != nil || hex.EncodeToString(hash.Sum(nil)) != runtimeHash {
		f.Close()
		return nil, denied
	}
	return f, nil
}

// Use the actual CreateProcess handle throughout; no PID lookup or arbitrary
// target. The private main's ACL-checked slot supplies only the working dir.
func start(file, dir string) (syscall.ProcessInformation, error) {
	var pi syscall.ProcessInformation
	data, key, pub := filepath.Join(dir, "data"), filepath.Join(dir, "in-use", "signer.pem"), filepath.Join(dir, "in-use", "public.pem")
	for _, p := range []string{data, key, pub} {
		if !localPath(p) {
			return pi, denied
		}
	}
	argv := []string{file, "start", "--listen-addr", "127.0.0.1:3000", "--data-dir", data, "--non-interactive", "--jwt-priv-key-path", key, "--jwt-pub-key-path", pub}
	for i, a := range argv {
		argv[i] = syscall.EscapeArg(a)
	}
	app, _ := syscall.UTF16PtrFromString(file)
	cmd, _ := syscall.UTF16PtrFromString(strings.Join(argv, " "))
	cwd, _ := syscall.UTF16PtrFromString(dir)
	// Suppress all handle inheritance. Supply only the private working root
	// and the Windows system root, never the main process environment.
	var env []uint16
	for _, entry := range []string{"APPDATA=" + dir, "LOCALAPPDATA=" + dir, "SYSTEMROOT=" + filepath.Dir(system), "TEMP=" + dir, "TMP=" + dir, "USERPROFILE=" + dir} {
		value, err := syscall.UTF16FromString(entry)
		if err != nil {
			return pi, denied
		}
		env = append(env, value...)
	}
	env = append(env, 0)
	si := syscall.StartupInfo{Flags: syscall.STARTF_USESHOWWINDOW, ShowWindow: syscall.SW_HIDE}
	si.Cb = uint32(unsafe.Sizeof(si))
	const newConsoleUnicode = 0x10 | 0x400
	err := syscall.CreateProcess(app, cmd, nil, nil, false, newConsoleUnicode, &env[0], cwd, &si, &pi)
	return pi, err
}

func run() error {
	if len(os.Args) != 1 || scope() != nil {
		return denied
	}
	if err := requireVC(); err != nil {
		return err
	}
	self, e := os.Executable()
	if e != nil || !localPath(self) {
		return denied
	}
	dir, e := os.Getwd()
	if e != nil || filepath.Base(dir) != "private-gameplay-v1" || !localPath(dir) {
		return denied
	}
	bin := filepath.Join(filepath.Dir(self), "spacetimedb-standalone.exe")
	f, e := image(bin)
	if e != nil {
		return denied
	}
	defer f.Close()
	if _, e = observe(0, 0); e != nil {
		return denied
	}
	pi, e := start(bin, dir)
	if e != nil {
		return denied
	}
	syscall.CloseHandle(pi.Thread)
	defer syscall.CloseHandle(pi.Process)
	live := func() bool {
		r, e := syscall.WaitForSingleObject(pi.Process, 0)
		return e == nil && r == syscall.WAIT_TIMEOUT
	}
	done := make(chan struct{})
	go func() {
		if r, e := syscall.WaitForSingleObject(pi.Process, syscall.INFINITE); e == nil && r == syscall.WAIT_OBJECT_0 {
			close(done)
		}
	}()
	proof := func(peer uint16) (observation, error) {
		if !live() {
			return observation{}, denied
		}
		o, e := observe(pi.ProcessId, peer)
		if e != nil || !live() {
			return observation{}, denied
		}
		return o, nil
	}
	// A closed parent pipe is never an orderly stop. Job teardown on error
	// contains failures but cannot acknowledge a saved game.
	requests := make(chan string)
	go func() {
		defer close(requests)
		input := bufio.NewScanner(os.Stdin)
		input.Buffer(make([]byte, 16), 16)
		for input.Scan() {
			requests <- input.Text()
		}
	}()
	tick := time.NewTicker(50 * time.Millisecond)
	defer tick.Stop()
	deadline := time.Now().Add(12 * time.Second)
	var stamp uint64
	for {
		select {
		case <-done:
			return denied
		case <-tick.C:
			o, e := proof(0)
			if e != nil || (stamp != 0 && o.stamp != stamp) {
				return denied
			}
			if stamp == 0 {
				if time.Now().After(deadline) {
					return denied
				}
				if o.stamp != 0 {
					stamp = o.stamp
					if _, e = fmt.Printf("READY %d %016x\n", pi.ProcessId, stamp); e != nil {
						return denied
					}
					tick.Reset(time.Second)
				}
			}
		case line, ok := <-requests:
			if !ok || stamp == 0 {
				return denied
			}
			if line == "STOP" {
				o, e := proof(0)
				if e != nil || o.stamp != stamp || shutdown(uintptr(pi.ProcessId), done) != nil {
					return denied
				}
				var status uint32
				if syscall.GetExitCodeProcess(pi.Process, &status) != nil || status != 0 {
					return denied
				}
				if _, e = observe(0, 0); e != nil {
					return denied
				}
				_, e = fmt.Println("STOPPED")
				return e
			}
			peer, e := parsePort(line)
			if e != nil {
				return denied
			}
			o, e := proof(peer)
			if e != nil || o.stamp != stamp {
				return denied
			}
			if peer != 0 && !o.accepted {
				_, e = fmt.Println("PENDING")
			} else {
				_, e = fmt.Printf("OWN %d %016x %d\n", pi.ProcessId, stamp, peer)
			}
			if e != nil {
				return denied
			}
		}
	}
}
func main() {
	if err := run(); err != nil {
		if err == vcUnavailable {
			os.Exit(vcExit)
		}
		os.Exit(1)
	}
}
