using System;
using UnityEngine;

namespace StaticVoid
{
    /// The quick slots on screen: up to four usable items in a row at the bottom
    /// middle, each with its key, its picture, how many charges it has, how long
    /// a charge takes and how long until the next one. The slots are the game's
    /// (StaticVoidItemCatalog.quickSlots) and apart from both weapon kits.
    ///
    /// It only shows and asks. What is in a slot and what it has left come from
    /// the server's frames, a countdown runs to the server's own deadline
    /// (QuickSlots), and a key press only raises Pressed for the game to send:
    /// nothing here uses up a charge or starts a recharge.
    ///
    /// What is in a quick slot is used with the off hand. While that is taken (a
    /// drawn kit with something in it, or a weapon held in both hands) the slots
    /// are dimmed and say so, but a press is still sent: the server has the last
    /// word, and its answer is what the line over the bar says.
    ///
    /// Keys do nothing while the equipment screen is open or a key is being
    /// bound there, while a text field has the keyboard, before the server has
    /// let this player in, and whenever the game says so (Blocked).
    public sealed class StaticVoidQuickBar : MonoBehaviour
    {
        const float Cell = 62, Gap = 6, Under = 16, Margin = 12;
        const float SaidSeconds = 1.8f;

        /// A quick slot's key was pressed on something with a charge to use:
        /// which slot from 0, and what is in it. The game sends the request.
        public static event Action<int, StaticVoidItemState> Pressed;

        /// The server turned a press down: which item, and why
        /// (StaticVoidUseAnswer). Nothing was used up.
        public static event Action<string, string> Refused;

        /// The game's own reasons not to listen just now, such as a panel of its
        /// own being open or the player being down.
        public static Func<bool> Blocked;

        public StaticVoidInventory inventory;
        readonly QuickSlots quick = new QuickSlots();
        StaticVoidCondition[] conditions = Array.Empty<StaticVoidCondition>();
        string said;
        float saidUntil;
        // What the last press was for.
        string pressedSlot, pressedId, pressedDef;

        internal static void Attach(StaticVoidInventory inventory)
        {
            if (inventory.GetComponent<StaticVoidQuickBar>() != null) return;
            var bar = inventory.gameObject.AddComponent<StaticVoidQuickBar>();
            // AddComponent enables it at once; enable it again once wired.
            bar.enabled = false;
            bar.inventory = inventory;
            inventory.bar = bar;
            bar.enabled = true;
        }

        StaticVoidRoomSession heard;

        void OnEnable()
        {
            heard = Session;
            if (heard == null) return;
            heard.ChargesChanged += Apply;
            heard.UseAnswered += Apply;
            heard.ConditionsChanged += Apply;
            // What was said before this listened, the time as it was then.
            quick.Apply(new StaticVoidChargesFrame { roomId = heard.RoomId, rows = heard.Charges });
            quick.Answer(heard.UseAnswer, heard.UseAnsweredAt);
            conditions = heard.Conditions;
        }

        void OnDisable()
        {
            if (heard == null) return;
            heard.ChargesChanged -= Apply;
            heard.UseAnswered -= Apply;
            heard.ConditionsChanged -= Apply;
            heard = null;
        }

        /// The server's time, from its answers.
        internal ServerClock Clock => quick.clock;

        StaticVoidRoomSession Session => inventory != null ? inventory.session : null;

        string[] Slots => inventory != null ? inventory.catalog.quickSlots : Array.Empty<string>();

        /// How much of the bottom of the screen it takes, 0 while it isn't shown.
        public float Height => Shown ? Cell + Under + Margin : 0;

        bool Shown => isActiveAndEnabled && Slots.Length > 0 && Session != null && Session.IsConnected && Session.Items != null;

        /// The charges the server sent, or null once the connection is gone.
        public void Apply(StaticVoidChargesFrame frame) => quick.Apply(frame);

        /// The server's answer to this player's last press, and its time.
        public void Apply(StaticVoidUseAnswer answer)
        {
            if (!quick.Answer(answer, Time.realtimeSinceStartupAsDouble) || pressedDef == null || inventory == null) return;
            var now = Look(pressedSlot, new StaticVoidItemState { id = pressedId, def = pressedDef });
            var line = QuickWords.Refused(answer.answer, inventory.catalog.Name(pressedDef), now);
            if (line == null) return;
            Say(line);
            Refused?.Invoke(pressedDef, answer.answer);
        }

        /// The conditions on everybody in sight, or null once the connection is
        /// gone. This player's own are listed over the bar.
        public void Apply(StaticVoidConditionsFrame frame) => conditions = frame?.rows ?? Array.Empty<StaticVoidCondition>();

        /// Whether the off hand holds something, so nothing here can be used:
        /// the server's own rule, told from this player's stance and kit.
        public bool OffHandTaken => Session != null && Session.TryStance(Session.Identity, out var stance) && stance.drawn &&
            (stance.twoHanded || inventory.TryMine("kit" + stance.activeKit + ".offHand", out _));

        /// An item's charges as they stand now, wherever it is carried.
        public QuickSlot Look(string slot, StaticVoidItemState item)
        {
            var use = inventory.catalog.Find(item.def);
            return quick.Look(slot, item.id, item.def, use?.charges ?? 0, use?.every ?? 0, Time.realtimeSinceStartupAsDouble);
        }

        bool Listening => Shown && !inventory.ScreenTaken && GUIUtility.keyboardControl == 0 && !(Blocked?.Invoke() ?? false);

        void Update()
        {
            for (var i = 0; i < Slots.Length; i++)
            {
                var key = inventory.KeyFor(StaticVoidInventory.QuickAction(i));
                if (key == KeyCode.None || !Input.GetKeyDown(key) || !Listening) continue;
                if (!inventory.TryMine(Slots[i], out var item)) { Say(QuickWords.Empty(default(QuickSlot), "")); continue; }
                var name = inventory.catalog.Name(item.def);
                var empty = QuickWords.Empty(Look(Slots[i], item), name);
                Say(empty ?? name);
                if (empty != null) continue;
                pressedSlot = Slots[i];
                pressedId = item.id;
                pressedDef = item.def;
                Pressed?.Invoke(i, item);
            }
        }

        /// A line over the bar for a moment, such as why a press did nothing.
        public void Say(string line)
        {
            said = line;
            saidUntil = Time.unscaledTime + SaidSeconds;
        }

        GUIStyle small, big;

        void OnGUI()
        {
            if (!Shown || inventory.ScreenTaken || Event.current.type != EventType.Repaint) return;
            if (small == null)
            {
                small = new GUIStyle(GUI.skin.label) { fontSize = 11, alignment = TextAnchor.UpperCenter, wordWrap = false, clipping = TextClipping.Overflow };
                big = new GUIStyle(GUI.skin.label) { fontSize = 18, fontStyle = FontStyle.Bold, alignment = TextAnchor.MiddleCenter, wordWrap = false, clipping = TextClipping.Overflow };
            }
            var width = Slots.Length * (Cell + Gap) - Gap;
            var x = (Screen.width - width) / 2f;
            var y = Screen.height - Height;
            var taken = OffHandTaken;
            for (var i = 0; i < Slots.Length; i++) Slot(new Rect(x + i * (Cell + Gap), y, Cell, Cell), i, taken);
            Upon(Screen.width / 2f, y - 40);
            if (said == null || Time.unscaledTime >= saidUntil) return;
            Words(new Rect(x - 100, y - 20, width + 200, 18), said, small, TextAnchor.UpperCenter, Color.white);
        }

        // What is on this player, side by side: red for bad, green for good.
        void Upon(float middle, float y)
        {
            if (conditions.Length == 0) return;
            var on = Conditions.On(conditions, CombatEvents.Player(Session.Identity), inventory.catalog.conditions,
                quick.clock.At(Time.realtimeSinceStartupAsDouble), quick.clock.Known);
            float width = 0;
            foreach (var c in on) width += small.CalcSize(new GUIContent(c.line)).x + 14;
            var x = middle - width / 2;
            foreach (var c in on)
            {
                var wide = small.CalcSize(new GUIContent(c.line)).x + 10;
                Fill(new Rect(x, y, wide, 17), c.bad ? new Color(.42f, .1f, .08f, .75f) : new Color(.08f, .3f, .14f, .75f));
                Words(new Rect(x, y + 1, wide, 16), c.line, small, TextAnchor.UpperCenter, Color.white);
                x += wide + 4;
            }
        }

        void Slot(Rect r, int i, bool taken)
        {
            Fill(r, new Color(.05f, .06f, .08f, .62f));
            var key = QuickWords.Key(inventory.KeyFor(StaticVoidInventory.QuickAction(i)).ToString());
            if (inventory.TryMine(Slots[i], out var item))
            {
                var look = Look(Slots[i], item);
                var picture = new Rect(r.x + 8, r.y + 10, r.width - 16, r.height - 16);
                inventory.Picture(picture, item.def);
                // Dark until it is back: all of it with nothing to use, else
                // only a line along the bottom.
                if (!look.Ready) Fill(new Rect(r.x, r.y, r.width, r.height * (1 - look.Progress)), new Color(0, 0, 0, .66f));
                else if (taken) Fill(r, new Color(0, 0, 0, .55f));
                if (look.Ready && look.left > 0) Fill(new Rect(r.x, r.yMax - 3, r.width * look.Progress, 3), new Color(.55f, .8f, 1f, .9f));
                if (taken && look.Ready) Words(r, "hand taken", small, TextAnchor.MiddleCenter, new Color(1f, .8f, .55f));
                if (look.counted)
                {
                    Words(new Rect(r.x, r.y + 1, r.width - 4, 16), look.charges + "/" + look.max, small, TextAnchor.UpperRight,
                        look.Ready ? Color.white : new Color(1f, .6f, .5f));
                    if (look.left > 0 && !look.Ready) Words(r, QuickWords.Time(look.left), big, TextAnchor.MiddleCenter, Color.white);
                    if (look.every > 0)
                        Words(new Rect(r.x - Gap, r.yMax + 1, r.width + 2 * Gap, Under - 2), look.left > 0 && look.Ready
                            ? "+1 in " + QuickWords.Time(look.left) : QuickWords.Length(look.every) + " each", small, TextAnchor.UpperCenter, new Color(.85f, .88f, .92f));
                }
            }
            Words(new Rect(r.x + 4, r.y + 1, r.width, 16), key, small, TextAnchor.UpperLeft, new Color(1f, .9f, .55f));
        }

        static void Fill(Rect r, Color color)
        {
            var old = GUI.color;
            GUI.color = color;
            GUI.DrawTexture(r, Texture2D.whiteTexture);
            GUI.color = old;
        }

        // Text with a dark edge, readable over snow and night alike.
        static void Words(Rect r, string text, GUIStyle style, TextAnchor anchor, Color color)
        {
            style.alignment = anchor;
            var old = GUI.color;
            GUI.color = new Color(0, 0, 0, .8f);
            GUI.Label(new Rect(r.x + 1, r.y + 1, r.width, r.height), text, style);
            GUI.color = color;
            GUI.Label(r, text, style);
            GUI.color = old;
        }
    }
}
