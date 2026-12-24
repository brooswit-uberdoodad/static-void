// Quick slots, their charges and the words for them (Runtime/QuickSlots.cs),
// checked without Unity against rows as the server would send them. Exit code 1
// on failure.
using System;
using StaticVoid;

static class QuickSlotsCheck
{
    static int failures;

    static void Expect(bool ok, string what)
    {
        if (ok) return;
        failures++;
        Console.Error.WriteLine("FAIL " + what);
    }
    static void Same(object got, object expected, string what) => Expect(Equals(got, expected), what + ": \"" + got + "\", not \"" + expected + "\"");

    // A real date in microseconds: big enough to show what a float would lose.
    const double Epoch = 1766540000000000;
    const double Second = 1e6;

    // Full again fullIn seconds after the epoch above.
    static StaticVoidItemCharge Row(string id, int max, double fullIn, double every) => new StaticVoidItemCharge {
        id = id, max = max, full = Epoch + fullIn * Second, every = every * Second };
    // The charges, and the server's time as it said something.
    static bool Hear(QuickSlots slots, double at, double seconds, uint sequence, params StaticVoidItemCharge[] rows)
    {
        slots.Apply(new StaticVoidChargesFrame { roomId = "a", rows = rows });
        return slots.Answer(new StaticVoidUseAnswer { roomId = "a", now = Epoch + at * Second, sequence = sequence, answer = "" }, seconds);
    }
    static QuickSlot Look(QuickSlots slots, double seconds, string id = "7") => slots.Look("quick:0", id, "flask", 3, 30, seconds);
    static string Show(QuickSlot s) => s.charges + "/" + s.max + " " + Math.Round(s.left, 3).ToString(System.Globalization.CultureInfo.InvariantCulture);

    static int Main()
    {
        // One empty of three, 30 s each, the next due 10 s from the stamp.
        var slots = new QuickSlots();
        Hear(slots, 0, 100, 0, Row("7", 3, 70, 30));
        Same(Show(Look(slots, 100)), "0/3 10", "as it comes");
        Expect(!Look(slots, 100).Ready, "none left is not ready");
        Same(Show(Look(slots, 109.5)), "0/3 0.5", "just before");
        Same(Show(Look(slots, 110)), "1/3 30", "one back with nothing new from the server");
        Expect(Look(slots, 110).Ready, "and it can be used");
        Same(Show(Look(slots, 145)), "2/3 25", "and a second");
        Same(Show(Look(slots, 170)), "3/3 0", "all of them");
        Same(Show(Look(slots, 1e7)), "3/3 0", "and never more");
        Expect(Math.Abs(Look(slots, 125).Progress - .5f) < 1e-4, "half way to the next one");
        Expect(Look(slots, 170).Progress == 1, "nothing on its way is whole");

        // The same row again, sent because something else in it changed, is no new start.
        Hear(slots, 0, 105, 0, Row("7", 3, 70, 30));
        Same(Show(Look(slots, 105)), "0/3 5", "the same stamp again doesn't start the count over");

        // A page that has just loaded: its running time starts at 0, and the deadline stands.
        var fresh = new QuickSlots();
        Hear(fresh, 6, 2, 0, Row("7", 3, 70, 30));
        Same(Show(Look(fresh, 2)), "0/3 4", "a reload shows what is left, not a whole recharge");
        // Back after longer than everything takes.
        fresh.Apply((StaticVoidChargesFrame)null);
        Expect(!fresh.clock.Known, "a lost connection forgets the time");
        Hear(fresh, 500, 4, 0, Row("7", 3, 70, 30));
        Same(Show(Look(fresh, 4)), "3/3 0", "charges came back while away");

        // Before any stamp: no made-up countdown.
        var early = new QuickSlots();
        early.Apply(new StaticVoidChargesFrame { rows = new[] { Row("7", 3, 70, 30) } });
        Same(Show(Look(early, 50)), "3/3 0", "no countdown before the server's time is known");

        // Stamps that took longer on their way, and a server with another clock.
        var clock = new ServerClock();
        clock.Hear(Epoch, 10);
        clock.Hear(Epoch + 1 * Second, 11.4);
        Expect(Math.Abs(clock.At(12) - Epoch - 2 * Second) < 1, "a stamp that was longer on its way is passed over");
        clock.Hear(Epoch + 2.3 * Second, 12.2);
        Expect(Math.Abs(clock.At(12.2) - Epoch - 2.3 * Second) < 1, "a quicker one is taken");
        clock.Hear(Epoch - 100 * Second, 13);
        Expect(Math.Abs(clock.At(13) - Epoch + 100 * Second) < 1, "another server's clock replaces it");
        clock.Hear(0, 14);
        Expect(Math.Abs(clock.At(13) - Epoch + 100 * Second) < 1, "no stamp changes nothing");

        // An item the server has no row of is full; one with nothing to count is only there.
        Same(Show(Look(slots, 100, "8")), "3/3 0", "no row is full");
        var plain = slots.Look("quick:1", "9", "torch", 0, 0, 100);
        Expect(!plain.counted && plain.Ready, "an item without charges is always ready");
        Expect(!slots.Look("quick:2", null, null, 0, 0, 100).Ready, "an empty slot never is");

        // Charges follow the item, whatever slot it is looked at in.
        Hear(slots, 0, 105, 0, Row("7", 3, 70, 30));
        Same(Show(slots.Look("pack:4", "7", "flask", 3, 30, 105)), Show(Look(slots, 105)), "a move changes nothing");

        // Using one puts the whole row back by one charge's time.
        var spent = new QuickSlots();
        Hear(spent, 20, 120, 0, Row("7", 3, 70, 30));
        Same(Show(Look(spent, 120)), "1/3 20", "one left before it");
        Hear(spent, 21, 121, 1, Row("7", 3, 100, 30));
        Same(Show(Look(spent, 121)), "0/3 19", "none after it, and the one on its way keeps its time");

        // Which answers are news.
        var asked = new QuickSlots();
        Expect(!Hear(asked, 0, 1, 7), "what was answered before this page came isn't");
        Expect(Hear(asked, 1, 2, 8), "the next one is");
        Expect(!Hear(asked, 1, 2, 8), "the same again isn't");
        asked.Apply((StaticVoidChargesFrame)null);
        Expect(!Hear(asked, 2, 3, 9), "nor the first after a lost connection");

        // Odd rows.
        double left;
        Same(new StaticVoidItemCharge { max = 2, every = Second, full = Epoch + 90 * Second }.At(Epoch, out left), 0, "never under none");
        Same(new StaticVoidItemCharge { max = 2, every = Second, full = Epoch }.At(Epoch, out left), 2, "back at the very moment");
        Expect(left == 0, "and counts nothing down");
        Same(new StaticVoidItemCharge { max = 1, full = Epoch + 1 }.At(Epoch, out left), 0, "one with no time for each");
        Same(new StaticVoidItemCharge { full = Epoch + 1 }.At(Epoch, out left), 0, "nothing to count");

        // Words.
        Same(QuickWords.Time(.4), "1s", "under a second");
        Same(QuickWords.Time(12), "12s", "seconds");
        Same(QuickWords.Time(59.2), "1:00", "up to a minute");
        Same(QuickWords.Time(90), "1:30", "minutes");
        Same(QuickWords.Time(3599.5), "1h", "up to an hour");
        Same(QuickWords.Time(7500), "2h 5m", "hours");
        Same(QuickWords.Time(3 * 86400 + 3600), "3d 1h", "days");
        Same(QuickWords.Time(-1), "0s", "nothing");
        Same(QuickWords.Length(1.5), "1.5s", "a tenth");
        Same(QuickWords.Length(30), "30s", "a whole length");
        Same(QuickWords.Key("Alpha1"), "1", "a number key");
        Same(QuickWords.Key("Keypad1"), "Num 1", "one on the pad");
        Same(QuickWords.Key("Z"), "Z", "a letter");
        Same(QuickWords.Key("None"), "", "no key");

        Hear(slots, 0, 105, 0, Row("7", 3, 70, 30));
        Same(QuickWords.Empty(Look(slots, 105), "Flask"), "Flask: ready in 5s", "why not yet");
        Same(QuickWords.Empty(Look(slots, 111), "Flask"), null, "nothing to say when it can be used");
        Same(QuickWords.Empty(default(QuickSlot), ""), "Nothing in this slot", "an empty slot");
        Same(QuickWords.Refused("", "Flask", Look(slots, 105)), null, "one that went through");
        Same(QuickWords.Refused("hands", "Flask", Look(slots, 105)), "Flask: your off hand is taken", "a full hand");
        Same(QuickWords.Refused("empty", "Flask", Look(slots, 105)), "Flask: ready in 5s", "no charge, and when");
        foreach (var why in new[] { "busy", "held", "silenced", "slot", "place", "changed", "a new one" })
            Expect(!string.IsNullOrEmpty(QuickWords.Refused(why, "Flask", Look(slots, 105))), why + " says something");
        var use = new ItemUse { kind = "potion", text = "Gives back 2 health.", charges = 3, every = 30, cast = 1.5f };
        Same(string.Join("|", QuickWords.Tooltip("Flask", use, Look(slots, 105)).ToArray()),
            "Flask|Potion, needs a free off hand|Gives back 2 health.|Takes 1.5s to use|0 of 3 charges, one back every 30s|Next in 5s", "a tooltip");
        Same(string.Join("|", QuickWords.Tooltip("Ember Heart", new ItemUse { kind = "artifact", passive = true, text = "Stands you up once.", charges = 1, every = 3600 },
            slots.Look("amulet", "8", "heart", 1, 3600, 105)).ToArray()),
            "Ember Heart|Artifact, works by itself while worn|Stands you up once.|1 of 1 charge, one back every 1h", "one that is worn");
        Same(string.Join("|", QuickWords.Tooltip("Sword", new ItemUse(), slots.Look("pack:0", "3", "sword", 0, 0, 105)).ToArray()), "Sword", "a plain item is its name");

        Keys();
        if (failures > 0) return 1;
        Console.WriteLine("PASS quick slots: charges from the server's deadline, reloads, clocks, answers, tooltips, and no other action on their keys");
        return 0;
    }

    // Older choices of keys that now meet the quick slots'.
    static void Keys()
    {
        Bound("nothing chosen", "", "");
        Bound("choices that meet nothing", "draw=Z swap=X", "draw=Z swap=X");
        Bound("1 to draw", "draw=1", "draw=F");
        Bound("1 and 2 for the kits", "draw=1 swap=2", "draw=F swap=Q");
        Bound("its own key has gone to another", "draw=1 bag=F", "draw=I bag=F");
        Bound("round in a ring", "draw=1 bag=F swap=I", "draw=Q bag=F swap=I");
        Bound("two on one", "draw=3 swap=3", "draw=F swap=Q");
        Bound("a slot moved off its key leaves it free", "quick1=Z draw=1", "quick1=Z draw=1");
        Bound("a slot moved onto another's", "quick1=F", "quick1=F draw=1");
        // Every way to put three actions on seven keys: no key ever does a quick slot's job and another.
        var names = new[] { "F", "Q", "I", "1", "2", "3", "Z" };
        foreach (var a in names) foreach (var b in names) foreach (var c in names)
        {
            var keys = Choose("draw=" + a + " swap=" + b + " bag=" + c, out var own);
            QuickBindings.Settle(Quick, Others, keys, own);
            foreach (var o in Others) Expect(!string.IsNullOrEmpty(keys[o]) && !Array.Exists(Quick, q => keys[q] == keys[o]), a + b + c + ": " + o + " on " + keys[o]);
        }
    }

    static readonly string[] Quick = { "quick1", "quick2", "quick3", "quick4" }, Others = { "bag", "draw", "swap" };
    static System.Collections.Generic.Dictionary<string, string> Choose(string chosen, out System.Collections.Generic.Dictionary<string, string> own)
    {
        own = new System.Collections.Generic.Dictionary<string, string> { { "bag", "I" }, { "draw", "F" }, { "swap", "Q" }, { "quick1", "1" }, { "quick2", "2" }, { "quick3", "3" }, { "quick4", "4" } };
        var keys = new System.Collections.Generic.Dictionary<string, string>(own);
        foreach (var one in chosen.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries)) keys[one.Split('=')[0]] = one.Split('=')[1];
        return keys;
    }

    static void Bound(string what, string chosen, string wanted)
    {
        var keys = Choose(chosen, out var own);
        QuickBindings.Settle(Quick, Others, keys, own);
        var want = Choose(wanted, out own);
        foreach (var pair in want) Same(keys[pair.Key], pair.Value, what + ", " + pair.Key);
        Expect(QuickBindings.Settle(Quick, Others, keys, own).Count == 0, what + ": it isn't settled the first time");
    }
}
