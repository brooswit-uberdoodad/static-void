using System;
using System.Collections.Generic;

namespace StaticVoid
{
    /// What the game calls a condition, what it does, and whether it is a bad one.
    [Serializable]
    public sealed class ConditionLook
    {
        public string id = "", name = "", text = "";
        public bool bad;
    }

    /// The conditions on one body, in the order they are shown: bad ones first,
    /// then whichever ends first. Free of UnityEngine, so it is checked without
    /// the editor (tools/world/ConditionsCheck.cs).
    public static class Conditions
    {
        /// One of them at a moment. left is in seconds, 0 while the server's time
        /// isn't known yet.
        public struct Shown
        {
            public string id, line, text;
            public bool bad;
            public double left;
            public int hits;
        }

        /// Whether a trap can go off now (ServerClock). One is taken to while the
        /// server's time isn't known: better warned too early than too late.
        public static bool Armed(StaticVoidTrap trap, double now, bool known) => !known || now >= trap.arms;

        /// Whether somebody makes no sound: nothing they do themselves is played
        /// (steps, falls, gear, uses and swings) while they have 'hushed'. A blow is
        /// still heard where it lands, by whoever it lands on.
        public static bool Hushed(StaticVoidCondition[] rows, string who)
        {
            if (rows != null) foreach (var row in rows) if (row.@is == "hushed" && row.who == who) return true;
            return false;
        }

        /// now is the server's time (ServerClock); known is whether it has come.
        /// One whose time is up is left out before the server says so. One the
        /// game's list doesn't know is shown by its id.
        public static List<Shown> On(StaticVoidCondition[] rows, string who, ConditionLook[] looks, double now, bool known)
        {
            var on = new List<Shown>();
            foreach (var row in rows ?? Array.Empty<StaticVoidCondition>())
            {
                if (row.who != who || string.IsNullOrEmpty(row.@is)) continue;
                // 0: for as long as they wear what gives it, which that itself shows.
                if (row.until <= 0) continue;
                var left = known ? (row.until - now) / 1e6 : 0;
                if (known && left <= 0) continue;
                var look = Array.Find(looks ?? Array.Empty<ConditionLook>(), l => l != null && l.id == row.@is);
                var name = look != null && look.name != "" ? look.name : char.ToUpperInvariant(row.@is[0]) + row.@is.Substring(1);
                on.Add(new Shown
                {
                    id = row.@is, bad = look != null && look.bad, text = look != null ? look.text : "", left = left, hits = row.left,
                    line = name + (row.left > 1 ? " x" + row.left : "") + (left > 0 ? " " + QuickWords.Time(left) : ""),
                });
            }
            on.Sort((a, b) => a.bad != b.bad ? a.bad ? -1 : 1 : a.left != b.left ? a.left.CompareTo(b.left) : string.CompareOrdinal(a.id, b.id));
            return on;
        }
    }
}
