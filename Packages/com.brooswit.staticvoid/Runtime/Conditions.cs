using System;
using System.Collections.Generic;

namespace StaticVoid
{
    /// One condition on one body ("slowed"), as the server has it: until when,
    /// in microseconds since the Unix epoch, and how many hits it still answers,
    /// 0 for one that doesn't count them.
    [Serializable]
    public struct StaticVoidCondition
    {
        /// Whose, as a strike names them: "player:IDENTITY", "npc:KEY".
        public string who;
        public string @is;
        public double until;
        public int left;
    }

    /// Every condition on everybody this player can see.
    [Serializable]
    public sealed class StaticVoidConditionsFrame
    {
        public string roomId;
        public StaticVoidCondition[] rows = Array.Empty<StaticVoidCondition>();
    }

    /// Something laid on the ground that waits for somebody (a rune, a snare).
    [Serializable]
    public struct StaticVoidTrap
    {
        public string id, def, who;
        /// Where it lies, in world cells.
        public double x, y, z;
        /// The server's time from which it can go off, in microseconds.
        public double arms;

        /// Whether it can go off now (ServerClock). One is taken to while the
        /// server's time isn't known: better warned too early than too late.
        public bool Armed(double now, bool known) => !known || now >= arms;
    }

    /// Every trap this player may know of. Which those are is the server's rule.
    [Serializable]
    public sealed class StaticVoidTrapsFrame
    {
        public string roomId;
        public StaticVoidTrap[] rows = Array.Empty<StaticVoidTrap>();
    }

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

        /// now is the server's time (ServerClock); known is whether it has come.
        /// One whose time is up is left out before the server says so. One the
        /// game's list doesn't know is shown by its id.
        public static List<Shown> On(StaticVoidCondition[] rows, string who, ConditionLook[] looks, double now, bool known)
        {
            var on = new List<Shown>();
            foreach (var row in rows ?? Array.Empty<StaticVoidCondition>())
            {
                if (row.who != who || string.IsNullOrEmpty(row.@is)) continue;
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
