//go:build windows && amd64

// The job and isolated console checks are taken from the existing desktop
// supervisor. Do not import its profile selection, CLI, or anonymous bootstrap.
package main

import (
	"errors"
	"os"
	"path/filepath"
	"syscall"
	"time"
	"unsafe"
)

const vcExit = 42

var vcUnavailable = errors.New("incompatible x64 Visual C++ runtime")

// Imports of the pinned standalone, not a minimum runtime version guess.
func checkVC(loadErr error, lookup func(string) error) error {
	if loadErr == nil {
		for _, name := range []string{"_Query_perf_counter", "_Query_perf_frequency", "_Thrd_hardware_concurrency", "_Xtime_get_ticks"} {
			if loadErr = lookup(name); loadErr != nil {
				break
			}
		}
	}
	switch loadErr {
	case nil:
		return nil
	case syscall.Errno(126), syscall.Errno(127), syscall.Errno(193): // missing module, missing export, wrong image
		return vcUnavailable
	default:
		return denied
	}
}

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
