// The conditions shown over the quick bar (Runtime/Conditions.cs), checked
// without Unity. Exit code 1 on failure.
using System;
using System.Linq;
using StaticVoid;

namespace UnityEngine { }

static class ConditionsCheck
{
    static int failures;

    static void Expect(string what, string is_, string want)
    {
        if (is_ == want) return;
        failures++;
        Console.Error.WriteLine("FAIL " + what + ": \"" + is_ + "\", not \"" + want + "\"");
    }

    static int Main()
    {
        var looks = new[]
        {
            new ConditionLook { id = "slowed", name = "Slowed", text = "half speed", bad = true },
            new ConditionLook { id = "shelled", name = "Shelled" },
            new ConditionLook { id = "quick", name = "Quick" },
        };
        var trap = new StaticVoidTrap { arms = 10e6 };
        Expect("a trap before its time, at it, and with no time known",
            Conditions.Armed(trap, 9e6, true) + " " + Conditions.Armed(trap, 10e6, true) + " " + Conditions.Armed(trap, 0, false), "False True True");

        var rows = new[]
        {
            new StaticVoidCondition { who = "player:a", @is = "quick", until = 100e6 },
            new StaticVoidCondition { who = "player:a", @is = "shelled", until = 20e6, left = 2 },
            new StaticVoidCondition { who = "player:a", @is = "slowed", until = 14.2e6 },
            new StaticVoidCondition { who = "player:b", @is = "slowed", until = 90e6 },
            new StaticVoidCondition { who = "player:a", @is = "odd", until = 13e6 },
            new StaticVoidCondition { who = "player:a", @is = "", until = 90e6 },
        };
        Func<double, bool, string> say = (now, known) => string.Join(", ", Conditions.On(rows, "player:a", looks, now, known).Select(c => c.line).ToArray());
        Expect("the bad one first, then the soonest over", say(10e6, true), "Slowed 5s, Odd 3s, Shelled x2 10s, Quick 1:30");
        Expect("one is over on time, whatever the server says next", say(14.2e6, true), "Shelled x2 6s, Quick 1:26");
        Expect("no countdown before the server's time is known", say(0, false), "Slowed, Odd, Quick, Shelled x2");
        Expect("nothing on somebody else", string.Join(",", Conditions.On(rows, "npc:1", looks, 0, true).Select(c => c.id).ToArray()), "");
        var worn = new[] { new StaticVoidCondition { who = "player:a", @is = "quick", until = 0 }, new StaticVoidCondition { who = "player:a", @is = "slowed", until = 12e6 } };
        Expect("what they wear gives them shows itself", string.Join(", ", Conditions.On(worn, "player:a", looks, 10e6, true).Concat(Conditions.On(worn, "player:a", looks, 0, false)).Select(c => c.line).ToArray()), "Slowed 2s, Slowed");
        Expect("no rows", Conditions.On(null, "player:a", null, 0, true).Count.ToString(), "0");
        Expect("what it does", Conditions.On(rows, "player:a", looks, 10e6, true)[0].text, "half speed");
        var hushed = new[] { new StaticVoidCondition { who = "npc:1", @is = "hushed", until = 5e6 }, new StaticVoidCondition { who = "player:a", @is = "slowed", until = 5e6 } };
        Expect("who makes no sound: whoever is hushed, and nobody else", Conditions.Hushed(hushed, "npc:1") + " " + Conditions.Hushed(hushed, "player:a") + " "
            + Conditions.Hushed(hushed, "npc:11") + " " + Conditions.Hushed(null, "npc:1"), "True False False False");
        if (failures == 0) Console.WriteLine("PASS conditions");
        return failures == 0 ? 0 : 1;
    }
}
