//go:build windows && amd64

package main

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/hex"
	"encoding/pem"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"syscall"
	"time"
	"unsafe"
)

func pin(file, expected string) error {
	if !plain(file) {
		return denied
	}
	f, err := os.Open(file)
	if err != nil {
		return denied
	}
	defer f.Close()
	h := sha256.New()
	if _, err = io.Copy(h, f); err != nil || hex.EncodeToString(h.Sum(nil)) != expected {
		return denied
	}
	return nil
}
func initialize(dir string) error {
	priv, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return denied
	}
	key, err := x509.MarshalPKCS8PrivateKey(priv)
	if err != nil {
		return denied
	}
	pub, err := x509.MarshalPKIXPublicKey(&priv.PublicKey)
	if err != nil {
		return denied
	}
	if os.WriteFile(filepath.Join(dir, "private.pem"), pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: key}), 0600) != nil ||
		os.WriteFile(filepath.Join(dir, "public.pem"), pem.EncodeToMemory(&pem.Block{Type: "PUBLIC KEY", Bytes: pub}), 0600) != nil {
		return denied
	}
	return os.Mkdir(filepath.Join(dir, "data"), 0700)
}
func schema(ctx context.Context) bool {
	client := http.Client{Transport: &http.Transport{DisableKeepAlives: true, DisableCompression: true},
		Timeout: 750 * time.Millisecond, CheckRedirect: func(*http.Request, []*http.Request) error { return denied }}
	req, err := http.NewRequestWithContext(ctx, "GET", "http://"+bind+"/v1/database/"+database+"/schema?version=9", nil)
	if err != nil {
		return false
	}
	r, err := client.Do(req)
	if err != nil {
		return false
	}
	defer r.Body.Close()
	if r.StatusCode != 200 {
		return false
	}
	b, err := io.ReadAll(io.LimitReader(r.Body, 262145))
	return err == nil && validSchema(b)
}
func command(exe, dir string, args ...string) *exec.Cmd {
	c := exec.Command(exe, args...)
	c.Dir = dir
	c.Env = []string{"SYSTEMROOT=" + filepath.Dir(system), "USERPROFILE=" + dir, "APPDATA=" + dir, "LOCALAPPDATA=" + dir, "TEMP=" + dir, "TMP=" + dir}
	c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	return c
}

// The standalone has its own new console, not the operator's. Request Ctrl+C
// there, never on a shared terminal. The containing job bounds failed cleanup.
func shutdown(pid uintptr, done <-chan struct{}) error {
	select {
	case <-done:
		return denied
	default:
	}
	ok, _, _ := kernel.NewProc("AttachConsole").Call(pid)
	if ok == 0 {
		return denied
	}
	defer kernel.NewProc("FreeConsole").Call()
	// Never broadcast on a console containing any other process.
	var peers [3]uint32
	count, _, _ := kernel.NewProc("GetConsoleProcessList").Call(uintptr(unsafe.Pointer(&peers[0])), 3)
	me, db := uint32(os.Getpid()), uint32(pid)
	if count != 2 || !((peers[0] == me && peers[1] == db) || (peers[1] == me && peers[0] == db)) {
		return denied
	}
	ok, _, _ = kernel.NewProc("SetConsoleCtrlHandler").Call(0, 1)
	if ok == 0 {
		return denied
	}
	ok, _, _ = kernel.NewProc("GenerateConsoleCtrlEvent").Call(0, 0)
	if ok == 0 {
		return denied
	}
	select {
	case <-done:
		return nil
	case <-time.After(4 * time.Second):
		return denied
	}
}

func run() error {
	if len(os.Args) != 1 || !regexp.MustCompile("^[a-z0-9-]{1,63}$").MatchString(database) ||
		!regexp.MustCompile("^[a-f0-9]{64}$").MatchString(modulePin) {
		return denied
	}
	exe, err := os.Executable()
	if err != nil || !localPath(exe) {
		return denied
	}
	base := filepath.Dir(exe)
	server, tool, js := filepath.Join(base, daemon), filepath.Join(base, cli), filepath.Join(base, module)
	if pin(server, daemonPin) != nil || pin(tool, cliPin) != nil || pin(js, modulePin) != nil || scope() != nil {
		return denied
	}
	if err := requireVC(); err != nil {
		return err
	}
	root, lock, err := secureRoot()
	if err != nil {
		return denied
	}
	defer syscall.CloseHandle(lock)
	if busy, err := owned(0); busy || err != nil {
		return denied
	}
	// A missing marker never promotes or reuses a partially provisioned world.
	marker := filepath.Join(root, "current")
	_, err = os.Lstat(marker)
	fresh := os.IsNotExist(err)
	var dir string
	if fresh {
		dir, err = os.MkdirTemp(root, "world-")
		if err != nil || initialize(dir) != nil {
			return denied
		}
	} else {
		if err != nil || !plain(marker) {
			return denied
		}
		name, err := os.ReadFile(marker)
		if err != nil || !regexp.MustCompile("^world-[0-9]{1,10}$").Match(name) {
			return denied
		}
		dir = filepath.Join(root, string(name))
	}
	if !plain(dir) {
		return denied
	}
	for _, name := range []string{"private.pem", "public.pem", "data"} {
		if !plain(filepath.Join(dir, name)) {
			return denied
		}
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go func() { var b [1]byte; os.Stdin.Read(b[:]); cancel() }()
	c := command(server, dir, "start", "--listen-addr", bind, "--data-dir", filepath.Join(dir, "data"), "--non-interactive",
		"--jwt-priv-key-path", filepath.Join(dir, "private.pem"), "--jwt-pub-key-path", filepath.Join(dir, "public.pem"))
	c.SysProcAttr.CreationFlags = 0x10 // CREATE_NEW_CONSOLE
	if c.Start() != nil {
		return denied
	}
	// Hold a handle before Wait can release the child. Do not trust a recycled PID.
	process, err := syscall.OpenProcess(syscall.SYNCHRONIZE, false, uint32(c.Process.Pid))
	if err != nil {
		return denied
	}
	defer syscall.CloseHandle(process)
	live := func() bool {
		result, err := syscall.WaitForSingleObject(process, 0)
		return err == nil && result == syscall.WAIT_TIMEOUT
	}
	done := make(chan struct{})
	go func() { c.Wait(); close(done) }()
	check := func() (bool, error) {
		if !live() {
			return false, denied
		}
		select {
		case <-done:
			return false, denied
		default:
		}
		ok, e := owned(uint32(c.Process.Pid))
		if !live() {
			return false, denied
		}
		select {
		case <-done:
			return false, denied
		default:
			return ok, e
		}
	}
	publish := func(ctx context.Context) error {
		p := command(tool, dir, "--root-dir", filepath.Join(dir, "cli"), "publish", "--no-config",
			"--server", "http://"+bind, "--anonymous", "--yes=skip-login", "--delete-data=never", "--js-path", js, database)
		if p.Start() != nil {
			return denied
		}
		ended := make(chan error, 1)
		go func() { ended <- p.Wait() }()
		select {
		case <-ctx.Done():
			return denied
		case <-done:
			return denied
		case <-time.After(15 * time.Second):
			return denied
		case err := <-ended:
			return err
		}
	}
	commit := func() error {
		f, err := os.CreateTemp(root, "marker-")
		if err != nil {
			return denied
		}
		_, err = f.WriteString(filepath.Base(dir))
		if f.Close() != nil || err != nil {
			return denied
		}
		if _, err = os.Lstat(marker); !os.IsNotExist(err) {
			return denied
		}
		return os.Rename(f.Name(), marker)
	}
	boot, stop := context.WithTimeout(ctx, 35*time.Second)
	defer stop()
	s := service{check, publish, schema, commit}
	if s.ready(boot, fresh) != nil || ctx.Err() != nil {
		return denied
	}
	if _, err = os.Stdout.WriteString("READY\n"); err != nil {
		return denied
	}
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			if !live() || shutdown(uintptr(c.Process.Pid), done) != nil || !c.ProcessState.Success() {
				return denied
			}
			return nil
		case <-done:
			return denied
		case <-ticker.C:
			if ok, err := check(); !ok || err != nil {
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
