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
        /// What it was swung with, as its swing or attack row names it; "kick"
        /// for a kick, which is no weapon's (CombatEvents.Kick).
        public string weapon;
        /// Which of its swings, and for an impact its order along the blade; for
        /// a kick, which of its blows, a count of its own.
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
        /// The fight so far is over for this page: it joined, came back or went
        /// to another room. Whatever is still to be shown of it should not be.
        /// Up to once for each stream.
        public event Action Cleared;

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

            public int Count => told.Count;
        }

        readonly Stream swings = new Stream(), attacks = new Stream(), strikes = new Stream();
        // What the latest swings were made with, for their own impacts: one can
        // land after its swinger has let the next go, or has gone.
        readonly RecentSwings<string> weapons = new RecentSwings<string>();
        string room;

        /// How much is remembered: no more than stands in the room and the
        /// latest swings, however many have come and gone.
        internal int Remembered => swings.Count + attacks.Count + strikes.Count + weapons.Count;

        /// A player's identity as it is written in a CombatEvent.
        public static string Player(string identity)
        {
            var id = (identity ?? "").Trim().ToLowerInvariant();
            return "player:" + (id.StartsWith("0x", StringComparison.Ordinal) ? id.Substring(2) : id);
        }

        // Rows write who as a bare identity, "npc:KEY", and "" for the creature.
        static string Who(string by) => string.IsNullOrEmpty(by) ? "creature"
            : by.StartsWith("npc:", StringComparison.Ordinal) ? by : Player(by);

        bool Open(Stream stream, string roomId, bool initial)
        {
            bool moved = room != roomId;
            if (moved) weapons.Clear();
            room = roomId;
            bool live = stream.Open(roomId, initial);
            if (moved || initial) Cleared?.Invoke();
            return live;
        }

        public void Swings(StaticVoidSwingFrame frame)
        {
            if (frame == null) return;
            bool live = Open(swings, frame.roomId, frame.initial);
            foreach (var w in frame.rows ?? Array.Empty<StaticVoidSwing>())
                if (!string.IsNullOrEmpty(w.identity)) Released(swings, live, Player(w.identity), w.seq, w.weapon);
            swings.Close();
        }

        public void Attacks(StaticVoidAttackFrame frame)
        {
            if (frame == null) return;
            bool live = Open(attacks, frame.roomId, frame.initial);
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
            weapons.Add(by, seq, weapon ?? "");
            if (live) Happened?.Invoke(new CombatEvent { kind = CombatEvent.Swing, by = by, target = "", weapon = weapon ?? "", seq = seq });
        }

        public void Strikes(StaticVoidStrikeFrame frame)
        {
            if (frame == null) return;
            bool live = Open(strikes, frame.roomId, frame.initial);
            foreach (var s in frame.rows ?? Array.Empty<StaticVoidStrike>())
            {
                var by = Who(s.by);
                var kind = Kind(s.outcome);
                if (kind == null || !strikes.Tells(by + "\n" + s.place, s.swing) || !live) continue;
                string weapon;
                weapons.TryGet(by, s.swing, out weapon);
                var target = s.target ?? "";
                Happened?.Invoke(new CombatEvent {
                    kind = kind, by = by, weapon = weapon ?? "", seq = s.swing, place = s.place, x = s.x, y = s.y, z = s.z,
                    target = target.StartsWith("player:", StringComparison.Ordinal) ? Player(target.Substring(7)) : target });
            }
            strikes.Close();
        }

        /// What a blow is heard as, if it is a kick: a swing as it is let go, then
        /// flesh or block if it met somebody. Nothing for a miss, and nothing for
        /// any other blow: a fist's or a weapon's has a swing or attack row, told
        /// above, and a shield's bash is silent. Its row says neither where nor
        /// whom it met, so it has no place and no target.
        public static bool Kick(BlowEvent blow, out CombatEvent what)
        {
            what = new CombatEvent { by = blow.by, target = "", weapon = BlowEvent.Kick, seq = blow.seq };
            if (blow.part != BlowEvent.Kick) return false;
            what.kind = blow.stage == BlowEvent.Begun ? CombatEvent.Swing : Kind(blow.outcome);
            return what.kind != null;
        }

        static string Kind(string outcome) => outcome == "hit" || outcome == "kill" ? CombatEvent.Flesh
            : outcome == "blocked" ? CombatEvent.Block : outcome == "wall" ? CombatEvent.Wall : null;
    }

    /// One moment of one melee attack, as the server lets it go: a cue to pose
    /// the attacker by, landed or not. The same for this player, another one,
    /// an NPC and the room's creature.
    public struct BlowEvent
    {
        /// begun: it was let go, its wind-up over. ended: how it went is known.
        /// Every blow told begins once and ends once, in that order.
        public const string Begun = "begun", Ended = "ended";
        public string stage;
        /// Whose: "player:IDENTITY" (lowercase hex, no 0x), "npc:KEY" or
        /// "creature".
        public string by;
        /// What it struck with, from the server's own choice, never guessed
        /// from what is held: the main hand, the off hand (of a pair of weapons
        /// or two fists), a foot, a raised shield, or the ridable under it.
        public const string Main = "main", Off = "off", Kick = "kick", Shield = "shield", Mount = "mount";
        public string part;
        /// What was in that hand, as its swing row names it; "kick" and
        /// "shield" for those two.
        public string weapon;
        /// How it went, once ended: hit, kill, blocked (a guard took it), wall
        /// (stopped before it met anybody) or miss. "" while it is begun, and
        /// for one whose end nobody told.
        public const string Hit = "hit", Kill = "kill", Blocked = "blocked", Wall = "wall", Miss = "miss";
        public string outcome;
        public bool Landed => outcome == Hit || outcome == Kill;
        /// Which of its blows, of every kind.
        public uint seq;
        /// The StaticVoidSwing (or an NPC's StaticVoidAttack) it is, by seq; 0
        /// for a kick or a shield's blow, which have none.
        public uint swing;
    }

    /// Turns the session's blow rows into BlowEvents. Only what the server did:
    /// an attack it refused has no row, and nothing here is predicted, so
    /// nothing is told twice or taken back. Rows are where things stand, each
    /// attacker's latest two, sent whole whenever anything changes, so a
    /// repeated frame says nothing new and a blow still flying as the next is
    /// let go is told its own end. A room's first frame, and any marked initial
    /// (joining, coming back), only says what is already over, one still flying
    /// then included. Checked without the editor (tools/world/BlowEventsCheck.cs).
    public sealed class BlowEvents
    {
        /// Everybody's, this player's included.
        public event Action<BlowEvent> Happened;
        /// This player's own.
        public event Action<BlowEvent> Mine;
        /// This page joined, came back, left or went to another room: a blow
        /// still begun will not be told its end.
        public event Action Cleared;

        sealed class Seen { public BlowEvent what; public bool ended; }
        readonly Dictionary<string, Seen> told = new Dictionary<string, Seen>();
        readonly HashSet<string> present = new HashSet<string>();
        readonly List<string> gone = new List<string>();
        readonly List<StaticVoidBlow> rows = new List<StaticVoidBlow>();
        string room;

        internal int Remembered => told.Count;

        /// me: this player's identity.
        public void Frame(StaticVoidBlowFrame frame, string me)
        {
            if (frame == null) return;
            bool live = !frame.initial && room != null && room == frame.roomId;
            if (!live) Clear();
            room = frame.roomId;
            rows.Clear();
            rows.AddRange(frame.rows ?? Array.Empty<StaticVoidBlow>());
            // An attacker's own in the order they were let go.
            rows.Sort((a, b) => a.seq.CompareTo(b.seq));
            var mine = CombatEvents.Player(me);
            present.Clear();
            foreach (var row in rows)
            {
                if (string.IsNullOrEmpty(row.id)) continue;
                present.Add(row.id);
                Seen seen;
                if (!told.TryGetValue(row.id, out seen) || seen.what.seq != row.seq)
                {
                    // Its place was taken before anybody told how it went.
                    if (seen != null && !seen.ended && live) Tell(seen.what, BlowEvent.Ended, "", mine);
                    told[row.id] = seen = new Seen { ended = !live, what = new BlowEvent {
                        by = row.target == "player" ? CombatEvents.Player(row.who) : row.target == "npc" ? "npc:" + row.who : "creature",
                        part = row.part ?? "", weapon = row.weapon ?? "", seq = row.seq, swing = row.swing } };
                    if (live) Tell(seen.what, BlowEvent.Begun, "", mine);
                }
                if (seen.ended || string.IsNullOrEmpty(row.outcome)) continue;
                seen.ended = true;
                Tell(seen.what, BlowEvent.Ended, row.outcome, mine);
            }
            gone.Clear();
            foreach (var id in told.Keys) if (!present.Contains(id)) gone.Add(id);
            foreach (var id in gone)
            {
                // Whoever it was has left, or died: over, however it went.
                var seen = told[id];
                told.Remove(id);
                if (!seen.ended) Tell(seen.what, BlowEvent.Ended, "", mine);
            }
        }

        void Tell(BlowEvent e, string stage, string outcome, string mine)
        {
            e.stage = stage;
            e.outcome = outcome;
            Happened?.Invoke(e);
            if (e.by == mine) Mine?.Invoke(e);
        }

        /// Out of the room, or cut off.
        public void Clear()
        {
            told.Clear();
            if (room == null) return;
            room = null;
            Cleared?.Invoke();
        }
    }

    /// Something to know of each of the latest swings, by whose it was and which:
    /// a fixed number of them, the oldest giving way, so a town that is born and
    /// dies all day takes no more room than a duel.
    internal sealed class RecentSwings<T>
    {
        // Many times what a room lets go while one crescent is in flight.
        public const int Most = 256;
        struct Entry { public string by; public uint seq; public T what; }
        readonly Entry[] entries = new Entry[Most];
        int next;
        public int Count { get; private set; }

        public void Add(string by, uint seq, T what)
        {
            entries[next] = new Entry { by = by, seq = seq, what = what };
            next = (next + 1) % Most;
            if (Count < Most) Count++;
        }

        /// The latest swing of that number: somebody who came back counts from
        /// 1 again.
        public bool TryGet(string by, uint seq, out T what)
        {
            for (int i = 1; i <= Count; i++)
            {
                var e = entries[(next - i + Most) % Most];
                if (e.seq != seq || e.by != by) continue;
                what = e.what;
                return true;
            }
            what = default(T);
            return false;
        }

        public void Clear()
        {
            Array.Clear(entries, 0, Most);
            next = Count = 0;
        }
    }

    /// Impacts waiting to be heard. The server may settle a blow in a tick, but
    /// it is heard as the crescent of the very swing it belongs to is drawn
    /// getting there. Also free of UnityEngine; times are the caller's clock, in
    /// seconds, and places are in its scene.
    public sealed class CombatSoundQueue
    {
        // More than this waiting means nobody is taking them (a hidden page).
        public const int Most = 64;
        // How far a target's body reaches from its centre (the server's radius).
        const double Radius = .4;

        struct Swing { public bool seen; public double x, z, at; }
        struct Due { public CombatEvent what; public double when; }
        readonly RecentSwings<Swing> swings = new RecentSwings<Swing>();
        readonly List<Due> due = new List<Due>();

        internal int Remembered => swings.Count + due.Count;

        /// A swing let go now, from there; seen is whether it is drawn at all.
        public void Released(CombatEvent e, bool seen, double x, double z, double now) =>
            swings.Add(e.by, e.seq, new Swing { seen = seen, x = x, z = z, at = now });

        /// An impact, told now. Its place comes back moved to the near side of
        /// the body it met. One of the creature's counter, which lands with its
        /// swing, or of a swing nobody saw let go, is due at once.
        public void Landed(CombatEvent e, double now, double launchSeconds)
        {
            Swing swing;
            var when = now;
            if (e.by != "creature" && swings.TryGet(e.by, e.seq, out swing) && swing.seen)
            {
                double bx = swing.x - e.x, bz = swing.z - e.z, distance = Math.Sqrt(bx * bx + bz * bz);
                if (e.kind != CombatEvent.Wall && distance > 0)
                {
                    var skin = Math.Min(Radius, distance);
                    e.x += bx / distance * skin;
                    e.z += bz / distance * skin;
                    distance -= skin;
                }
                when = swing.at + CombatSoundTable.ContactSeconds(distance, launchSeconds);
            }
            if (due.Count == Most) due.RemoveAt(0);
            due.Add(new Due { what = e, when = when });
        }

        /// Takes one impact that is due, if any is.
        public bool Next(double now, out CombatEvent e)
        {
            for (int i = 0; i < due.Count; i++)
            {
                if (due[i].when > now) continue;
                e = due[i].what;
                due.RemoveAt(i);
                return true;
            }
            e = default(CombatEvent);
            return false;
        }

        public void Clear()
        {
            swings.Clear();
            due.Clear();
        }
    }

    /// Which clips a game plays for each CombatEvent, how loud and how far,
    /// read from its JSON:
    ///   {"format":1,"sounds":[{"event":"swing","weapon":"","clips":["CombatSounds/swing"],"volume":0.7,"near":1,"far":30}]}
    /// event: swing, flesh, block or wall; weapon: one weapon's own sound (the
    /// name its swings carry), or "" for every weapon without one. A kick is
    /// "kick" and no weapon: without a sound of its own it is silent, never the
    /// one for any weapon. clips: Resources paths, taken in turn swing by swing.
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

        /// The weapon's own sound for this, else the one for any weapon (not for
        /// a kick, which would sound like a blade), else null: silence.
        public Sound For(string kind, string weapon)
        {
            Sound any = null;
            foreach (var s in sounds ?? Array.Empty<Sound>())
            {
                if (s == null || s.@event != kind || s.clips == null || s.clips.Length == 0) continue;
                if (string.IsNullOrEmpty(s.weapon)) { if (any == null && weapon != BlowEvent.Kick) any = s; }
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
