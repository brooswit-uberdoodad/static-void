package main

import (
	"context"
	"encoding/binary"
	"strings"
	"syscall"
	"testing"
)

func TestVCPrerequisite(t *testing.T) {
	if vcExit != 42 || checkVC(syscall.Errno(126), nil) != vcUnavailable ||
		checkVC(syscall.Errno(193), nil) != vcUnavailable || checkVC(syscall.Errno(5), nil) != denied {
		t.Fatal("missing or wrong DLL must differ from policy denial")
	}
	exports := []string{"_Query_perf_counter", "_Query_perf_frequency", "_Thrd_hardware_concurrency", "_Xtime_get_ticks"}
	for _, missing := range append(exports, "") {
		count := 0
		err := checkVC(nil, func(name string) error {
			if name != exports[count] {
				t.Fatal(name)
			}
			count++
			if name == missing {
				return syscall.Errno(127)
			}
			return nil
		})
		if missing == "" && (err != nil || count != 4) || missing != "" && err != vcUnavailable {
			t.Fatalf("missing %q: %v", missing, err)
		}
	}
}

func rows(ip [4]byte, pid uint32) []byte {
	b := make([]byte, 28)
	b[0] = 1
	copy(b[8:], ip[:])
	binary.BigEndian.PutUint16(b[12:], 3000)
	binary.LittleEndian.PutUint32(b[24:], pid)
	return b
}
func TestOwnership(t *testing.T) {
	good := rows([4]byte{127, 0, 0, 1}, 571)
	if n, e := listeners(good, false, 571); e != nil || n != 1 {
		t.Fatal("missing child")
	}
	dup := append(append([]byte{}, good...), good[4:]...)
	dup[0] = 2
	for _, b := range [][]byte{good[:12], dup, rows([4]byte{}, 571), rows([4]byte{10, 0, 0, 1}, 571), rows([4]byte{127, 0, 0, 1}, 999)} {
		if _, e := listeners(b, false, 571); e == nil {
			t.Fatal("accepted wrong owner")
		}
	}
	if _, e := listeners(good, false, 0); e == nil {
		t.Fatal("pre-existing listener")
	}
	v6 := make([]byte, 60)
	v6[0] = 1
	binary.BigEndian.PutUint16(v6[24:], 3000)
	if _, e := listeners(v6, true, 571); e == nil {
		t.Fatal("competing IPv6")
	}
	binary.BigEndian.PutUint16(good[12:], 3001)
	if n, e := listeners(good, false, 571); n != 0 || e != nil {
		t.Fatal("other port")
	}
}
func TestSaveACL(t *testing.T) {
	sid := "S-1-5-21-1-2-3-1001"
	expected := "D:P(A;OICI;FA;;;" + sid + ")"
	if !privateACL(sid, sid, expected) || privateACL(sid, sid+"1", expected) || privateACL(sid, sid, expected+"(A;;FA;;;WD)") || privateACL(sid, sid, expected[3:]) {
		t.Fatal("save policy")
	}
}
func TestSchema(t *testing.T) {
	full := `{"V9":{"tables":[{"name":"room"},{"name":"player","table_access":{"Private":{}}}],"reducers":[{"name":"join_room"},{"name":"move_intent"},{"name":"action_intent"}],"misc_exports":[{"View":{"name":"players_in_my_room","is_public":true,"is_anonymous":false}},{"View":{"name":"entity_in_my_room","is_public":true,"is_anonymous":false}}]}}`
	if !validSchema([]byte(full)) {
		t.Fatal("v9")
	}
	for _, tag := range []string{"Private", "entity_in_my_room", "action_intent", "false"} {
		if validSchema([]byte(strings.ReplaceAll(full, tag, "null"))) {
			t.Fatal(tag)
		}
	}
}
func TestLifecycle(t *testing.T) {
	for _, scenario := range []string{"fresh", "restart", "cancelled", "portLost", "publishFailed", "staleAfterSchema", "badSchema"} {
		t.Run(scenario, func(t *testing.T) {
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			var probes, writes, publishes int
			s := service{
				check: func() (bool, error) {
					probes++
					return !(probes == 2 && scenario == "portLost" || probes == 3 && scenario == "staleAfterSchema"), nil
				},
				publish: func(context.Context) error {
					publishes++
					if scenario == "publishFailed" {
						return denied
					}
					return nil
				},
				schema: func(context.Context) bool {
					if scenario == "badSchema" {
						cancel()
						return false
					}
					return true
				},
				commit: func() error { writes++; return nil },
			}
			if scenario == "cancelled" {
				cancel()
			}
			err := s.ready(ctx, scenario != "restart")
			if (err == nil) != (scenario == "fresh" || scenario == "restart") || (writes == 1) != (scenario == "fresh") || (publishes == 0) != (scenario == "restart" || scenario == "cancelled") {
				t.Fatal("promotion guard", err, writes, publishes)
			}
		})
	}
}
