//go:build windows && amd64

package main

import (
	"crypto/sha256"
	"os"
	"path/filepath"
	"runtime"
	"syscall"
	"unsafe"
)

var kernel = syscall.NewLazyDLL("kernel32.dll")

func system(name string) *syscall.LazyDLL {
	var b [512]uint16
	n, _, _ := kernel.NewProc("GetSystemDirectoryW").Call(uintptr(unsafe.Pointer(&b[0])), uintptr(len(b)))
	if n == 0 || n >= uintptr(len(b)) {
		os.Exit(1)
	}
	return syscall.NewLazyDLL(filepath.Join(syscall.UTF16ToString(b[:n]), name))
}

var adv = system("advapi32.dll")
var dpapi = system("crypt32.dll")

type vault struct {
	root, sid string
	entropy   [32]byte
	locks     []syscall.Handle
}

type blob struct {
	size uint32
	p    *byte
}

func (v *vault) protect(data []byte, seal bool) ([]byte, error) {
	if len(data) == 0 || len(data) > 256<<10 {
		return nil, denied
	}
	name := "CryptUnprotectData"
	if seal {
		name = "CryptProtectData"
	}
	in, context := blob{uint32(len(data)), &data[0]}, blob{32, &v.entropy[0]}
	var out blob
	// CRYPTPROTECT_UI_FORBIDDEN only. In particular never LOCAL_MACHINE.
	ok, _, _ := dpapi.NewProc(name).Call(uintptr(unsafe.Pointer(&in)), 0, uintptr(unsafe.Pointer(&context)), 0, 0, 1, uintptr(unsafe.Pointer(&out)))
	runtime.KeepAlive(data)
	runtime.KeepAlive(v)
	if ok == 0 || out.p == nil {
		return nil, denied
	}
	defer syscall.LocalFree(syscall.Handle(uintptr(unsafe.Pointer(out.p))))
	if out.size == 0 || out.size > 256<<10 {
		return nil, denied
	}
	native := unsafe.Slice(out.p, out.size)
	defer clear(native)
	return append([]byte(nil), native...), nil
}

func (v *vault) acl(dir bool) string {
	flags := ""
	if dir {
		flags = "OICI"
	}
	return "D:P(A;" + flags + ";FA;;;" + v.sid + ")"
}
func (v *vault) attributes(dir bool) (*syscall.SecurityAttributes, func(), error) {
	s, _ := syscall.UTF16PtrFromString("O:" + v.sid + v.acl(dir))
	var sd uintptr
	ok, _, _ := adv.NewProc("ConvertStringSecurityDescriptorToSecurityDescriptorW").Call(
		uintptr(unsafe.Pointer(s)), 1, uintptr(unsafe.Pointer(&sd)), 0)
	if ok == 0 || sd == 0 {
		return nil, nil, denied
	}
	a := &syscall.SecurityAttributes{SecurityDescriptor: sd}
	a.Length = uint32(unsafe.Sizeof(*a))
	return a, func() { syscall.LocalFree(syscall.Handle(sd)) }, nil
}

// Read owner and protected DACL from the actual open object, not its pathname.
func (v *vault) private(h syscall.Handle, dir bool) bool {
	var owner *syscall.SID
	var sd uintptr
	rc, _, _ := adv.NewProc("GetSecurityInfo").Call(uintptr(h), 1, 5, uintptr(unsafe.Pointer(&owner)), 0, 0, 0, uintptr(unsafe.Pointer(&sd)))
	if rc != 0 || sd == 0 {
		return false
	}
	defer syscall.LocalFree(syscall.Handle(sd))
	if owner == nil {
		return false
	}
	who, e := owner.String()
	if e != nil || who != v.sid {
		return false
	}
	var text *uint16
	var n uint32
	ok, _, _ := adv.NewProc("ConvertSecurityDescriptorToStringSecurityDescriptorW").Call(sd, 1, 4, uintptr(unsafe.Pointer(&text)), uintptr(unsafe.Pointer(&n)))
	if ok == 0 || text == nil {
		return false
	}
	defer syscall.LocalFree(syscall.Handle(uintptr(unsafe.Pointer(text))))
	return n > 0 && n <= 4096 && syscall.UTF16ToString(unsafe.Slice(text, n)) == v.acl(dir)
}

const (
	readControl   = 0x20000
	temporaryFile = 0x100
	deleteOnClose = 0x4000000
)

func (v *vault) open(file string, dir, protect bool, access, share, creation, flags uint32) (syscall.Handle, error) {
	p, e := syscall.UTF16PtrFromString(file)
	if e != nil {
		return 0, denied
	}
	var a *syscall.SecurityAttributes
	if creation == syscall.CREATE_NEW {
		var free func()
		a, free, e = v.attributes(false)
		if e != nil {
			return 0, denied
		}
		defer free()
	}
	if protect {
		access |= readControl
	}
	if dir {
		flags |= syscall.FILE_FLAG_BACKUP_SEMANTICS
	}
	h, e := syscall.CreateFile(p, access, share, a, creation, flags|syscall.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if e != nil {
		return 0, e
	}
	var info syscall.ByHandleFileInformation
	if syscall.GetFileInformationByHandle(h, &info) != nil ||
		info.FileAttributes&syscall.FILE_ATTRIBUTE_REPARSE_POINT != 0 ||
		(info.FileAttributes&syscall.FILE_ATTRIBUTE_DIRECTORY != 0) != dir ||
		(!dir && info.NumberOfLinks != 1) || (protect && !v.private(h, dir)) {
		syscall.CloseHandle(h)
		return 0, denied
	}
	return h, nil
}

func (v *vault) hold(path string, dir, protect bool, share uint32) error {
	h, e := v.open(path, dir, protect, 0, share, syscall.OPEN_EXISTING, 0)
	if e != nil {
		return denied
	}
	v.locks = append(v.locks, h)
	return nil
}
func (v *vault) release() error {
	var err error
	for i := len(v.locks) - 1; i >= 0; i-- {
		if syscall.CloseHandle(v.locks[i]) != nil {
			err = denied
		}
	}
	v.locks = nil
	return err
}
func (v *vault) mkdir(path string) error {
	a, free, e := v.attributes(true)
	if e != nil {
		return denied
	}
	defer free()
	p, e := syscall.UTF16PtrFromString(path)
	if e != nil {
		return denied
	}
	return syscall.CreateDirectory(p, a)
}
func (v *vault) parents(p string) error {
	vol := filepath.VolumeName(p)
	if len(vol) != 2 || !filepath.IsAbs(p) {
		return denied
	}
	drive, _ := syscall.UTF16PtrFromString(vol + "\\")
	kind, _, _ := kernel.NewProc("GetDriveTypeW").Call(uintptr(unsafe.Pointer(drive)))
	if kind != 3 {
		return denied
	}
	// Pin each component from the drive root down, denying rename.
	var stack []string
	for ; p != filepath.Dir(p); p = filepath.Dir(p) {
		stack = append(stack, p)
	}
	for i := len(stack) - 1; i >= 0; i-- {
		if v.hold(stack[i], true, false, syscall.FILE_SHARE_READ|syscall.FILE_SHARE_WRITE) != nil {
			return denied
		}
	}
	return nil
}
func (v *vault) identify() error {
	tok, e := syscall.OpenCurrentProcessToken()
	if e != nil {
		return denied
	}
	defer tok.Close()
	user, e := tok.GetTokenUser()
	if e != nil {
		return denied
	}
	v.sid, e = user.User.Sid.String()
	if e != nil || v.sid == "" {
		return denied
	}
	return nil
}

func (v *vault) bootstrap(temp, mode, runID string) error {
	if v.parents(temp) != nil {
		return denied
	}
	profile := filepath.Join(temp, "sv-playtest-"+runID)
	if mode == "create" && v.mkdir(profile) != nil {
		return denied
	}
	return v.hold(profile, true, true, syscall.FILE_SHARE_READ|syscall.FILE_SHARE_WRITE)
}

func (v *vault) reserve(profile, image, context string, fresh bool) error {
	v.entropy = sha256.Sum256([]byte("private-gameplay-v1:" + context))
	rw := uint32(syscall.FILE_SHARE_READ | syscall.FILE_SHARE_WRITE)
	if v.parents(filepath.Dir(profile)) != nil || v.parents(filepath.Dir(image)) != nil ||
		v.hold(image, false, false, syscall.FILE_SHARE_READ) != nil ||
		v.hold(profile, true, true, rw) != nil {
		return denied
	}
	v.root = filepath.Join(profile, "private-gameplay-v1")
	for _, p := range []string{v.root, filepath.Join(v.root, "data"), filepath.Join(v.root, "in-use")} {
		if fresh && v.mkdir(p) != nil {
			return denied
		}
		if v.hold(p, true, true, rw) != nil {
			return denied
		}
	}
	disposition := uint32(syscall.OPEN_EXISTING)
	if fresh {
		disposition = syscall.CREATE_NEW
	}
	h, e := v.open(filepath.Join(v.root, "active.lock"), false, true, syscall.GENERIC_WRITE, 0, disposition, 0)
	if e != nil {
		return denied
	}
	v.locks = append(v.locks, h)
	for _, p := range []string{"next.sealed", "in-use/signer.pem", "in-use/public.pem"} {
		if _, e := os.Lstat(filepath.Join(v.root, p)); !os.IsNotExist(e) {
			return denied
		}
	}
	return nil
}
