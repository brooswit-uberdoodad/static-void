// What changing gear sounds like and when (Runtime/GearEvents.cs), checked
// without Unity from the frames the server sends. Exit code 1 on failure.
using System;
using System.Collections.Generic;
using StaticVoid;

namespace UnityEngine { }

static class GearEventsCheck
{
    static int failures, cleared;
    static GearEvents events;
    static GearEvent last;
    static readonly List<string> heard = new List<string>();

    static void Expect(bool ok, string what)
    {
        if (ok) return;
        failures++;
        Console.Error.WriteLine("FAIL " + what);
    }
    static void Start()
    {
        events = new GearEvents();
        cleared = 0;
        heard.Clear();
        events.Cleared += () => cleared++;
        events.Happened += e => { last = e; heard.Add(e.kind + " " + e.by + " " + e.item + (e.other == "" ? "" : "<" + e.other) + " " + e.seq); };
    }
    static StaticVoidGear Row(string target, string who, uint seq, string kind, string item, string other = "", long takes = 0) =>
        new StaticVoidGear { key = target + ":" + who, roomId = "a", target = target, who = who, seq = seq, kind = kind, item = item, other = other, takes = takes };
    static void Frame(bool initial, string room, params StaticVoidGear[] rows) =>
        events.Frame(new StaticVoidGearFrame { roomId = room, rows = rows, initial = initial });
    static void Hears(string expected, string what)
    {
        var got = string.Join(", ", heard.ToArray());
        heard.Clear();
        Expect(got == expected, what + ": \"" + got + "\", not \"" + expected + "\"");
    }

    static int Main()
    {
        // A player, this one or another, and an NPC: one event for each change.
        Start();
        Frame(true, "a", Row("player", "AA", 4, "draw", "sword"));
        Hears("", "what stood in the room is over");
        Frame(false, "a", Row("player", "AA", 4, "draw", "sword"), Row("npc", "n1", 1, "stow", "axe", "", 400000));
        Hears("stow npc:n1 axe 1", "an NPC is told like anybody");
        Expect(last.seconds == .4, "how long its hands are busy");
        Frame(false, "a", Row("player", "0xaa", 5, "swap", "bow", "sword"), Row("npc", "n1", 1, "stow", "axe", "", 400000));
        Hears("swap player:aa bow<sword 5", "a swap names both");
        Frame(false, "a", Row("player", "aa", 5, "swap", "bow", "sword"), Row("npc", "n1", 1, "stow", "axe", "", 400000));
        Hears("", "a repeated frame says nothing new");
        Frame(false, "a", Row("player", "aa", 6, "move", ""), Row("npc", "n1", 2, "equip", "boots", "sandals"));
        Hears("move player:aa  6, equip npc:n1 boots<sandals 2", "two in one frame");
        // Whoever goes is forgotten, and counts from 1 again.
        Frame(false, "a", Row("player", "aa", 6, "move", ""));
        Expect(events.Remembered == 1, "nothing is kept of who has gone");
        Frame(false, "a", Row("player", "aa", 6, "move", ""), Row("npc", "n1", 2, "draw", "axe"));
        Hears("draw npc:n1 axe 2", "the same number after it came back is new");
        // Coming back, or another room.
        cleared = 0;
        Frame(true, "a", Row("player", "aa", 9, "draw", "bow"));
        Hears("", "what happened while this page was away is over"); Expect(cleared == 1, "and so is what still sounded");
        Frame(false, "b", Row("player", "aa", 10, "stow", "bow"));
        Hears("", "another room's first frame is where things stand"); Expect(cleared == 2, "another room is quiet");
        Frame(false, "b", Row("player", "aa", 11, "draw", "bow"));
        Hears("draw player:aa bow 11", "and the next is new"); Expect(cleared == 2, "a change stops nothing");
        Frame(false, "b", Row("creature", "b", 1, "draw", "claw")); events.Frame(null); events.Frame(new StaticVoidGearFrame { roomId = "b" });
        Hears("", "nobody else has gear");

        // The game's table: the item's own, else any, else silence, and what it lacks.
        var table = new GearSoundTable { format = 1, sounds = new[] {
            new GearSoundTable.Sound { @event = "draw", clips = new[] { "any" } },
            new GearSoundTable.Sound { @event = "draw", item = "sword", clips = new[] { "s0", "s1" } },
            new GearSoundTable.Sound { @event = "draw", item = "bow" },
            new GearSoundTable.Sound { @event = "equip", item = "boots", clips = null },
            new GearSoundTable.Sound { @event = "move" }, null } };
        Expect(table.For("draw", "sword").clips.Length == 2, "the item's own sound");
        Expect(table.For("draw", "mace").clips[0] == "any" && table.For("draw", "").clips[0] == "any", "else the one for any item");
        Expect(table.For("draw", "bow").clips[0] == "any", "one it lacks counts as not there");
        Expect(table.For("equip", "boots") == null && table.For("move", "x") == null && table.For("stow", "sword") == null, "else silence");
        Expect(string.Join(",", table.Missing().ToArray()) == "draw bow,equip boots,move", "what it lacks, by name");
        var own = table.For("draw", "sword");
        Expect(GearSoundTable.Clip(own, new GearEvent { seq = 2 }) == "s0" && GearSoundTable.Clip(own, new GearEvent { seq = 3 }) == "s1", "taken in turn, the same for everybody");
        Expect(new GearSoundTable { sounds = null }.For("draw", "") == null && new GearSoundTable { sounds = null }.Missing().Count == 0, "an empty table is silent");

        if (failures > 0) return 1;
        Console.WriteLine("PASS gear as heard: one event for each confirmed change, whoever's, none replayed on joining or coming back, each item's own sound else any");
        return 0;
    }
}
