using System;
using System.Collections.Generic;

namespace StaticVoid
{
    /// One thing to hear of a character's gear, confirmed by the server: the
    /// same for every character, this player, another one or an NPC.
    public struct GearEvent
    {
        /// draw, stow and swap: what is in its hands was brought out, put away
        /// or changed for another. equip and unequip: an item was put on or
        /// taken off, a weapon in a kit among them. move: an item was only moved,
        /// picked up into a backpack or laid down out of it.
        public const string Draw = "draw", Stow = "stow", Swap = "swap", Equip = "equip", Unequip = "unequip", Move = "move";
        public string kind;
        /// Whose: "player:IDENTITY" (lowercase hex, no 0x) or "npc:KEY".
        public string by;
        /// The item it is about ("" for what somebody else moves about in their
        /// backpack), and what it took the place of, if anything.
        public string item, other;
        public uint seq;
        /// How long its hands are busy with it.
        public double seconds;
    }

    /// Turns the session's gear rows into GearEvents, each exactly once. Rows
    /// are where things stand, sent whole whenever anybody's change, so a
    /// repeated frame says nothing new; a room's first frame, and any marked
    /// initial (joining, coming back), only says what is already over. Whoever
    /// goes is forgotten: a character that comes back counts from 1 again.
    /// Nothing here depends on UnityEngine, so it is checked without the editor
    /// (tools/world/GearEventsCheck.cs).
    public sealed class GearEvents
    {
        public event Action<GearEvent> Happened;
        /// This page joined, came back or went to another room: what was still
        /// sounding is over.
        public event Action Cleared;

        readonly Dictionary<string, uint> told = new Dictionary<string, uint>();
        readonly HashSet<string> present = new HashSet<string>();
        readonly List<string> gone = new List<string>();
        string room;

        internal int Remembered => told.Count;

        public void Frame(StaticVoidGearFrame frame)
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
            foreach (var g in frame.rows ?? Array.Empty<StaticVoidGear>())
            {
                var by = g.target == "player" ? CombatEvents.Player(g.who) : g.target == "npc" ? "npc:" + g.who : null;
                if (by == null) continue;
                present.Add(by);
                uint before;
                if (told.TryGetValue(by, out before) && before == g.seq) continue;
                told[by] = g.seq;
                if (live) Happened?.Invoke(new GearEvent {
                    kind = g.kind ?? "", by = by, item = g.item ?? "", other = g.other ?? "", seq = g.seq, seconds = g.takes / 1e6 });
            }
            gone.Clear();
            foreach (var key in told.Keys) if (!present.Contains(key)) gone.Add(key);
            foreach (var key in gone) told.Remove(key);
        }
    }

    /// Which clips a game plays for each GearEvent, how loud and how far, read
    /// from its JSON:
    ///   {"format":1,"sounds":[{"event":"draw","item":"sword","clips":["GearSounds/sword_draw"],"volume":0.6,"near":1,"far":16}]}
    /// event: draw, stow, swap, equip, unequip or move; item: one item's own
    /// sound (the item id), or "" for every item without one; clips: Resources
    /// paths, taken in turn. A sound with no clips yet is one the game still
    /// lacks: it counts as not there, and Missing names it.
    [Serializable]
    public sealed class GearSoundTable
    {
        [Serializable]
        public sealed class Sound
        {
            public string @event = "", item = "";
            public string[] clips = Array.Empty<string>();
            public float volume = 1, near = 1, far = 16;
        }

        public const int Format = 1;
        public int format;
        public Sound[] sounds = Array.Empty<Sound>();

        /// The item's own sound for this, else the one for any item, else null:
        /// silence.
        public Sound For(string kind, string item)
        {
            Sound any = null;
            foreach (var s in sounds ?? Array.Empty<Sound>())
            {
                if (s == null || s.@event != kind || s.clips == null || s.clips.Length == 0) continue;
                if (string.IsNullOrEmpty(s.item)) { if (any == null) any = s; }
                else if (s.item == item) return s;
            }
            return any;
        }

        /// The clip for one event: everybody hears the same one.
        public static string Clip(Sound sound, GearEvent e) => sound.clips[(int)(e.seq % (uint)sound.clips.Length)];

        /// The sounds the game names but has no clip for, as "event item".
        public List<string> Missing()
        {
            var all = new List<string>();
            foreach (var s in sounds ?? Array.Empty<Sound>())
                if (s != null && (s.clips == null || s.clips.Length == 0))
                    all.Add(string.IsNullOrEmpty(s.item) ? s.@event : s.@event + " " + s.item);
            return all;
        }
    }
}
