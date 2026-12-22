using System;
using System.Collections.Generic;

namespace StaticVoid
{
    /// One thing to hear (or draw) of a melee fight, confirmed by the server:
    /// a swing let go, or what it met. The same for every character: a player
    /// (this one included), an NPC and the room's creature.
    public struct CombatEvent
    {
        /// swing: a character let its swing go (never its wind-up). flesh: a
        /// blow that landed. block: a raised shield took it. wall: solid
        /// ground, a wall or a building stopped it.
        public const string Swing = "swing", Flesh = "flesh", Block = "block", Wall = "wall";
        public string kind;
        /// Whose swing: "player:IDENTITY" (lowercase hex, no 0x), "npc:KEY" or
        /// "creature". target is written the same way, "" for a wall or a swing.
        public string by, target;
        /// What it was swung with, as its swing or attack row names it.
        public string weapon;
        /// Which of its swings, and for an impact its order along the blade.
        public uint seq, place;
        /// Impacts only: where the target stood (its feet), or where the
        /// crescent met the wall, over the swinger's feet; world cells.
        public double x, y, z;
    }

    /// Turns the session's swing, attack and strike rows into CombatEvents,
    /// each exactly once. A player's swing is its swing row; an NPC's or the
    /// creature's is its attack row reaching "strike", since only players have
    /// swing rows; every impact is a strike row. Rows are where things stand,
    /// sent whole whenever anything changes, so a repeated frame, or a later
    /// update of the same swing, says nothing new. A stream's first frame in a
    /// room, and any frame marked initial (joining, coming back), only says
    /// what is already over. A row that goes is forgotten: whoever comes back
    /// counts from 1 again. Nothing here depends on UnityEngine, so it is
    /// checked without the editor (tools/world/CombatEventsCheck.cs).
    public sealed class CombatEvents
    {
        public event Action<CombatEvent> Happened;

        // One stream's rows as last seen: the swing each one told.
        sealed class Stream
        {
            string room;
            readonly Dictionary<string, uint> told = new Dictionary<string, uint>();
            readonly HashSet<string> present = new HashSet<string>();
            readonly List<string> gone = new List<string>();

            /// Whether this frame's rows can be new at all.
            public bool Open(string roomId, bool initial)
            {
                bool live = !initial && room != null && room == roomId;
                if (!live) told.Clear();
                room = roomId;
                present.Clear();
                return live;
            }

            /// Whether a row tells a swing this stream has not told yet.
            public bool Tells(string key, uint seq)
            {
                present.Add(key);
                uint before;
                if (told.TryGetValue(key, out before) && before == seq) return false;
                told[key] = seq;
                return true;
            }

            /// A row that is there with nothing to tell (a wind-up): what it
            /// told before still counts.
            public void Holds(string key) { present.Add(key); }

            public void Close()
            {
                gone.Clear();
                foreach (var key in told.Keys) if (!present.Contains(key)) gone.Add(key);
                foreach (var key in gone) told.Remove(key);
            }
        }

        readonly Stream swings = new Stream(), attacks = new Stream(), strikes = new Stream();
        // What each character last swung with, for its impacts.
        readonly Dictionary<string, string> weapons = new Dictionary<string, string>();

        /// A player's identity as it is written in a CombatEvent.
        public static string Player(string identity)
        {
            var id = (identity ?? "").Trim().ToLowerInvariant();
            return "player:" + (id.StartsWith("0x", StringComparison.Ordinal) ? id.Substring(2) : id);
        }

        // Rows write who as a bare identity, "npc:KEY", and "" for the creature.
        static string Who(string by) => string.IsNullOrEmpty(by) ? "creature"
            : by.StartsWith("npc:", StringComparison.Ordinal) ? by : Player(by);

        public void Swings(StaticVoidSwingFrame frame)
        {
            if (frame == null) return;
            bool live = swings.Open(frame.roomId, frame.initial);
            foreach (var w in frame.rows ?? Array.Empty<StaticVoidSwing>())
                if (!string.IsNullOrEmpty(w.identity)) Released(swings, live, Player(w.identity), w.seq, w.weapon);
            swings.Close();
        }

        public void Attacks(StaticVoidAttackFrame frame)
        {
            if (frame == null) return;
            bool live = attacks.Open(frame.roomId, frame.initial);
            foreach (var a in frame.rows ?? Array.Empty<StaticVoidAttack>())
            {
                // A player's release is its swing row; an NPC's "shot" is an
                // arrow or a bolt leaving, not a swing.
                if (a.target != "npc" && a.target != "creature" || a.side == "shot") continue;
                var by = a.target == "npc" ? "npc:" + a.who : "creature";
                if (a.phase == "strike") Released(attacks, live, by, a.seq, a.weapon);
                else attacks.Holds(by);
            }
            attacks.Close();
        }

        void Released(Stream stream, bool live, string by, uint seq, string weapon)
        {
            if (!stream.Tells(by, seq)) return;
            weapons[by] = weapon ?? "";
            if (live) Happened?.Invoke(new CombatEvent { kind = CombatEvent.Swing, by = by, target = "", weapon = weapon ?? "", seq = seq });
        }

        public void Strikes(StaticVoidStrikeFrame frame)
        {
            if (frame == null) return;
            bool live = strikes.Open(frame.roomId, frame.initial);
            foreach (var s in frame.rows ?? Array.Empty<StaticVoidStrike>())
            {
                var by = Who(s.by);
                var kind = Kind(s.outcome);
                if (kind == null || !strikes.Tells(by + "\n" + s.place, s.swing) || !live) continue;
                string weapon;
                weapons.TryGetValue(by, out weapon);
                var target = s.target ?? "";
                Happened?.Invoke(new CombatEvent {
                    kind = kind, by = by, weapon = weapon ?? "", seq = s.swing, place = s.place, x = s.x, y = s.y, z = s.z,
                    target = target.StartsWith("player:", StringComparison.Ordinal) ? Player(target.Substring(7)) : target });
            }
            strikes.Close();
        }

        static string Kind(string outcome) => outcome == "hit" || outcome == "kill" ? CombatEvent.Flesh
            : outcome == "blocked" ? CombatEvent.Block : outcome == "wall" ? CombatEvent.Wall : null;
    }

    /// Which clips a game plays for each CombatEvent, how loud and how far,
    /// read from its JSON:
    ///   {"format":1,"sounds":[{"event":"swing","weapon":"","clips":["CombatSounds/swing"],"volume":0.7,"near":1,"far":30}]}
    /// event: swing, flesh, block or wall; weapon: one weapon's own sound (the
    /// name its swings carry), or "" for every weapon without one; clips:
    /// Resources paths, taken in turn swing by swing.
    [Serializable]
    public sealed class CombatSoundTable
    {
        [Serializable]
        public sealed class Sound
        {
            public string @event = "", weapon = "";
            public string[] clips = Array.Empty<string>();
            public float volume = 1, near = 1, far = 30;
        }

        public const int Format = 1;
        public int format;
        public Sound[] sounds = Array.Empty<Sound>();

        /// The weapon's own sound for this, else the one for any weapon, else
        /// null: silence.
        public Sound For(string kind, string weapon)
        {
            Sound any = null;
            foreach (var s in sounds ?? Array.Empty<Sound>())
            {
                if (s == null || s.@event != kind || s.clips == null || s.clips.Length == 0) continue;
                if (string.IsNullOrEmpty(s.weapon)) { if (any == null) any = s; }
                else if (s.weapon == weapon) return s;
            }
            return any;
        }

        /// The clip for one event: everybody hears the same one.
        public static string Clip(Sound sound, CombatEvent e) => sound.clips[(int)((e.seq + e.place) % (uint)sound.clips.Length)];

        /// How loud a sound is at a distance: all of it within near, then
        /// falling as near / distance, and nothing from far on.
        public static float Falloff(double distance, float near, float far)
        {
            if (distance <= near) return 1;
            if (distance >= far) return 0;
            return (float)(near / distance * (far - distance) / (far - near));
        }

        /// How long after its swing an impact is heard, at least, so it is
        /// heard as the drawn crescent gets there: a crescent is drawn no
        /// faster than launchSeconds over its reach (StaticVoidShots
        /// .MinimumLaunchSeconds), though the server may settle it in a tick.
        /// distance: from the swinger to the contact, in cells.
        public static double ContactSeconds(double distance, double launchSeconds, double reach = 1.5) =>
            launchSeconds * Math.Max(0, Math.Min(1, distance / reach));
    }
}
