using UnityEngine;

namespace StaticVoid
{
    /// Plays the use of items for whoever is in the room, at the character using
    /// one: as it begins, as it takes effect, as it is broken off, and as
    /// something worn goes off. Players, NPCs and this player all come through
    /// UseEvents. What to play is the game's UseSoundTable. What an effect then
    /// meets (a blow landing, a wall) is a fight's sound, not this one's.
    public sealed class StaticVoidUseSounds : MonoBehaviour
    {
        // How many sounds at once, before the quietest gives way.
        const int Voices = 12;

        static UseSoundTable installed;

        public StaticVoidRoomSession session;
        public UseSoundTable table = new UseSoundTable();

        /// Call once at startup with the game's sound table. Each session then
        /// plays it.
        public static void Install(TextAsset sounds)
        {
            installed = sounds != null ? JsonUtility.FromJson<UseSoundTable>(sounds.text) : null;
            if (installed != null && installed.format != UseSoundTable.Format)
            {
                Debug.LogError("Static Void use sounds: format " + installed.format + " is not " + UseSoundTable.Format);
                installed = null;
            }
            StaticVoidSessionMenu.SessionStarted -= Attach;
            StaticVoidSessionMenu.SessionStarted += Attach;
        }

        static void Attach(StaticVoidRoomSession session, StreamedWorld world)
        {
            if (session == null || installed == null || session.GetComponent<StaticVoidUseSounds>() != null) return;
            var sounds = session.gameObject.AddComponent<StaticVoidUseSounds>();
            // AddComponent enables it at once; enable it again once wired.
            sounds.enabled = false;
            sounds.table = installed;
            sounds.session = session;
            sounds.enabled = true;
        }

        UseEvents events;
        SoundVoices voices;
        StaticVoidInventory inventory;

        void OnEnable()
        {
            if (session == null) return;
            if (voices == null) voices = new SoundVoices(transform, "use", Voices);
            foreach (var sound in table.sounds ?? System.Array.Empty<UseSoundTable.Sound>()) voices.Load(sound?.clips);
            events = new UseEvents();
            events.Happened += Happened;
            events.Cleared += voices.Quiet;
            session.ItemsChanged += ItemsChanged;
            // What already happened by now stays unheard.
            Apply(new StaticVoidUseFrame { roomId = session.RoomId, rows = session.Uses, initial = true });
            session.UsesChanged += Apply;
            StaticVoidQuickBar.Refused += Refused;
        }

        void OnDisable()
        {
            StaticVoidQuickBar.Refused -= Refused;
            if (session != null) { session.ItemsChanged -= ItemsChanged; session.UsesChanged -= Apply; }
            events = null;
            voices?.Close();
        }

        /// Where every character's latest use stands.
        public void Apply(StaticVoidUseFrame frame)
        {
            events?.Uses(frame);
            ItemsChanged(session != null ? session.Items : null);
        }

        // A use of an item no longer in its slot has no sound to come.
        void ItemsChanged(StaticVoidItemsFrame frame)
        {
            if (session != null) events?.Carried(session.Identity, frame?.items);
        }

        // The server said no to this player: heard by nobody else.
        void Refused(string def, string why)
        {
            if (session != null) Happened(new UseEvent { kind = UseEvent.Refused, by = CombatEvents.Player(session.Identity), def = def });
        }

        void Happened(UseEvent e)
        {
            Vector3 at;
            // The server's no is this player's alone to hear, hushed or not.
            if (e.kind != UseEvent.Refused && Conditions.Hushed(session.Conditions, e.by)) return;
            if (!StaticVoidCombatSounds.ChestOf(session, e.by, out at)) return;
            if (inventory == null) inventory = FindAnyObjectByType<StaticVoidInventory>();
            var sound = table.For(e.kind, e.def, inventory != null ? inventory.catalog.Find(e.def) : null);
            if (sound != null) voices.Play(UseSoundTable.Clip(sound, e), at, sound.volume, sound.near, sound.far);
        }
    }
}
