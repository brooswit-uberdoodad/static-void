// The cue a game poses its hands by (Runtime/CombatEvents.cs, BlowEvents),
// checked without Unity from the frames the server sends. Exit code 1 on failure.
using System;
using System.Collections.Generic;
using StaticVoid;

namespace UnityEngine { }

static class BlowEventsCheck
{
    static int failures, cleared;
    static BlowEvents events;
    static BlowEvent last;
    static readonly List<string> heard = new List<string>(), mine = new List<string>();

    static void Expect(bool ok, string what)
    {
        if (ok) return;
        failures++;
        Console.Error.WriteLine("FAIL " + what);
    }
    static string Line(BlowEvent e) => e.by + " " + e.seq + " " + e.part + " " + e.stage + (e.outcome == "" ? "" : ":" + e.outcome);
    static void Start()
    {
        events = new BlowEvents();
        cleared = 0;
        heard.Clear(); mine.Clear();
        events.Cleared += () => cleared++;
        events.Happened += e => { last = e; heard.Add(Line(e)); };
        events.Mine += e => mine.Add(Line(e));
        Frame(true);
        cleared = 0;
    }
    // The place it stands in is the server's: its attacker's latest two.
    static StaticVoidBlow Row(string who, uint seq, string part, string outcome, string weapon = "sword", uint swing = 7)
    {
        var target = who == "" ? "creature" : who.StartsWith("n", StringComparison.Ordinal) ? "npc" : "player";
        var key = target + ":" + who;
        return new StaticVoidBlow { id = key + "/" + seq % 2, key = key, roomId = "a", target = target, who = who, seq = seq, part = part, weapon = weapon, outcome = outcome, swing = swing };
    }
    static void Frame(bool initial, params StaticVoidBlow[] rows) => In("a", initial, rows);
    static void In(string room, bool initial, params StaticVoidBlow[] rows) =>
        events.Frame(new StaticVoidBlowFrame { roomId = room, rows = rows, initial = initial }, "0xAA");
    static void Hears(string expected, string what) => Same(heard, expected, what);
    static void Owns(string expected, string what) => Same(mine, expected, what + ", this player's own");
    static void Same(List<string> list, string expected, string what)
    {
        var got = string.Join(", ", list.ToArray());
        list.Clear();
        Expect(got == expected, what + ": \"" + got + "\", not \"" + expected + "\"");
    }

    static int Main()
    {
        // One swing: begun as it is let go, ended as it meets somebody, each once.
        Start();
        Frame(false, Row("aa", 1, "main", ""));
        Hears("player:aa 1 main begun", "let go"); Owns("player:aa 1 main begun", "let go");
        Expect(last.weapon == "sword" && last.swing == 7 && last.outcome == "" && !last.Landed, "with what, and which swing it is");
        Frame(false, Row("aa", 1, "main", ""));
        Hears("", "a repeated frame says nothing new");
        Frame(false, Row("aa", 1, "main", "hit"));
        Hears("player:aa 1 main ended:hit", "it lands"); Owns("player:aa 1 main ended:hit", "it lands");
        Expect(last.Landed, "a hit landed");
        Frame(false, Row("aa", 1, "main", "hit"));
        Hears("", "and has ended once");

        // Every way it can end, whoever's, and a kick that begins and ends at once.
        foreach (var how in new[] { "hit", "kill", "blocked", "wall", "miss" })
        {
            Start();
            Frame(false, Row("n1", 4, "kick", how, "kick", 0), Row("", 2, "main", how));
            Hears("creature 2 main begun, creature 2 main ended:" + how + ", npc:n1 4 kick begun, npc:n1 4 kick ended:" + how, how);
            Owns("", "somebody else's " + how);
            Expect(last.Landed == (how == "hit" || how == "kill"), how + " landed or not");
        }

        // Two weapons, or fists, quicker than they fly: the hand is each blow's own.
        Start();
        Frame(false, Row("AA", 1, "main", ""));
        Frame(false, Row("AA", 1, "main", ""), Row("AA", 2, "off", "", "axe", 8));
        Expect(last.weapon == "axe" && last.swing == 8, "the other hand's own weapon and swing");
        Frame(false, Row("AA", 1, "main", "miss"), Row("AA", 2, "off", ""));
        Frame(false, Row("AA", 3, "main", ""), Row("AA", 2, "off", "blocked"));
        Frame(false, Row("AA", 3, "main", "hit"), Row("AA", 4, "off", "wall"));
        Hears("player:aa 1 main begun, player:aa 2 off begun, player:aa 1 main ended:miss, player:aa 2 off ended:blocked, player:aa 3 main begun, " +
            "player:aa 3 main ended:hit, player:aa 4 off begun, player:aa 4 off ended:wall", "hands in turn, each told its own end");
        // Several between two frames, in the order they were let go.
        Frame(false, Row("AA", 6, "off", ""), Row("AA", 5, "main", "miss"));
        Hears("player:aa 5 main begun, player:aa 5 main ended:miss, player:aa 6 off begun", "in order");
        // One whose place is taken while nobody knows how it went still ends, once.
        Frame(false, Row("AA", 7, "main", "hit"), Row("AA", 8, "off", ""));
        Hears("player:aa 7 main begun, player:aa 7 main ended:hit, player:aa 6 off ended, player:aa 8 off begun", "a lost end");

        // The attacker goes with its blow still flying, and counts from 1 again.
        Frame(false);
        Hears("player:aa 8 off ended", "gone before it was known"); Expect(events.Remembered == 0, "and nothing is kept of them");
        Frame(false, Row("aa", 1, "main", ""));
        Hears("player:aa 1 main begun", "the first of whoever came back");

        // The connection is lost with that one flying: it is over, and its end
        // comes as where things stand. The next is new.
        events.Clear();
        Expect(cleared == 1, "cut off"); Hears("", "being cut off strikes nothing");
        events.Clear();
        Expect(cleared == 1, "cut off once");
        Frame(true, Row("aa", 1, "main", ""), Row("n1", 9, "off", "hit"));
        Hears("", "coming back replays nothing");
        Frame(false, Row("aa", 1, "main", "hit"), Row("n1", 9, "off", "hit"));
        Hears("", "nor the end of one that began before");
        Frame(false, Row("aa", 1, "main", "hit"), Row("aa", 2, "kick", "miss", "kick", 0), Row("n1", 9, "off", "hit"));
        mine.Clear();
        Hears("player:aa 2 kick begun, player:aa 2 kick ended:miss", "and the next is new");
        // Rows that come marked initial with no word of a lost connection.
        cleared = 0;
        Frame(true, Row("aa", 5, "main", ""));
        Hears("", "joining again replays nothing"); Expect(cleared == 1, "and drops what was begun");
        // Another room.
        In("b", false, Row("aa", 6, "off", "hit"));
        Hears("", "another room's first frame is where things stand"); Expect(cleared == 2, "another room is quiet");
        In("b", false, Row("aa", 6, "off", "hit"), Row("aa", 7, "main", ""));
        Hears("player:aa 7 main begun", "and the next is new");
        events.Frame(null, "aa"); events.Frame(new StaticVoidBlowFrame { roomId = "b" }, null);
        Hears("player:aa 7 main ended", "an empty room"); mine.Clear();
        // A shield's and a mount's, told alike.
        Start();
        Frame(false, Row("aa", 1, "shield", "blocked", "shield", 0), Row("aa", 2, "mount", "hit", "horns", 3));
        Owns("player:aa 1 shield begun, player:aa 1 shield ended:blocked, player:aa 2 mount begun, player:aa 2 mount ended:hit", "a shield and a mount");

        if (failures > 0) return 1;
        Console.WriteLine("PASS blows as told: each begins once and ends once, with the hand, foot or shield it was made with, struck or missed, fast hands in turn, none replayed on joining or coming back");
        return 0;
    }
}
