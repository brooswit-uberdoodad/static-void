using System;
using System.Collections.Generic;
using UnityEngine;

namespace StaticVoid
{
    /// Rigged voxel characters for a session, from a game's character set.
    /// Call Install once, before a session starts, with the set (the JSON
    /// described in CharacterLook.cs) and a material whose shader draws vertex
    /// colours. Other players use kind "player", the room's creature kind
    /// "creature", the local player's first-person arms kind "viewmodel", and
    /// each NPC a spawn list placed its creature's kind "npc:NAME", else "npc"
    /// (NpcKinds.For; a person's likeness is drawn as a person); a kind the set lacks keeps the engine's capsule or
    /// block, or shows no arms. Without Install nothing changes.
    public static class StaticVoidCharacters
    {
        public const string Player = "player", Creature = "creature", ViewModel = "viewmodel";
        /// The kind Find takes for a spawned NPC, keyed by its spawn key,
        /// whichever set kind draws it.
        public const string Npc = NpcKinds.Default;
        /// The kind Find takes for a ridable, keyed by its row's key. The set
        /// draws it with kind "ridable:" and its kind's name.
        public const string Ridable = "ridable";
        /// The viewmodel draws on its own layer with its own camera so it never
        /// sinks into walls. The world camera stops drawing this layer.
        public const int ViewModelLayer = 31;

        public static CharacterLibrary Library { get; private set; }
        static readonly Dictionary<string, VoxelCharacter> shown = new Dictionary<string, VoxelCharacter>();
        static bool hooked;

        public static void Install(TextAsset set, Material material)
        {
            if (set == null) throw new ArgumentNullException(nameof(set));
            if (material == null) material = Resources.Load<Material>("StaticVoidVoxel");
            Library = CharacterLibrary.Load(set, material);
            StaticVoidReplicatedMovement.CreateAvatar = CreateAvatar;
            StaticVoidReplicatedMovement.DrawsTogether = DrawsTogether;
            if (hooked) return;
            hooked = true;
            StaticVoidSessionMenu.SessionStarted += (session, world) =>
            {
                if (Library == null) return;
                if (session.GetComponent<StaticVoidCharacterDriver>() == null)
                    session.gameObject.AddComponent<StaticVoidCharacterDriver>().session = session;
                var player = UnityEngine.Object.FindObjectOfType<StaticVoidFirstPerson>();
                if (player != null && Library.Kind(ViewModel) != null && player.GetComponent<StaticVoidViewModel>() == null)
                    player.gameObject.AddComponent<StaticVoidViewModel>().session = session;
            };
        }

        /// The character drawn for a player identity, creature room id or
        /// spawned NPC key (kind Npc, or "npc:" and its creature name), if any.
        public static VoxelCharacter Find(string kind, string key)
        {
            // "npc:NAME" (the kind the session asks for) finds the same NPC.
            if (NpcKinds.Creature(kind) != null) kind = Npc;
            if (!shown.TryGetValue(kind + "\n" + key, out var c)) return null;
            if (c == null) { shown.Remove(kind + "\n" + key); return null; }
            return c;
        }

        /// Whether the set draws this creature and the ridable under it as one
        /// rig (NpcKinds.Together); without it each keeps its own.
        internal static bool DrawsTogether(string creature, string ridable) =>
            Library != null && Library.Kind(NpcKinds.Prefix + NpcKinds.Together(creature, ridable)) != null;

        // StaticVoidReplicatedMovement places the returned object lift units
        // above the ground, so the character's feet go lift below it.
        static GameObject CreateAvatar(string kind, string key, float lift)
        {
            var library = Library;
            if (library == null) return null;
            // A spawned NPC: its creature's own kind, else the set's default
            // NPC kind, else null and the session keeps its plain block, tinted by stance.
            var creature = NpcKinds.Creature(kind);
            var shownAs = kind;
            if (creature != null)
            {
                kind = NpcKinds.For(creature, name => library.Kind(name) != null);
                shownAs = Npc;
            }
            else if (kind.StartsWith(NpcKinds.RidablePrefix, StringComparison.Ordinal)) shownAs = Ridable;
            var k = library.Kind(kind);
            if (k == null) return null;
            var root = new GameObject();
            var character = VoxelCharacter.Create(library, k.rig, root.transform, "Rig");
            if (character == null) { UnityEngine.Object.Destroy(root); return null; }
            character.transform.localPosition = new Vector3(0, -lift, 0);
            character.Apply(CharacterLook.FromKind(k));
            shown[shownAs + "\n" + key] = character;
            return root;
        }

        // The world as the hands of characters find it (StaticVoidHands).
        static StreamedWorld grounded;
        static StaticVoidHands.Ground ground;
        internal static StaticVoidHands.Ground GroundOf(StreamedWorld world)
        {
            if (ground == null || grounded != world)
            {
                grounded = world;
                ground = new StaticVoidHands.Ground { Columns = world.Column, Solid = world.IsSolid, Wall = world.WallHeight, Feet = world.TryFeet };
            }
            return ground;
        }

        internal static ICollection<KeyValuePair<string, VoxelCharacter>> Shown()
        {
            var gone = new List<string>();
            foreach (var pair in shown) if (pair.Value == null) gone.Add(pair.Key);
            foreach (var key in gone) shown.Remove(key);
            return shown;
        }

        /// What the server says a player wears and holds, from the equipment
        /// string alone (a server without items).
        public static CharacterLook LookFor(StaticVoidPlayerState player) =>
            CharacterLook.FromEquipment(player.equipment, Library?.items);

        /// What the server says a player wears and holds: their items' slots
        /// and weapon stance once the session has them, with the equipment
        /// string (CharacterLook.FromItems); the string alone before then.
        public static CharacterLook LookFor(StaticVoidPlayerState player, StaticVoidRoomSession session)
        {
            if (session == null || !session.TryStance(player.identity, out var stance)) return LookFor(player);
            var carried = new List<KeyValuePair<string, string>>();
            foreach (var item in session.Items?.items ?? Array.Empty<StaticVoidItemState>())
                if (item.owner == player.identity) carried.Add(new KeyValuePair<string, string>(item.slot, item.def));
            return CharacterLook.FromItems(carried, stance.activeKit, stance.drawn, stance.twoHanded, player.equipment, Library?.items);
        }
    }

    /// Animates the session's characters from what the server sends: walking
    /// speed and facing from how they move, attack on a swing the server
    /// confirmed (CharacterEvents.ConfirmedSwing), hurt when health drops,
    /// death at zero health. A telegraphed melee attack (a player's held
    /// wind-up, the creature's tell) draws back on the shared rig before it
    /// strikes, on the server's timing; on a server without attack rows a
    /// creature attacks when a player next to it is hurt.
    /// Hit reactions the server rolled play as flinch, stagger or knockdown
    /// (held for as long as it lasts), falling back to hurt on a rig without
    /// them; a landed bash or kick plays on the attacker, and a raised shield
    /// holds the block pose. A melee swing the server confirmed (the front-arc
    /// sweep) turns across its arc in its direction and stops where the blade
    /// stopped, with a recoil. A shot the server released plays the rig's
    /// shoot clip (else attack). A strike a raised shield took (a new block
    /// row) plays the rig's blockHit clip on top as a small recoil (Jolt).
    /// An NPC that carries items of its own shows those (FromCarried).
    /// A spawned NPC drawn with a rig plays hurt when its health drops and the
    /// reactions the server rolls for it, and turns to face the viewer while it
    /// stands still, like the creature; what it does is the server's alone.
    public sealed class StaticVoidCharacterDriver : MonoBehaviour
    {
        public StaticVoidRoomSession session;
        struct Seen { public uint actionSeq, health, loadout; public string equipment; public bool manual; public int x, z; }
        readonly Dictionary<string, Seen> players = new Dictionary<string, Seen>();
        readonly Dictionary<string, uint> creatures = new Dictionary<string, uint>();
        readonly Dictionary<string, uint> npcs = new Dictionary<string, uint>();
        readonly Dictionary<string, StaticVoidNpcState> walkers = new Dictionary<string, StaticVoidNpcState>();
        readonly Dictionary<VoxelCharacter, Vector3> last = new Dictionary<VoxelCharacter, Vector3>();
        readonly Dictionary<VoxelCharacter, float> speed = new Dictionary<VoxelCharacter, float>();

        // Install adds the driver and then sets its session, after OnEnable
        // has run, so Start binds it too.
        StaticVoidRoomSession bound;
        void OnEnable() { Bind(); StaticVoidShots.Released += Release; uses.Happened += UseHappened; }
        void Start() { Bind(); }
        void OnDisable()
        {
            if (bound != null) Unbind(bound);
            bound = null;
            StaticVoidShots.Released -= Release;
            uses.Happened -= UseHappened;
        }

        void Bind()
        {
            if (session == null || bound == session) return;
            if (bound != null) Unbind(bound);
            bound = session;
            bound.NpcsChanged += NpcsChanged;
            bound.StateChanged += Apply;
            bound.ItemsChanged += ItemsChanged;
            bound.LikenessesChanged += LikenessesChanged;
            bound.HitsChanged += HitsChanged;
            bound.SwingsChanged += SwingsChanged;
            bound.BlocksChanged += BlocksChanged;
            bound.AttacksChanged += AttacksChanged;
            bound.RidablesChanged += RidablesChanged;
            bound.UsesChanged += Apply;
            attackSeen.Clear();
            AttacksChanged(new StaticVoidAttackFrame { roomId = session.RoomId, rows = bound.Attacks, initial = true });
            blockSeq.Clear();
            foreach (var b in bound.Blocks ?? Array.Empty<StaticVoidBlock>()) if (!string.IsNullOrEmpty(b.identity)) blockSeq[b.identity] = b.seq;
            hitSeq.Clear();
            knockdowns.Read(new StaticVoidHitFrame { rows = bound.Hits, initial = true }, Time.time);
            foreach (var h in bound.Hits) if (!string.IsNullOrEmpty(h.key)) hitSeq[h.key] = h.seq;
            swingSeq.Clear();
            foreach (var w in bound.Swings) if (!string.IsNullOrEmpty(w.identity)) swingSeq[w.identity] = w.seq;
            npcs.Clear();
            carriers.Clear();
            Carried(bound.Items);
            NpcsChanged(new StaticVoidNpcFrame { roomId = session.RoomId, rows = session.Npcs });
            ridden.Clear();
            RidablesChanged(new StaticVoidRidableFrame { roomId = session.RoomId, rows = session.Ridables });
            Apply(new StaticVoidRoomSnapshot { roomId = session.RoomId, players = session.Players, entities = session.Entities });
            Apply(new StaticVoidUseFrame { roomId = session.RoomId, rows = session.Uses, initial = true });
        }

        void Unbind(StaticVoidRoomSession s)
        {
            s.StateChanged -= Apply; s.ItemsChanged -= ItemsChanged; s.HitsChanged -= HitsChanged;
            s.SwingsChanged -= SwingsChanged; s.BlocksChanged -= BlocksChanged; s.NpcsChanged -= NpcsChanged;
            s.AttacksChanged -= AttacksChanged; s.RidablesChanged -= RidablesChanged; s.UsesChanged -= Apply;
            s.LikenessesChanged -= LikenessesChanged;
        }

        // A ridable's own hurt, like an NPC's, and the way it faces standing.
        readonly Dictionary<string, (int health, Vector3 face)> ridden = new Dictionary<string, (int, Vector3)>();
        void RidablesChanged(StaticVoidRidableFrame frame)
        {
            var before = new Dictionary<string, (int health, Vector3 face)>(ridden);
            ridden.Clear();
            foreach (var row in frame?.rows ?? Array.Empty<StaticVoidRidable>())
            {
                if (string.IsNullOrEmpty(row.key)) continue;
                ridden[row.key] = (row.health, new Vector3((float)row.fx, 0, (float)row.fz));
                if (!before.TryGetValue(row.key, out var was) || row.health >= was.health || row.health <= 0) continue;
                var c = StaticVoidCharacters.Find(StaticVoidCharacters.Ridable, row.key);
                if (c != null && !IsReaction(c.State)) c.Play("hurt");
            }
        }

        // The rig of what somebody rides, when it is drawn apart from them.
        VoxelCharacter Mount(string rider, out StaticVoidRidableKind kind)
        {
            kind = default(StaticVoidRidableKind);
            return bound != null && bound.TryRidden(rider, out var row, out kind) ? StaticVoidCharacters.Find(StaticVoidCharacters.Ridable, row.key) : null;
        }

        // An NPC whose health dropped (and is still standing) plays hurt,
        // unless a reaction the server rolled is already playing. An NPC seen
        // for the first time only sets its starting health. An NPC that
        // walks faces the way the server says while it stands (facing).
        readonly Dictionary<string, Vector3> facing = new Dictionary<string, Vector3>();
        void NpcsChanged(StaticVoidNpcFrame frame)
        {
            var present = new HashSet<string>();
            facing.Clear();
            var previousKits = new Dictionary<string, StaticVoidNpcState>(walkers);
            walkers.Clear();
            foreach (var row in frame?.rows ?? Array.Empty<StaticVoidNpcState>())
            {
                if (string.IsNullOrEmpty(row.key)) continue;
                present.Add(row.key);
                if (row.walks)
                {
                    facing[StaticVoidCharacters.Npc + "\n" + row.key] = new Vector3((float)row.fx, 0, (float)row.fz);
                    walkers[row.key] = row;
                }
                // The active-kit view can change before the first climb step.
                var changed = !previousKits.TryGetValue(row.key, out var oldKit) || oldKit.activeKit != row.activeKit || oldKit.kitDisarmed != row.kitDisarmed;
                var avatar = StaticVoidCharacters.Find(StaticVoidCharacters.Npc, row.key);
                if (changed && avatar != null)
                {
                    if (carriers.TryGetValue(row.key, out var gear)) avatar.Apply(LookOfNpc(row.key, gear));
                    else if (row.activeKit != 0 || row.kitDisarmed || oldKit.activeKit != 0 || oldKit.kitDisarmed)
                    {
                        avatar.Apply(LookOfNominalNpc(row));
                    }
                }
                bool known = npcs.TryGetValue(row.key, out var before);
                npcs[row.key] = row.health;
                if (!known || row.health >= before || row.health == 0) continue;
                var c = StaticVoidCharacters.Find(StaticVoidCharacters.Npc, row.key);
                if (c != null && !IsReaction(c.State)) c.Play("hurt");
            }
            var gone = new List<string>();
            foreach (var key in npcs.Keys) if (!present.Contains(key)) gone.Add(key);
            foreach (var key in gone) { npcs.Remove(key); carriers.Remove(key); }
        }

        // The slots and items of every NPC that carries any, or has since it
        // appeared: one that dropped everything shows nothing, not its kind's
        // items again. The server owns an NPC's item as "npc:KEY".
        readonly Dictionary<string, List<KeyValuePair<string, string>>> carriers = new Dictionary<string, List<KeyValuePair<string, string>>>();
        CharacterLook LookOfNominalNpc(StaticVoidNpcState row)
        {
            var library = StaticVoidCharacters.Library;
            var k = library?.Kind(NpcKinds.For(row.creature, name => library.Kind(name) != null));
            var look = CharacterLook.FromKind(k);
            if (row.activeKit != 0) { look.mainHand = look.offHand = string.Empty; look.grip = 1; }
            if (row.kitDisarmed) look.drawn = false;
            return look;
        }
        CharacterLook LookOfNpc(string key, List<KeyValuePair<string, string>> carried)
        {
            walkers.TryGetValue(key, out var npc);
            return CharacterLook.FromCarried(carried, StaticVoidCharacters.Library?.items, npc.activeKit, !npc.kitDisarmed);
        }
        void Carried(StaticVoidItemsFrame frame)
        {
            const string npc = "npc:";
            foreach (var list in carriers.Values) list.Clear();
            foreach (var item in frame?.items ?? Array.Empty<StaticVoidItemState>())
            {
                if (item.owner == null || !item.owner.StartsWith(npc, StringComparison.Ordinal)) continue;
                var key = item.owner.Substring(npc.Length);
                if (!carriers.TryGetValue(key, out var list)) carriers[key] = list = new List<KeyValuePair<string, string>>();
                list.Add(new KeyValuePair<string, string>(item.slot, item.def));
            }
        }

        // A shot the server launched is a confirmed release: the shooter
        // plays its shoot clip (else attack), and the viewmodel its own. A
        // melee crescent is not: its swing row already played the cut.
        void Release(string owner, string kind)
        {
            if (string.IsNullOrEmpty(owner) || kind == StaticVoidCrescentView.Kind) return;
            var c = StaticVoidCharacters.Find(StaticVoidCharacters.Player, owner);
            if (c != null) c.Play(c.Has(ShootState) ? ShootState : "attack");
            Shot?.Invoke(owner, kind);
            Swung?.Invoke(owner);
        }

        /// The state a confirmed shot plays (a release, recovery, nock and draw
        /// back to ready), on a rig that has it.
        public const string ShootState = "shoot";
        /// The additive state a blocked strike plays on the shield arm.
        public const string BlockHitState = "blockHit";

        /// A shot the server released: the shooter's identity and the shot's kind.
        public static event Action<string, string> Shot;

        // A new block (a new row, or its seq went up) recoils once, like hits.
        readonly Dictionary<string, uint> blockSeq = new Dictionary<string, uint>();
        void BlocksChanged(StaticVoidBlockFrame frame)
        {
            if (frame == null) return;
            var present = new HashSet<string>();
            foreach (var b in frame.rows ?? Array.Empty<StaticVoidBlock>())
            {
                if (string.IsNullOrEmpty(b.identity)) continue;
                present.Add(b.identity);
                bool known = blockSeq.TryGetValue(b.identity, out var before);
                blockSeq[b.identity] = b.seq;
                if (frame.initial || (known && b.seq == before)) continue;
                StaticVoidCharacters.Find(StaticVoidCharacters.Player, b.identity)?.Jolt(BlockHitState);
                BlockConfirmed?.Invoke(b);
            }
            var gone = new List<string>();
            foreach (var key in blockSeq.Keys) if (!present.Contains(key)) gone.Add(key);
            foreach (var key in gone) blockSeq.Remove(key);
        }

        /// A strike a raised shield took, once per block (never on a frame
        /// already there when the driver binds or a room's first frame).
        public static event Action<StaticVoidBlock> BlockConfirmed;

        // Picking up, wearing, switching kits or drawing changes looks without
        // a new snapshot.
        void ItemsChanged(StaticVoidItemsFrame frame)
        {
            foreach (var p in latest?.players ?? Array.Empty<StaticVoidPlayerState>())
            {
                if (string.IsNullOrEmpty(p.identity)) continue;
                var c = StaticVoidCharacters.Find(StaticVoidCharacters.Player, p.identity);
                if (c == null) continue;
                c.Apply(StaticVoidCharacters.LookFor(p, bound));
                c.SetGuarding(bound != null && bound.TryStance(p.identity, out var stance) && stance.blocking);
            }
            if (bound != null) uses.Carried(bound.Identity, frame?.items);
            Carried(frame);
            foreach (var pair in carriers)
                StaticVoidCharacters.Find(StaticVoidCharacters.Npc, pair.Key)
                    ?.Apply(LookOfNpc(pair.Key, pair.Value));
            DressAll();
        }

        // A likeness carries nothing. It shows what the one it is of does, for
        // as long as it is there.
        void LikenessesChanged(StaticVoidLikenessesFrame frame) => DressAll();
        void DressAll()
        {
            foreach (var row in bound != null ? bound.Likenesses : Array.Empty<StaticVoidLikeness>())
            {
                if (string.IsNullOrEmpty(row.key) || string.IsNullOrEmpty(row.of)) continue;
                var c = StaticVoidCharacters.Find(StaticVoidCharacters.Npc, row.key);
                if (c != null) Dress(c, row.of);
            }
        }

        void Dress(VoxelCharacter c, string of)
        {
            const string npc = "npc:", player = "player:";
            if (of.StartsWith(npc, StringComparison.Ordinal))
            {
                if (carriers.TryGetValue(of.Substring(npc.Length), out var carried))
                    c.Apply(LookOfNpc(of.Substring(npc.Length), carried));
                return;
            }
            if (!of.StartsWith(player, StringComparison.Ordinal)) return;
            var id = of.Substring(player.Length);
            foreach (var p in latest?.players ?? Array.Empty<StaticVoidPlayerState>())
                if (p.identity == id) { c.Apply(StaticVoidCharacters.LookFor(p, bound)); return; }
        }

        // A new reaction (a new row, or its seq went up) plays once. Rows
        // already there when the driver binds or a room's first frame arrives
        // may be over, so they only set the starting numbers.
        readonly Dictionary<string, uint> hitSeq = new Dictionary<string, uint>();
        void HitsChanged(StaticVoidHitFrame frame)
        {
            if (frame == null) return;
            knockdowns.Read(frame, Time.time);
            var rows = frame.rows ?? Array.Empty<StaticVoidHitState>();
            var present = new HashSet<string>();
            foreach (var h in rows)
            {
                if (string.IsNullOrEmpty(h.key)) continue;
                present.Add(h.key);
                bool known = hitSeq.TryGetValue(h.key, out var before);
                hitSeq[h.key] = h.seq;
                if (frame.initial || (known && h.seq == before)) continue;
                var kind = h.target == "creature" ? StaticVoidCharacters.Creature
                    : h.target == "npc" ? StaticVoidCharacters.Npc : StaticVoidCharacters.Player;
                var c = StaticVoidCharacters.Find(kind, h.who);
                if (c != null) PlayReaction(c, h.state, (float)(h.duration / 1e6));
                if ((h.cause == "bash" || h.cause == "kick") && !string.IsNullOrEmpty(h.by))
                {
                    // by: a player's identity, or "npc:" and an NPC's key.
                    bool npc = h.by.StartsWith("npc:", StringComparison.Ordinal);
                    var attacker = StaticVoidCharacters.Find(npc ? StaticVoidCharacters.Npc : StaticVoidCharacters.Player, npc ? h.by.Substring(4) : h.by);
                    if (attacker != null) attacker.Play(attacker.Has(h.cause) ? h.cause : "attack");
                }
            }
            // A target whose row went (dead, left, a new creature) starts again from nothing.
            var gone = new List<string>();
            foreach (var key in hitSeq.Keys) if (!present.Contains(key)) gone.Add(key);
            foreach (var key in gone) hitSeq.Remove(key);
        }

        // A new swing (a new row, or its seq went up) plays once, like hits.
        readonly Dictionary<string, uint> swingSeq = new Dictionary<string, uint>();
        void SwingsChanged(StaticVoidSwingFrame frame)
        {
            if (frame == null) return;
            var present = new HashSet<string>();
            foreach (var w in frame.rows ?? Array.Empty<StaticVoidSwing>())
            {
                if (string.IsNullOrEmpty(w.identity)) continue;
                present.Add(w.identity);
                bool known = swingSeq.TryGetValue(w.identity, out var before);
                swingSeq[w.identity] = w.seq;
                if (frame.initial || (known && w.seq == before)) continue;
                var c = StaticVoidCharacters.Find(StaticVoidCharacters.Player, w.identity);
                if (c != null) PlaySwing(c, w, bound);
                SwingConfirmed?.Invoke(w);
            }
            var gone = new List<string>();
            foreach (var key in swingSeq.Keys) if (!present.Contains(key)) gone.Add(key);
            foreach (var key in gone) swingSeq.Remove(key);
        }

        /// Where every character's latest use of an item stands: the item in
        /// the off hand of each one using one, moved as it is drunk, read,
        /// thrown or put down.
        public void Apply(StaticVoidUseFrame frame)
        {
            uses.Uses(frame);
            if (bound != null) uses.Carried(bound.Identity, bound.Items?.items);
        }

        readonly UseEvents uses = new UseEvents();
        void UseHappened(UseEvent e)
        {
            var c = !e.by.StartsWith("player:", StringComparison.Ordinal) ? StaticVoidCharacters.Find(StaticVoidCharacters.Npc, e.by.Substring(e.by.IndexOf(':') + 1))
                : bound != null ? StaticVoidCombatSounds.PlayerNamed(bound, e.by) : null;
            if (c != null) PlayUse(c, e);
            Used?.Invoke(e);
        }

        /// One step of using an item, for the first-person view model.
        public static event Action<UseEvent> Used;

        internal static void PlayUse(VoxelCharacter c, UseEvent e)
        {
            if (e.kind == UseEvent.Cast) c.CastItem(e.def, e.motion, e.cast);
            else if (e.kind == UseEvent.Use) c.UseItem(e.def, e.motion, e.recover);
            else if (e.kind == UseEvent.Broken) c.EndUse();
        }

        /// A confirmed melee swing, for the first-person view model.
        public static event Action<StaticVoidSwing> SwingConfirmed;

        // A telegraphed attack's row: a new seq or phase plays once. The
        // room's first frame shows a wind-up already under way (someone
        // holding one) but plays no strike.
        readonly Dictionary<string, (uint seq, string phase)> attackSeen = new Dictionary<string, (uint, string)>();
        void AttacksChanged(StaticVoidAttackFrame frame)
        {
            if (frame == null) return;
            var present = new HashSet<string>();
            foreach (var a in frame.rows ?? Array.Empty<StaticVoidAttack>())
            {
                if (string.IsNullOrEmpty(a.key)) continue;
                present.Add(a.key);
                bool known = attackSeen.TryGetValue(a.key, out var before);
                attackSeen[a.key] = (a.seq, a.phase);
                if (known && before.seq == a.seq && before.phase == a.phase) continue;
                // Up on one that fights with its own weapon, that is what draws
                // back and looses, for the player it carries here too.
                var riding = default(StaticVoidRidableKind);
                var mount = a.target == "creature" ? null : Mount((a.target == "npc" ? "npc:" : "player:") + a.who, out riding);
                if (mount != null && !string.IsNullOrEmpty(riding.weapon))
                {
                    var its = a;
                    its.target = StaticVoidCharacters.Ridable;
                    PlayAttack(mount, its, known && before.seq == a.seq, frame.initial, bound);
                    continue;
                }
                var c = StaticVoidCharacters.Find(AttackKind(a), a.who);
                if (c != null) PlayAttack(c, a, known && before.seq == a.seq, frame.initial, bound);
            }
            var gone = new List<string>();
            foreach (var key in attackSeen.Keys) if (!present.Contains(key)) gone.Add(key);
            foreach (var key in gone)
            {
                // Its row went (left the room, a new world): nothing stays readied.
                var split = key.IndexOf(':');
                var kind = split > 0 ? key.Substring(0, split) : key;
                attackSeen.Remove(key);
                if (split > 0) StaticVoidCharacters.Find(kind == "creature" ? StaticVoidCharacters.Creature
                    : kind == "npc" ? StaticVoidCharacters.Npc : StaticVoidCharacters.Player, key.Substring(split + 1))?.EndWindUp();
            }
            AttackChanged?.Invoke(frame);
        }

        internal static string AttackKind(StaticVoidAttack a) => a.target == "creature" ? StaticVoidCharacters.Creature
            : a.target == "npc" ? StaticVoidCharacters.Npc : StaticVoidCharacters.Player;

        /// Each telegraphed attack frame, after the characters played it (for
        /// the first-person view model).
        public static event Action<StaticVoidAttackFrame> AttackChanged;

        /// The side of an attack that shoots rather than swings.
        const string Shoots = "shot";

        /// One attack row on its character. windup and release show the tell
        /// (after the server's delay); a later row of the same attack only
        /// settles which way it will swing. cancel drops it. A player's strike
        /// is drawn by its swing row (SwingsChanged), which ends the wind-up;
        /// a creature's or NPC's plays its attack clip here, on the server's
        /// timing, not after the damage, cut as fast as its timing says
        /// (timings: the session's swing timings, or null for the clip as
        /// authored).
        internal static void PlayAttack(VoxelCharacter c, StaticVoidAttack a, bool sameAttack, bool initial, StaticVoidRoomSession timings = null)
        {
            bool rightToLeft = a.side != "lr";
            switch (a.phase)
            {
                case "windup":
                case "release":
                    if (sameAttack) c.WindUpSide(rightToLeft);
                    else c.WindUp((float)a.arc, rightToLeft, (float)(a.windup / 1e6), (float)(a.delay / 1e6));
                    break;
                case "cancel":
                case "loaded":
                    c.EndWindUp();
                    break;
                case "strike":
                    if (a.target == "player" || initial) break;
                    c.EndWindUp();
                    if (a.side == Shoots) c.Play(c.Has(ShootState) ? ShootState : "attack");
                    else if (a.side == "rl" || a.side == "lr") PlaySwing(c, new StaticVoidSwing { side = a.side, arc = a.arc, stop = a.arc, reason = "end", weapon = a.weapon }, timings);
                    else if (Timing(timings, a.weapon, out var active, out var recovery)) c.Swing("attack", 0, true, 1, active, recovery);
                    else c.Play("attack");
                    break;
            }
        }

        /// The rig's swing_rl or swing_lr clip, else attack, turned across the
        /// swing's arc and stopped where the server says the blade stopped.
        /// With the weapon's swing timing (timings: the session, or null) the
        /// blade crosses in the weapon's short active time and the clip's
        /// follow-through plays over its recovery; without, the clip plays as
        /// authored.
        internal static void PlaySwing(VoxelCharacter c, StaticVoidSwing w, StaticVoidRoomSession timings = null)
        {
            bool rightToLeft = w.side != "lr";
            var state = rightToLeft ? "swing_rl" : "swing_lr";
            if (!c.Has(state)) state = "attack";
            float stop = w.arc > 0 ? (float)(w.stop / w.arc) : 1f;
            Timing(timings, w.weapon, out var active, out var recovery);
            c.Swing(state, (float)w.arc, rightToLeft, w.reason == "end" ? 1f : stop, active, recovery);
        }

        /// A weapon's cut and recovery in seconds, when the server sends swing
        /// timings and the weapon's (or the default) has an active time.
        internal static bool Timing(StaticVoidRoomSession timings, string weapon, out float active, out float recovery)
        {
            active = recovery = 0;
            if (timings == null || !timings.TryMeleeTiming(weapon, out var t) || t.active <= 0) return false;
            active = t.ActiveSeconds;
            recovery = t.RecoverySeconds;
            return true;
        }

        internal static bool IsReaction(string state) => state == "flinch" || state == "stagger" || state == "knockdown";

        // flinch, stagger or knockdown (held down for its duration), or hurt on
        // a rig without that clip. An older server's shove with no reaction is a hurt.
        static void PlayReaction(VoxelCharacter c, string state, float seconds)
        {
            if (IsReaction(state) && c.Has(state)) c.Play(state, state == "knockdown" ? seconds : 0);
            else c.Play("hurt", state == "knockdown" ? seconds : 0);
        }

        readonly HashSet<VoxelCharacter> synced = new HashSet<VoxelCharacter>();
        StaticVoidRoomSnapshot latest;

        void Apply(StaticVoidRoomSnapshot snapshot)
        {
            latest = snapshot;
            synced.Clear();
            bool creatureHit = false;
            foreach (var e in snapshot.entities ?? Array.Empty<StaticVoidEntityState>())
            {
                if (e == null || string.IsNullOrEmpty(e.roomId)) continue;
                var c = StaticVoidCharacters.Find(StaticVoidCharacters.Creature, e.roomId);
                creatures.TryGetValue(e.roomId, out var before);
                bool known = creatures.ContainsKey(e.roomId);
                creatures[e.roomId] = e.health;
                if (known && e.health < before) creatureHit = true;
                if (c == null) continue;
                c.SetDead(e.health == 0);
                if (known && e.health < before && e.health > 0 && !IsReaction(c.State)) c.Play("hurt");
            }
            steps.Clear();
            foreach (var p in snapshot.players ?? Array.Empty<StaticVoidPlayerState>())
            {
                if (string.IsNullOrEmpty(p.identity)) continue;
                bool known = players.TryGetValue(p.identity, out var was);
                players[p.identity] = new Seen { actionSeq = p.actionSeq, health = p.health, loadout = p.loadout,
                    equipment = p.equipment, manual = p.manualEquipment, x = p.x, z = p.z };
                steps.Add(new PlayerStep { identity = p.identity, known = known, actionSeqBefore = was.actionSeq,
                    actionSeq = p.actionSeq, health = p.health,
                    lookChanged = p.equipment != was.equipment || p.manualEquipment != was.manual || p.loadout != was.loadout });
                // A server with attack rows shows the creature's strike on its
                // own timing (AttacksChanged); an older one is guessed here.
                if (known && p.health < was.health && p.health > 0 && (bound == null || !bound.AttacksSeen)) CreatureStrikes(snapshot, p);
                var c = StaticVoidCharacters.Find(StaticVoidCharacters.Player, p.identity);
                if (c == null) continue;
                c.Apply(StaticVoidCharacters.LookFor(p, bound));
                c.SetDead(p.health == 0);
                c.SetGuarding(bound != null && bound.TryStance(p.identity, out var stance) && stance.blocking);
                if (known && p.health < was.health && p.health > 0 && !IsReaction(c.State)) c.Play("hurt");
            }
            DressAll();
            var swinger = CharacterEvents.ConfirmedSwing(steps, creatureHit);
            if (swinger == null) return;
            // A sweep's own swing (SwingsChanged) already shows it.
            var who = StaticVoidCharacters.Find(StaticVoidCharacters.Player, swinger);
            // A shot's own release (Release) already shows it.
            if (who != null && !who.Swinging && who.State != ShootState) who.Play("attack");
            Swung?.Invoke(swinger);
        }

        readonly List<PlayerStep> steps = new List<PlayerStep>();
        /// A player identity whose swing or shot the server confirmed (the
        /// viewmodel plays its own attack from this).
        public static event Action<string> Swung;

        void CreatureStrikes(StaticVoidRoomSnapshot snapshot, StaticVoidPlayerState target)
        {
            foreach (var e in snapshot.entities ?? Array.Empty<StaticVoidEntityState>())
            {
                if (e == null || e.health == 0 || Math.Abs(e.x - target.x) + Math.Abs(e.z - target.z) > 1) continue;
                StaticVoidCharacters.Find(StaticVoidCharacters.Creature, e.roomId)?.Play("attack");
            }
        }

        // A character the view made after its snapshot arrived (the view
        // draws avatars on the same snapshot) takes its look and state here.
        void Sync(string key, VoxelCharacter c)
        {
            if (latest == null || !synced.Add(c)) return;
            var split = key.IndexOf('\n');
            var kind = key.Substring(0, split);
            var id = key.Substring(split + 1);
            if (kind == StaticVoidCharacters.Player)
                foreach (var p in latest.players ?? Array.Empty<StaticVoidPlayerState>())
                {
                    if (p.identity != id) continue;
                    c.Apply(StaticVoidCharacters.LookFor(p, bound));
                    c.SetDead(p.health == 0);
                    c.SetGuarding(bound != null && bound.TryStance(p.identity, out var guard) && guard.blocking);
                }
            else if (kind == StaticVoidCharacters.Creature)
            {
                foreach (var e in latest.entities ?? Array.Empty<StaticVoidEntityState>())
                    if (e != null && e.roomId == id) c.SetDead(e.health == 0);
            }
            else if (kind == StaticVoidCharacters.Npc && carriers.TryGetValue(id, out var carried))
                c.Apply(LookOfNpc(id, carried));
            else if (kind == StaticVoidCharacters.Npc)
            {
                if (walkers.TryGetValue(id, out var npc) && (npc.activeKit != 0 || npc.kitDisarmed))
                    c.Apply(LookOfNominalNpc(npc));
                if (bound != null)
                    foreach (var row in bound.Likenesses)
                        if (row.key == id && !string.IsNullOrEmpty(row.of)) Dress(c, row.of);
            }
        }

        // A player's crouch, and the start of a jump, from their motion row.
        readonly Dictionary<VoxelCharacter, bool> airborne = new Dictionary<VoxelCharacter, bool>();
        void Pose(string key, VoxelCharacter c)
        {
            if (session == null || !key.StartsWith(StaticVoidCharacters.Player + "\n")) return;
            if (!session.TryMotion(key.Substring(key.IndexOf('\n') + 1), out var row)) return;
            c.SetCrouching(row.crouch);
            c.SetSliding(row.ride == StaticVoidMovementState.GroundSlide && row.vy == 0);
            airborne.TryGetValue(c, out var was);
            if (row.vy > 0 && !was && !StaticVoidWalk.Climbing(row.grip % 16)) c.Play("jump");
            airborne[c] = row.vy != 0;
        }

        // Everybody else's hands and feet on walls, ledges and climbs
        // (StaticVoidGrasp), NPCs' too, but for those who are knocked down.
        readonly Dictionary<VoxelCharacter, StaticVoidGrasp> hands = new Dictionary<VoxelCharacter, StaticVoidGrasp>();
        readonly StaticVoidKnockdowns knockdowns = new StaticVoidKnockdowns();

        // After every character has been moved (Update) and posed by its clips.
        void LateUpdate()
        {
            var world = session != null ? session.world : null;
            if (world == null) return;
            var ground = StaticVoidCharacters.GroundOf(world);
            foreach (var pair in StaticVoidCharacters.Shown())
            {
                var c = pair.Value;
                var root = c.transform.parent;
                if (root == null) continue;
                var npc = pair.Key.StartsWith(StaticVoidCharacters.Npc + "\n");
                if (!npc && !pair.Key.StartsWith(StaticVoidCharacters.Player + "\n")) continue;
                var id = pair.Key.Substring(pair.Key.IndexOf('\n') + 1);
                var row = default(StaticVoidMotionState);
                var walker = default(StaticVoidNpcState);
                if (npc ? !walkers.TryGetValue(id, out walker) : !session.TryMotion(id, out row)) continue;
                hands.TryGetValue(c, out var its);
                // A town's worth of them on the ground costs nothing.
                if (npc && walker.grip == 0 && walker.rideWall == 0 && (its == null || its.Hands.Idle)) { its?.Hands.Reset(); continue; }
                if (its == null) hands[c] = its = new StaticVoidGrasp();
                var forward = world.transform.InverseTransformDirection(root.forward);
                forward.y = 0;
                forward = forward.normalized;
                var feet = world.transform.InverseTransformPoint(c.transform.position);
                // An NPC's row holds on to nothing with its hands full.
                if (npc) its.Follow(ground, walker, StaticVoidGrasp.Able(walker.health, true, knockdowns.Down("npc", id, Time.time)), feet, forward, Time.deltaTime);
                else its.Follow(ground, row, StaticVoidGrasp.Able(players.TryGetValue(id, out var player) ? player.health : 1,
                    !session.TryStance(id, out var stance) || stance.handsFree, knockdowns.Down("player", id, Time.time)), feet, forward, Time.deltaTime);
                its.Hands.Pose(c.Bone, world.transform);
            }
            if (hands.Count > StaticVoidCharacters.Shown().Count) Forget();
        }

        // Hands of characters that are gone.
        void Forget()
        {
            var gone = new List<VoxelCharacter>();
            foreach (var c in hands.Keys) if (c == null) gone.Add(c);
            foreach (var c in gone) hands.Remove(c);
        }

        void Update()
        {
            var dt = Mathf.Max(Time.deltaTime, 1e-4f);
            Vector3? viewer = Camera.main != null ? Camera.main.transform.position : (Vector3?)null;
            foreach (var pair in StaticVoidCharacters.Shown())
            {
                var c = pair.Value;
                Sync(pair.Key, c);
                Pose(pair.Key, c);
                var root = c.transform.parent;
                if (root == null) continue;
                var at = root.position;
                var moved = last.TryGetValue(c, out var before) ? at - before : Vector3.zero;
                last[c] = at;
                moved.y = 0;
                // A jump (join, resume, new world) is a snap, not a sprint.
                var v = moved.magnitude > 2 ? 0 : moved.magnitude / dt;
                speed.TryGetValue(c, out var s);
                s = Mathf.Lerp(s, v, 1 - Mathf.Exp(-dt * 10));
                speed[c] = s;
                // In a saddle of its own it is the one below that walks.
                var colon = pair.Key.IndexOf('\n');
                var type = pair.Key.Substring(0, colon);
                var id = pair.Key.Substring(colon + 1);
                c.Speed = (type == StaticVoidCharacters.Player || type == StaticVoidCharacters.Npc) && Mount(type + ":" + id, out _) != null ? 0 : s;
                Vector3 face = moved;
                if (moved.sqrMagnitude < 1e-6f && type == StaticVoidCharacters.Ridable && ridden.TryGetValue(id, out var beast))
                    face = root.parent != null ? root.parent.TransformDirection(beast.face) : beast.face;
                else if (moved.sqrMagnitude < 1e-6f && facing.TryGetValue(pair.Key, out var way))
                    face = root.parent != null ? root.parent.TransformDirection(way) : way;
                else if (moved.sqrMagnitude < 1e-6f && viewer.HasValue && (pair.Key.StartsWith(StaticVoidCharacters.Creature + "\n")
                                                                       || pair.Key.StartsWith(StaticVoidCharacters.Npc + "\n")))
                {
                    face = viewer.Value - at;
                    face.y = 0;
                }
                // One on a ledge faces it, however it got there.
                if (hands.TryGetValue(c, out var its) && its.Hands.Holding(out var ledge))
                    face = root.parent != null ? root.parent.TransformDirection(ledge) : ledge;
                if (face.sqrMagnitude > 1e-6f)
                    root.rotation = Quaternion.Slerp(root.rotation, Quaternion.LookRotation(face), 1 - Mathf.Exp(-dt * 12));
            }
        }
    }

    /// The local player's first-person arms and what they hold, from the same
    /// character set and the same replicated items as everyone else sees. They
    /// play the confirmed swing, shot (shoot) and blocked-strike recoil
    /// (blockHit) like the other characters, and hold the rig's block pose
    /// while the server has the local player's shield raised.
    public sealed class StaticVoidViewModel : MonoBehaviour
    {
        public StaticVoidRoomSession session;
        VoxelCharacter arms;
        Camera viewCamera;
        Vector3 offset, lastPosition;
        float bob, speed;

        void Start()
        {
            var library = StaticVoidCharacters.Library;
            var kind = library?.Kind(StaticVoidCharacters.ViewModel);
            var world = GetComponent<Camera>();
            if (kind == null || world == null) { enabled = false; return; }
            world.cullingMask &= ~(1 << StaticVoidCharacters.ViewModelLayer);
            var cameraObject = new GameObject("Static Void View Model Camera");
            cameraObject.transform.SetParent(transform, false);
            viewCamera = cameraObject.AddComponent<Camera>();
            viewCamera.clearFlags = CameraClearFlags.Depth;
            viewCamera.cullingMask = 1 << StaticVoidCharacters.ViewModelLayer;
            viewCamera.depth = world.depth + 1;
            viewCamera.nearClipPlane = .01f;
            viewCamera.farClipPlane = 10;
            viewCamera.fieldOfView = world.fieldOfView;
            arms = VoxelCharacter.Create(library, kind.rig, transform, "View Model", StaticVoidCharacters.ViewModelLayer);
            if (arms == null) { enabled = false; return; }
            offset = kind.offset != null && kind.offset.Length == 3 ? new Vector3(kind.offset[0], kind.offset[1], kind.offset[2]) : new Vector3(0, -.3f, .35f);
            arms.transform.localPosition = offset;
            arms.Apply(CharacterLook.FromKind(kind));
            lastPosition = transform.position;
            if (session == null) return;
            session.StateChanged += Apply;
            session.ItemsChanged += ItemsChanged;
            StaticVoidCharacterDriver.Swung += Swing;
            StaticVoidCharacterDriver.SwingConfirmed += Sweep;
            StaticVoidCharacterDriver.Shot += Shoot;
            StaticVoidCharacterDriver.BlockConfirmed += Blocked;
            StaticVoidCharacterDriver.AttackChanged += Attacks;
            StaticVoidCharacterDriver.Used += Used;
            session.WindUpSent += WindUpSent;
            session.CancelSent += CancelSent;
            Apply(new StaticVoidRoomSnapshot { players = session.Players });
        }

        void ItemsChanged(StaticVoidItemsFrame frame) => Apply(new StaticVoidRoomSnapshot { players = session.Players });

        void OnDestroy()
        {
            if (session != null)
            {
                session.StateChanged -= Apply; session.ItemsChanged -= ItemsChanged;
                session.WindUpSent -= WindUpSent; session.CancelSent -= CancelSent;
            }
            StaticVoidCharacterDriver.AttackChanged -= Attacks;
            StaticVoidCharacterDriver.Used -= Used;
            StaticVoidCharacterDriver.Swung -= Swing;
            StaticVoidCharacterDriver.SwingConfirmed -= Sweep;
            StaticVoidCharacterDriver.Shot -= Shoot;
            StaticVoidCharacterDriver.BlockConfirmed -= Blocked;
        }

        void Swing(string identity)
        {
            if (arms != null && session != null && identity == session.Identity && !arms.Swinging
                && arms.State != StaticVoidCharacterDriver.ShootState) arms.Play("attack");
        }

        void Shoot(string identity, string kind)
        {
            if (arms == null || session == null || identity != session.Identity) return;
            arms.Play(arms.Has(StaticVoidCharacterDriver.ShootState) ? StaticVoidCharacterDriver.ShootState : "attack");
        }

        // A strike my raised shield took: the shield arm recoils, never the camera.
        void Blocked(StaticVoidBlock block)
        {
            if (arms != null && session != null && block.identity == session.Identity) arms.Jolt(StaticVoidCharacterDriver.BlockHitState);
        }

        // An item I use: itself in my off hand, and the hand back as it was.
        void Used(UseEvent e)
        {
            if (arms != null && session != null && e.by == CombatEvents.Player(session.Identity)) StaticVoidCharacterDriver.PlayUse(arms, e);
        }

        void Sweep(StaticVoidSwing swing)
        {
            if (arms != null && session != null && swing.identity == session.Identity)
            {
                predicted = false;
                StaticVoidCharacterDriver.PlaySwing(arms, swing, session);
            }
        }

        // The press shows in view at once, before the server's row arrives:
        // drawn back toward the side after the last confirmed attack's, for as
        // long as the wind-up of the weapon that cuts from there runs (its swing
        // timing, else its last confirmed wind-up). During a wind-up or a swing the press is
        // buffered, and the server's row says when its wind-up begins, so
        // nothing is predicted then. Only on a server that sends attack rows.
        bool predicted;
        float predictedAt;
        readonly StaticVoidNextCut next = new StaticVoidNextCut();
        uint ownSeq;
        string ownPhase;
        const float PredictionTimeout = .6f;
        void WindUpSent(uint sequence)
        {
            if (arms == null || session == null || !session.AttacksSeen || arms.Swinging || arms.WindingUp) return;
            float windup = next.WindupSeconds;
            if (next.Weapon.Length > 0 && session.TryMeleeTiming(next.Weapon, out var t)) windup = t.WindupSeconds;
            arms.WindUp(next.Arc, next.RightToLeft, windup);
            predicted = true;
            predictedAt = Time.unscaledTime;
        }

        // A cancel drops only a buffered attack or one still waiting out the
        // recovery; a wind-up already under way still lands, so it stays.
        void CancelSent()
        {
            if (arms == null || !arms.WindUpWaiting) return;
            predicted = false;
            arms.EndWindUp();
        }

        // My own attack rows: the server's wind-up (its side, arc, length and
        // delay) replaces the prediction; a cancel drops it.
        void Attacks(StaticVoidAttackFrame frame)
        {
            if (arms == null || session == null || frame == null) return;
            foreach (var a in frame.rows ?? Array.Empty<StaticVoidAttack>())
            {
                if (a.target != "player" || a.who != session.Identity) continue;
                bool same = a.seq == ownSeq;
                if (same && a.phase == ownPhase) continue;
                if (same && a.phase == "cancel" && a.side != "shot" && (ownPhase == "windup" || ownPhase == "release")) next.Dropped();
                ownSeq = a.seq; ownPhase = a.phase;
                if (a.phase == "windup" || a.phase == "release")
                {
                    bool rightToLeft = a.side != "lr";
                    if (a.side != "shot") next.Saw(a.side, a.weapon, (float)a.arc, (float)(a.windup / 1e6));
                    if (same) arms.WindUpSide(rightToLeft);
                    else if (predicted && a.delay <= 0)
                    {
                        // The press's own wind-up: its side and length as the
                        // server has them, from when it was pressed.
                        arms.WindUpSide(rightToLeft);
                        arms.RetimeWindUp((float)(a.windup / 1e6));
                    }
                    else arms.WindUp((float)a.arc, rightToLeft, (float)(a.windup / 1e6), (float)(a.delay / 1e6));
                    predicted = false;
                }
                else if (a.phase == "cancel" || a.phase == "loaded") { predicted = false; arms.EndWindUp(); }
            }
        }

        void Apply(StaticVoidRoomSnapshot snapshot)
        {
            if (arms == null) return;
            foreach (var p in snapshot.players ?? Array.Empty<StaticVoidPlayerState>())
            {
                if (string.IsNullOrEmpty(p.identity) || p.identity != session.Identity) continue;
                arms.Apply(StaticVoidCharacters.LookFor(p, session));
                // The shield comes up in view only once the server raised it,
                // and drops when it lowers it (a release, a holster, a reaction).
                arms.SetGuarding(session.TryStance(p.identity, out var stance) && stance.blocking);
                arms.gameObject.SetActive(p.health > 0);
            }
        }

        void LateUpdate()
        {
            if (arms == null) return;
            // The server never confirmed the press (refused: no melee weapon
            // drawn, a reaction): the arms let go.
            if (predicted && Time.unscaledTime - predictedAt > PredictionTimeout) { predicted = false; arms.EndWindUp(); }
            var dt = Mathf.Max(Time.deltaTime, 1e-4f);
            var moved = transform.position - lastPosition;
            lastPosition = transform.position;
            moved.y = 0;
            var v = moved.magnitude > 2 ? 0 : moved.magnitude / dt;
            speed = Mathf.Lerp(speed, v, 1 - Mathf.Exp(-dt * 10));
            arms.Speed = speed;
            bob += dt * speed * 2.2f;
            var sway = Mathf.Min(speed / 4f, 1f);
            arms.transform.localPosition = offset + new Vector3(Mathf.Sin(bob) * .012f, Mathf.Abs(Mathf.Cos(bob)) * .015f, 0) * sway;
            Reach();
        }

        // The hands on the wall, the ledge or the climb itself, over the clips.
        readonly StaticVoidHands hands = new StaticVoidHands();
        StaticVoidFirstPerson walker;
        void Reach()
        {
            if (walker == null) walker = GetComponent<StaticVoidFirstPerson>();
            var world = session != null ? session.world : null;
            if (world == null || walker == null || !walker.TryBody(out var body, out var feet, out var walls, out var able)) { hands.Reset(); return; }
            var forward = world.transform.InverseTransformDirection(transform.right);
            hands.Follow(StaticVoidCharacters.GroundOf(world), new StaticVoidHands.Body { x = body.x, z = body.z, y = body.y, vy = body.vy, crouch = body.crouch,
                grip = body.grip, able = able, walls = walls, slides = walker.Slides, feet = feet, forward = new Vector3(-forward.z, 0, forward.x).normalized }, Time.deltaTime);
            hands.View(arms.Bone, world.transform);
        }
    }
}
