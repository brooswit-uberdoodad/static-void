using System;
using System.Collections.Generic;
using UnityEngine;

namespace StaticVoid
{
    /// How a game's items look and where the equipment screen draws its slots,
    /// read from a JSON TextAsset. Which slots an item fits and how it is held
    /// are the world server's rules (the game's rules.ts); nothing here decides
    /// them, so a layout that disagrees only leaves a slot unused.
    [Serializable]
    public sealed class StaticVoidItemCatalog
    {
        /// An armour or accessory slot named in the game's equipmentSlots,
        /// drawn at column, row of the equipment grid.
        [Serializable]
        public sealed class Slot
        {
            public string slot, label;
            public int column, row;
        }

        /// One item id from the game's items: its name, a colour (#rrggbb)
        /// and the size of the placeholder drawn in hand, and on the ground and
        /// in slots when the game's character set has no art for the item. What
        /// using it is like (ItemUse) is for its tooltip and the quick bar.
        [Serializable]
        public sealed class Item : ItemUse
        {
            public string id, name, color;
            public float length = .7f, width = .08f;
        }

        /// A default key for an action: inventory, pickUp, drawHolster,
        /// swapKit, grip, drop or quick1 to quick4. Players can rebind each on
        /// the screen.
        [Serializable]
        public sealed class Key
        {
            public string action, key;
        }

        /// Objects of the world something can be gathered from, the item that
        /// comes off them, and how near its middle the server lets somebody
        /// stand, along either side of the cells: only for the hint on screen,
        /// as the server decides.
        [Serializable]
        public sealed class Node
        {
            public int[] objects = Array.Empty<int>();
            public string item;
            public float reach = 1.6f;
        }

        /// Those of the world's people to deal with, by the creature they look
        /// like, and what to call them: only for who is asked on screen, as the
        /// server decides who deals in what (StaticVoidTrading).
        [Serializable]
        public sealed class Trader
        {
            public string[] creatures = Array.Empty<string>();
            public string label;
        }

        public Trader[] traders = Array.Empty<Trader>();
        /// The item that is money.
        public string money = "gold";
        public Slot[] equipmentSlots = Array.Empty<Slot>();
        public Node[] nodes = Array.Empty<Node>();
        /// What the conditions an item can put on somebody are called on screen.
        public ConditionLook[] conditions = Array.Empty<ConditionLook>();
        /// How the areas items make are drawn on the ground, by their kind: spot,
        /// line, aura or zone (StaticVoidFields), and tether for what ties two
        /// together (StaticVoidTies). A kind left out has the plain look.
        public FieldLook[] fields = Array.Empty<FieldLook>();
        public int backpackSize = 24, backpackColumns = 6;
        /// The server's slot names for the quick slots, first key first, four at
        /// most: usable items are put there to be used by a key
        /// (StaticVoidQuickBar). None in a game without usable items.
        public string[] quickSlots = Array.Empty<string>();
        public Item[] items = Array.Empty<Item>();
        public Key[] keys = Array.Empty<Key>();

        public static StaticVoidItemCatalog Parse(string json)
        {
            var catalog = string.IsNullOrEmpty(json) ? new StaticVoidItemCatalog() : JsonUtility.FromJson<StaticVoidItemCatalog>(json);
            catalog = catalog ?? new StaticVoidItemCatalog();
            catalog.equipmentSlots = catalog.equipmentSlots ?? Array.Empty<Slot>();
            catalog.quickSlots = Array.FindAll(catalog.quickSlots ?? Array.Empty<string>(), slot => !string.IsNullOrEmpty(slot));
            if (catalog.quickSlots.Length > StaticVoidInventory.QuickKeys) Array.Resize(ref catalog.quickSlots, StaticVoidInventory.QuickKeys);
            catalog.items = catalog.items ?? Array.Empty<Item>();
            catalog.keys = catalog.keys ?? Array.Empty<Key>();
            catalog.nodes = Array.FindAll(catalog.nodes ?? Array.Empty<Node>(), n => n != null && n.objects != null);
            catalog.traders = Array.FindAll(catalog.traders ?? Array.Empty<Trader>(), t => t != null && t.creatures != null);
            catalog.backpackSize = Mathf.Clamp(catalog.backpackSize, 1, 64);
            catalog.backpackColumns = Mathf.Clamp(catalog.backpackColumns, 1, 16);
            return catalog;
        }

        public Item Find(string id)
        {
            foreach (var item in items) if (item != null && item.id == id) return item;
            return null;
        }

        public string Name(string id) => Find(id)?.name ?? id;

        /// What an item is called on screen, with how many units it is of
        /// where it is some of a resource.
        public string Name(StaticVoidItemState item) => (item.amount > 0 ? item.amount + " " : "") + Name(item.def);

        /// What comes off an object of the world, or null.
        public Node NodeOf(int obj)
        {
            foreach (var node in nodes) if (Array.IndexOf(node.objects, obj) >= 0) return node;
            return null;
        }

        /// The trader who looks like this, or null.
        public Trader TraderOf(string creature)
        {
            foreach (var trader in traders) if (Array.IndexOf(trader.creatures, creature) >= 0) return trader;
            return null;
        }

        static readonly FieldLook plain = new FieldLook();
        // Plain ones for what isn't an area to stay out of, until the game has its own.
        static readonly FieldLook[] usual =
        {
            new FieldLook { kind = "fog", color = "#c9ced6", line = .35f, fill = .55f },
            new FieldLook { kind = "lamp", color = "#ffd98a", line = 0, fill = .3f },
            new FieldLook { kind = "glow", color = "#ffd98a", line = 0, fill = .22f },
        };
        public FieldLook FieldLookOf(string kind) => Array.Find(fields ?? Array.Empty<FieldLook>(), f => f != null && f.kind == kind) ?? Array.Find(usual, f => f.kind == kind) ?? plain;

        public Color ColorOf(string id)
        {
            var item = Find(id);
            return item != null && ColorUtility.TryParseHtmlString(item.color, out var c) ? c : new Color(.7f, .7f, .7f, 1f);
        }
    }

    /// Items on the client: ground items drawn where they lie (from the item's
    /// own voxel art in the game's character set, else a coloured block), "pick up" when
    /// one is in reach, the equipment screen (armour slots, two weapon kits,
    /// the backpack), keys to draw or holster the active kit and swap kits,
    /// and a placeholder in hand for whatever each player has drawn (in first
    /// person for this player, on the capsule for others), left out where a
    /// game's characters draw held items themselves. Everything shown
    /// comes from the server's item frames; every action is a request the
    /// server may refuse, so the screen never moves an item itself.
    ///
    /// Raises playtest events from what the server confirmed (no identities):
    /// items.pickedUp, items.equipped, items.drawn, items.dropped,
    /// items.takenByOther (an item this player dropped was picked up or worn by
    /// another player), items.gained (more units of a resource are on them than before). There is no items.used yet: the server confirms no swing
    /// today (a changed action sequence also covers selections and refused
    /// attacks), so weapon use waits for the combat follow-up's confirmed event.
    public sealed class StaticVoidInventory : MonoBehaviour
    {
        public const float ReachCells = 1.5f;
        public const int QuickKeys = 4;
        public static readonly string[] Actions = { "inventory", "pickUp", "drawHolster", "swapKit", "grip", "drop",
            "quick1", "quick2", "quick3", "quick4" };
        static readonly Dictionary<string, KeyCode> Defaults = new Dictionary<string, KeyCode>
        {
            { "inventory", KeyCode.I }, { "pickUp", KeyCode.E }, { "drawHolster", KeyCode.F },
            { "swapKit", KeyCode.Q }, { "grip", KeyCode.V }, { "drop", KeyCode.X },
            { "quick1", KeyCode.Alpha1 }, { "quick2", KeyCode.Alpha2 }, { "quick3", KeyCode.Alpha3 }, { "quick4", KeyCode.Alpha4 },
        };
        const string PrefsPrefix = "sv.keys.";

        public StaticVoidRoomSession session;
        public StreamedWorld world;
        public StaticVoidItemCatalog catalog = new StaticVoidItemCatalog();

        static StaticVoidItemCatalog installed;

        /// Call once at startup with the game's item presentation file. Each
        /// session then gets an inventory.
        public static void Install(TextAsset items)
        {
            installed = StaticVoidItemCatalog.Parse(items != null ? items.text : null);
            StaticVoidSessionMenu.SessionStarted -= Attach;
            StaticVoidSessionMenu.SessionStarted += Attach;
        }

        static void Attach(StaticVoidRoomSession session, StreamedWorld world)
        {
            if (session == null || session.GetComponent<StaticVoidInventory>() != null) return;
            var inventory = session.gameObject.AddComponent<StaticVoidInventory>();
            // AddComponent enables it at once; enable it again once wired.
            inventory.enabled = false;
            inventory.catalog = installed ?? new StaticVoidItemCatalog();
            inventory.session = session;
            inventory.world = world;
            inventory.enabled = true;
            if (inventory.catalog.quickSlots.Length > 0) StaticVoidQuickBar.Attach(inventory);
            // Whoever made them: NPCs use items in a game that gives players no quick slots too.
            StaticVoidTraps.Attach(inventory);
            StaticVoidFields.Attach(inventory);
            StaticVoidTies.Attach(inventory);
            if (inventory.catalog.traders.Length > 0) (inventory.trading = session.gameObject.AddComponent<StaticVoidTrading>()).inventory = inventory;
        }

        readonly Dictionary<string, KeyCode> keys = new Dictionary<string, KeyCode>();
        readonly Dictionary<string, Drop> grounded = new Dictionary<string, Drop>();
        readonly Dictionary<string, (GameObject shown, string def)> held = new Dictionary<string, (GameObject, string)>();
        StaticVoidItemsFrame frame;
        StaticVoidFirstPerson player;
        StaticVoidReplicatedMovement view;
        bool open;
        string selected, rebinding;
        Vector2 scroll;

        // Playtest bookkeeping, from consecutive server frames.
        readonly Dictionary<string, StaticVoidItemState> last = new Dictionary<string, StaticVoidItemState>();
        readonly HashSet<string> droppedByMe = new HashSet<string>();
        bool wasDrawn;

        public bool IsOpen => open;

        /// Set while another screen is up, which has its own lines to show.
        internal bool hidden;

        /// The key the game gathers with (StaticVoidRoomSession.SendGather),
        /// for the hint; None shows none.
        public KeyCode gather = KeyCode.None;

        // What this player has just come by of each resource, shown for a moment.
        readonly Dictionary<string, (int units, float until)> gained = new Dictionary<string, (int, float)>();
        const float GainedSeconds = 2.5f;

        /// What a stroke would be at from where the server has this player,
        /// facing that way in the scene, by the rule the server chooses by. It
        /// can't tell what has been dug out.
        public bool TryNode(Vector3 facing, out StaticVoidItemCatalog.Node node)
        {
            node = null;
            if (session == null || session.world == null || catalog.nodes.Length == 0 || !session.TryLocalMotion(out var row)) return false;
            session.GatherAim(facing, out var ax, out var az);
            if (!session.world.TryObject(row.x, row.z, row.y, ax, az, ReachOf, out var found)) return false;
            node = catalog.NodeOf(found.id);
            return true;
        }

        // As the server has it: 1.6 as a float is a little more than 1.6.
        double ReachOf(int id)
        {
            var node = catalog.NodeOf(id);
            return node == null ? 0 : Math.Round(node.reach, 3);
        }

        /// How many units of a resource this player carries, as the item it is.
        public int Carried(string def)
        {
            var units = 0;
            foreach (var item in Items) if (item.owner == Me && item.def == def) units += item.amount;
            return units;
        }

        /// The quick bar beside this, if the game has quick slots: its height is
        /// kept clear under the hints, and the screen shows its charges.
        [NonSerialized] public StaticVoidQuickBar bar;
        StaticVoidTrading trading;

        /// Whether the equipment screen or dealing with a trader has the screen,
        /// and with it the keys.
        public bool ScreenTaken => open || trading != null && trading.IsOpen;

        /// The action a quick slot's key is bound as, from 0.
        public static string QuickAction(int slot) => "quick" + (slot + 1);

        // Whether this game has any use for an action.
        bool Used(string action) => !action.StartsWith("quick", StringComparison.Ordinal) ||
            action[action.Length - 1] - '0' <= catalog.quickSlots.Length;

        void OnEnable()
        {
            LoadKeys();
            if (session == null) return;
            session.ItemsChanged += Apply;
            if (session.Items != null) Apply(session.Items);
        }

        void OnDisable()
        {
            if (session != null)
            {
                session.ItemsChanged -= Apply;
            }
            Close();
            ClearGround();
            foreach (var pair in held) if (pair.Value.shown != null) Destroy(pair.Value.shown);
            held.Clear();
        }

        // Keys: the game's defaults, then each player's own choice.
        void LoadKeys()
        {
            keys.Clear();
            foreach (var pair in Defaults) keys[pair.Key] = pair.Value;
            foreach (var key in catalog.keys)
                if (key != null && Defaults.ContainsKey(key.action ?? "") && TryKey(key.key, out var code)) keys[key.action] = code;
            var own = new Dictionary<string, KeyCode>(keys);
            foreach (var action in Actions)
                if (TryKey(PlayerPrefs.GetString(PrefsPrefix + action, ""), out var code)) keys[action] = code;
            // A choice from before there were quick slots (1 to draw a kit) must
            // not make one key do two jobs. Kept, so it is settled only once.
            foreach (var action in QuickBindings.Settle(Array.FindAll(Actions, Quick), Array.FindAll(Actions, a => !a.StartsWith("quick", StringComparison.Ordinal)), keys, own))
                PlayerPrefs.SetString(PrefsPrefix + action, keys[action].ToString());
        }

        // A quick slot this game has.
        bool Quick(string action) => action.StartsWith("quick", StringComparison.Ordinal) && Used(action);

        static bool TryKey(string name, out KeyCode code)
        {
            code = KeyCode.None;
            return !string.IsNullOrEmpty(name) && Enum.TryParse(name, true, out code) && code != KeyCode.None &&
                code != KeyCode.Escape && !(code >= KeyCode.Mouse0 && code <= KeyCode.Mouse6);
        }

        public KeyCode KeyFor(string action) => keys.TryGetValue(action, out var code) ? code : KeyCode.None;

        public void Rebind(string action, KeyCode code)
        {
            if (!Defaults.ContainsKey(action) || code == KeyCode.None || code == KeyCode.Escape) return;
            // One key, one action: a key already in use swaps with this one.
            foreach (var other in Actions)
                if (other != action && Used(other) && KeyFor(other) == code)
                {
                    keys[other] = KeyFor(action);
                    PlayerPrefs.SetString(PrefsPrefix + other, keys[other].ToString());
                }
            keys[action] = code;
            PlayerPrefs.SetString(PrefsPrefix + action, code.ToString());
            PlayerPrefs.Save();
        }

        // ---- What the server sent ----

        string Me => session != null ? session.Identity : null;

        IEnumerable<StaticVoidItemState> Items => frame?.items ?? Array.Empty<StaticVoidItemState>();

        /// What this player has in a slot, by the server's name for it.
        public bool TryMine(string slot, out StaticVoidItemState item)
        {
            foreach (var candidate in Items)
                if (candidate.owner == Me && candidate.slot == slot) { item = candidate; return true; }
            item = default(StaticVoidItemState);
            return false;
        }

        bool TryStance(out StaticVoidStanceState stance)
        {
            stance = default(StaticVoidStanceState);
            return session != null && session.TryStance(Me, out stance);
        }

        static string KitSlot(uint kit, bool main) => "kit" + kit + (main ? ".mainHand" : ".offHand");

        bool TryPosition(out double x, out double z)
        {
            x = z = 0;
            if (session == null) return false;
            if (session.TryLocalMotion(out var row)) { x = row.x; z = row.z; return true; }
            foreach (var p in session.Players)
                if (p.identity == Me) { x = p.x; z = p.z; return true; }
            return false;
        }

        /// The nearest ground item within reach of where the server has this player.
        public bool TryNearest(out StaticVoidItemState nearest)
        {
            nearest = default(StaticVoidItemState);
            if (!TryPosition(out var x, out var z)) return false;
            var best = double.MaxValue;
            var reach = ReachCells * (1 + session.Further);
            foreach (var item in Items)
            {
                if (!item.OnGround) continue;
                var d = (item.x - x) * (item.x - x) + (item.z - z) * (item.z - z);
                if (d <= reach * reach && d < best) { best = d; nearest = item; }
            }
            return best < double.MaxValue;
        }

        void Apply(StaticVoidItemsFrame next)
        {
            if (next == null || next.items == null) { frame = null; last.Clear(); ClearGround(); return; }
            frame = next;
            Notice(next);
            var present = new HashSet<string>();
            foreach (var item in next.items)
            {
                if (!item.OnGround || string.IsNullOrEmpty(item.id)) continue;
                present.Add(item.id);
                if (!grounded.TryGetValue(item.id, out var drop) || drop.shown == null || drop.def != item.def)
                {
                    if (drop?.shown != null) Destroy(drop.shown);
                    grounded[item.id] = drop = MakeDrop(item.def);
                }
                drop.x = item.x;
                drop.z = item.z;
                drop.yaw = Hash(item.id) % 180;
                Place(drop);
            }
            var stale = new List<string>();
            foreach (var key in grounded.Keys) if (!present.Contains(key)) stale.Add(key);
            foreach (var key in stale) { if (grounded[key].shown != null) Destroy(grounded[key].shown); grounded.Remove(key); }
            if (selected != null && !TryOwned(selected, out _)) selected = null;
        }

        bool TryOwned(string id, out StaticVoidItemState item)
        {
            foreach (var candidate in Items)
                if (candidate.id == id && candidate.owner == Me) { item = candidate; return true; }
            item = default(StaticVoidItemState);
            return false;
        }

        void Notice(StaticVoidItemsFrame next)
        {
            var now = new Dictionary<string, StaticVoidItemState>();
            foreach (var item in next.items) if (!string.IsNullOrEmpty(item.id)) now[item.id] = item;
            if (last.Count > 0 && !string.IsNullOrEmpty(Me))
            {
                foreach (var pair in now)
                {
                    var item = pair.Value;
                    last.TryGetValue(pair.Key, out var before);
                    var known = last.ContainsKey(pair.Key);
                    var mine = item.owner == Me;
                    if (mine && known && before.OnGround)
                        PlaytestEvents.Raise("items.pickedUp", ("item", item.def));
                    if (mine && Worn(item.slot) && (!known || !Worn(before.slot) || before.owner != Me))
                        PlaytestEvents.Raise("items.equipped", ("item", item.def), ("slot", item.slot));
                    if (item.OnGround && known && before.owner == Me)
                    {
                        droppedByMe.Add(item.id);
                        PlaytestEvents.Raise("items.dropped", ("item", item.def));
                    }
                    if (droppedByMe.Contains(item.id) && known && before.OnGround && !item.OnGround && !mine)
                    {
                        droppedByMe.Remove(item.id);
                        PlaytestEvents.Raise("items.takenByOther", ("item", item.def));
                    }
                }
                // Gone from view: in another player's backpack, unless the whole
                // room's ground was reset (a new world), which removes them all.
                var groundKept = true;
                foreach (var pair in last)
                    if (pair.Value.OnGround && !droppedByMe.Contains(pair.Key) && !now.ContainsKey(pair.Key)) groundKept = false;
                foreach (var pair in last)
                    if (pair.Value.OnGround && droppedByMe.Contains(pair.Key) && !now.ContainsKey(pair.Key))
                    {
                        droppedByMe.Remove(pair.Key);
                        if (groundKept) PlaytestEvents.Raise("items.takenByOther", ("item", pair.Value.def));
                    }
            }
            // What this player carries more of than a moment ago, from wherever. How
            // many units an item is may be told after the item itself: that is no news.
            if (last.Count > 0 && !string.IsNullOrEmpty(Me))
            {
                var more = new Dictionary<string, int>();
                foreach (var item in now.Values) if (item.owner == Me && item.amount > 0 && !(last.TryGetValue(item.id, out var was) && was.owner == Me && was.amount == 0)) { more.TryGetValue(item.def, out var n); more[item.def] = n + item.amount; }
                foreach (var item in last.Values) if (item.owner == Me && more.TryGetValue(item.def, out var n)) more[item.def] = n - item.amount;
                foreach (var pair in more)
                {
                    if (pair.Value <= 0) continue;
                    var before = gained.TryGetValue(pair.Key, out var g) && g.until > Time.unscaledTime ? g.units : 0;
                    gained[pair.Key] = (before + pair.Value, Time.unscaledTime + GainedSeconds);
                    PlaytestEvents.Raise("items.gained", ("item", pair.Key));
                }
            }
            last.Clear();
            foreach (var pair in now) last[pair.Key] = pair.Value;
            var main = default(StaticVoidItemState);
            var drawn = TryStance(out var stance) && stance.drawn && TryMine(KitSlot(stance.activeKit, true), out main);
            if (drawn && !wasDrawn)
                PlaytestEvents.Raise("items.drawn", ("item", main.def), ("kit", stance.activeKit), ("twoHanded", stance.twoHanded));
            wasDrawn = drawn;
        }

        static bool Worn(string slot) => !string.IsNullOrEmpty(slot) && !slot.StartsWith("pack:", StringComparison.Ordinal);

        // ---- Input ----

        void Update()
        {
            if (session == null || !session.IsConnected) { if (open) Close(); return; }
            // Items whose ground wasn't all streamed in yet are placed again
            // until it is (hidden while none of it is).
            foreach (var drop in grounded.Values) if (!drop.settled && drop.shown != null) Place(drop);
            // Pictures of carried items, drawn once each, before the screen opens.
            var library = StaticVoidCharacters.Library;
            if (library != null)
                foreach (var item in Items)
                    if (item.owner == Me && !string.IsNullOrEmpty(Me)) StaticVoidItemModels.Thumbnail(library, item.def);
            if (player == null) player = FindObjectOfType<StaticVoidFirstPerson>();
            if (rebinding != null) return;
            if (open && Input.GetKeyDown(KeyCode.Escape)) { Close(); return; }
            if (Input.GetKeyDown(KeyFor("inventory"))) { if (open) Close(); else Open(); return; }
            var haveStance = TryStance(out var stance);
            if (Input.GetKeyDown(KeyFor("pickUp")) && TryNearest(out var nearest)) session.PickUp(nearest.id);
            if (Input.GetKeyDown(KeyFor("drawHolster"))) session.SetDrawn(!(haveStance && stance.drawn));
            // Swapping never draws: a holstered kit stays holstered.
            if (Input.GetKeyDown(KeyFor("swapKit"))) session.SetKit(haveStance && stance.activeKit == 1 ? 0 : 1);
            if (Input.GetKeyDown(KeyFor("grip"))) session.SetGrip(!(haveStance && stance.twoHanded));
            if (Input.GetKeyDown(KeyFor("drop")) && TryMine(KitSlot(haveStance ? stance.activeKit : 0, true), out var weapon))
                session.DropItem(weapon.id);
        }

        void Open()
        {
            open = true;
            selected = null;
            Cursor.lockState = CursorLockMode.None;
            Cursor.visible = true;
            if (player != null) player.look = false;
        }

        // The pointer stays released: the game recaptures it on its own click.
        void Close()
        {
            open = false;
            selected = rebinding = null;
            if (player != null) player.look = true;
        }

        // ---- In hand ----

        void LateUpdate()
        {
            if (view == null && session != null) view = session.GetComponent<StaticVoidReplicatedMovement>();
            var wanted = new HashSet<string>();
            foreach (var stance in frame?.stances ?? Array.Empty<StaticVoidStanceState>())
            {
                var local = stance.identity == Me;
                Transform anchor = null;
                // A game's characters draw held items themselves, from the item
                // ids: the rig's viewmodel in first person, its sockets on others.
                if (local && Camera.main != null && Camera.main.TryGetComponent<StaticVoidViewModel>(out var arms) && arms.enabled) continue;
                if (!local && StaticVoidCharacters.Find(StaticVoidCharacters.Player, stance.identity) != null) continue;
                if (local) anchor = Camera.main != null ? Camera.main.transform : player != null ? player.transform : null;
                else if (view != null) view.TryAvatar(stance.identity, out anchor);
                if (anchor == null) continue;
                foreach (var main in new[] { true, false })
                {
                    if (!TryHeld(stance.identity, KitSlot(stance.activeKit, main), out var item)) continue;
                    // Holstered weapons stay equipped: others see them on the back;
                    // in first person they are out of view.
                    if (!stance.drawn && (local || !main)) continue;
                    var key = stance.identity + "|" + (main ? "main" : "off");
                    wanted.Add(key);
                    if (!held.TryGetValue(key, out var entry) || entry.shown == null || entry.def != item.def)
                    {
                        if (entry.shown != null) Destroy(entry.shown);
                        entry = (Block("Static Void Held " + item.def, item.def, false), item.def);
                        held[key] = entry;
                    }
                    var t = entry.shown.transform;
                    if (t.parent != anchor) t.SetParent(anchor, false);
                    Pose(t, local, main, stance.drawn, stance.twoHanded);
                }
            }
            var stale = new List<string>();
            foreach (var key in held.Keys) if (!wanted.Contains(key)) stale.Add(key);
            foreach (var key in stale) { if (held[key].shown != null) Destroy(held[key].shown); held.Remove(key); }
        }

        bool TryHeld(string owner, string slot, out StaticVoidItemState item)
        {
            foreach (var candidate in Items)
                if (candidate.owner == owner && candidate.slot == slot) { item = candidate; return true; }
            item = default(StaticVoidItemState);
            return false;
        }

        // Placeholder poses for games without characters: blades point forward
        // and up from the hand that holds them.
        static void Pose(Transform t, bool local, bool main, bool drawn, bool twoHanded)
        {
            if (!drawn)
            {
                t.localPosition = new Vector3(0, .15f, -.35f);
                t.localRotation = Quaternion.Euler(-60, 0, 45);
                return;
            }
            var side = twoHanded ? .12f : main ? 1f : -1f;
            if (local)
            {
                t.localPosition = new Vector3(twoHanded ? .12f : .32f * side, -.32f, .62f);
                t.localRotation = Quaternion.Euler(twoHanded ? -35 : -20, 0, twoHanded ? 0 : -8 * side);
            }
            else
            {
                t.localPosition = new Vector3(twoHanded ? .1f : .45f * side, .05f, .3f);
                t.localRotation = Quaternion.Euler(-30, 0, 0);
            }
        }

        // ---- Drawing ----

        GameObject Block(string label, string def, bool lying)
        {
            var info = catalog.Find(def);
            var length = info != null ? Mathf.Clamp(info.length, .1f, 3f) : .5f;
            var width = info != null ? Mathf.Clamp(info.width, .02f, 1f) : .12f;
            var block = GameObject.CreatePrimitive(PrimitiveType.Cube);
            Destroy(block.GetComponent<Collider>());
            block.name = label;
            block.transform.SetParent(lying ? transform : null, true);
            // The blade, haft or body runs along local Z when held, X when lying.
            var child = block.transform;
            child.localScale = lying ? new Vector3(length, width, width * 2) : new Vector3(width, width * 2, length);
            var flat = Resources.Load<Material>("StaticVoidFloor");
            if (flat != null)
            {
                var renderer = block.GetComponent<MeshRenderer>();
                renderer.sharedMaterial = flat;
                var tint = new MaterialPropertyBlock();
                tint.SetColor("_Color", catalog.ColorOf(def));
                renderer.SetPropertyBlock(tint);
            }
            return block;
        }

        // ---- On the ground ----

        // Art is drawn a little larger than in hand so it reads at a glance,
        // and never shorter than half a cell.
        const float DropScale = 1.25f, DropMinLength = .5f, DropLift = .02f;

        sealed class Drop
        {
            public GameObject shown;
            public string def;
            /// The art's size (or the block's), and its scale on the ground.
            public Vector3 size;
            public float scale = 1;
            /// settled: placed on ground that was all loaded, so it stays put.
            public bool art, settled;
            public double x, z;
            public float yaw;
        }

        Drop MakeDrop(string def)
        {
            var drop = new Drop { def = def };
            var model = StaticVoidItemModels.Create(StaticVoidCharacters.Library, def, "Static Void Item " + def, 0, out var size);
            if (model != null)
            {
                model.transform.SetParent(transform, false);
                var longest = Mathf.Max(size.x, size.y, size.z, .01f);
                drop.scale = Mathf.Clamp(Mathf.Max(DropScale, DropMinLength / longest), DropScale, 3f);
                model.transform.localScale = Vector3.one * drop.scale;
                drop.shown = model;
                drop.size = size;
                drop.art = true;
            }
            else
            {
                // No art for it: the coloured block, its size in its own scale.
                drop.shown = Block("Static Void Item " + def, def, true);
                drop.size = drop.shown.transform.localScale;
            }
            drop.shown.SetActive(false);
            return drop;
        }

        /// Lay an item on the ground the world streamed in: flat side down, its
        /// long side at a steady turn per item (so a row of items doesn't look
        /// stamped), tilted with the slope under it and resting on its highest
        /// point, so it neither floats nor sinks into a hillside. Inside a
        /// tower it lies on the tower's ground floor. Hidden until the ground
        /// under it is loaded.
        void Place(Drop drop)
        {
            var flat = Quaternion.Euler(0, drop.yaw, 0);
            Vector3 along = flat * Vector3.forward, across = flat * Vector3.right;
            var normal = Vector3.up;
            var lengthwise = along;
            float ground = 0;
            var settled = true;
            if (world != null)
            {
                var column = world.Column(StaticVoidWalk.CellOf(drop.x), StaticVoidWalk.CellOf(drop.z));
                if (column != null) ground = (float)column.Base;
                else if (!world.TryGround(drop.x, drop.z, out ground)) { drop.settled = false; drop.shown.SetActive(false); return; }
                else
                {
                    settled = false;
                    var reach = Mathf.Max(Mathf.Max(drop.size.x, drop.size.y, drop.size.z) * .5f * drop.scale, .25f);
                    if (Sample(drop.x, drop.z, along, reach, out var a0, out var a1) && Sample(drop.x, drop.z, across, reach, out var c0, out var c1))
                    {
                        var lengthDir = along * (2 * reach) + Vector3.up * (a1 - a0);
                        var acrossDir = across * (2 * reach) + Vector3.up * (c1 - c0);
                        normal = Vector3.Cross(lengthDir, acrossDir).normalized;
                        if (normal.y < 0) normal = -normal;
                        lengthwise = Vector3.ProjectOnPlane(lengthDir, normal).normalized;
                        ground = Mathf.Max(ground, (a0 + a1) * .5f, (c0 + c1) * .5f);
                        settled = true;
                    }
                }
            }
            var rotation = StaticVoidItemModels.Lay(drop.size, lengthwise, normal);
            var rest = StaticVoidItemModels.Reach(drop.size, rotation, drop.art ? drop.scale : 1, normal) + DropLift;
            var local = new Vector3((float)drop.x, ground, (float)drop.z) + normal * rest;
            var t = drop.shown.transform;
            if (world != null) t.SetPositionAndRotation(world.transform.TransformPoint(local), world.transform.rotation * rotation);
            else t.SetPositionAndRotation(local, rotation);
            drop.settled = settled;
            drop.shown.SetActive(true);
        }

        // Ground heights a distance either side of a point along a direction.
        bool Sample(double x, double z, Vector3 direction, float distance, out float before, out float after)
        {
            after = 0;
            return world.TryGround(x - direction.x * distance, z - direction.z * distance, out before) &&
                   world.TryGround(x + direction.x * distance, z + direction.z * distance, out after);
        }

        void ClearGround()
        {
            foreach (var pair in grounded) if (pair.Value.shown != null) Destroy(pair.Value.shown);
            grounded.Clear();
        }

        internal static int Hash(string s)
        {
            unchecked
            {
                var h = 17;
                foreach (var c in s) h = h * 31 + c;
                return h & 0x7fffffff;
            }
        }

        // ---- Screen ----

        const float Cell = 58, Gap = 6;

        void OnGUI()
        {
            if (session == null || !session.IsConnected) return;
            if (rebinding != null && Event.current.type == EventType.KeyDown && Event.current.keyCode != KeyCode.None)
            {
                if (Event.current.keyCode != KeyCode.Escape) Rebind(rebinding, Event.current.keyCode);
                rebinding = null;
                Event.current.Use();
            }
            if (!open) { if (!hidden) Hud(); return; }
            var width = Mathf.Min(760, Screen.width - 24);
            var height = Mathf.Min(520, Screen.height - 24);
            var area = new Rect((Screen.width - width) / 2, (Screen.height - height) / 2, width, height);
            pointed = null;
            GUI.Box(area, "Equipment");
            GUILayout.BeginArea(new Rect(area.x + 12, area.y + 24, area.width - 24, area.height - 36));
            scroll = GUILayout.BeginScrollView(scroll);
            GUILayout.BeginHorizontal();
            GUILayout.BeginVertical(GUILayout.Width(330));
            Armour();
            GUILayout.Space(8);
            Kits();
            Quick();
            GUILayout.EndVertical();
            GUILayout.BeginVertical();
            GUILayout.Label("Backpack");
            Backpack();
            GUILayout.Space(8);
            Selection();
            GUILayout.Space(8);
            Controls();
            GUILayout.EndVertical();
            GUILayout.EndHorizontal();
            GUILayout.EndScrollView();
            GUILayout.EndArea();
            if (pointed != null && Event.current.type == EventType.Repaint) Tooltip(Event.current.mousePosition, pointed);
        }

        // The item the pointer is over this pass.
        string pointed;

        // What an item is and does, by the pointer and all on the screen.
        void Tooltip(Vector2 at, string id)
        {
            if (!TryOwned(id, out var item)) return;
            var content = new GUIContent(string.Join("\n", Words(item).ToArray()));
            var style = new GUIStyle(GUI.skin.box) { alignment = TextAnchor.UpperLeft, wordWrap = true, padding = new RectOffset(10, 10, 8, 8) };
            var width = Mathf.Min(280, Screen.width - 8, style.CalcSize(content).x + 1);
            var height = style.CalcHeight(content, width);
            var r = new Rect(at.x + 16, at.y + 12, width, height);
            if (r.xMax > Screen.width - 4) r.x = Mathf.Max(4, at.x - 10 - width);
            r.y = Mathf.Clamp(r.y, 4, Mathf.Max(4, Screen.height - height - 4));
            // The skin's box lets the slots behind it show through.
            var old = GUI.color;
            GUI.color = new Color(.07f, .08f, .1f, .96f);
            GUI.DrawTexture(r, Texture2D.whiteTexture);
            GUI.color = old;
            GUI.Box(r, content, style);
        }

        List<string> Words(StaticVoidItemState item) =>
            QuickWords.Tooltip(catalog.Name(item), catalog.Find(item.def), Charge(item));

        QuickSlot Charge(StaticVoidItemState item) => bar != null ? bar.Look(item.slot, item) : new QuickSlot { id = item.id, def = item.def };

        // The quick slots, with the key that uses each.
        void Quick()
        {
            if (catalog.quickSlots.Length == 0) return;
            GUILayout.Label("Quick slots");
            var row = GUILayoutUtility.GetRect(catalog.quickSlots.Length * (Cell + Gap), Cell + 16);
            for (var i = 0; i < catalog.quickSlots.Length; i++)
            {
                var r = new Rect(row.x + i * (Cell + Gap), row.y + 15, Cell, Cell);
                GUI.Label(new Rect(r.x, row.y, Cell, 15), QuickWords.Key(KeyFor(QuickAction(i)).ToString()));
                SlotButton(r, catalog.quickSlots[i]);
            }
        }

        void Hud()
        {
            var lines = new List<string>();
            foreach (var pair in gained) if (pair.Value.until > Time.unscaledTime) lines.Add("+" + pair.Value.units + " " + catalog.Name(pair.Key));
            var eyes = Camera.main != null ? Camera.main.transform : player != null ? player.transform : null;
            if (gather != KeyCode.None && eyes != null && TryNode(eyes.forward, out var node)) lines.Add(gather + ": gather " + catalog.Name(node.item));
            if (TryNearest(out var nearest)) lines.Add(KeyFor("pickUp") + ": pick up " + catalog.Name(nearest));
            if (TryStance(out var stance) && (TryMine(KitSlot(stance.activeKit, true), out _) || TryMine(KitSlot(stance.activeKit, false), out _)))
                lines.Add("Kit " + (stance.activeKit + 1) + (stance.drawn ? " drawn" : " holstered") +
                    "   " + KeyFor("drawHolster") + ": " + (stance.drawn ? "holster" : "draw") + "   " + KeyFor("swapKit") + ": swap kit");
            if (frame != null) lines.Add(KeyFor("inventory") + ": equipment");
            if (lines.Count == 0) return;
            var text = string.Join("\n", lines);
            var h = 22 * lines.Count + 8;
            GUI.Box(new Rect(Screen.width / 2f - 200, Screen.height - h - 16 - (bar != null ? bar.Height : 0), 400, h), text);
        }

        void Armour()
        {
            GUILayout.Label("Worn");
            var columns = 1; var rows = 1;
            foreach (var s in catalog.equipmentSlots)
                if (s != null) { columns = Mathf.Max(columns, s.column + 1); rows = Mathf.Max(rows, s.row + 1); }
            var grid = GUILayoutUtility.GetRect(columns * (Cell + Gap), rows * (Cell + Gap + 14));
            foreach (var s in catalog.equipmentSlots)
            {
                if (s == null || string.IsNullOrEmpty(s.slot)) continue;
                var r = new Rect(grid.x + s.column * (Cell + Gap), grid.y + s.row * (Cell + Gap + 14) + 14, Cell, Cell);
                GUI.Label(new Rect(r.x, r.y - 15, Cell + Gap, 15), string.IsNullOrEmpty(s.label) ? s.slot : s.label);
                SlotButton(r, s.slot);
            }
        }

        void Kits()
        {
            var haveStance = TryStance(out var stance);
            for (uint kit = 0; kit < 2; kit++)
            {
                var active = haveStance ? stance.activeKit == kit : kit == 0;
                GUILayout.BeginHorizontal();
                GUILayout.Label("Kit " + (kit + 1) + (active ? (haveStance && stance.drawn ? "  (active, drawn)" : "  (active, holstered)") : ""));
                if (!active && GUILayout.Button("Make active", GUILayout.Width(100))) session.SetKit((int)kit);
                GUILayout.EndHorizontal();
                var row = GUILayoutUtility.GetRect(2 * (Cell + Gap) + 140, Cell + 16);
                GUI.Label(new Rect(row.x, row.y, Cell, 15), "Main");
                GUI.Label(new Rect(row.x + Cell + Gap, row.y, Cell, 15), "Off");
                SlotButton(new Rect(row.x, row.y + 15, Cell, Cell), KitSlot(kit, true));
                SlotButton(new Rect(row.x + Cell + Gap, row.y + 15, Cell, Cell), KitSlot(kit, false));
                if (active)
                {
                    var x = row.x + 2 * (Cell + Gap);
                    if (GUI.Button(new Rect(x, row.y + 15, 130, 26), haveStance && stance.drawn ? "Holster" : "Draw"))
                        session.SetDrawn(!(haveStance && stance.drawn));
                    var twoHanded = haveStance && ((stance.gripMask >> (int)kit) & 1) == 1;
                    if (GUI.Button(new Rect(x, row.y + 15 + 30, 130, 26), twoHanded ? "Grip: two hands" : "Grip: one hand"))
                        session.SetGrip(!twoHanded);
                }
            }
        }

        void Backpack()
        {
            var columns = catalog.backpackColumns;
            var rows = (catalog.backpackSize + columns - 1) / columns;
            var grid = GUILayoutUtility.GetRect(columns * (Cell + Gap), rows * (Cell + Gap));
            for (var i = 0; i < catalog.backpackSize; i++)
                SlotButton(new Rect(grid.x + (i % columns) * (Cell + Gap), grid.y + (i / columns) * (Cell + Gap), Cell, Cell), "pack:" + i);
        }

        // Click an item to pick it up in the cursor, then click where it goes.
        // The server swaps with whatever is there, or refuses if it doesn't fit.
        void SlotButton(Rect r, string slot)
        {
            var filled = TryMine(slot, out var item);
            var chosen = filled && item.id == selected;
            var old = GUI.color;
            GUI.color = chosen ? new Color(1f, .9f, .4f, 1f) : Color.white;
            var clicked = GUI.Button(r, GUIContent.none);
            GUI.color = old;
            if (filled)
            {
                Picture(new Rect(r.x + 6, r.y + 6, r.width - 12, r.height - 26), item.def);
                GUI.Label(new Rect(r.x + 2, r.yMax - 19, r.width - 4, 18), catalog.Name(item.def));
                if (item.amount > 0) GUI.Label(new Rect(r.x + 4, r.y + 2, r.width - 6, 18), item.amount.ToString());
                var charge = Charge(item);
                if (charge.counted) GUI.Label(new Rect(r.x + 4, r.y + (item.amount > 0 ? 18 : 2), r.width - 6, 18), charge.charges + "/" + charge.max);
                if (r.Contains(Event.current.mousePosition)) pointed = item.id;
            }
            if (!clicked) return;
            if (selected == null) { if (filled) selected = item.id; return; }
            if (chosen) { selected = null; return; }
            session.MoveItem(selected, slot);
            selected = null;
        }

        // The item's own art where the game has some, else its colour.
        internal void Picture(Rect r, string def)
        {
            var picture = StaticVoidItemModels.Cached(StaticVoidCharacters.Library, def);
            if (picture != null) { GUI.DrawTexture(r, picture, ScaleMode.ScaleToFit, true); return; }
            var tint = GUI.color;
            GUI.color = catalog.ColorOf(def);
            GUI.DrawTexture(r, Texture2D.whiteTexture);
            GUI.color = tint;
        }

        void Selection()
        {
            if (selected == null || !TryOwned(selected, out var item))
            {
                GUILayout.Label("Click an item, then the slot to put it in.");
                return;
            }
            GUILayout.BeginHorizontal();
            // The words are here too, for a screen with no pointer to hover with.
            GUILayout.Label(string.Join("\n", Words(item).ToArray()));
            if (GUILayout.Button("Drop", GUILayout.Width(90))) { session.DropItem(item.id); selected = null; }
            GUILayout.EndHorizontal();
        }

        void Controls()
        {
            GUILayout.Label("Controls (click to change)");
            foreach (var action in Actions)
            {
                if (!Used(action)) continue;
                GUILayout.BeginHorizontal();
                GUILayout.Label(Label(action), GUILayout.Width(150));
                var text = rebinding == action ? "Press a key…" : KeyFor(action).ToString();
                if (GUILayout.Button(text, GUILayout.Width(120))) rebinding = action;
                GUILayout.EndHorizontal();
            }
        }

        static string Label(string action)
        {
            switch (action)
            {
                case "inventory": return "Equipment screen";
                case "pickUp": return "Pick up";
                case "drawHolster": return "Draw / holster";
                case "swapKit": return "Swap kit";
                case "grip": return "Change grip";
                case "drop": return "Drop weapon";
                default: return action.StartsWith("quick", StringComparison.Ordinal) ? "Use quick slot " + action.Substring(5) : action;
            }
        }
    }
}
