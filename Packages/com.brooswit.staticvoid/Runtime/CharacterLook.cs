using System;
using System.Collections.Generic;

namespace StaticVoid
{
    // Character art as data. A game ships one character set (JSON, read with
    // JsonUtility): voxel models, skeletal rigs, animation clips, how each item
    // looks, and which rig each kind of character uses. Nothing here depends on
    // UnityEngine, so the rules for what a character shows are checked without
    // the editor (tools/world/CharacterLookCheck.cs).
    //
    // Coordinates: x right, y up, z forward (the way a character faces).
    // Bone pivots, offsets and positions are in world units (one world cell is
    // one unit); voxel model pivots are in voxels.

    [Serializable]
    public sealed class CharacterSetData
    {
        public int format;
        /// Edge of one voxel, in world units. Zero means 1/16.
        public float voxel;
        public VoxelModelData[] models;
        public RigData[] rigs;
        public ClipData[] clips;
        public ItemLookData[] items;
        public CharacterKindData[] kinds;
    }

    /// A small voxel model. layers run bottom to top; in each layer rows are
    /// separated by '/' and run back to front (z), and each character is one
    /// voxel along x: '.' or ' ' is empty, any other character is a palette key.
    /// palette entries are "k=#rrggbb". pivot is the point, in voxels, that sits
    /// on the bone or socket. voxel is the size of one of its voxels where it
    /// isn't the set's (0), for a small thing drawn finely.
    [Serializable]
    public sealed class VoxelModelData
    {
        public string id;
        public float voxel;
        public float[] pivot;
        public string[] palette;
        public string[] layers;
    }

    /// A skeleton. Bones are listed parents first; pivot is the bone's origin in
    /// its parent's space, rest its resting rotation (Euler degrees). Parts are
    /// the replaceable body-part meshes, each bound to one bone; the parts and
    /// sockets a rig lists are the only ones it supports. states maps animation
    /// states to clip names. The engine plays idle, walk, run, crouch,
    /// crouchWalk and slide (along the ground; crouch without one) as locomotion, death as a held pose, and attack, hurt and
    /// jump as one-shots over the locomotion; any other state a game names
    /// (a swing direction, a recoil, a flinch) plays the same way through
    /// VoxelCharacter.Play. block is held over the locomotion while a shield
    /// is raised; shoot plays on a released shot (else attack); blockHit is
    /// added on top (VoxelCharacter.Jolt) when a raised shield takes a strike;
    /// an item's pose/offPose state is held while it is drawn.
    [Serializable]
    public sealed class RigData
    {
        public string id;
        public BoneData[] bones;
        public PartData[] parts;
        public SocketData[] sockets;
        public StateClipData[] states;
        /// Speeds (units per second) where walking and running start.
        public float walkSpeed, runSpeed;
        /// The bone a melee swing turns across its arc (the torso, or a first
        /// person view's root); "spine" when empty.
        public string swingBone;
    }

    [Serializable] public sealed class BoneData { public string name, parent; public float[] pivot, rest; }
    [Serializable] public sealed class PartData { public string name, bone, model; public float[] offset; }
    [Serializable] public sealed class SocketData { public string name, bone; public float[] offset, rotation; }
    [Serializable] public sealed class StateClipData { public string state, clip; }

    /// Keyframes for bones by name, so one clip serves every rig with those
    /// bones. rotations holds three Euler degrees per key, applied on top of the
    /// bone's rest rotation; positions (optional) three offsets per key.
    /// active (optional, a swing clip): seconds into the clip where its cut
    /// ends and its follow-through begins. A timed swing plays the cut over the
    /// weapon's short active time and the follow-through over its recovery
    /// (VoxelCharacter.Swing). 0: the whole clip is the cut.
    [Serializable]
    public sealed class ClipData
    {
        public string name;
        public bool loop;
        public float length;
        public float active;
        public TrackData[] tracks;
    }

    [Serializable] public sealed class TrackData { public string bone; public float[] times, rotations, positions; }

    /// How one item looks. parts replaces body-part meshes while it is worn
    /// (model "" hides the part). held is the model shown in a hand socket,
    /// grip 1 or 2 hands (0: never held). socket/offSocket are the sockets used
    /// in the main or off hand (defaults grip.r and grip.l); holster/holsterOff
    /// where it hangs while the kit is holstered. pose/offPose name a rig
    /// state whose clip holds the arms while the item is drawn in the main or
    /// off hand (a shield carried low, a bow held ready), over the
    /// locomotion on the bones that clip poses; a raised guard, and one-shots
    /// on the bones their own clips pose, play over it.
    /// "" or a state the rig lacks holds nothing.
    [Serializable]
    public sealed class ItemLookData
    {
        public string id;
        public PartSwapData[] parts;
        public string held;
        public int grip;
        public string socket, offSocket, holster, holsterOff;
        public string pose, offPose;
    }

    [Serializable] public sealed class PartSwapData { public string part, model; }

    /// Which rig a kind of character uses ("player", "creature", "viewmodel",
    /// or an NPC kind), and items it shows when the server names none for it.
    /// An NPC that carries real items shows those (CharacterLook.FromCarried).
    /// A spawned NPC uses the kind "npc:" and its creature name (the name the
    /// world pack's spawn list gives it), else the kind "npc", else no rig at
    /// all (NpcKinds.For): a set without either keeps the engine's plain block.
    [Serializable]
    public sealed class CharacterKindData
    {
        public string kind, rig;
        public string[] worn;
        public string mainHand, offHand;
        public int grip;
        public bool drawn;
        /// Viewmodel only: where the arms sit in front of the camera.
        public float[] offset;
    }

    /// Which character kind draws a spawned NPC, from its creature name.
    public static class NpcKinds
    {
        /// The kind for every NPC a set gives no kind of its own.
        public const string Default = "npc";
        /// Put before a creature name for that creature's own kind ("npc:trader").
        public const string Prefix = "npc:";

        /// The creature name of a person's likeness, which their own kind draws.
        public const string Person = "player";

        /// "npc:" + creature when the set has that kind, else a person's own for
        /// a person's likeness, else "npc" when it has that, else null (the NPC
        /// keeps the engine's plain block).
        public static string For(string creature, Func<string, bool> has)
        {
            if (has == null) return null;
            if (!string.IsNullOrEmpty(creature) && has(Prefix + creature)) return Prefix + creature;
            if (creature == Person && has(Person)) return Person;
            return has(Default) ? Default : null;
        }

        /// Put before a ridable's kind for that ridable's own ("ridable:steed").
        public const string RidablePrefix = "ridable:";

        /// The creature name one rig draws somebody and what they ride under
        /// ("raider+steed", so kind "npc:raider+steed").
        public static string Together(string creature, string ridable) => creature + "+" + ridable;

        /// The creature name in a kind the session asks to draw ("npc:trader"
        /// gives "trader"), or null for any other kind.
        public static string Creature(string kind) =>
            kind != null && kind.StartsWith(Prefix, StringComparison.Ordinal) ? kind.Substring(Prefix.Length) : null;
    }

    /// What one character is wearing and holding: replicated item ids only.
    /// mainHand and offHand are the active kit's items whether drawn or not;
    /// drawn says whether they are in the hands or holstered. grip 2 is a
    /// two-handed hold (offHand then empty).
    public sealed class CharacterLook
    {
        public string[] worn = Array.Empty<string>();
        public string mainHand = string.Empty, offHand = string.Empty;
        public int grip = 1;
        public bool drawn = true;

        public bool SameAs(CharacterLook other)
        {
            if (other == null || mainHand != other.mainHand || offHand != other.offHand ||
                grip != other.grip || drawn != other.drawn || worn.Length != other.worn.Length) return false;
            for (int i = 0; i < worn.Length; i++) if (worn[i] != other.worn[i]) return false;
            return true;
        }

        /// The replicated slot list: space-separated "slot:item" (or bare item) tokens.
        public static string[] ParseWorn(string worn)
        {
            if (string.IsNullOrEmpty(worn)) return Array.Empty<string>();
            var ids = new List<string>();
            foreach (var token in worn.Split(new[] { ' ', ',' }, StringSplitOptions.RemoveEmptyEntries))
            {
                var colon = token.IndexOf(':');
                var id = colon >= 0 ? token.Substring(colon + 1) : token;
                if (id.Length > 0) ids.Add(id);
            }
            return ids.ToArray();
        }

        /// A server that still sends one equipment string ("bow", or several ids
        /// separated by spaces): the first id that can be held is drawn in the
        /// main hand, everything else is worn.
        public static CharacterLook FromEquipment(string equipment, IReadOnlyDictionary<string, ItemLookData> items)
        {
            var look = new CharacterLook();
            var worn = new List<string>();
            foreach (var id in ParseWorn(equipment))
            {
                if (look.mainHand.Length == 0 && items != null && items.TryGetValue(id, out var item) && item.grip > 0)
                {
                    look.mainHand = id;
                    look.grip = item.grip;
                }
                else worn.Add(id);
            }
            look.worn = worn.ToArray();
            return look;
        }

        /// What a server with items says a player wears and holds: that
        /// player's carried items as (slot, item id) pairs, the active weapon
        /// kit and its stance, and the older equipment string, which still
        /// counts. Items in armour slots are worn after the string's worn ids,
        /// in slot order; the backpack and the other kit don't show. The hands
        /// show what the server attacks with: the active kit while it is drawn,
        /// else the string's legacy weapon, else the temporarily disarmed kit.
        public static CharacterLook FromItems(IEnumerable<KeyValuePair<string, string>> carried, uint activeKit,
                                              bool drawn, bool twoHanded, string equipment,
                                              IReadOnlyDictionary<string, ItemLookData> items)
        {
            var look = FromEquipment(equipment, items);
            string kitMain = string.Empty, kitOff = string.Empty;
            var armour = new SortedDictionary<string, string>(StringComparer.Ordinal);
            string main = "kit" + activeKit + ".mainHand", off = "kit" + activeKit + ".offHand";
            foreach (var pair in carried ?? Array.Empty<KeyValuePair<string, string>>())
            {
                if (string.IsNullOrEmpty(pair.Key) || string.IsNullOrEmpty(pair.Value)) continue;
                if (pair.Key == main) kitMain = pair.Value;
                else if (pair.Key == off) kitOff = pair.Value;
                else if (!pair.Key.StartsWith("kit", StringComparison.Ordinal) && !pair.Key.StartsWith("pack:", StringComparison.Ordinal))
                    armour[pair.Key] = pair.Value;
            }
            var worn = new List<string>(look.worn);
            foreach (var id in armour.Values) if (!worn.Contains(id)) worn.Add(id);
            look.worn = worn.ToArray();
            bool kitEmpty = kitMain.Length == 0 && kitOff.Length == 0;
            if (!kitEmpty && (drawn || look.mainHand.Length == 0))
            {
                look.mainHand = kitMain;
                look.offHand = kitOff;
                look.grip = twoHanded ? 2 : 1;
                look.drawn = drawn;
            }
            return look;
        }

        /// What an NPC with items of its own wears and holds: those and nothing
        /// else, its selected kit, in two hands when that is how the
        /// weapon is held. With nothing left (it fell and dropped it all) it
        /// is bare: it doesn't go back to the items its kind shows.
        public static CharacterLook FromCarried(IReadOnlyCollection<KeyValuePair<string, string>> carried,
                                                IReadOnlyDictionary<string, ItemLookData> items, int activeKit = 0, bool drawn = true)
        {
            bool twoHanded = false;
            foreach (var pair in carried ?? Array.Empty<KeyValuePair<string, string>>())
                if (pair.Key == "kit" + activeKit + ".mainHand" && pair.Value != null && items != null && items.TryGetValue(pair.Value, out var held))
                    twoHanded = held.grip == 2;
            return FromItems(carried, (uint)activeKit, drawn, twoHanded, string.Empty, items);
        }

        public static CharacterLook FromKind(CharacterKindData kind)
        {
            var look = new CharacterLook();
            if (kind == null) return look;
            look.worn = kind.worn ?? Array.Empty<string>();
            look.mainHand = kind.mainHand ?? string.Empty;
            look.offHand = kind.offHand ?? string.Empty;
            look.grip = kind.grip == 2 ? 2 : 1;
            look.drawn = kind.drawn || (look.mainHand.Length == 0 && look.offHand.Length == 0);
            return look;
        }
    }

    public static class CharacterLookResolver
    {
        public const string MainSocket = "grip.r", OffSocket = "grip.l";

        /// Which model each of the rig's parts and sockets shows for this look.
        /// Parts start from the rig's own models; worn items replace only parts
        /// the rig lists, in order (a later item wins). Held items go to sockets
        /// the rig lists, or nowhere. Unknown item ids are skipped: a client
        /// shows what it has assets for. The skeleton is never part of the answer.
        /// The states a look's drawn items hold (ItemLookData.pose for the main
        /// hand, offPose for the off hand unless the main hand grips with both),
        /// main hand first, each once. Nothing while holstered.
        public static void HeldPoses(IReadOnlyDictionary<string, ItemLookData> items, CharacterLook look, List<string> poses)
        {
            poses.Clear();
            if (look == null || !look.drawn || items == null) return;
            AddPose(items, look.mainHand, false, poses);
            if (look.grip != 2) AddPose(items, look.offHand, true, poses);
        }

        static void AddPose(IReadOnlyDictionary<string, ItemLookData> items, string id, bool off, List<string> poses)
        {
            if (string.IsNullOrEmpty(id) || !items.TryGetValue(id, out var item) || item == null) return;
            var state = off ? item.offPose : item.pose;
            if (!string.IsNullOrEmpty(state) && !poses.Contains(state)) poses.Add(state);
        }

        public static void Resolve(RigData rig, IReadOnlyDictionary<string, ItemLookData> items, CharacterLook look,
                                   Dictionary<string, string> parts, Dictionary<string, string> sockets)
        {
            parts.Clear();
            sockets.Clear();
            if (rig == null) return;
            var socketNames = new HashSet<string>();
            foreach (var socket in rig.sockets ?? Array.Empty<SocketData>())
                if (!string.IsNullOrEmpty(socket?.name)) socketNames.Add(socket.name);
            foreach (var part in rig.parts ?? Array.Empty<PartData>())
                if (!string.IsNullOrEmpty(part?.name)) parts[part.name] = part.model ?? string.Empty;
            if (look == null || items == null) return;
            foreach (var id in look.worn ?? Array.Empty<string>())
            {
                if (string.IsNullOrEmpty(id) || !items.TryGetValue(id, out var item)) continue;
                foreach (var swap in item.parts ?? Array.Empty<PartSwapData>())
                    if (swap != null && !string.IsNullOrEmpty(swap.part) && parts.ContainsKey(swap.part))
                        parts[swap.part] = swap.model ?? string.Empty;
            }
            Hold(look, look.mainHand, false, items, socketNames, sockets);
            // A two-handed grip leaves nothing in the off hand.
            if (look.grip != 2) Hold(look, look.offHand, true, items, socketNames, sockets);
        }

        private static void Hold(CharacterLook look, string id, bool off, IReadOnlyDictionary<string, ItemLookData> items,
                                 HashSet<string> socketNames, Dictionary<string, string> sockets)
        {
            ItemLookData item;
            if (string.IsNullOrEmpty(id) || !items.TryGetValue(id, out item) || string.IsNullOrEmpty(item.held)) return;
            string socket;
            if (look.drawn) socket = off ? Or(item.offSocket, OffSocket) : Or(item.socket, MainSocket);
            else socket = off ? Or(item.holsterOff, item.holster) : item.holster;
            if (string.IsNullOrEmpty(socket) || !socketNames.Contains(socket) || sockets.ContainsKey(socket)) return;
            sockets[socket] = item.held;
        }

        private static string Or(string value, string fallback) => string.IsNullOrEmpty(value) ? fallback : value;

        public static Dictionary<string, ItemLookData> Index(ItemLookData[] items)
        {
            var index = new Dictionary<string, ItemLookData>();
            foreach (var item in items ?? Array.Empty<ItemLookData>())
                if (!string.IsNullOrEmpty(item?.id)) index[item.id] = item;
            return index;
        }
    }

    /// An item shown off a character, lying on the ground or in an inventory
    /// slot, drawn from the same voxel models the character set already uses
    /// for it. Pure rules, checked without Unity; StaticVoidItemModels draws.
    public static class ItemDisplay
    {
        /// The models that show an item by itself: the model held in hand,
        /// else every model it puts on the body (both boots, a helmet, a
        /// quiver), in order, each once. Empty when the set gives the item no
        /// art, and the engine then keeps its placeholder block and swatch.
        public static string[] Models(ItemLookData item)
        {
            if (item == null) return Array.Empty<string>();
            if (!string.IsNullOrEmpty(item.held)) return new[] { item.held };
            var models = new List<string>();
            foreach (var swap in item.parts ?? Array.Empty<PartSwapData>())
                if (!string.IsNullOrEmpty(swap?.model) && !models.Contains(swap.model)) models.Add(swap.model);
            return models.ToArray();
        }

        /// Which of a model's axes (0 x, 1 y, 2 z) to lay along a direction
        /// (a blade along the ground, or across an icon) and which to turn up
        /// (to the sky, or to the viewer), from its size. Something clearly
        /// long (a mace, a quiver) lies along its length; otherwise up is the
        /// clearly thinnest axis, so a blade or a shield lies flat, and a model
        /// with neither (a helmet, a pot) keeps its own y up. Along is then the
        /// longer of the other two.
        public static void Axes(float sx, float sy, float sz, out int along, out int up)
        {
            var size = new[] { sx, sy, sz };
            int thin = 0, wide = 0;
            for (int i = 1; i < 3; i++)
            {
                if (size[i] < size[thin]) thin = i;
                if (size[i] > size[wide]) wide = i;
            }
            int p = (wide + 1) % 3, q = (wide + 2) % 3;
            if (size[wide] >= 2 * Math.Max(size[p], size[q]))
            {
                along = wide;
                // The thinner of the rest faces up; on a tie, y if it is one of them.
                up = size[p] < size[q] ? p : size[q] < size[p] ? q : p == 1 || q == 1 ? 1 : p;
                return;
            }
            float middle = Math.Min(size[(thin + 1) % 3], size[(thin + 2) % 3]);
            up = size[thin] < .8f * middle ? thin : 1;
            int a = (up + 1) % 3, b = (up + 2) % 3;
            along = size[b] > size[a] ? b : a;
        }
    }
    /// One player's row between two snapshots, for CharacterEvents.
    public struct PlayerStep
    {
        public string identity;
        /// False the first time a player is seen: nothing to compare yet.
        public bool known;
        public uint actionSeqBefore, actionSeq, health;
        /// Equipment, loadout or manual choice changed: a selection, not a swing.
        public bool lookChanged;
    }

    /// Which one-shot states the server has confirmed. actionSeq only says the
    /// server took a request, including one it refused during attack recovery,
    /// so a press alone never plays an attack. A creature losing health is the
    /// server's word that a swing landed. The server writes the swinger's
    /// actionSeq and the creature's health in one transaction, and the client
    /// applies a transaction whole, so both show in the same snapshot.
    public static class CharacterEvents
    {
        /// The player whose swing this snapshot confirms, or null: a creature
        /// was hit and exactly one living player's request advanced without a
        /// change of equipment. Two such players at once can't be told apart,
        /// so neither plays. A swing that misses has no server signal yet and
        /// plays nothing.
        public static string ConfirmedSwing(IReadOnlyList<PlayerStep> players, bool creatureHit)
        {
            if (!creatureHit || players == null) return null;
            string who = null;
            foreach (var p in players)
            {
                if (!p.known || p.actionSeq <= p.actionSeqBefore || p.health == 0 || p.lookChanged) continue;
                if (who != null) return null;
                who = p.identity;
            }
            return who;
        }
    }
}
