using System;
using System.Collections.Generic;
using UnityEngine;

namespace StaticVoid
{
    /// Plays how everybody in the room moves: feet by the distance they cover,
    /// takeoffs, landings by how hard, hands on a ledge, a mantle done, and the
    /// scrape of sliding down a wall or along the ground, and the air rushing past
    /// whoever feathers or falls fast. Players, NPCs, the room's creature and this
    /// player all come through MovementEvents, so nobody has a sound path of
    /// their own and nothing plays twice. What to play is the game's
    /// MovementSoundTable; this only decides when, where and how loud.
    public sealed class StaticVoidMovementSounds : MonoBehaviour
    {
        // How many sounds at once, before the quietest gives way, and how many
        // characters are heard sliding, and how many with the air rushing past,
        // besides this player.
        const int Voices = 24, Slides = 8, Winds = 8;
        // More than this waiting means nobody is taking them (a hidden page).
        const int MostDue = 256;

        static MovementSoundTable installed;

        public StaticVoidRoomSession session;
        public StreamedWorld world;
        public MovementSoundTable table = new MovementSoundTable();
        /// How far behind their rows other characters are drawn
        /// (StaticVoidReplicatedMovement), so they are heard as they are seen.
        public float delay = .1f;

        /// Call once at startup with the game's sound table. Each session then
        /// plays it.
        public static void Install(TextAsset sounds)
        {
            installed = sounds != null ? JsonUtility.FromJson<MovementSoundTable>(sounds.text) : null;
            if (installed != null && installed.format != MovementSoundTable.Format)
            {
                Debug.LogError("Static Void movement sounds: format " + installed.format + " is not " + MovementSoundTable.Format);
                installed = null;
            }
            StaticVoidSessionMenu.SessionStarted -= Attach;
            StaticVoidSessionMenu.SessionStarted += Attach;
        }

        static void Attach(StaticVoidRoomSession session, StreamedWorld world)
        {
            if (session == null || installed == null || session.GetComponent<StaticVoidMovementSounds>() != null) return;
            var sounds = session.gameObject.AddComponent<StaticVoidMovementSounds>();
            // AddComponent enables it at once; enable it again once wired.
            sounds.enabled = false;
            sounds.table = installed;
            sounds.session = session;
            sounds.world = world;
            sounds.enabled = true;
        }

        struct Due { public MovementEvent what; public float when; }
        MovementEvents events;
        SoundVoices voices;
        readonly Queue<Due> due = new Queue<Due>();
        readonly List<string> slides = new List<string>(), feathers = new List<string>(), falls = new List<string>();
        // The voices that go on, by key: a character's slide, feathering and fall are three.
        readonly HashSet<string> loops = new HashSet<string>();
        // Whether the event being told is this player's own, heard at once.
        bool own;

        void OnEnable()
        {
            if (session == null) return;
            if (voices == null) voices = new SoundVoices(transform, "movement", Voices);
            foreach (var sound in table.sounds ?? Array.Empty<MovementSoundTable.Sound>()) voices.Load(sound?.clips);
            events = new MovementEvents();
            if (table.stride > 0) events.stride = table.stride;
            if (table.lengthen >= 0) events.lengthen = table.lengthen;
            if (table.rung > 0) events.rung = table.rung;
            events.Happened += Happened;
            events.Cleared += Quiet;
            session.MotionChanged += Motion;
            session.NpcsChanged += Npcs;
            session.StateChanged += State;
            session.OwnMoved += OwnMoved;
        }

        void OnDisable()
        {
            if (session != null && events != null)
            {
                session.MotionChanged -= Motion;
                session.NpcsChanged -= Npcs;
                session.StateChanged -= State;
                session.OwnMoved -= OwnMoved;
            }
            events = null;
            due.Clear();
            Still();
            voices?.Close();
        }

        void Motion(StaticVoidMotionFrame frame) { events.Players(frame, session.Identity, Time.time); }
        void Npcs(StaticVoidNpcFrame frame)
        {
            if (!session.IsConnected) return;
            events.Npcs(frame, Time.time);
            var c = frame.creature;
            if (c.walks && session.CreatureLives) events.Creature(frame.roomId, true, new StaticVoidMovementState { x = c.px, z = c.pz, y = c.y, vy = c.vy, crouch = c.crouch, grip = c.grip }, Time.time);
        }
        void OwnMoved(StaticVoidMovementState at, double distance, bool fresh)
        {
            own = true;
            try { events.Own(session.Identity, at, distance, fresh, Time.time); }
            finally { own = false; }
        }

        void State(StaticVoidRoomSnapshot snapshot)
        {
            // The connection is gone: whoever is there after it is new.
            if (!session.IsConnected) { events.Clear(); return; }
            foreach (var entity in snapshot.entities ?? Array.Empty<StaticVoidEntityState>())
                // Where it stands between cells is Npcs' to tell.
                if (entity != null && entity.roomId == session.RoomId && (entity.health == 0 || !session.TryCreature(out _)))
                    events.Creature(entity.roomId, entity.health > 0, entity.x, entity.z, Time.time);
        }

        void Quiet()
        {
            due.Clear();
            Still();
            voices.Quiet();
        }

        void Still()
        {
            slides.Clear();
            feathers.Clear();
            falls.Clear();
        }

        // Somebody more to hear for as long as it lasts; this player always.
        void Keep(List<string> of, string who, int most)
        {
            if (of.Contains(who)) return;
            if (own) of.Insert(0, who); else if (of.Count < most) of.Add(who);
        }

        void Happened(MovementEvent e)
        {
            if (e.kind == MovementEvent.Slide || e.kind == MovementEvent.Skid) { Keep(slides, e.who, Slides); return; }
            if (e.kind == MovementEvent.Feather) { Keep(feathers, e.who, Winds); return; }
            if (e.kind == MovementEvent.Fall) { Keep(falls, e.who, Winds); return; }
            if (own) { Play(e); return; }
            if (due.Count == MostDue) due.Dequeue();
            due.Enqueue(new Due { what = e, when = Time.time + delay });
        }

        void Update()
        {
            while (due.Count > 0 && due.Peek().when <= Time.time) Play(due.Dequeue().what);
            if (events == null) return;
            events.fall = session.FallRule;
            loops.Clear();
            var wall = slides.Count > 0 ? table.For(MovementEvent.Slide, 0) : null;
            var floor = slides.Count > 0 ? table.For(MovementEvent.Skid, 0) ?? wall : null;
            for (int i = slides.Count - 1; i >= 0; i--)
            {
                StaticVoidMovementState at;
                Vector3 feet;
                if (!events.Sliding(slides[i], out at)) slides.RemoveAt(i);
                else if (!Conditions.Hushed(session.Conditions, slides[i]) && (at.ride == StaticVoidMovementState.GroundSlide ? floor : wall) is MovementSoundTable.Sound sound && Feet(slides[i], at.x, at.z, at.y, out feet))
                    Loop(slides[i], sound, feet, sound.volume);
            }
            Air(feathers, false);
            Air(falls, true);
            voices.Loops(loops);
        }

        // The air past everybody in the list: a fall's as loud as landing now would be deadly to them.
        void Air(List<string> of, bool fall)
        {
            for (int i = of.Count - 1; i >= 0; i--)
            {
                StaticVoidMovementState at;
                Vector3 feet;
                if (!(fall ? events.Falling(of[i], Time.time, out at) : events.Feathering(of[i], Time.time, out at))) { of.RemoveAt(i); continue; }
                if (Conditions.Hushed(session.Conditions, of[i])) continue;
                var sound = fall ? table.For(MovementEvent.Fall, -at.vy) : table.For(MovementEvent.Feather, 0);
                if (sound != null && Feet(of[i], at.x, at.z, at.y, out feet))
                    Loop(of[i] + (fall ? " fall" : " feather"), sound, feet, fall ? sound.Swell(session.FallRule.Deadly(-at.vy, Health(of[i]))) : sound.volume);
            }
        }

        // The health somebody has left. Whoever isn't told of yet: the most a
        // fall takes here.
        uint Health(string who)
        {
            uint health = 0;
            if (who == "creature")
            {
                foreach (var e in session.Entities) if (e != null && e.roomId == session.RoomId) health = Math.Max(health, e.health);
            }
            else if (who.StartsWith("npc:", StringComparison.Ordinal))
            {
                foreach (var n in session.Npcs) if (n.key != null && n.key.Length == who.Length - 4 && who.EndsWith(n.key, StringComparison.Ordinal)) { health = n.health; break; }
            }
            else foreach (var p in session.Players) if (CombatEvents.Player(p.identity) == who) { health = p.health; break; }
            return health > 0 ? health : (uint)session.FallRule.damage;
        }

        void Loop(string key, MovementSoundTable.Sound sound, Vector3 feet, float volume)
        {
            loops.Add(key);
            voices.Loop(key, sound.clips[0], feet, volume, sound.near, sound.far);
        }

        void Play(MovementEvent e)
        {
            if (Conditions.Hushed(session.Conditions, e.who)) return;
            var sound = table.For(e.kind, e.speed);
            Vector3 feet;
            if (sound != null && Feet(e.who, e.x, e.z, e.y, out feet))
                voices.Play(sound.clips[(int)(e.seq % (uint)sound.clips.Length)], feet, sound.Volume(e.speed), sound.near, sound.far);
        }

        // Where feet at that row stand in the scene, as they are drawn; false
        // where the land isn't loaded.
        bool Feet(string who, double x, double z, double y, out Vector3 at)
        {
            float ground = 0;
            bool there = world == null || (who == "creature" && !session.TryCreature(out _) ? world.TryHeight((int)x, (int)z, out ground) : world.TryFeet(x, z, y, out ground));
            at = new Vector3((float)x, ground, (float)z);
            if (world != null) at = world.transform.TransformPoint(at);
            return there;
        }
    }
}
