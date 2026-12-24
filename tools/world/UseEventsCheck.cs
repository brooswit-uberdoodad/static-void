// What using an item sounds like and when (Runtime/UseEvents.cs), checked
// without Unity from the frames the server sends. Exit code 1 on failure.
using System;
using System.Collections.Generic;
using StaticVoid;

namespace UnityEngine { }

static class UseEventsCheck
{
    static int failures;
    static readonly List<string> heard = new List<string>();
    static UseEvents events;

    static void Expect(bool ok, string what)
    {
        if (ok) return;
        failures++;
        Console.Error.WriteLine("FAIL " + what);
    }

    static StaticVoidUse Use(string who, uint seq, string phase, string def = "knife") =>
        new StaticVoidUse { who = who, seq = seq, phase = phase, def = def, motion = "throw", castMicros = 250000, recoverMicros = 400000 };

    static void Send(string room, bool initial, params StaticVoidUse[] rows) =>
        events.Uses(new StaticVoidUseFrame { roomId = room, rows = rows, initial = initial });

    static void Hears(string what, string said, params StaticVoidUse[] rows)
    {
        heard.Clear();
        Send("a", false, rows);
        Expect(string.Join(" ", heard.ToArray()) == said, what + ": heard \"" + string.Join(" ", heard.ToArray()) + "\"");
    }

    static int Main()
    {
        events = new UseEvents();
        int cleared = 0;
        events.Happened += e => heard.Add(e.by + ":" + e.def + "#" + e.seq + "=" + e.kind);
        events.Cleared += () => cleared++;

        Send("a", true, Use("player:0xAB", 4, "use"));
        Expect(heard.Count == 0, "what stood in the room when this page came is heard");
        Hears("the same row again", "", Use("player:0xAB", 4, "use"));
        Hears("a cast begins", "player:ab:knife#5=cast", Use("player:0xAB", 5, "cast"));
        Hears("the same cast in a later frame, beside somebody's first use", "npc:7:pot#1=use", Use("player:0xAB", 5, "cast"), Use("npc:7", 1, "use", "pot"));
        Hears("the cast takes effect", "player:ab:knife#5=use", Use("player:0xAB", 5, "use"), Use("npc:7", 1, "use", "pot"));
        Hears("its row is done with", "", Use("player:0xAB", 5, "none"), Use("npc:7", 1, "use", "pot"));
        Hears("nor does it come back", "", Use("player:0xAB", 5, "use"), Use("npc:7", 1, "use", "pot"));
        Hears("one whose cast was never seen", "player:ab:knife#6=use", Use("player:0xAB", 6, "use"), Use("npc:7", 1, "use", "pot"));
        Hears("a cast is broken off", "player:ab:knife#7=cast", Use("player:0xAB", 7, "cast"));
        Hears("", "player:ab:knife#7=broken", Use("player:0xAB", 7, "broken"));
        UseEvent last = default(UseEvent);
        Action<UseEvent> keep = e => last = e;
        events.Happened += keep;
        Hears("a cast to be swapped", "player:ab:knife#71=cast", Use("player:0xAB", 71, "cast"));
        Expect(last.motion == "throw" && last.cast == .25f && last.recover == .4f, "the motion and its lengths, in seconds");
        Hears("another item in its place is never shown", "player:ab:knife#71=broken", Use("player:0xAB", 71, "use", "pot"));
        events.Happened -= keep;
        Hears("something worn goes off", "player:ab:feather#80=trigger", Use("player:0xAB", 80, "trigger", "feather"));
        Hears("a phase this page doesn't know", "", Use("player:0xAB", 90, "later"));
        Hears("everybody has gone", "");
        Expect(events.Remembered == 0, "somebody who has gone is still remembered");
        Hears("somebody comes back and counts from 1", "player:ab:knife#1=use", Use("player:0xAB", 1, "use"));

        cleared = 0;
        heard.Clear();
        Send("b", false, Use("player:0xAB", 2, "use"));
        Expect(cleared == 1 && heard.Count == 0, "another room's first frame is heard, or the one before goes on");
        Send("b", true, Use("player:0xAB", 3, "use"));
        Expect(cleared == 2 && heard.Count == 0, "a reconnect plays the use it missed");

        var table = new UseSoundTable { format = 1, sounds = new[] {
            Sound("use", "", "any"), Sound("use", "potion", "drink"), Sound("use", "bomb", "throw", "throw2"), Sound("use", "bell", "ring"),
            Sound("use", "secret"), Sound("cast", "potion", "cork") } };
        var bomb = new ItemUse { kind = "device", cue = "bomb" };
        Expect(First(table, "use", "bell", bomb) == "ring", "an item's own sound comes first");
        Expect(First(table, "use", "pot", bomb) == "throw", "then its cue's");
        Expect(First(table, "use", "tea", new ItemUse { kind = "potion" }) == "drink", "then its kind's");
        Expect(First(table, "use", "hat", null) == "any", "then anything's");
        Expect(First(table, "use", "secret", bomb) == null, "one listed with no clips is silent");
        Expect(First(table, "broken", "pot", bomb) == null, "an event with no sound is silent");
        var two = table.For("use", "pot", bomb);
        Expect(UseSoundTable.Clip(two, new UseEvent { seq = 4 }) == "throw" && UseSoundTable.Clip(two, new UseEvent { seq = 5 }) == "throw2", "clips take turns");

        if (failures == 0) Console.WriteLine("PASS use events: one sound per use begun, made, broken off or set off, players and NPCs alike, nothing replayed on a repeat, a join or a reconnect; an item's own sound, its cue's, its kind's");
        return failures == 0 ? 0 : 1;
    }

    static UseSoundTable.Sound Sound(string on, string of, params string[] clips) => new UseSoundTable.Sound { @event = on, of = of, clips = clips };
    static string First(UseSoundTable table, string on, string def, ItemUse item) => table.For(on, def, item)?.clips[0];
}
