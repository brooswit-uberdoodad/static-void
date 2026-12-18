package main

import (
	"encoding/binary"
	"testing"
)

func row(state, local, owner uint32, peer uint16) []byte {
	b := make([]byte, 152)
	le, be := binary.LittleEndian, binary.BigEndian
	le.PutUint32(b, state)
	le.PutUint32(b[4:], local)
	be.PutUint16(b[8:], 3000)
	le.PutUint32(b[12:], loopback)
	be.PutUint16(b[16:], peer)
	le.PutUint32(b[20:], owner)
	le.PutUint64(b[24:], 133700000000000001)
	return b
}
func table4(rows ...[]byte) []byte {
	b := make([]byte, 8)
	binary.LittleEndian.PutUint32(b, uint32(len(rows)))
	for _, r := range rows {
		b = append(b, r...)
	}
	return b
}
func TestProof(t *testing.T) {
	l := row(listen, loopback, 25, 0)
	a := row(established, loopback, 25, 50123)
	empty := make([]byte, 4)
	v6 := make([]byte, 60)
	v6[0] = 1
	binary.BigEndian.PutUint16(v6[24:], 3000)
	o, e := inspect(table4(a, l), empty, 25, 50123)
	if e != nil || !o.accepted || o.stamp != 133700000000000001 {
		t.Fatal(o, e)
	}
	if o, e = inspect(table4(l, a), empty, 25, 50124); e != nil || o.accepted || o.stamp == 0 {
		t.Fatal("wrong tuple")
	}
	if _, e = inspect(empty, empty, 0, 0); e != nil {
		t.Fatal("vacancy")
	}
	if _, e = inspect(table4(l), empty, 0, 0); e == nil {
		t.Fatal("not vacant")
	}
	if _, e = inspect(table4(l), v6, 25, 0); e == nil {
		t.Fatal("v6 competitor")
	}
	if _, e = inspect(table4(l), v6[:59], 25, 0); e == nil {
		t.Fatal("truncated v6")
	}
	wrongRemote := row(established, loopback, 25, 50123)
	wrongRemote[12] = 10
	zero := row(listen, loopback, 25, 0)
	binary.LittleEndian.PutUint64(zero[24:], 0)
	for i, b := range [][]byte{nil, table4(l)[:159], table4(a), table4(l, l), table4(l, a, a), table4(zero),
		table4(row(listen, 0, 25, 0)), table4(row(listen, loopback, 26, 0)),
		table4(l, wrongRemote), table4(l, row(established, loopback, 26, 50123))} {
		if _, err := inspect(b, empty, 25, 50123); err == nil {
			t.Fatalf("accepted %d", i)
		}
	}
}
func TestControls(t *testing.T) {
	for _, bad := range []string{"", "00", "-1", "3000", "65536", "127.0.0.1", "RUN", "2 3", "STOP 1"} {
		if _, err := parsePort(bad); err == nil {
			t.Fatal("unexpected command")
		}
	}
	for _, good := range []string{"0", "1", "65535"} {
		if _, err := parsePort(good); err != nil {
			t.Fatal(err)
		}
	}
}
