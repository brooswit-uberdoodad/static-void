// The real StaticVoidRoomSession (Runtime/StaticVoidRoomSession.cs) and usable
// items: what a use asks the page, and which frames are taken, by room and by
// connection. Run by session.sh. Exit code 1 on failure.
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using StaticVoid;
using UnityEngine;

static class SessionCheck
{
    [DllImport("session")] static extern int sent_uses();
    [DllImport("session")] static extern int sent_joins();
    [DllImport("session")] static extern int sent_leaves();
    [DllImport("session")] static extern int sent_slot();
    [DllImport("session")] static extern int sent_aim(int axis);
    [DllImport("session")] static extern uint sent_sequence();
    [DllImport("session")] static extern IntPtr sent_object();
    [DllImport("session")] static extern IntPtr sent_item();
    [DllImport("session")] static extern IntPtr sent_room();

    static int failures;
    // Each event as it fires: what it is and whose room it names, "none" for null.
    static readonly List<string> told = new List<string>();

    static void Expect(bool ok, string what)
    {
        if (ok) return;
        failures++;
        Console.Error.WriteLine("FAIL " + what);
    }

    static void Told(string what, string said)
    {
        var heard = string.Join(" ", told.ToArray());
        told.Clear();
        Expect(heard == said, what + ": told \"" + heard + "\", not \"" + said + "\"");
    }

    static string Text(IntPtr p) => Marshal.PtrToStringAnsi(p);

    static StaticVoidRoomSession Session()
    {
        var session = new StaticVoidRoomSession { name = "Session", roomId = "alpha", databaseUri = "wss://example.invalid" };
        // In each event the property already says what the event does.
        session.ChargesChanged += f =>
        {
            told.Add("charges:" + (f == null ? "none" : f.roomId));
            Expect(f == null ? session.Charges.Length == 0 : session.Charges == f.rows, "charges are there as they are told");
        };
        session.UseAnswered += a =>
        {
            told.Add("answer:" + (a == null ? "none" : a.roomId));
            Expect(session.UseAnswer == a, "the answer is there as it is told");
            Expect(session.UseAnsweredAt == (a == null ? 0 : Time.realtimeSinceStartupAsDouble), "with its time");
        };
        session.UsesChanged += f =>
        {
            told.Add("uses:" + f.roomId + (f.initial ? "!" : ""));
            Expect(session.Uses == f.rows, "uses are there as they are told");
        };
        session.ConditionsChanged += f =>
        {
            told.Add("conditions:" + f.roomId);
            Expect(session.Conditions == f.rows, "conditions are there as they are told");
        };
        session.TrapsChanged += f =>
        {
            told.Add("traps:" + f.roomId);
            Expect(session.Traps == f.rows, "traps are there as they are told");
        };
        session.FieldsChanged += f =>
        {
            told.Add("fields:" + f.roomId);
            Expect(session.Fields == f.rows, "areas are there as they are told");
        };
        session.TiesChanged += f =>
        {
            told.Add("ties:" + f.roomId);
            Expect(session.Ties == f.rows, "ties are there as they are told");
        };
        return session;
    }

    static void Connect(StaticVoidRoomSession session)
    {
        JsonUtility.Next = new StaticVoidConnectionInfo { identity = "me" };
        session.StaticVoidSession_OnConnected("");
    }

    // The seven, through the methods the page calls by name.
    static void Send(StaticVoidRoomSession session, string room, string mark)
    {
        JsonUtility.Next = new StaticVoidChargesFrame { roomId = room, rows = new[] { new StaticVoidItemCharge { id = mark, max = 3, every = 5, full = 9 } } };
        session.StaticVoidSession_OnCharges("");
        JsonUtility.Next = new StaticVoidUseAnswer { roomId = room, now = 7, sequence = 12, answer = mark };
        session.StaticVoidSession_OnUseAnswer("");
        JsonUtility.Next = new StaticVoidUseFrame { roomId = room, rows = new[] { new StaticVoidUse { who = "player:me", seq = 4, item = mark } } };
        session.StaticVoidSession_OnUses("");
        JsonUtility.Next = new StaticVoidConditionsFrame { roomId = room, rows = new[] { new StaticVoidCondition { who = "player:me", @is = mark } } };
        session.StaticVoidSession_OnConditions("");
        JsonUtility.Next = new StaticVoidTrapsFrame { roomId = room, rows = new[] { new StaticVoidTrap { id = mark, def = "snare" } } };
        session.StaticVoidSession_OnTraps("");
        JsonUtility.Next = new StaticVoidFieldsFrame { roomId = room, rows = new[] { new StaticVoidField { id = mark, kind = "spot", radius = 3 } } };
        session.StaticVoidSession_OnFields("");
        JsonUtility.Next = new StaticVoidTiesFrame { roomId = room, rows = new[] { new StaticVoidTie { id = mark, who = "npc:7", other = "npc:8" } } };
        session.StaticVoidSession_OnTies("");
    }

    static void Has(StaticVoidRoomSession s, string mark, string what)
    {
        Expect(s.Charges.Length == 1 && s.Charges[0].id == mark && s.Charges[0].max == 3, what + ": charges");
        Expect(s.UseAnswer != null && s.UseAnswer.answer == mark && s.UseAnswer.sequence == 12 && s.UseAnswer.now == 7, what + ": answer");
        Expect(s.Uses.Length == 1 && s.Uses[0].item == mark && s.Uses[0].seq == 4, what + ": uses");
        Expect(s.Conditions.Length == 1 && s.Conditions[0].@is == mark, what + ": conditions");
        Expect(s.Traps.Length == 1 && s.Traps[0].id == mark, what + ": traps");
        Expect(s.Fields.Length == 1 && s.Fields[0].id == mark && s.Fields[0].radius == 3, what + ": areas");
        Expect(s.Ties.Length == 1 && s.Ties[0].id == mark && s.Ties[0].other == "npc:8", what + ": ties");
    }

    static void HasNone(StaticVoidRoomSession s, string what)
    {
        Expect(s.Charges.Length == 0, what + ": no charges");
        Expect(s.UseAnswer == null && s.UseAnsweredAt == 0, what + ": no answer");
        Expect(s.Uses.Length == 0, what + ": no uses");
        Expect(s.Conditions.Length == 0, what + ": no conditions");
        Expect(s.Traps.Length == 0, what + ": no traps");
        Expect(s.Fields.Length == 0, what + ": no areas");
        Expect(s.Ties.Length == 0, what + ": no ties");
    }

    static string All(string room) => "charges:" + room + " answer:" + room + " uses:" + room + " conditions:" + room + " traps:" + room + " fields:" + room + " ties:" + room;
    static string Gone(string room) => "charges:none answer:none uses:" + room + "! conditions:" + room + " traps:" + room + " fields:" + room + " ties:" + room;
    const string Nothing = "charges:none answer:none";

    static void Frames()
    {
        var s = Session();
        Send(s, "alpha", "early");
        Told("before there is a connection", "");
        HasNone(s, "before there is a connection");

        int joins = sent_joins();
        Connect(s);
        Expect(sent_joins() == joins + 1 && Text(sent_room()) == "alpha" && Text(sent_object()) == "Session", "connected, it asks for its room");
        told.Clear();

        Time.realtimeSinceStartupAsDouble = 100.5;
        Send(s, "alpha", "41");
        Told("this room's seven", All("alpha"));
        Has(s, "41", "this room's seven");
        Expect(s.UseAnsweredAt == 100.5, "the answer's time is when it came");

        // Another room's, one that names none, and nothing at all.
        Time.realtimeSinceStartupAsDouble = 101;
        Send(s, "beta", "42");
        Send(s, "", "42");
        Send(s, null, "42");
        JsonUtility.Next = null;
        s.StaticVoidSession_OnCharges("");
        s.StaticVoidSession_OnUseAnswer("");
        s.StaticVoidSession_OnUses("");
        s.StaticVoidSession_OnConditions("");
        s.StaticVoidSession_OnTraps("");
        s.StaticVoidSession_OnFields("");
        s.StaticVoidSession_OnTies("");
        Told("another room's", "");
        Has(s, "41", "after another room's");
        Expect(s.UseAnsweredAt == 100.5, "another room's answer moves no time");

        // Whoever listens from now on finds the last answer and its time.
        StaticVoidUseAnswer late = null;
        s.UseAnswered += a => late = a;
        Expect(late == null && s.UseAnswer.sequence == 12 && s.UseAnsweredAt == 100.5, "a late listener starts from what is there");

        // A frame without rows is an empty one.
        JsonUtility.Next = new StaticVoidChargesFrame { roomId = "alpha" };
        s.StaticVoidSession_OnCharges("");
        JsonUtility.Next = new StaticVoidUseFrame { roomId = "alpha", rows = null };
        s.StaticVoidSession_OnUses("");
        JsonUtility.Next = new StaticVoidConditionsFrame { roomId = "alpha" };
        s.StaticVoidSession_OnConditions("");
        JsonUtility.Next = new StaticVoidTrapsFrame { roomId = "alpha" };
        s.StaticVoidSession_OnTraps("");
        JsonUtility.Next = new StaticVoidFieldsFrame { roomId = "alpha" };
        s.StaticVoidSession_OnFields("");
        JsonUtility.Next = new StaticVoidTiesFrame { roomId = "alpha" };
        s.StaticVoidSession_OnTies("");
        Told("frames without rows", "charges:alpha uses:alpha conditions:alpha traps:alpha fields:alpha ties:alpha");
        Expect(s.Charges.Length == 0 && s.Uses.Length == 0 && s.Conditions.Length == 0 && s.Traps.Length == 0 && s.Fields.Length == 0 && s.Ties.Length == 0, "frames without rows are empty");
    }

    static void Rooms()
    {
        var s = Session();
        Connect(s);
        told.Clear();
        Time.realtimeSinceStartupAsDouble = 200;
        Send(s, "alpha", "41");
        told.Clear();

        s.JoinRoom("beta");
        Told("into another room", Gone("beta"));
        HasNone(s, "into another room");
        Expect(Text(sent_room()) == "beta", "and the page is asked for it");
        Send(s, "alpha", "41");
        Told("the old room's, late", "");
        HasNone(s, "the old room's, late");
        Time.realtimeSinceStartupAsDouble = 201;
        Send(s, "beta", "52");
        Told("the new room's", All("beta"));
        Has(s, "52", "the new room's");
        Expect(s.UseAnsweredAt == 201, "with the new answer's time");
    }

    static void Tell(StaticVoidRoomSession s, string room, StaticVoidLikeness[] rows)
    {
        JsonUtility.Next = new StaticVoidLikenessesFrame { roomId = room, rows = rows };
        s.StaticVoidSession_OnLikenesses("");
    }

    // Whose likeness an NPC is: this room's, and gone with the room and the connection.
    static void Likenesses()
    {
        var s = Session();
        var heard = new List<string>();
        s.LikenessesChanged += f =>
        {
            heard.Add(f.roomId + ":" + f.rows.Length);
            Expect(s.Likenesses == f.rows, "likenesses are there as they are told");
        };
        var one = new[] { new StaticVoidLikeness { key = "alpha/likeness:7", of = "player:H" } };
        Tell(s, "alpha", one);
        Expect(heard.Count == 0 && s.Likenesses.Length == 0, "no likeness before there is a connection");
        Connect(s);
        Tell(s, "alpha", one);
        Tell(s, "beta", one);
        JsonUtility.Next = null;
        s.StaticVoidSession_OnLikenesses("");
        Expect(string.Join(" ", heard) == "alpha:1" && s.Likenesses.Length == 1 && s.Likenesses[0].of == "player:H", "only this room's likenesses");
        Tell(s, "alpha", null);
        Tell(s, "alpha", one);
        s.JoinRoom("beta");
        Tell(s, "alpha", one);
        Tell(s, "beta", one);
        s.StaticVoidSession_OnDisconnected("");
        Expect(string.Join(" ", heard) == "alpha:1 alpha:0 alpha:1 beta:0 beta:1 beta:0" && s.Likenesses.Length == 0, "gone with the room and the connection: " + string.Join(" ", heard));
    }

    static void Connections()
    {
        var s = Session();
        Connect(s);
        told.Clear();
        Time.realtimeSinceStartupAsDouble = 300;
        Send(s, "alpha", "41");
        told.Clear();

        // The connection is lost, and what was still on its way comes.
        s.StaticVoidSession_OnDisconnected("");
        Told("the connection lost", Gone("alpha"));
        HasNone(s, "the connection lost");
        Send(s, "alpha", "41");
        Told("frames after it", "");
        HasNone(s, "frames after it");

        // Back in the same room: it is asked for again and says its own.
        int joins = sent_joins();
        Connect(s);
        Expect(sent_joins() == joins + 1 && Text(sent_room()) == "alpha", "back, it asks for its room again");
        Told("back, before anything came", Nothing);
        HasNone(s, "back, before anything came");
        Time.realtimeSinceStartupAsDouble = 310;
        Send(s, "alpha", "63");
        Told("back in the room", All("alpha"));
        Has(s, "63", "back in the room");
        Expect(s.UseAnsweredAt == 310, "with the time it came again");

        // Leaving by itself is the same, and tells the page.
        int leaves = sent_leaves();
        s.Disconnect();
        Expect(sent_leaves() == leaves + 1, "leaving tells the page");
        Told("leaving", Gone("alpha"));
        HasNone(s, "leaving");
    }

    static void Uses()
    {
        var s = Session();
        var ahead = new Vector3(0, 0, 2);
        int uses = sent_uses();
        s.SendUse(1, 0, "7", ahead);
        Expect(sent_uses() == uses, "nothing is asked without a connection");

        Connect(s);
        // Numbers past what a double or an int holds: the very ones arrive.
        s.SendUse(4000000001, 3, "18446744073709551615", ahead);
        Expect(sent_uses() == uses + 1, "one press, one request");
        Expect(Text(sent_object()) == "Session" && sent_sequence() == 4000000001 && sent_slot() == 3 && Text(sent_item()) == "18446744073709551615",
            "the very item, slot and number: " + Text(sent_item()) + " " + sent_slot() + " " + sent_sequence());
        Expect(sent_aim(0) == 0 && sent_aim(1) == 0 && sent_aim(2) == StaticVoidRoomSession.AimScale, "straight ahead");
        s.SendUse(4000000002, 0, "8", new Vector3(-3, 1.5f, 0));
        Expect(sent_uses() == uses + 2 && sent_sequence() == 4000000002 && sent_slot() == 0 && Text(sent_item()) == "8", "the next one is its own");
        Expect(sent_aim(0) == -StaticVoidRoomSession.AimScale && sent_aim(1) == StaticVoidRoomSession.AimScale / 2 && sent_aim(2) == 0, "aimed by its longest axis");

        // In a world that is turned, the way it is there.
        s.world = new StreamedWorld();
        s.world.transform.turned = true;
        s.SendUse(4000000003, 1, "9", ahead);
        Expect(sent_uses() == uses + 3 && sent_aim(0) == -StaticVoidRoomSession.AimScale && sent_aim(2) == 0, "aimed in the world's own space");
        s.world = null;

        s.SendUse(0, 1, "9", ahead);
        s.SendUse(5, -1, "9", ahead);
        s.SendUse(5, 1, null, ahead);
        s.SendUse(5, 1, "", ahead);
        s.SendUse(5, 1, "9", new Vector3(0, 0, 0));
        s.SendUse(5, 1, "9", new Vector3(float.NaN, 0, 0));
        Expect(sent_uses() == uses + 3, "no number, slot, item or direction asks nothing");

        s.StaticVoidSession_OnDisconnected("");
        s.SendUse(6, 1, "9", ahead);
        Expect(sent_uses() == uses + 3, "nothing is asked once the connection is gone");
        Connect(s);
        s.SendUse(7, 1, "9", ahead);
        Expect(sent_uses() == uses + 4 && sent_sequence() == 7, "and again once it is back");
        told.Clear();
    }

    // This player's own blows, through the method the page calls by name, over
    // rooms and lost connections: none twice, none replayed.
    static void Blows()
    {
        var s = Session();
        s.Blows.Mine += b => told.Add(b.seq + ":" + b.part + ":" + b.stage + (b.outcome == "" ? "" : ":" + b.outcome));
        s.Blows.Cleared += () => told.Add("cleared");
        Action<string, bool, uint, string> blow = (room, initial, seq, outcome) =>
        {
            JsonUtility.Next = new StaticVoidBlowFrame { roomId = room, initial = initial, rows = new[] {
                new StaticVoidBlow { id = "player:me/" + seq % 2, target = "player", who = "me", seq = seq, part = seq % 2 == 1 ? "main" : "off", outcome = outcome },
                new StaticVoidBlow { id = "npc:n/1", target = "npc", who = "n", seq = seq, part = "main", outcome = "hit" } } };
            s.StaticVoidSession_OnBlows("");
        };
        blow("alpha", false, 1, "hit");
        Told("a blow before there is a connection", "");
        Connect(s);
        told.Clear();
        blow("alpha", true, 1, "hit");
        Told("blows that stood in the room", "");
        blow("alpha", false, 2, ""); blow("alpha", false, 2, ""); blow("beta", false, 9, "hit"); blow("alpha", false, 2, "blocked"); blow("alpha", false, 2, "blocked");
        Told("one blow", "2:off:begun 2:off:ended:blocked");
        blow("alpha", false, 3, "");
        Told("the next", "3:main:begun");
        s.StaticVoidSession_OnDisconnected("");
        Told("cut off as it flies", "cleared charges:none answer:none");
        blow("alpha", false, 3, "hit");
        Told("its end, after that", "");
        Connect(s);
        told.Clear();
        blow("alpha", true, 3, "hit");
        Told("back in the room", "");
        blow("alpha", false, 4, "miss");
        Told("the next after that", "4:off:begun 4:off:ended:miss");
        s.JoinRoom("beta");
        told.Clear();
        blow("alpha", false, 5, "hit"); blow("beta", true, 1, "hit"); blow("beta", false, 2, "kill");
        Told("another room", "2:off:begun 2:off:ended:kill");
        JsonUtility.Next = null;
        s.StaticVoidSession_OnBlows("");
        s.Disconnect();
        told.Clear();
    }

    static int Main()
    {
        Blows();
        Frames();
        Rooms();
        Connections();
        Likenesses();
        Uses();
        if (failures == 0) Console.WriteLine("PASS the room session and usable items: requests, rooms, lost connections; and one cue a blow");
        return failures == 0 ? 0 : 1;
    }
}
