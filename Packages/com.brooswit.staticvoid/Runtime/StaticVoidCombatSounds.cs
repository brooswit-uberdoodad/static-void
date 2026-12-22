using System.Collections.Generic;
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
    /// needs no model: its row says where.
    public sealed class StaticVoidCombatSounds : MonoBehaviour
    {
        // How many sounds at once, before the quietest gives way.
        const int Voices = 16;
        // Where a crescent flies over the feet, and how far a target's body
        // reaches from its centre (the server's BODY * CHEST, and radius).
        const float Chest = 1.8f * .55f, Radius = .4f;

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
        struct Swing { public Vector3 from; public float at; }
        readonly Dictionary<string, Swing> swings = new Dictionary<string, Swing>();
        struct Due { public CombatEvent what; public Vector3 at; public float when; }
        readonly List<Due> due = new List<Due>();
        readonly Dictionary<string, AudioClip> clips = new Dictionary<string, AudioClip>();
        readonly List<AudioSource> voices = new List<AudioSource>();
        AudioListener ears;

        void OnEnable()
        {
            if (session == null) return;
            // Loaded now: a browser decodes a clip only once it is asked for,
            // too late for the first swing.
            foreach (var sound in table.sounds ?? System.Array.Empty<CombatSoundTable.Sound>())
                foreach (var path in sound?.clips ?? System.Array.Empty<string>()) Clip(path);
            events = new CombatEvents();
            events.Happened += Happened;
            // What already stands in the room is over.
            events.Swings(new StaticVoidSwingFrame { roomId = session.RoomId, rows = session.Swings, initial = true });
            events.Attacks(new StaticVoidAttackFrame { roomId = session.RoomId, rows = session.Attacks, initial = true });
            events.Strikes(new StaticVoidStrikeFrame { roomId = session.RoomId, rows = session.Strikes, initial = true });
            session.SwingsChanged += events.Swings;
            session.AttacksChanged += events.Attacks;
            session.StrikesChanged += events.Strikes;
        }

        void OnDisable()
        {
            if (session != null && events != null)
            {
                session.SwingsChanged -= events.Swings;
                session.AttacksChanged -= events.Attacks;
                session.StrikesChanged -= events.Strikes;
            }
            events = null;
            due.Clear();
            swings.Clear();
            foreach (var voice in voices) if (voice != null) Destroy(voice.gameObject);
            voices.Clear();
        }

        void Happened(CombatEvent e)
        {
            if (e.kind == CombatEvent.Swing)
            {
                Vector3 chest;
                if (!ChestOf(e.by, out chest)) { swings.Remove(e.by); return; }
                swings[e.by] = new Swing { from = chest, at = Time.time };
                Play(e, chest);
                return;
            }
            var at = new Vector3((float)e.x, (float)e.y + Chest, (float)e.z);
            if (world != null) at = world.transform.TransformPoint(at);
            // The creature's counter lands with its swing; anyone else's blow
            // is heard as the crescent they let go is seen to get there.
            Swing swing;
            float when = Time.time;
            if (e.by != "creature" && swings.TryGetValue(e.by, out swing))
            {
                var back = swing.from - at;
                back.y = 0;
                float distance = back.magnitude;
                if (e.kind != CombatEvent.Wall)
                {
                    // On the near side of the body it met.
                    var skin = Mathf.Min(Radius, distance);
                    at += back.normalized * skin;
                    distance -= skin;
                }
                when = swing.at + (float)CombatSoundTable.ContactSeconds(distance, StaticVoidShots.MinimumLaunchSeconds);
            }
            if (when <= Time.time) Play(e, at);
            else due.Add(new Due { what = e, at = at, when = when });
        }

        void Update()
        {
            for (int i = 0; i < due.Count; i++)
            {
                if (due[i].when > Time.time) continue;
                Play(due[i].what, due[i].at);
                due.RemoveAt(i--);
            }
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
            var c = who == "creature" ? StaticVoidCharacters.Find(StaticVoidCharacters.Creature, session.RoomId)
                : who.StartsWith("npc:") ? StaticVoidCharacters.Find(StaticVoidCharacters.Npc, who.Substring(4))
                : PlayerNamed(who);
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

        void Play(CombatEvent e, Vector3 at)
        {
            var sound = table.For(e.kind, e.weapon);
            if (sound == null || !Listening()) return;
            float volume = sound.volume * CombatSoundTable.Falloff(Vector3.Distance(ears.transform.position, at), sound.near, sound.far);
            if (volume <= .001f) return;
            var clip = Clip(CombatSoundTable.Clip(sound, e));
            var voice = clip != null ? Voice(volume) : null;
            if (voice == null) return;
            voice.transform.position = at;
            voice.volume = volume;
            // The volume above is the falloff: Unity only places it left and right.
            voice.minDistance = Mathf.Max(1, sound.far);
            voice.maxDistance = voice.minDistance + 1;
            voice.clip = clip;
            voice.Play();
        }

        // Something to hear with: the scene's own, else the camera.
        bool Listening()
        {
            if (ears != null && ears.isActiveAndEnabled) return true;
            ears = FindAnyObjectByType<AudioListener>();
            if (ears == null && Camera.main != null) ears = Camera.main.gameObject.AddComponent<AudioListener>();
            return ears != null;
        }

        AudioClip Clip(string path)
        {
            AudioClip clip;
            if (clips.TryGetValue(path, out clip)) return clip;
            clip = Resources.Load<AudioClip>(path);
            if (clip == null) Debug.LogWarning("Static Void combat sounds: no clip at Resources/" + path);
            clips[path] = clip;
            return clip;
        }

        // A free voice, else the quietest one that this is louder than.
        AudioSource Voice(float volume)
        {
            AudioSource quietest = null;
            foreach (var voice in voices)
            {
                if (!voice.isPlaying) return voice;
                if (quietest == null || voice.volume < quietest.volume) quietest = voice;
            }
            if (voices.Count >= Voices) return quietest.volume < volume ? quietest : null;
            var made = new GameObject("Static Void Combat Voice").AddComponent<AudioSource>();
            made.transform.SetParent(transform, false);
            made.playOnAwake = false;
            made.spatialBlend = 1;
            made.dopplerLevel = 0;
            made.rolloffMode = AudioRolloffMode.Linear;
            voices.Add(made);
            return made;
        }
    }
}
