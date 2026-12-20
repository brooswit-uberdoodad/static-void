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
        /// and the size of the placeholder drawn on the ground and in hand.
        [Serializable]
        public sealed class Item
        {
            public string id, name, color;
            public float length = .7f, width = .08f;
        }

        /// A default key for an action: inventory, pickUp, drawHolster,
        /// swapKit, grip or drop. Players can rebind each on the screen.
        [Serializable]
        public sealed class Key
        {
            public string action, key;
        }

        public Slot[] equipmentSlots = Array.Empty<Slot>();
        public int backpackSize = 24, backpackColumns = 6;
        public Item[] items = Array.Empty<Item>();
        public Key[] keys = Array.Empty<Key>();

        public static StaticVoidItemCatalog Parse(string json)
        {
            var catalog = string.IsNullOrEmpty(json) ? new StaticVoidItemCatalog() : JsonUtility.FromJson<StaticVoidItemCatalog>(json);
            catalog = catalog ?? new StaticVoidItemCatalog();
            catalog.equipmentSlots = catalog.equipmentSlots ?? Array.Empty<Slot>();
            catalog.items = catalog.items ?? Array.Empty<Item>();
            catalog.keys = catalog.keys ?? Array.Empty<Key>();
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

        public Color ColorOf(string id)
        {
            var item = Find(id);
            return item != null && ColorUtility.TryParseHtmlString(item.color, out var c) ? c : new Color(.7f, .7f, .7f, 1f);
        }
    }

    /// Items on the client: ground items drawn where they lie, "pick up" when
    /// one is in reach, the equipment screen (armour slots, two weapon kits,
    /// the backpack), keys to draw or holster the active kit and swap kits,
    /// and a placeholder in hand for whatever each player has drawn (in first
    /// person for this player, on the capsule for others). Everything shown
    /// comes from the server's item frames; every action is a request the
    /// server may refuse, so the screen never moves an item itself.
    ///
    /// Raises playtest events from what the server confirmed (no identities):
    /// items.pickedUp, items.equipped, items.drawn, items.used, items.dropped,
    /// items.takenByOther (an item this player dropped was picked up or worn by
    /// another player).
    public sealed class StaticVoidInventory : MonoBehaviour
    {
        public const float ReachCells = 1.5f;
        public static readonly string[] Actions = { "inventory", "pickUp", "drawHolster", "swapKit", "grip", "drop" };
        static readonly Dictionary<string, KeyCode> Defaults = new Dictionary<string, KeyCode>
        {
            { "inventory", KeyCode.I }, { "pickUp", KeyCode.E }, { "drawHolster", KeyCode.F },
            { "swapKit", KeyCode.Q }, { "grip", KeyCode.V }, { "drop", KeyCode.G },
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
        }

        readonly Dictionary<string, KeyCode> keys = new Dictionary<string, KeyCode>();
        readonly Dictionary<string, GameObject> grounded = new Dictionary<string, GameObject>();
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
        uint lastActionSeq;
        bool haveActionSeq;

        public bool IsOpen => open;

        void OnEnable()
        {
            LoadKeys();
            if (session == null) return;
            session.ItemsChanged += Apply;
            session.StateChanged += Snapshot;
            if (session.Items != null) Apply(session.Items);
        }

        void OnDisable()
        {
            if (session != null)
            {
                session.ItemsChanged -= Apply;
                session.StateChanged -= Snapshot;
            }
            Close();
            Clear(grounded);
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
            foreach (var action in Actions)
                if (TryKey(PlayerPrefs.GetString(PrefsPrefix + action, ""), out var code)) keys[action] = code;
        }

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
                if (other != action && KeyFor(other) == code)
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

        bool TryMine(string slot, out StaticVoidItemState item)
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
            foreach (var item in Items)
            {
                if (!item.OnGround) continue;
                var d = (item.x - x) * (item.x - x) + (item.z - z) * (item.z - z);
                if (d <= ReachCells * ReachCells && d < best) { best = d; nearest = item; }
            }
            return best < double.MaxValue;
        }

        void Apply(StaticVoidItemsFrame next)
        {
            if (next == null || next.items == null) { frame = null; last.Clear(); Clear(grounded); return; }
            frame = next;
            Notice(next);
            var present = new HashSet<string>();
            foreach (var item in next.items)
            {
                if (!item.OnGround || string.IsNullOrEmpty(item.id)) continue;
                present.Add(item.id);
                if (!grounded.TryGetValue(item.id, out var shown) || shown == null)
                    grounded[item.id] = shown = Block("Static Void Item " + item.def, item.def, true);
                shown.transform.position = Ground(item.x, item.z, .06f);
                // A steady turn per item so a row of items doesn't look stamped.
                shown.transform.rotation = Quaternion.Euler(0, (Hash(item.id) % 180), 0);
            }
            var stale = new List<string>();
            foreach (var key in grounded.Keys) if (!present.Contains(key)) stale.Add(key);
            foreach (var key in stale) { if (grounded[key] != null) Destroy(grounded[key]); grounded.Remove(key); }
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
            last.Clear();
            foreach (var pair in now) last[pair.Key] = pair.Value;
            var main = default(StaticVoidItemState);
            var drawn = TryStance(out var stance) && stance.drawn && TryMine(KitSlot(stance.activeKit, true), out main);
            if (drawn && !wasDrawn)
                PlaytestEvents.Raise("items.drawn", ("item", main.def), ("kit", stance.activeKit), ("twoHanded", stance.twoHanded));
            wasDrawn = drawn;
        }

        static bool Worn(string slot) => !string.IsNullOrEmpty(slot) && !slot.StartsWith("pack:", StringComparison.Ordinal);

        // A primary action the server accepted while a weapon from a kit was drawn.
        void Snapshot(StaticVoidRoomSnapshot snapshot)
        {
            foreach (var p in snapshot?.players ?? Array.Empty<StaticVoidPlayerState>())
            {
                if (p.identity != Me || string.IsNullOrEmpty(Me)) continue;
                if (haveActionSeq && p.actionSeq != lastActionSeq && TryStance(out var stance) && stance.drawn &&
                    TryMine(KitSlot(stance.activeKit, true), out var weapon))
                    PlaytestEvents.Raise("items.used", ("item", weapon.def), ("twoHanded", stance.twoHanded));
                lastActionSeq = p.actionSeq;
                haveActionSeq = true;
                return;
            }
            haveActionSeq = false;
        }

        // ---- Input ----

        void Update()
        {
            if (session == null || !session.IsConnected) { if (open) Close(); return; }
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

        // Placeholder poses until the rig's grip sockets arrive: blades point
        // forward and up from the hand that holds them.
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

        Vector3 Ground(double x, double z, float lift)
        {
            float ground = 0;
            if (world != null && !world.TryGround(x, z, out ground)) ground = 0;
            var local = new Vector3((float)x, ground + lift, (float)z);
            return world != null ? world.transform.TransformPoint(local) : local;
        }

        static int Hash(string s)
        {
            unchecked
            {
                var h = 17;
                foreach (var c in s) h = h * 31 + c;
                return h & 0x7fffffff;
            }
        }

        static void Clear(Dictionary<string, GameObject> shown)
        {
            foreach (var pair in shown) if (pair.Value != null) Destroy(pair.Value);
            shown.Clear();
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
            if (!open) { Hud(); return; }
            var width = Mathf.Min(760, Screen.width - 24);
            var height = Mathf.Min(520, Screen.height - 24);
            var area = new Rect((Screen.width - width) / 2, (Screen.height - height) / 2, width, height);
            GUI.Box(area, "Equipment");
            GUILayout.BeginArea(new Rect(area.x + 12, area.y + 24, area.width - 24, area.height - 36));
            scroll = GUILayout.BeginScrollView(scroll);
            GUILayout.BeginHorizontal();
            GUILayout.BeginVertical(GUILayout.Width(330));
            Armour();
            GUILayout.Space(8);
            Kits();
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
        }

        void Hud()
        {
            var lines = new List<string>();
            if (TryNearest(out var nearest)) lines.Add(KeyFor("pickUp") + ": pick up " + catalog.Name(nearest.def));
            if (TryStance(out var stance) && (TryMine(KitSlot(stance.activeKit, true), out _) || TryMine(KitSlot(stance.activeKit, false), out _)))
                lines.Add("Kit " + (stance.activeKit + 1) + (stance.drawn ? " drawn" : " holstered") +
                    "   " + KeyFor("drawHolster") + ": " + (stance.drawn ? "holster" : "draw") + "   " + KeyFor("swapKit") + ": swap kit");
            if (frame != null) lines.Add(KeyFor("inventory") + ": equipment");
            if (lines.Count == 0) return;
            var text = string.Join("\n", lines);
            var h = 22 * lines.Count + 8;
            GUI.Box(new Rect(Screen.width / 2f - 200, Screen.height - h - 16, 400, h), text);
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
                var swatch = new Rect(r.x + 6, r.y + 6, r.width - 12, r.height - 26);
                var tint = GUI.color;
                GUI.color = catalog.ColorOf(item.def);
                GUI.DrawTexture(swatch, Texture2D.whiteTexture);
                GUI.color = tint;
                GUI.Label(new Rect(r.x + 2, r.yMax - 19, r.width - 4, 18), catalog.Name(item.def));
            }
            if (!clicked) return;
            if (selected == null) { if (filled) selected = item.id; return; }
            if (chosen) { selected = null; return; }
            session.MoveItem(selected, slot);
            selected = null;
        }

        void Selection()
        {
            if (selected == null || !TryOwned(selected, out var item))
            {
                GUILayout.Label("Click an item, then the slot to put it in.");
                return;
            }
            GUILayout.BeginHorizontal();
            GUILayout.Label(catalog.Name(item.def));
            if (GUILayout.Button("Drop", GUILayout.Width(90))) { session.DropItem(item.id); selected = null; }
            GUILayout.EndHorizontal();
        }

        void Controls()
        {
            GUILayout.Label("Controls (click to change)");
            foreach (var action in Actions)
            {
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
                default: return action;
            }
        }
    }
}
