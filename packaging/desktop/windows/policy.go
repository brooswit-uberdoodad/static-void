package main

import (
	"encoding/binary"
	"encoding/json"
	"errors"
	"syscall"
)

const (
	bind      = "127.0.0.1:3000"
	cli       = "spacetimedb-cli.exe"
	daemon    = "spacetimedb-standalone.exe"
	module    = "module.js"
	cliPin    = "fa9a2f2191690e7cac119ef6c42b81cf5785f5214bfff604964cb0838d470259"
	daemonPin = "e9ab45cc00bbe4e14f43c27e2c7e743d0dbb97986b3be3d8380c6a3576118189"
)

// Set from the reviewed game configuration at build time. No flags or URLs.
var database, modulePin string
var denied = errors.New("local database unavailable")

// Private supervisor exit protocol; never send loader diagnostics to the renderer.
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

// GetExtendedTcpTable, TCP_TABLE_OWNER_PID_LISTENER. Windows stores the port
// in network byte order. Reject any competing listener (including IPv6).
func listeners(buf []byte, ipv6 bool, pid uint32) (int, error) {
	size, addr, port, owner := 24, 4, 8, 20
	if ipv6 {
		size, addr, port, owner = 56, 0, 20, 52
	}
	if len(buf) < 4 {
		return 0, denied
	}
	n := int(binary.LittleEndian.Uint32(buf))
	if n > (len(buf)-4)/size {
		return 0, denied
	}
	hits := 0
	for i := 0; i < n; i++ {
		row := buf[4+i*size:]
		if binary.BigEndian.Uint16(row[port:]) != 3000 {
			continue
		}
		if ipv6 || pid == 0 || binary.LittleEndian.Uint32(row[owner:]) != pid ||
			binary.LittleEndian.Uint32(row[addr:]) != 0x0100007f || hits != 0 {
			return 0, denied
		}
		hits++
	}
	return hits, nil
}

func privateACL(sid, owner, dacl string) bool {
	return sid != "" && owner == sid && dacl == "D:P(A;OICI;FA;;;"+sid+")"
}

type definition struct {
	Tables []struct {
		Name   string
		Access map[string]json.RawMessage `json:"table_access"`
		Camel  map[string]json.RawMessage `json:"tableAccess"`
	}
	Reducers []struct{ Name string }
	Exports  []struct{ View *view } `json:"misc_exports"`
	Camel    []struct{ View *view } `json:"miscExports"`
}
type view struct {
	Name      string
	Public    *bool `json:"is_public"`
	Pub       *bool `json:"isPublic"`
	Anonymous *bool `json:"is_anonymous"`
	Anon      *bool `json:"isAnonymous"`
}

func validSchema(body []byte) bool {
	var raw struct{ V9 *definition }
	if len(body) > 262144 || json.Unmarshal(body, &raw) != nil {
		return false
	}
	if raw.V9 == nil {
		raw.V9 = &definition{}
		if json.Unmarshal(body, raw.V9) != nil {
			return false
		}
	}
	d := raw.V9
	found := map[string]bool{}
	for _, t := range d.Tables {
		if t.Name == "room" {
			found["room"] = true
		}
		if t.Name == "player" {
			if t.Access == nil {
				t.Access = t.Camel
			}
			_, ok := t.Access["Private"]
			if !ok || len(t.Access) != 1 {
				return false
			}
			found["player"] = true
		}
	}
	for _, r := range d.Reducers {
		found["r:"+r.Name] = true
	}
	if d.Exports == nil {
		d.Exports = d.Camel
	}
	for _, e := range d.Exports {
		if v := e.View; v != nil {
			if v.Public == nil {
				v.Public = v.Pub
			}
			if v.Anonymous == nil {
				v.Anonymous = v.Anon
			}
			if v.Public != nil && *v.Public && v.Anonymous != nil && !*v.Anonymous {
				found["v:"+v.Name] = true
			}
		}
	}
	for _, k := range []string{"player", "room", "r:move_intent", "r:join_room", "r:action_intent", "v:players_in_my_room", "v:entity_in_my_room"} {
		if !found[k] {
			return false
		}
	}
	return true
}
