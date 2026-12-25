using UnityEngine;

namespace StaticVoid
{
    /// Plays what characters do with their gear for whoever is in the room: one
    /// sound for each change the server confirms, at that character. Players,
    /// NPCs and this player all come through GearEvents, so this player's own
    /// is heard once too, never as it asks and again as it is told. What to
    /// play is the game's GearSoundTable. It has voices of its own, so a crowd
    /// drawing swords never costs a blow or a footstep its sound.
    ///
    /// Heard at the character's drawn chest (this player, who has none, at the
    /// camera); one with nothing drawn is silent.
    public sealed class StaticVoidGearSounds : MonoBehaviour
    {
        // How many sounds at once, before the quietest gives way.
        const int Voices = 8;
        const float Chest = 1.8f * .55f;

        static GearSoundTable installed;

        public StaticVoidRoomSession session;
        public GearSoundTable table = new GearSoundTable();

        /// Call once at startup with the game's sound table. Each session then
        /// plays it.
        public static void Install(TextAsset sounds)
        {
            installed = sounds != null ? JsonUtility.FromJson<GearSoundTable>(sounds.text) : null;
            if (installed != null && installed.format != GearSoundTable.Format)
            {
                Debug.LogError("Static Void gear sounds: format " + installed.format + " is not " + GearSoundTable.Format);
                installed = null;
            }
#if UNITY_EDITOR || DEVELOPMENT_BUILD
            var missing = installed?.Missing();
            if (missing != null && missing.Count > 0)
                Debug.Log("Static Void gear sounds: no clip yet for " + string.Join(", ", missing.ToArray()));
#endif
            StaticVoidSessionMenu.SessionStarted -= Attach;
            StaticVoidSessionMenu.SessionStarted += Attach;
        }

        static void Attach(StaticVoidRoomSession session, StreamedWorld world)
        {
            if (session == null || installed == null || session.GetComponent<StaticVoidGearSounds>() != null) return;
            var sounds = session.gameObject.AddComponent<StaticVoidGearSounds>();
            // AddComponent enables it at once; enable it again once wired.
            sounds.enabled = false;
            sounds.table = installed;
            sounds.session = session;
            sounds.enabled = true;
        }

        GearEvents events;
        SoundVoices voices;

        void OnEnable()
        {
            if (session == null) return;
            if (voices == null) voices = new SoundVoices(transform, "gear", Voices);
            foreach (var sound in table.sounds ?? System.Array.Empty<GearSoundTable.Sound>()) voices.Load(sound?.clips);
            events = new GearEvents();
            events.Happened += Happened;
            events.Cleared += voices.Quiet;
            // What already stands in the room is over.
            events.Frame(new StaticVoidGearFrame { roomId = session.RoomId, rows = session.Gear, initial = true });
            session.GearChanged += events.Frame;
        }

        void OnDisable()
        {
            if (session != null && events != null) session.GearChanged -= events.Frame;
            events = null;
            voices?.Close();
        }

        void Happened(GearEvent e)
        {
            var sound = table.For(e.kind, e.item);
            Vector3 at;
            if (sound == null || Conditions.Hushed(session.Conditions, e.by) || !ChestOf(e.by, out at)) return;
            voices.Play(GearSoundTable.Clip(sound, e), at, sound.volume, sound.near, sound.far);
        }

        // Where a character's chest is drawn.
        bool ChestOf(string who, out Vector3 at)
        {
            at = Vector3.zero;
            if (who == CombatEvents.Player(session.Identity))
            {
                var eye = Camera.main;
                if (eye == null) return false;
                at = eye.transform.position;
                return true;
            }
            var c = who.StartsWith("npc:", System.StringComparison.Ordinal)
                ? StaticVoidCharacters.Find(StaticVoidCharacters.Npc, who.Substring(4)) : PlayerNamed(who);
            if (c == null) return false;
            at = c.transform.position + Vector3.up * Chest;
            return true;
        }

        VoxelCharacter PlayerNamed(string who)
        {
            foreach (var p in session.Players ?? System.Array.Empty<StaticVoidPlayerState>())
                if (CombatEvents.Player(p.identity) == who) return StaticVoidCharacters.Find(StaticVoidCharacters.Player, p.identity);
            return null;
        }
    }
}
