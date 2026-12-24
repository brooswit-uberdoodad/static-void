using System;
using System.Collections.Generic;

namespace StaticVoid
{
    /// One thing to hear (or draw) of how a character moves. The same for every
    /// character: a player (this one included), an NPC and the room's creature.
    public struct MovementEvent
    {
        /// step: a foot comes down, on the ground. wallstep: the same along the
        /// wall of a wallrun. climb: a hand or foot takes the next hold.
        /// jump: a takeoff, from the ground, a wall, a climb or a hang.
        /// land: the ground, or somebody's head, after a fall; slipping off that
        /// head to the ground is the same landing. catch: the hands take hold of a ledge.
        /// mantle: up on top of it. slide: starts scraping down a wall, until
        /// MovementEvents.Sliding says no more. skid: the same along the ground.
        /// feather: starts feathering, until MovementEvents.Feathering says no
        /// more. fall: starts coming down at MovementEvents.fast or more, until
        /// Falling says no more.
        public const string Step = "step", WallStep = "wallstep", Climb = "climb", Jump = "jump",
            Land = "land", Catch = "catch", Mantle = "mantle", Slide = "slide", Skid = "skid",
            Feather = "feather", Fall = "fall";
        public string kind;
        /// "player:IDENTITY" (lowercase hex, no 0x), "npc:KEY" or "creature", as
        /// in CombatEvent.
        public string who;
        /// Where its feet are, as its motion row has them.
        public double x, z, y;
        /// How fast, in cells per second: down for land and fall, along the way for the
        /// steps and climb, 0 for the rest.
        public double speed;
        /// Counts this character's events, for taking clips in turn.
        public uint seq;
    }

    /// Turns where characters are, tick by tick, into MovementEvents: for
    /// everybody alike, out of the same few numbers, whether the server's rows
    /// say them (other players, NPCs, the creature) or this player's own
    /// predicted ticks do. This player's own row is left out, so nothing is heard
    /// twice, and a correction of the prediction doesn't repeat what was heard.
    ///
    /// Rows are where things stand, sent whole whenever anything changes, so
    /// only what differs from the last ones counts. Whoever is new here, came
    /// back, or was put somewhere else only says where they start from. Whoever
    /// is gone is forgotten. Feet come down by the distance really covered, so
    /// nobody steps in the air or walking against a wall. Nothing here depends on
    /// UnityEngine, so it is checked without the editor
    /// (tools/world/MovementEventsCheck.cs). now is the caller's clock, in seconds.
    public sealed class MovementEvents
    {
        public event Action<MovementEvent> Happened;
        /// Nothing so far counts any more: another room, or this one again after
        /// a gap. Whatever still sounds of it should stop.
        public event Action Cleared;

        /// Cells from one footfall to the next: a step and, for each cell per
        /// second, a little more. And cells climbed from one hold to the next.
        public double stride = .8, lengthen = .25, rung = .6;

        /// Coming down at this many cells per second or more is a fast fall, heard
        /// as long as it lasts. Never, unless the game says so (MovementSoundTable.Fast).
        public double fast = double.PositiveInfinity;

        /// Coming down softer than this, or down a small step (StaticVoidWalk.Stepped), is a footfall, not a landing.
        public const double SoftLanding = 2;
        // Standing still this long, a character has both feet down again.
        const double Rest = .25;
        // Hanging still in the air this long, somebody's rows have stopped
        // coming (a stalled connection, a knockdown): no air rushes past.
        const double Stalled = .3;
        // More than this at once is being put somewhere, not moving there. An
        // NPC is thrown a cell or more in one row (knockback.ts), and walks less.
        const double MostMoved = 1.5, MostNpcMoved = .9;
        // A corrected prediction may lose the ground, or a ledge, for a few
        // ticks and find it again: only one of each kind in this many.
        const int Settling = 5;
        // The speed of somebody held up by a head (StaticVoidBodies.Among), who
        // would fall on without it.
        const double Held = -1.0 / 4096;
        // The most that dropping off that head to its floor comes down with.
        static readonly double OffHead = Math.Sqrt(2 * StaticVoidWalk.Gravity * StaticVoidWalk.Body);

        enum Gait { None, Ground, Wall, Climb }

        sealed class Track
        {
            public string who;
            public StaticVoidMovementState at;
            public uint jump, seq;
            public int stamp;
            // The stride so far: from where and when, how far, and whether it is
            // the first one, which the foot is already halfway through.
            public Gait gait;
            public double footX, footZ, footY, since, gone, moved;
            public bool first;
            public bool own;
            // Came down on somebody, and hasn't stood on its own feet since.
            public bool perched;
            // When it last got anywhere, and how many moments running it has
            // used no more feathering.
            public double stirred;
            public int spared;
            public int ticks, jumped = -Settling, landed = -Settling, caught = -Settling, mantled = -Settling;
        }

        string room;
        int stamp;
        Track me;
        Track creature;
        readonly Dictionary<string, Track> players = new Dictionary<string, Track>();
        readonly Dictionary<string, Track> npcs = new Dictionary<string, Track>();
        readonly Dictionary<string, Track> slides = new Dictionary<string, Track>();
        readonly Dictionary<string, Track> feathers = new Dictionary<string, Track>();
        readonly Dictionary<string, Track> falls = new Dictionary<string, Track>();
        readonly List<string> gone = new List<string>();

        internal int Remembered => players.Count + npcs.Count + slides.Count + feathers.Count + falls.Count;

        /// How fast a character was coming down as it landed between two
        /// moments, in cells per second, or 0 if it didn't: it was falling,
        /// holding on to nothing, and stands now, on the ground or on somebody's
        /// head. 5.5 for a jump on level ground, 20 at most. Catching a ledge,
        /// taking hold of a climb and finishing a mantle are no landings.
        public static double Landing(double vyBefore, int gripBefore, double vyAfter, int gripAfter) =>
            vyBefore < 0 && !StaticVoidWalk.Clinging(gripBefore) && !StaticVoidWalk.Clinging(gripAfter) &&
                (vyAfter == 0 || vyAfter == Held && vyBefore < Held) ? -vyBefore : 0;

        /// Whether that character ("player:IDENTITY", "npc:KEY") is sliding now,
        /// down a wall or along the ground (at.ride), and where.
        public bool Sliding(string who, out StaticVoidMovementState at)
        {
            Track t;
            bool sliding = slides.TryGetValue(who, out t);
            at = sliding ? t.at : default(StaticVoidMovementState);
            return sliding;
        }

        /// Whether that character is feathering now, and where.
        public bool Feathering(string who, double now, out StaticVoidMovementState at) => Rushing(feathers, who, now, out at);

        /// Whether that character is falling fast now, and where; -at.vy is how
        /// fast. Both may be so at once. Neither is once it stands, on the ground
        /// or a head, takes hold of anything, is put elsewhere or is gone.
        public bool Falling(string who, double now, out StaticVoidMovementState at) => Rushing(falls, who, now, out at);

        static bool Rushing(Dictionary<string, Track> air, string who, double now, out StaticVoidMovementState at)
        {
            Track t;
            bool rushing = air.TryGetValue(who, out t);
            if (rushing && now - t.stirred > Stalled) { air.Remove(who); rushing = false; }
            at = rushing ? t.at : default(StaticVoidMovementState);
            return rushing;
        }

        /// The other players, from the server's rows. self: this player's
        /// identity, whose own row is no news (Own).
        public void Players(StaticVoidMotionFrame frame, string self, double now)
        {
            if (frame == null) return;
            Enter(frame.roomId);
            foreach (var row in frame.rows ?? Array.Empty<StaticVoidMotionState>())
            {
                if (string.IsNullOrEmpty(row.identity) || row.identity == self) continue;
                Track t;
                bool known = players.TryGetValue(row.identity, out t);
                if (!known) players.Add(row.identity, t = new Track { who = CombatEvents.Player(row.identity) });
                t.stamp = stamp;
                var at = new StaticVoidMovementState { x = row.x, z = row.z, y = row.y, vy = row.vy, crouch = row.crouch, grip = row.grip, ride = row.ride, leaps = row.leaps, feathered = row.feathered };
                Follow(t, at, known && t.jump == row.jump, MostMoved, now);
                t.jump = row.jump;
            }
            Forget(players);
        }

        /// The NPCs that walk, from the server's rows.
        public void Npcs(StaticVoidNpcFrame frame, double now)
        {
            if (frame == null) return;
            Enter(frame.roomId);
            foreach (var row in frame.rows ?? Array.Empty<StaticVoidNpcState>())
            {
                if (!row.walks || row.health == 0 || string.IsNullOrEmpty(row.key)) continue;
                Track t;
                bool known = npcs.TryGetValue(row.key, out t);
                if (!known) npcs.Add(row.key, t = new Track { who = "npc:" + row.key });
                t.stamp = stamp;
                Follow(t, new StaticVoidMovementState { x = row.px, z = row.pz, y = row.y, vy = row.vy, crouch = row.crouch, grip = row.grip, ride = row.ride, leaps = row.leaps, feathered = row.feathered }, known, MostNpcMoved, now);
            }
            Forget(npcs);
        }

        /// The room's creature from a server that only says which cell it is on.
        /// alive: whether there is one.
        public void Creature(string roomId, bool alive, int x, int z, double now)
        {
            Creature(roomId, alive, new StaticVoidMovementState { x = x, z = z }, now);
        }

        /// The room's creature, where it stands.
        public void Creature(string roomId, bool alive, StaticVoidMovementState at, double now)
        {
            Enter(roomId);
            if (!alive) { if (creature != null) Hush(creature); creature = null; return; }
            bool known = creature != null;
            if (!known) creature = new Track { who = "creature" };
            Follow(creature, at, known, MostMoved, now);
        }

        /// This player, as predicted. moved: how far this tick went, 0 where the
        /// server corrected it. fresh: put here, rather than having moved here.
        public void Own(string self, StaticVoidMovementState at, double moved, bool fresh, double now)
        {
            if (string.IsNullOrEmpty(self)) return;
            var who = CombatEvents.Player(self);
            if (me == null || me.who != who)
            {
                if (me != null) Hush(me);
                me = new Track { who = who, own = true };
                fresh = true;
            }
            if (fresh) { Start(me, at, now); return; }
            if (moved > 0 || at.vy != 0) me.ticks++;
            Tell(me, at, moved, now);
        }

        /// Forget everybody, as on leaving or losing the room.
        public void Clear()
        {
            room = null;
            me = creature = null;
            players.Clear();
            npcs.Clear();
            slides.Clear();
            feathers.Clear();
            falls.Clear();
            Cleared?.Invoke();
        }

        void Enter(string roomId)
        {
            stamp++;
            if (room == roomId) return;
            if (room != null) Clear();
            room = roomId;
        }

        void Forget(Dictionary<string, Track> of)
        {
            gone.Clear();
            foreach (var pair in of) if (pair.Value.stamp != stamp) gone.Add(pair.Key);
            foreach (var key in gone) { Hush(of[key]); of.Remove(key); }
        }

        // Nothing goes on sounding of somebody who is gone.
        void Hush(Track t)
        {
            slides.Remove(t.who);
            feathers.Remove(t.who);
            falls.Remove(t.who);
        }

        void Follow(Track t, StaticVoidMovementState at, bool known, double most, double now)
        {
            if (!known) { Start(t, at, now); return; }
            double dx = at.x - t.at.x, dz = at.z - t.at.z, moved = Math.Sqrt(dx * dx + dz * dz);
            if (moved > most) Start(t, at, now); else Tell(t, at, moved, now);
        }

        void Start(Track t, StaticVoidMovementState at, double now)
        {
            t.at = at;
            t.gait = Gait.None;
            t.perched = false;
            t.stirred = now;
            Scrape(t);
            feathers.Remove(t.who);
            Fall(t, now);
        }

        void Tell(Track t, StaticVoidMovementState at, double moved, double now)
        {
            var was = t.at;
            t.at = at;
            bool held = StaticVoidWalk.Clinging(was.grip), holds = StaticVoidWalk.Clinging(at.grip);
            bool stood = was.vy == 0 && !held, stands = at.vy == 0 && !holds;
            var fell = Landing(was.vy, was.grip, at.vy, at.grip);
            // Slipping off somebody's head is the end of the landing on it.
            if (t.perched && fell > 0 && fell <= OffHead) fell = 0;
            t.perched = !stands && !holds && (t.perched || fell > 0);
            if (held && at.grip == 0 && at.vy == 0)
            {
                // Climbing down to the floor is no mantle.
                if (Mantling(was.grip) || at.y > was.y) Once(t, MovementEvent.Mantle, ref t.mantled);
            }
            else if (!held && StaticVoidWalk.Hanging(at.grip)) Once(t, MovementEvent.Catch, ref t.caught);
            // Off the ground, also straight into a mantle. In the air, only a
            // leap makes anybody rise faster; a correction may too, and isn't one.
            // Off a slide it may go outward only, which its own count tells.
            else if (at.leaps > was.leaps || at.vy > 0 && (holds ? stood && Mantling(at.grip) : held || was.vy == 0 || at.vy > was.vy && !(t.own && moved == 0)))
                Once(t, MovementEvent.Jump, ref t.jumped);
            else if (fell > 0 && (fell < SoftLanding || was.grip == StaticVoidWalk.Stepped)) Say(t, MovementEvent.Step, fell);
            else if (fell > 0) Once(t, MovementEvent.Land, ref t.landed, fell);
            Scrape(t);
            Air(t, was, now);
            var run = StaticVoidMovementState.WallRun;
            // Whoever slides along the ground takes no steps.
            var gait = at.ride == StaticVoidMovementState.GroundSlide ? Gait.None : stood && stands ? Gait.Ground : was.ride == run && at.ride == run ? Gait.Wall
                // Hand over hand: up a face, or along a ledge.
                : StaticVoidWalk.Climbing(was.grip) && StaticVoidWalk.Climbing(at.grip) || Hangs(was, at) ? Gait.Climb : Gait.None;
            if (gait == Gait.Climb && !StaticVoidWalk.Hanging(at.grip)) moved = Math.Abs(at.y - was.y);
            if (gait == Gait.None) t.gait = gait;
            else if (moved > 1e-6) Stride(t, was, gait, moved, now);
        }

        void Stride(Track t, StaticVoidMovementState was, Gait gait, double moved, double now)
        {
            // Setting off, as at walking speed.
            if (t.gait != gait || now - t.moved > Rest) Plant(t, was, gait, now - moved / StaticVoidWalk.Speed);
            t.moved = now;
            t.gone += moved;
            double speed = t.gone / Math.Max(now - t.since, StaticVoidWalk.TickSeconds);
            double next = gait == Gait.Climb ? rung : stride + lengthen * speed;
            if (t.first) next /= 2;
            if (t.gone < next) return;
            double dx = t.at.x - t.footX, dz = t.at.z - t.footZ, dy = gait == Gait.Climb ? t.at.y - t.footY : 0, over = t.gone - next;
            // Jostled on the spot: no way made, no step.
            bool still = dx * dx + dz * dz + dy * dy < next * next / 16;
            Plant(t, t.at, gait, now);
            t.first = still;
            if (still) return;
            t.gone = over;
            t.since = now - over / speed;
            Say(t, gait == Gait.Climb ? MovementEvent.Climb : gait == Gait.Wall ? MovementEvent.WallStep : MovementEvent.Step, speed);
        }

        static void Plant(Track t, StaticVoidMovementState at, Gait gait, double since)
        {
            t.gait = gait;
            t.footX = at.x; t.footZ = at.z; t.footY = at.y;
            t.since = since;
            t.gone = 0;
            t.first = true;
        }

        void Scrape(Track t)
        {
            var skids = t.at.ride == StaticVoidMovementState.GroundSlide;
            if (!skids && t.at.ride != StaticVoidMovementState.WallSlide) slides.Remove(t.who);
            else if (!slides.ContainsKey(t.who)) { slides.Add(t.who, t); Say(t, skids ? MovementEvent.Skid : MovementEvent.Slide, 0); }
        }

        // The air past somebody. The same row again, as other people's changes send
        // it, is no news.
        void Air(Track t, StaticVoidMovementState was, double now)
        {
            if (t.at.x != was.x || t.at.z != was.z || t.at.y != was.y || t.at.vy != was.vy || t.at.feathered != was.feathered)
            {
                t.stirred = now;
                // One moment without may be a correction; two are the key let go, or its time used up.
                t.spared = t.at.feathered > was.feathered ? 0 : t.spared + 1;
            }
            // On somebody's head it stands, though it isn't told so: at that speed
            // it may also be at the top of a jump.
            if (!Airborne(t.at) || t.perched && t.at.vy == Held || t.spared > 1) feathers.Remove(t.who);
            else if (t.at.feathered > was.feathered && !feathers.ContainsKey(t.who)) { feathers.Add(t.who, t); Say(t, MovementEvent.Feather, 0); }
            Fall(t, now);
        }

        void Fall(Track t, double now)
        {
            if (!Airborne(t.at) || !(-t.at.vy >= fast)) falls.Remove(t.who);
            else if (now - t.stirred <= Stalled && !falls.ContainsKey(t.who)) { falls.Add(t.who, t); Say(t, MovementEvent.Fall, -t.at.vy); }
        }

        static bool Airborne(StaticVoidMovementState at) => at.vy != 0 && !StaticVoidWalk.Clinging(at.grip);

        static bool Hangs(StaticVoidMovementState was, StaticVoidMovementState at) => StaticVoidWalk.Hanging(was.grip) && StaticVoidWalk.Hanging(at.grip);

        static bool Mantling(int grip) => grip >= 1 && grip <= 4;

        void Once(Track t, string kind, ref int last, double speed = 0)
        {
            if (t.own && t.ticks - last < Settling) return;
            last = t.ticks;
            Say(t, kind, speed);
        }

        void Say(Track t, string kind, double speed) => Happened?.Invoke(new MovementEvent {
            kind = kind, who = t.who, x = t.at.x, z = t.at.z, y = t.at.y, speed = speed, seq = t.seq++ });
    }

    /// Which clips a game plays for each MovementEvent, how loud and how far,
    /// read from its JSON:
    ///   {"format":1,"stride":0.8,"lengthen":0.25,"rung":0.6,"sounds":[
    ///     {"event":"land","from":0,"full":16,"soft":0.3,"clips":["MovementSounds/land"],"volume":0.8,"near":2,"far":24}]}
    /// event: a MovementEvent's kind; clips: Resources paths, taken in turn
    /// (slide, skid, feather and fall: the first, looped; without a skid, slide is heard for both); from: only at this speed or faster, the
    /// fastest that fits is taken; soft: the part of volume left at speed 0,
    /// rising to all of it at full. A fall is heard from its from on, at soft of
    /// its volume there, and rises with the speed to all of it at full: the
    /// game's speeds where falling starts to hurt and where it kills. stride, lengthen and rung are
    /// MovementEvents'. An event without a sound is silent.
    [Serializable]
    public sealed class MovementSoundTable
    {
        [Serializable]
        public sealed class Sound
        {
            public string @event = "";
            public string[] clips = Array.Empty<string>();
            public float from, full, soft = 1, volume = 1, near = 1, far = 20;

            public float Volume(double speed) => volume * (full > 0 && speed < full ? soft + (1 - soft) * (float)(speed / full) : 1);

            /// The same for what goes on for as long as it is that fast: soft at from, all of it at full.
            public float Swell(double speed) => volume * (full > from && speed < full ? soft + (1 - soft) * Math.Max(0, (float)((speed - from) / (full - from))) : 1);
        }

        public const int Format = 1;
        public int format;
        public float stride = .8f, lengthen = .25f, rung = .6f;
        public Sound[] sounds = Array.Empty<Sound>();

        /// The slowest fall that has a sound (MovementEvents.fast).
        public double Fast()
        {
            var fast = double.PositiveInfinity;
            foreach (var s in sounds ?? Array.Empty<Sound>())
                if (s != null && s.@event == MovementEvent.Fall && s.clips != null && s.clips.Length > 0 && s.from < fast) fast = s.from;
            return fast;
        }

        public Sound For(string kind, double speed)
        {
            Sound best = null;
            foreach (var s in sounds ?? Array.Empty<Sound>())
                if (s != null && s.@event == kind && s.clips != null && s.clips.Length > 0 && s.from <= speed && (best == null || s.from > best.from)) best = s;
            return best;
        }
    }
}
