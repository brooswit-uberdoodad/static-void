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

    static StaticVoidItemCharge Row(string id, int charges, int max, double nextIn, double every) => new StaticVoidItemCharge {
        id = id, charges = charges, max = max, next = charges >= max ? 0 : Epoch + nextIn * Second, every = every * Second };
    static StaticVoidChargesFrame Frame(double at, params StaticVoidItemCharge[] rows) =>
        new StaticVoidChargesFrame { roomId = "a", now = Epoch + at * Second, rows = rows };
    static QuickSlot Look(QuickSlots slots, double seconds, string id = "7") => slots.Look("quick:0", id, "flask", 3, 30, seconds);
    static string Show(QuickSlot s) => s.charges + "/" + s.max + " " + Math.Round(s.left, 3).ToString(System.Globalization.CultureInfo.InvariantCulture);

    static int Main()
    {
        // One empty of three, 30 s each, the next due 10 s from the stamp.
        var slots = new QuickSlots();
        slots.Apply(Frame(0, Row("7", 0, 3, 10, 30)), 100);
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
        slots.Apply(Frame(0, Row("7", 0, 3, 10, 30)), 105);
        Same(Show(Look(slots, 105)), "0/3 5", "the same stamp again doesn't start the count over");

        // A page that has just loaded: its running time starts at 0, and the deadline stands.
        var fresh = new QuickSlots();
        fresh.Apply(Frame(6, Row("7", 0, 3, 10, 30)), 2);
        Same(Show(Look(fresh, 2)), "0/3 4", "a reload shows what is left, not a whole recharge");
        // Back after longer than everything takes.
        fresh.Apply(null, 3);
        Expect(!fresh.clock.Known, "a lost connection forgets the time");
        fresh.Apply(Frame(500, Row("7", 0, 3, 10, 30)), 4);
        Same(Show(Look(fresh, 4)), "3/3 0", "charges came back while away");

        // Before any stamp: what was saved, and no made-up countdown.
        var early = new QuickSlots();
        early.Apply(new StaticVoidChargesFrame { rows = new[] { Row("7", 1, 3, 10, 30) } }, 1);
        Same(Show(Look(early, 50)), "1/3 0", "no countdown before the server's time is known");
        Expect(Look(early, 50).Ready, "a saved charge still counts then");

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
        slots.Apply(Frame(0, Row("7", 0, 3, 10, 30)), 105);
        Same(Show(slots.Look("pack:4", "7", "flask", 3, 30, 105)), Show(Look(slots, 105)), "a move changes nothing");

        // Odd rows.
        double left;
        Same(new StaticVoidItemCharge { charges = 9, max = 2 }.At(Epoch, out left), 2, "never over what it holds");
        Same(new StaticVoidItemCharge { charges = 1, max = 4, next = 0, every = 0 }.At(Epoch, out left), 1, "nothing on its way stays");
        Expect(left == 0, "and counts nothing down");
        Same(new StaticVoidItemCharge { charges = 0, max = 1, next = Epoch, every = 0 }.At(Epoch + 1, out left), 1, "one that comes once");
        Same(new StaticVoidItemCharge { charges = -3, max = 1 }.At(Epoch, out left), 0, "never under none");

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

        slots.Apply(Frame(0, Row("7", 0, 3, 10, 30)), 105);
        Same(QuickWords.Empty(Look(slots, 105), "Flask"), "Flask: ready in 5s", "why not yet");
        Same(QuickWords.Empty(Look(slots, 111), "Flask"), null, "nothing to say when it can be used");
        Same(QuickWords.Empty(default(QuickSlot), ""), "Nothing in this slot", "an empty slot");
        var use = new ItemUse { kind = "potion", text = "Gives back 2 health.", charges = 3, every = 30, cast = 1.5f, hands = 1 };
        Same(string.Join("|", QuickWords.Tooltip("Flask", use, Look(slots, 105)).ToArray()),
            "Flask|Potion, needs a free hand|Gives back 2 health.|Takes 1.5s to use|0 of 3 charges, one back every 30s|Next in 5s", "a tooltip");
        Same(string.Join("|", QuickWords.Tooltip("Ember Heart", new ItemUse { kind = "artifact", passive = true, text = "Stands you up once.", charges = 1, every = 3600 },
            slots.Look("amulet", "8", "heart", 1, 3600, 105)).ToArray()),
            "Ember Heart|Artifact, works by itself while worn|Stands you up once.|1 of 1 charge, one back every 1h", "one that is worn");
        Same(string.Join("|", QuickWords.Tooltip("Sword", new ItemUse(), slots.Look("pack:0", "3", "sword", 0, 0, 105)).ToArray()), "Sword", "a plain item is its name");

        if (failures > 0) return 1;
        Console.WriteLine("PASS quick slots: charges from the server's deadline, reloads, clocks, tooltips");
        return 0;
    }
}
