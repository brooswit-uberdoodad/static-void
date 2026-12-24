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

    // This player's own row, which names the very item.
    static StaticVoidUse Own(uint seq, string phase, string item)
    {
        var row = Use("player:0xAB", seq, phase, "salve");
        row.item = item;
        row.slot = "quick:0";
        return row;
    }

    static StaticVoidItemState Item(string id, string slot) => new StaticVoidItemState { id = id, def = "salve", owner = "0xAB", slot = slot };

    static void Has(string what, string said, params StaticVoidItemState[] items)
    {
        heard.Clear();
        events.Carried("0xab", items);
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

        // Two of one kind: only the very item says which of them is used.
        Hears("one of two salves is begun", "player:ab:salve#72=cast", Own(72, "cast", "11"));
        Hears("the other takes effect in its place", "player:ab:salve#72=broken", Own(72, "use", "12"));
        Hears("one is begun", "player:ab:salve#73=cast", Own(73, "cast", "11"));
        Has("nothing moved", "", Item("11", "quick:0"), Item("12", "pack:0"));
        Has("they change places", "player:ab:salve#73=broken", Item("12", "quick:0"), Item("11", "pack:0"));
        Has("said once", "", Item("12", "quick:0"), Item("11", "pack:0"));
        Hears("nothing later of it is played", "", Own(73, "use", "11"));
        Hears("nor the server's own word on it", "", Own(73, "broken", "11"));
        Hears("another is begun", "player:ab:salve#74=cast", Own(74, "cast", "11"));
        Has("before the items are known", "", null);
        Has("the slot is empty", "player:ab:salve#74=broken", Item("12", "pack:1"));
        Hears("one goes through", "player:ab:salve#75=cast", Own(75, "cast", "11"));
        Hears("", "player:ab:salve#75=use", Own(75, "use", "11"));
        Has("swapped after it took effect", "", Item("12", "quick:0"));
        Hears("somebody else's names no item", "player:cd:salve#1=cast", Own(75, "use", "11"), Use("player:0xCD", 1, "cast", "salve"));
        Has("mine change", "", Item("12", "quick:0"));
        Hears("and only the server breaks it", "player:cd:salve#1=broken", Own(75, "use", "11"), Use("player:0xCD", 1, "broken", "salve"));
        // The same character's use and worn thing, a row each with its own count.
        Hears("a use with something worn long since gone off", "player:ab:salve#76=cast player:ab:feather#76=trigger", Own(76, "cast", "11"), Use("player:0xAB", 76, "trigger", "feather"));
        Hears("another goes off during it", "player:ab:feather#77=trigger", Own(76, "cast", "11"), Use("player:0xAB", 77, "trigger", "feather"));
        Hears("the use still goes through, once", "player:ab:salve#76=use", Use("player:0xAB", 77, "trigger", "feather"), Own(76, "use", "11"));
        Hears("", "", Own(76, "use", "11"), Use("player:0xAB", 77, "trigger", "feather"));
        Hears("a use beside it", "player:ab:salve#78=cast", Own(78, "cast", "11"), Use("player:0xAB", 77, "trigger", "feather"));
        Has("its item is swapped", "player:ab:salve#78=broken", Item("12", "quick:0"));
        Hears("something worn goes off", "player:ab:feather#79=trigger", Use("player:0xAB", 79, "trigger", "feather"));
        Has("whatever the slots hold", "", Item("12", "quick:0"));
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
