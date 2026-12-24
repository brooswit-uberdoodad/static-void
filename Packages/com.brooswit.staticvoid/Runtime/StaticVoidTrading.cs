using System;
using System.Collections.Generic;
using UnityEngine;

namespace StaticVoid
{
    /// Dealing with a town's shopkeepers and fences: a hint when one is within
    /// reach, and a screen with what they have to sell or would buy, each at its
    /// price now, or why there is nothing to be done about it. Everything on it
    /// comes from the server (StaticVoidRoomSession.Trade), which works each
    /// price out again when a line is taken up, so the screen never moves gold or
    /// goods itself. It closes when the player walks away, or theirs does.
    ///
    /// StaticVoidInventory.Install adds one to each session where the game's items
    /// JSON names traders ({"creatures": ["emberShopkeeper"], "label": "Shop"}).
    /// The game gives it a key, and the numbers of its actions, which share one
    /// sequence with everything else a player does.
    ///
    /// Raises playtest events from what the server confirmed: trade.opened (with
    /// whom), trade.bought and trade.sold (what), once the gold has changed hands.
    public sealed class StaticVoidTrading : MonoBehaviour
    {
        /// How near the server wants them, in cells: to turn to somebody, and to go on dealing.
        public const float ReachCells = 2.5f, StayCells = 3.5f, TallCells = 1.8f;

        /// The key to turn to a trader with, and away again; None for neither.
        public KeyCode key = KeyCode.None;
        /// The next number for something this player does (SendActionIntent).
        public Func<uint> nextSequence;

        public StaticVoidInventory inventory;
        StaticVoidRoomSession session;
        StaticVoidFirstPerson player;
        string trader, label;
        float since;
        Vector2 scroll;
        readonly List<Goods> shown = new List<Goods>();
        // What was last asked for, until the gold in hand says it was done.
        StaticVoidTradeLine asked;
        int goldBefore;
        float askedUntil;
        const float AnswerSeconds = 3f;

        // All there is to say of one thing: a resource by the lot, or a piece of gear.
        sealed class Goods { public string def; public StaticVoidTradeLine first; public readonly List<StaticVoidTradeLine> lots = new List<StaticVoidTradeLine>(); }

        public bool IsOpen => trader != null;

        StaticVoidItemCatalog Catalog => inventory.catalog;
        int Gold => inventory.Carried(Catalog.money);

        void OnDisable()
        {
            Close(false);
            if (session == null) return;
            session.TradeChanged -= Show;
            session.ItemsChanged -= Settle;
            session = null;
        }

        // ---- Who there is to deal with ----

        /// The nearest trader this player could turn to, as far as this client can tell.
        public bool TryTrader(out StaticVoidNpcState nearest, out string called)
        {
            nearest = default(StaticVoidNpcState);
            called = null;
            if (session == null) return false;
            var best = ReachCells;
            foreach (var npc in session.Npcs)
            {
                if (npc.health == 0 || !(Catalog.TraderOf(npc.creature) is StaticVoidItemCatalog.Trader found) || !Near(npc, best, out var distance)) continue;
                best = distance;
                nearest = npc;
                called = string.IsNullOrEmpty(found.label) ? npc.creature : found.label;
            }
            return called != null;
        }

        bool Near(StaticVoidNpcState npc, float within, out float distance)
        {
            distance = float.MaxValue;
            if (!session.TryLocalMotion(out var me)) return false;
            double x = npc.walks ? npc.px : npc.x, z = npc.walks ? npc.pz : npc.z;
            if (npc.walks && Math.Abs(npc.y - me.y) >= TallCells) return false;
            distance = (float)Math.Sqrt((x - me.x) * (x - me.x) + (z - me.z) * (z - me.z));
            return distance <= within;
        }

        bool StillHere()
        {
            foreach (var npc in session.Npcs) if (npc.key == trader) return npc.health > 0 && Near(npc, StayCells, out _);
            return false;
        }

        // ---- Turning to them and away ----

        void Update()
        {
            if (session == null && inventory != null && inventory.session != null)
            {
                session = inventory.session;
                session.TradeChanged += Show;
                session.ItemsChanged += Settle;
            }
            if (session == null || !session.IsConnected) { Close(false); return; }
            if (player == null) player = FindObjectOfType<StaticVoidFirstPerson>();
            if (IsOpen)
            {
                if (inventory.IsOpen || Input.GetKeyDown(KeyCode.Escape) || (key != KeyCode.None && Input.GetKeyDown(key)) || !StillHere()) Close(true);
                return;
            }
            if (key != KeyCode.None && nextSequence != null && !inventory.IsOpen && Input.GetKeyDown(key) && TryTrader(out var found, out var called)) Open(found, called);
        }

        void Open(StaticVoidNpcState found, string called)
        {
            trader = found.key;
            label = called;
            since = Time.unscaledTime;
            shown.Clear();
            scroll = Vector2.zero;
            inventory.hidden = true;
            session.SendTradeWith(nextSequence(), trader);
            Cursor.lockState = CursorLockMode.None;
            Cursor.visible = true;
            if (player != null) player.look = false;
        }

        // The pointer stays released, as after the equipment screen, which keeps it if that is what is up now.
        void Close(bool tell)
        {
            if (!IsOpen) return;
            trader = null;
            askedUntil = 0;
            shown.Clear();
            if (tell && nextSequence != null) session.SendTradeWith(nextSequence(), string.Empty);
            if (inventory != null) inventory.hidden = false;
            if (player != null && (inventory == null || !inventory.IsOpen)) player.look = true;
        }

        // ---- What the server says ----

        void Show(IReadOnlyList<StaticVoidTradeLine> lines)
        {
            if (!IsOpen) return;
            var fresh = shown.Count == 0;
            shown.Clear();
            foreach (var line in lines)
            {
                if (line.trader != trader) continue;
                var goods = shown.Find(g => g.first.what == line.what && g.first.side == line.side);
                if (goods == null) shown.Add(goods = new Goods { def = line.def, first = line });
                goods.lots.Add(line);
            }
            // In the order of the game's items, whatever order they came in.
            foreach (var goods in shown) goods.lots.Sort((a, b) => a.n.CompareTo(b.n));
            shown.Sort((a, b) => a.first.kind != b.first.kind ? (a.first.kind == "resource" ? -1 : 1) :
                a.def != b.def ? Place(a.def).CompareTo(Place(b.def)) : string.CompareOrdinal(a.first.what, b.first.what));
            if (fresh && shown.Count > 0) PlaytestEvents.Raise("trade.opened", ("trader", label));
        }

        int Place(string def)
        {
            for (var i = 0; i < Catalog.items.Length; i++) if (Catalog.items[i] != null && Catalog.items[i].id == def) return i;
            return Catalog.items.Length;
        }

        void Take(StaticVoidTradeLine line)
        {
            if (nextSequence == null) return;
            asked = line;
            goldBefore = Gold;
            askedUntil = Time.unscaledTime + AnswerSeconds;
            session.SendTrade(nextSequence(), line);
        }

        void Settle(StaticVoidItemsFrame frame)
        {
            if (Time.unscaledTime >= askedUntil) return;
            var change = Gold - goldBefore;
            if (asked.Buys ? change >= 0 : change <= 0) return;
            askedUntil = 0;
            PlaytestEvents.Raise(asked.Buys ? "trade.bought" : "trade.sold", ("item", asked.def));
        }

        // ---- Screen ----

        void OnGUI()
        {
            if (session == null || !session.IsConnected || inventory.IsOpen) return;
            if (!IsOpen)
            {
                if (key != KeyCode.None && nextSequence != null && TryTrader(out _, out var called))
                    GUI.Box(new Rect(Screen.width / 2f - 200, Screen.height / 2f + 60, 400, 26), key + ": " + called);
                return;
            }
            var width = Mathf.Min(640, Screen.width - 24);
            var height = Mathf.Min(480, Screen.height - 24);
            var area = new Rect((Screen.width - width) / 2, (Screen.height - height) / 2, width, height);
            GUI.Box(area, label);
            GUILayout.BeginArea(new Rect(area.x + 12, area.y + 24, area.width - 24, area.height - 36));
            GUILayout.BeginHorizontal();
            GUILayout.Label("You have " + Gold + " " + Catalog.Name(Catalog.money));
            GUILayout.FlexibleSpace();
            var leave = GUILayout.Button("Leave", GUILayout.Width(90));
            GUILayout.EndHorizontal();
            scroll = GUILayout.BeginScrollView(scroll);
            StaticVoidTradeLine? taken = null;
            if (shown.Count == 0) GUILayout.Label(Time.unscaledTime < since + 1f ? "..." : "There is nothing to deal in just now.");
            foreach (var goods in shown) if (Row(goods) is StaticVoidTradeLine line) taken = line;
            GUILayout.EndScrollView();
            GUILayout.EndArea();
            // Not before the whole screen is drawn: both change what is on it.
            if (leave) Close(true);
            else if (taken != null) Take(taken.Value);
        }

        const float Picture = 40;

        StaticVoidTradeLine? Row(Goods goods)
        {
            StaticVoidTradeLine? taken = null;
            var first = goods.first;
            var resource = first.kind == "resource";
            GUILayout.BeginHorizontal(GUI.skin.box);
            inventory.Picture(GUILayoutUtility.GetRect(Picture, Picture, GUILayout.Width(Picture)), goods.def);
            GUILayout.BeginVertical(GUILayout.Width(210));
            GUILayout.Label(Catalog.Name(goods.def));
            // The town's need is what moves the price, so it is said beside it.
            GUILayout.Label(!resource ? (first.Buys ? (first.have == 0 ? "sold out" : first.have + " for sale") : "yours") :
                (first.Buys ? (first.have == 0 ? "out of stock" : first.have + " for sale") : "you have " + first.have) + ", " + Need(first.want));
            GUILayout.EndVertical();
            GUILayout.FlexibleSpace();
            foreach (var lot in goods.lots)
            {
                // Something it has none of has no price; a price for what the player hasn't got is only told.
                if (lot.gold == 0) { GUILayout.Label(Why(lot), GUILayout.Width(110)); continue; }
                GUILayout.BeginVertical(GUILayout.Width(88));
                var enabled = GUI.enabled;
                GUI.enabled = enabled && lot.Can && Time.unscaledTime >= askedUntil;
                if (GUILayout.Button((lot.Buys ? "Buy " : "Sell ") + (resource ? lot.n.ToString() : "") + "\n" + lot.gold + " " + Catalog.Name(Catalog.money))) taken = lot;
                GUI.enabled = enabled;
                if (!lot.Can) GUILayout.Label(Why(lot));
                GUILayout.EndVertical();
            }
            GUILayout.EndHorizontal();
            return taken;
        }

        /// What the town makes of a unit now, in words.
        public static string Need(uint want) =>
            want >= 170 ? "badly needed here" : want > 100 ? "short here" : want > 60 ? "enough here" : "plenty here";

        static string Why(StaticVoidTradeLine line)
        {
            switch (line.why)
            {
                case "none": return line.Buys ? "none left" : "you have none";
                case "short of gold": return "not enough gold";
                case "no room": return "no room in your backpack";
                case "town short of gold": return "they can't pay that";
                case "fence full": return "they can't take more";
                case "too few": return "too few to pay for";
                // "being made", "waits for metal": in the server's words.
                default: return line.why;
            }
        }
    }
}
