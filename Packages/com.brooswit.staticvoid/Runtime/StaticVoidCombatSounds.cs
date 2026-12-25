using UnityEngine;

namespace StaticVoid
{
    /// Plays a melee fight for whoever is in the room: one sound as each
    /// character lets a swing go, at that character, and one for each thing it
    /// is confirmed to have met, where it met it. Players, NPCs, the room's
    /// creature and this player all come through CombatEvents, so nobody has a
    /// sound path of their own and nothing plays twice. What to play is the
    /// game's CombatSoundTable; this only decides when, where and how loud.
    ///
    /// A swing is heard at the swinger's drawn character (this player, who
    /// has none, at the camera); one with nothing drawn is silent. An impact
    /// needs no model: its row says where. A kick has no swing or strike row: it
    /// is heard from its blow (session.Blows), both as it is let go and as it
    /// lands, at whoever kicks.
    public sealed class StaticVoidCombatSounds : MonoBehaviour
    {
        // How many sounds at once, before the quietest gives way.
        const int Voices = 16;
        // Where a crescent flies over the feet (the server's BODY * CHEST).
        const float Chest = 1.8f * .55f;

        static CombatSoundTable installed;

        public StaticVoidRoomSession session;
        public StreamedWorld world;
        public CombatSoundTable table = new CombatSoundTable();

        /// Call once at startup with the game's sound table. Each session then
        /// plays it.
        public static void Install(TextAsset sounds)
        {
            installed = sounds != null ? JsonUtility.FromJson<CombatSoundTable>(sounds.text) : null;
            if (installed != null && installed.format != CombatSoundTable.Format)
            {
                Debug.LogError("Static Void combat sounds: format " + installed.format + " is not " + CombatSoundTable.Format);
                installed = null;
            }
            StaticVoidSessionMenu.SessionStarted -= Attach;
            StaticVoidSessionMenu.SessionStarted += Attach;
        }

        static void Attach(StaticVoidRoomSession session, StreamedWorld world)
        {
            if (session == null || installed == null || session.GetComponent<StaticVoidCombatSounds>() != null) return;
            var sounds = session.gameObject.AddComponent<StaticVoidCombatSounds>();
            // AddComponent enables it at once; enable it again once wired.
            sounds.enabled = false;
            sounds.table = installed;
            sounds.session = session;
            sounds.world = world;
            sounds.enabled = true;
        }

        CombatEvents events;
        readonly CombatSoundQueue queue = new CombatSoundQueue();
        SoundVoices voices;

        void OnEnable()
        {
            if (session == null) return;
            if (voices == null) voices = new SoundVoices(transform, "combat", Voices);
            foreach (var sound in table.sounds ?? System.Array.Empty<CombatSoundTable.Sound>()) voices.Load(sound?.clips);
            events = new CombatEvents();
            events.Happened += Happened;
            events.Cleared += Quiet;
            // What already stands in the room is over.
            events.Swings(new StaticVoidSwingFrame { roomId = session.RoomId, rows = session.Swings, initial = true });
            events.Attacks(new StaticVoidAttackFrame { roomId = session.RoomId, rows = session.Attacks, initial = true });
            events.Strikes(new StaticVoidStrikeFrame { roomId = session.RoomId, rows = session.Strikes, initial = true });
            session.SwingsChanged += events.Swings;
            session.AttacksChanged += events.Attacks;
            session.StrikesChanged += events.Strikes;
            session.Blows.Happened += Kicked;
        }

        void OnDisable()
        {
            if (session != null) session.Blows.Happened -= Kicked;
            if (session != null && events != null)
            {
                session.SwingsChanged -= events.Swings;
                session.AttacksChanged -= events.Attacks;
                session.StrikesChanged -= events.Strikes;
            }
            events = null;
            queue.Clear();
            voices?.Close();
        }

        // Another room, or this one again after a gap: nothing of the fight
        // before is heard any more, nor what was still to land.
        void Quiet()
        {
            queue.Clear();
            voices.Quiet();
        }

        void Happened(CombatEvent e)
        {
            if (e.kind == CombatEvent.Swing)
            {
                Vector3 chest;
                bool seen = ChestOf(session, e.by, out chest);
                queue.Released(e, seen, chest.x, chest.z, Time.time);
                if (seen && !Conditions.Hushed(session.Conditions, e.by)) Play(e, chest);
                return;
            }
            var at = new Vector3((float)e.x, (float)e.y + Chest, (float)e.z);
            if (world != null) at = world.transform.TransformPoint(at);
            e.x = at.x; e.y = at.y; e.z = at.z;
            queue.Landed(e, Time.time, StaticVoidShots.MinimumLaunchSeconds);
            Update();
        }

        // The foot is a step from whoever kicks, and the server settles a kick at
        // once, so what it met is heard there and then, not queued: its count is
        // the blows', not the swings' the queue matches impacts to.
        void Kicked(BlowEvent blow)
        {
            CombatEvent e;
            Vector3 chest;
            if (!CombatEvents.Kick(blow, out e) || !ChestOf(session, e.by, out chest)) return;
            if (e.kind != CombatEvent.Swing || !Conditions.Hushed(session.Conditions, e.by)) Play(e, chest);
        }

        void Update()
        {
            CombatEvent e;
            while (queue.Next(Time.time, out e)) Play(e, new Vector3((float)e.x, (float)e.y, (float)e.z));
        }

        // Where a character's chest is drawn (StaticVoidUseSounds too).
        internal static bool ChestOf(StaticVoidRoomSession session, string who, out Vector3 at)
        {
            at = Vector3.zero;
            if (who == CombatEvents.Player(session.Identity))
            {
                var eye = Camera.main;
                if (eye == null) return false;
                at = eye.transform.position;
                return true;
            }
            var c = who == "creature" ? StaticVoidCharacters.Find(StaticVoidCharacters.Creature, session.RoomId)
                : who.StartsWith("npc:") ? StaticVoidCharacters.Find(StaticVoidCharacters.Npc, who.Substring(4))
                : PlayerNamed(session, who);
            if (c == null) return false;
            at = c.transform.position + Vector3.up * Chest;
            return true;
        }

        internal static VoxelCharacter PlayerNamed(StaticVoidRoomSession session, string who)
        {
            foreach (var p in session.Players ?? System.Array.Empty<StaticVoidPlayerState>())
                if (CombatEvents.Player(p.identity) == who) return StaticVoidCharacters.Find(StaticVoidCharacters.Player, p.identity);
            return null;
        }

        void Play(CombatEvent e, Vector3 at)
        {
            var sound = table.For(e.kind, e.weapon);
            if (sound != null) voices.Play(CombatSoundTable.Clip(sound, e), at, sound.volume, sound.near, sound.far);
        }
    }
}
