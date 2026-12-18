//go:build windows && amd64

package main

import (
	"bufio"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

func run() error {
	if len(os.Args) != 1 {
		return denied
	}
	profile, e := os.Getwd()
	if e != nil {
		return denied
	}
	exe, e := os.Executable()
	if e != nil {
		return denied
	}
	in := bufio.NewScanner(os.Stdin)
	in.Buffer(make([]byte, 1024), 90000)
	if !in.Scan() {
		return denied
	}
	v := &vault{}
	defer v.release()
	if v.identify() != nil {
		return denied
	}
	if regexp.MustCompile("^PROFILE (create|reopen) [a-f0-9]{32}$").MatchString(in.Text()) {
		mode, id, _ := strings.Cut(in.Text()[8:], " ")
		if v.bootstrap(profile, mode, id) != nil || v.release() != nil {
			return denied
		}
		_, e = fmt.Println("PROFILE")
		return e
	}
	if !regexp.MustCompile("^sv-playtest-[a-f0-9]{32}$").MatchString(filepath.Base(profile)) ||
		!regexp.MustCompile("^(create|reopen) [a-f0-9]{64}$").MatchString(in.Text()) {
		return denied
	}
	mode, context, _ := strings.Cut(in.Text(), " ")
	s := &slot{disk: v, fresh: mode == "create"}
	defer s.closeKeys()
	if v.reserve(profile, filepath.Join(filepath.Dir(exe), "lease-win.exe"), context, s.fresh) != nil {
		return denied
	}
	result, e := s.load()
	if e != nil {
		return denied
	}
	if _, e = fmt.Println(result); e != nil {
		return denied
	}
	var deadline *time.Timer
	for in.Scan() {
		line := in.Text()
		if line == "END" {
			if s.closeKeys() != nil || v.release() != nil {
				return denied
			}
			_, e = fmt.Println("RELEASED")
			return e
		}
		if line == "SIGN" {
			deadline = time.AfterFunc(16*time.Second, func() { os.Exit(1) })
		}
		if s.command(line) != nil {
			return denied
		}
		if line == "CLEAR" && (deadline == nil || !deadline.Stop()) {
			return denied
		}
		if _, e = fmt.Println("OK"); e != nil {
			return denied
		}
	}
	return denied
}
func main() {
	// Do not expose diagnostics or pipe contents on any error.
	defer func() {
		if recover() != nil {
			os.Exit(1)
		}
	}()
	if run() != nil {
		os.Exit(1)
	}
}
