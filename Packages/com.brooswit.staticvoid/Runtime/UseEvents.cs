using System;
using System.Collections.Generic;

namespace StaticVoid
{
    /// The latest use of a usable item by one character, as the server has it:
    /// one row per character, the same for a player and an NPC.
    [Serializable]
    public struct StaticVoidUse
    {
        /// Whose, as a strike names them: "player:IDENTITY", "npc:KEY".
        public string who;
        /// Which of its uses; goes up by one with each.
        public uint seq;
        /// The item's definition, for everybody who sees it used.
        public string def;
        /// The very item it is, by its row's id, and the slot it is used from.
        /// Only on this player's own row: what others carry is not told, so
        /// theirs are "" and the server alone breaks theirs off.
        public string item, slot;
        /// cast: it began. use: it took effect. broken: it was stopped before
        /// that. trigger: something worn went off by itself. Anything else says
        /// nothing.
        public string phase;
        /// What the off hand does with it (UseMotion), "" for something worn.
        public string motion;
        /// How long it takes to take effect, and for the hand to be back after.
        public double castMicros, recoverMicros;
        /// Where it was, in world cells.
        public double x, y, z;
    }

    [Serializable]
    public sealed class StaticVoidUseFrame
    {
        public string roomId;
        public StaticVoidUse[] rows = Array.Empty<StaticVoidUse>();
        /// Only where things stand (joining, coming back): nothing just happened.
        public bool initial;
    }

    /// One thing to hear of an item being used, confirmed by the server.
    public struct UseEvent
    {
        public const string Cast = "cast", Use = "use", Broken = "broken", Trigger = "trigger";
        /// Only for sound, and only this player's: the server said no.
        public const string Refused = "refused";
        public string kind, by, def, motion;
        public uint seq;
        /// Seconds until it takes effect, and for the hand to be back after.
        public float cast, recover;
    }

    /// Turns the rows into UseEvents, each exactly once, as CombatEvents does for
    /// a fight: a row sent again says nothing new, a room's first frame and any
    /// marked initial only says what is over, and a row that goes is forgotten.
    /// One character can have two rows, the latest use and the latest worn thing
    /// that went off, each counted by itself: neither says anything of the other.
    /// Free of UnityEngine, so it is checked without the editor
    /// (tools/world/UseEventsCheck.cs).
    public sealed class UseEvents
    {
        public event Action<UseEvent> Happened;
        /// Another room, or this one again after a gap.
        public event Action Cleared;

        const string Worn = "|worn";
        struct Told { public uint seq; public string phase, def, item, slot; public UseEvent began; }
        readonly Dictionary<string, Told> told = new Dictionary<string, Told>();
        readonly HashSet<string> present = new HashSet<string>();
        readonly List<string> gone = new List<string>();
        string room;

        internal int Remembered => told.Count;

        public void Uses(StaticVoidUseFrame frame)
        {
            if (frame == null) return;
            bool live = !frame.initial && room != null && room == frame.roomId;
            room = frame.roomId;
            if (!live)
            {
                told.Clear();
                Cleared?.Invoke();
            }
            present.Clear();
            foreach (var row in frame.rows ?? Array.Empty<StaticVoidUse>())
            {
                if (string.IsNullOrEmpty(row.who)) continue;
                var by = row.who.StartsWith("player:", StringComparison.Ordinal) ? CombatEvents.Player(row.who.Substring(7)) : row.who;
                var key = row.phase == UseEvent.Trigger ? by + Worn : by;
                present.Add(key);
                Told before;
                bool same = told.TryGetValue(key, out before) && before.seq == row.seq;
                if (same && before.phase == row.phase) continue;
                var now = new UseEvent { kind = row.phase, by = by, def = row.def ?? "", seq = row.seq,
                    motion = row.motion ?? "", cast = (float)(row.castMicros / 1e6), recover = (float)(row.recoverMicros / 1e6) };
                told[key] = new Told { seq = row.seq, phase = row.phase, def = now.def, item = row.item ?? "", slot = row.slot ?? "", began = now };
                // What is over (used or broken) can't begin again.
                if (!live || !Said(row.phase) || same && before.phase != UseEvent.Cast) continue;
                // One use is of one item: what was begun with is never shown turning
                // into whatever has taken its place, another of its kind included.
                if (same && (before.def != now.def || before.item != (row.item ?? ""))) { now = before.began; now.kind = UseEvent.Broken; }
                Happened?.Invoke(now);
            }
            gone.Clear();
            foreach (var key in told.Keys) if (!present.Contains(key)) gone.Add(key);
            foreach (var key in gone) told.Remove(key);
        }

        /// What this player has now, each time the server says: a use under way of
        /// an item that has left the slot it is used from is over at once, whatever
        /// lies there instead. The server breaks it off as well; this only saves
        /// showing it until its row comes, and nothing later of that use is played.
        public void Carried(string identity, StaticVoidItemState[] items)
        {
            var by = CombatEvents.Player(identity);
            Told use;
            if (items == null || !told.TryGetValue(by, out use) || use.phase != UseEvent.Cast || use.item == "") return;
            foreach (var item in items)
                if (item.id == use.item && item.slot == use.slot && !item.OnGround && CombatEvents.Player(item.owner) == by) return;
            use.phase = UseEvent.Broken;
            told[by] = use;
            use.began.kind = UseEvent.Broken;
            Happened?.Invoke(use.began);
        }

        static bool Said(string phase) => phase == UseEvent.Cast || phase == UseEvent.Use || phase == UseEvent.Broken || phase == UseEvent.Trigger;
    }

    /// Which clips a game plays for each UseEvent, read from its JSON:
    ///   {"format":1,"sounds":[{"event":"use","of":"knife","clips":["CombatSounds/swing"],"volume":0.6,"near":1,"far":24}]}
    /// event: cast, use, broken, trigger or refused; of: one item, a cue several share
    /// (ItemUse.cue), a kind of item (ItemUse.kind), or "" for every item without
    /// one; clips: Resources paths, taken in turn use by use.
    [Serializable]
    public sealed class UseSoundTable
    {
        [Serializable]
        public sealed class Sound
        {
            public string @event = "", of = "";
            public string[] clips = Array.Empty<string>();
            public float volume = 1, near = 1, far = 30;
        }

        public const int Format = 1;
        public int format;
        public Sound[] sounds = Array.Empty<Sound>();

        /// The item's own sound for this, else its cue's, else its kind's, else
        /// the one for anything, else null: silence. One listed with no clips is
        /// silence on purpose, and hides the wider ones.
        public Sound For(string kind, string def, ItemUse item)
        {
            Sound best = null;
            int closest = 0;
            foreach (var s in sounds ?? Array.Empty<Sound>())
            {
                if (s == null || s.@event != kind) continue;
                int close = string.IsNullOrEmpty(s.of) ? 1 : s.of == def ? 4 : item == null ? 0 : s.of == item.cue ? 3 : s.of == item.kind ? 2 : 0;
                if (close <= closest) continue;
                closest = close;
                best = s;
            }
            return best == null || best.clips == null || best.clips.Length == 0 ? null : best;
        }

        /// The clip for one event: everybody hears the same one.
        public static string Clip(Sound sound, UseEvent e) => sound.clips[(int)(e.seq % (uint)sound.clips.Length)];
    }
}
