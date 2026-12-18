//go:build windows && amd64

package main

import (
	"os"
	"path/filepath"
	"syscall"
	"unsafe"
)

var kernel = syscall.NewLazyDLL("kernel32.dll")

func systemDir() string {
	var b [512]uint16
	n, _, _ := kernel.NewProc("GetSystemDirectoryW").Call(uintptr(unsafe.Pointer(&b[0])), uintptr(len(b)))
	if n == 0 || n >= uintptr(len(b)) {
		os.Exit(1)
	}
	return syscall.UTF16ToString(b[:n])
}

var system = systemDir()

// Restrict the library and all dependent DLLs to the x64 system directory.
func requireVC() error {
	path, err := syscall.UTF16PtrFromString(filepath.Join(system, "MSVCP140.dll"))
	if err != nil {
		return denied
	}
	const searchSystem32 = 0x800 // LOAD_LIBRARY_SEARCH_SYSTEM32
	h, _, err := kernel.NewProc("LoadLibraryExW").Call(uintptr(unsafe.Pointer(path)), 0, searchSystem32)
	if h == 0 {
		return checkVC(err, nil)
	}
	defer syscall.FreeLibrary(syscall.Handle(h))
	return checkVC(nil, func(name string) error {
		_, err := syscall.GetProcAddress(syscall.Handle(h), name)
		return err
	})
}

var adv = syscall.NewLazyDLL(filepath.Join(system, "advapi32.dll"))
var table = syscall.NewLazyDLL(filepath.Join(system, "iphlpapi.dll")).NewProc("GetExtendedTcpTable")

// This process holds the sole, non-inherited job handle for its entire lifetime.
// Children automatically join; closing Electron's pipe or killing this supervisor
// also terminates any remaining children. Never attach a foreign PID.
func scope() error {
	job, _, _ := kernel.NewProc("CreateJobObjectW").Call(0, 0)
	if job == 0 {
		return denied
	}
	// Win64 JOBOBJECT_EXTENDED_LIMIT_INFORMATION, LimitFlags at byte 16.
	var limits [18]uint64
	limits[2] = 0x2000 // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
	ok, _, _ := kernel.NewProc("SetInformationJobObject").Call(job, 9, uintptr(unsafe.Pointer(&limits)), unsafe.Sizeof(limits))
	if ok == 0 {
		return denied
	}
	self, err := syscall.GetCurrentProcess()
	if err != nil {
		return denied
	}
	ok, _, _ = kernel.NewProc("AssignProcessToJobObject").Call(job, uintptr(self))
	if ok == 0 {
		return denied
	}
	return nil
}

func owned(pid uint32) (bool, error) {
	count := 0
	for _, family := range []uintptr{syscall.AF_INET, syscall.AF_INET6} {
		var size uint32
		rc, _, _ := table.Call(0, uintptr(unsafe.Pointer(&size)), 0, family, 3, 0)
		if rc != 122 || size < 4 || size > 4<<20 {
			return false, denied
		}
		b := make([]byte, size)
		rc, _, _ = table.Call(uintptr(unsafe.Pointer(&b[0])), uintptr(unsafe.Pointer(&size)), 0, family, 3, 0)
		if rc != 0 || int(size) > len(b) {
			return false, denied
		}
		n, err := listeners(b[:size], family == syscall.AF_INET6, pid)
		if err != nil {
			return false, err
		}
		count += n
	}
	return count == 1, nil
}

func plain(path string) bool {
	p, err := syscall.UTF16PtrFromString(path)
	if err != nil {
		return false
	}
	flags, err := syscall.GetFileAttributes(p)
	return err == nil && flags&syscall.FILE_ATTRIBUTE_REPARSE_POINT == 0
}
func localPath(p string) bool {
	vol := filepath.VolumeName(p)
	if len(vol) != 2 || !filepath.IsAbs(p) {
		return false
	}
	drive, _ := syscall.UTF16PtrFromString(vol + "\\")
	kind, _, _ := kernel.NewProc("GetDriveTypeW").Call(uintptr(unsafe.Pointer(drive)))
	if kind != 3 {
		return false
	}
	for ; p != filepath.Dir(p); p = filepath.Dir(p) {
		if !plain(p) {
			return false
		}
	}
	return true
}

func secureRoot() (string, syscall.Handle, error) {
	tok, err := syscall.OpenCurrentProcessToken()
	if err != nil {
		return "", 0, denied
	}
	defer tok.Close()
	user, err := tok.GetTokenUser()
	if err != nil {
		return "", 0, denied
	}
	sid, err := user.User.Sid.String()
	if err != nil {
		return "", 0, denied
	}
	home, err := tok.GetUserProfileDirectory()
	if err != nil {
		return "", 0, denied
	}
	parent := filepath.Join(home, "AppData", "Local")
	if !localPath(parent) {
		return "", 0, denied
	}
	dir := filepath.Join(parent, "StaticVoid-Solo-"+modulePin)
	p, err := syscall.UTF16PtrFromString(dir)
	if err != nil {
		return "", 0, denied
	}
	sddl, _ := syscall.UTF16PtrFromString("O:" + sid + "D:P(A;OICI;FA;;;" + sid + ")")
	var sd uintptr
	ok, _, _ := adv.NewProc("ConvertStringSecurityDescriptorToSecurityDescriptorW").Call(
		uintptr(unsafe.Pointer(sddl)), 1, uintptr(unsafe.Pointer(&sd)), 0)
	if ok == 0 {
		return "", 0, denied
	}
	defer syscall.LocalFree(syscall.Handle(sd))
	sa := syscall.SecurityAttributes{SecurityDescriptor: sd}
	sa.Length = uint32(unsafe.Sizeof(sa))
	if err = syscall.CreateDirectory(p, &sa); err != nil && err != syscall.ERROR_ALREADY_EXISTS {
		return "", 0, denied
	}
	if !plain(dir) {
		return "", 0, denied
	}
	var owner *syscall.SID
	var actual uintptr
	rc, _, _ := adv.NewProc("GetNamedSecurityInfoW").Call(uintptr(unsafe.Pointer(p)), 1, 5,
		uintptr(unsafe.Pointer(&owner)), 0, 0, 0, uintptr(unsafe.Pointer(&actual)))
	if rc != 0 || owner == nil || actual == 0 {
		return "", 0, denied
	}
	defer syscall.LocalFree(syscall.Handle(actual))
	who, err := owner.String()
	if err != nil {
		return "", 0, denied
	}
	var text *uint16
	var length uint32
	ok, _, _ = adv.NewProc("ConvertSecurityDescriptorToStringSecurityDescriptorW").Call(actual, 1, 4,
		uintptr(unsafe.Pointer(&text)), uintptr(unsafe.Pointer(&length)))
	if ok == 0 || text == nil || length > 4096 {
		return "", 0, denied
	}
	defer syscall.LocalFree(syscall.Handle(uintptr(unsafe.Pointer(text))))
	if !privateACL(sid, who, syscall.UTF16ToString(unsafe.Slice(text, length))) {
		return "", 0, denied
	}
	lock, err := syscall.UTF16PtrFromString(filepath.Join(dir, "active.lock"))
	if err != nil {
		return "", 0, denied
	}
	// Exclusive handle, released automatically on crash. Never follow a junction.
	h, err := syscall.CreateFile(lock, syscall.GENERIC_WRITE, 0, nil, syscall.OPEN_ALWAYS, syscall.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if err != nil {
		return "", 0, denied
	}
	return dir, h, nil
}
