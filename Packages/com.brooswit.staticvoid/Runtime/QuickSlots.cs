using System;
using System.Collections.Generic;
using System.Linq;

namespace StaticVoid
{
    /// The charges of one usable item, as the server keeps them: when all of
    /// them are back, and how long each takes. It is one saved time and not a
    /// count, so what is left of a recharge is the same after a reload, a
    /// reconnect or a move to another slot, and nothing is written as each
    /// charge comes back. Times are microseconds since the Unix epoch, which a
    /// double holds exactly.
    [Serializable]
    public struct StaticVoidItemCharge
    {
        public string id;
        public int max;
        /// How long each charge takes, and when the last one is back.
        public double every, full;

        /// How many are there now, and how many microseconds until one more is
        /// (0 with all of them there). The server counts the same way.
        public int At(double now, out double left)
        {
            left = 0;
            int most = Math.Max(0, max);
            var wait = full - now;
            if (wait <= 0 || most == 0) return most;
            int missing = every <= 0 ? most : (int)Math.Min(most, Math.Ceiling(wait / every));
            left = every <= 0 ? wait : wait - (missing - 1) * every;
            return most - missing;
        }
    }

    /// The charges of what this player carries, as the server last sent them.
    /// An item with no row has every charge it can.
    [Serializable]
    public sealed class StaticVoidChargesFrame
    {
        public string roomId;
        public StaticVoidItemCharge[] rows;
    }

    /// What the server said of this player's last request to use an item, and its
    /// own time as it said so. It is written again on joining and coming back.
    [Serializable]
    public sealed class StaticVoidUseAnswer
    {
        public const string Hands = "hands", Empty = "empty", Busy = "busy", Held = "held", Silenced = "silenced", Slot = "slot",
            Place = "place", Changed = "changed";

        public string roomId;
        public double now;
        /// The request it answers, and "" when that went through, else why not.
        public uint sequence;
        public string answer;
    }

    /// The server's time, told from the last stamp it sent and how long this
    /// page has been running since: never the computer's own date, which may be
    /// wrong by any amount.
    public sealed class ServerClock
    {
        // A stamp this far behind the last one is a server with another clock.
        const double AnotherClock = 5e6;
        double stamp, heard;

        public bool Known { get; private set; }

        /// A stamp, and the page's own running time in seconds as it came. One
        /// that was longer on its way than the last is passed over.
        public void Hear(double micros, double seconds)
        {
            if (micros <= 0 || Known && micros == stamp) return;
            var behind = Known ? At(seconds) - micros : 0;
            if (Known && behind > 0 && behind < AnotherClock) return;
            stamp = micros;
            heard = seconds;
            Known = true;
        }

        /// After a lost connection the next stamp starts it again.
        public void Forget() { Known = false; stamp = heard = 0; }

        public double At(double seconds) => stamp + (seconds - heard) * 1e6;
    }

    /// One quick slot as it stands at a moment, for the bar and for a press.
    public struct QuickSlot
    {
        public string slot, id, def;
        public bool Filled => !string.IsNullOrEmpty(id);
        /// counted: whether this item has charges at all. known: whether the
        /// server's time has come yet; until then no countdown is shown.
        public bool counted, known;
        public int charges, max;
        /// Seconds until the next charge and for a whole one, 0 for none.
        public double left, every;
        public bool Ready => Filled && (!counted || charges > 0);
        /// How far along the next charge is, from 0 to 1.
        public float Progress => left <= 0 || every <= 0 ? 1 : (float)Math.Max(0, Math.Min(1, 1 - left / every));
    }

    /// The quick slots: what the server last said of them, worked out for now.
    /// Nothing here counts down by itself or depends on Unity, so it is checked
    /// without the editor (tools/world/QuickSlotsCheck.cs).
    public sealed class QuickSlots
    {
        readonly Dictionary<string, StaticVoidItemCharge> charges = new Dictionary<string, StaticVoidItemCharge>();
        public readonly ServerClock clock = new ServerClock();

        uint answered;
        bool listening;

        /// The charges as they stand now, or null once the connection is gone.
        public void Apply(StaticVoidChargesFrame frame)
        {
            charges.Clear();
            if (frame == null) { Answer(null, 0); return; }
            foreach (var row in frame.rows ?? Array.Empty<StaticVoidItemCharge>())
                if (!string.IsNullOrEmpty(row.id)) charges[row.id] = row;
        }

        /// The server's answer, and the page's running time in seconds as it
        /// came; null once the connection is gone. Tells whether it answers a
        /// request it hadn't yet: the first one heard is from before this page.
        public bool Answer(StaticVoidUseAnswer answer, double seconds)
        {
            if (answer == null) { clock.Forget(); listening = false; answered = 0; return false; }
            clock.Hear(answer.now, seconds);
            bool fresh = listening && answer.sequence != answered;
            listening = true;
            answered = answer.sequence;
            return fresh;
        }

        /// An item as it stands. max and every are what the game's item list
        /// says of it, for one the server has no row of: it is full.
        public QuickSlot Look(string slot, string id, string def, int max, double every, double seconds)
        {
            var look = new QuickSlot { slot = slot, id = id, def = def, known = clock.Known };
            if (!look.Filled) return look;
            StaticVoidItemCharge row;
            if (!charges.TryGetValue(id, out row))
            {
                look.counted = max > 0;
                look.charges = look.max = Math.Max(0, max);
                look.every = Math.Max(0, every);
                return look;
            }
            look.counted = row.max > 0;
            look.max = row.max;
            look.every = Math.Max(0, row.every / 1e6);
            if (!look.known) { look.charges = Math.Max(0, row.max); return look; }
            double left;
            look.charges = row.At(clock.At(seconds), out left);
            look.left = left / 1e6;
            return look;
        }
    }

    /// The quick slots keep their keys: something else a player bound to one of
    /// them, before there were quick slots, goes back to its own key.
    public static class QuickBindings
    {
        /// Changes keys so that no other action shares a quick slot's key, and
        /// says which it changed. One goes back to the key the game gives it (own),
        /// or, if the player has put something else there, to the first other of
        /// the game's keys that nothing uses, one a quick slot has left last. There
        /// always is one, unless the game itself gives two actions one key.
        public static List<string> Settle<T>(string[] quick, string[] others, IDictionary<string, T> keys, IDictionary<string, T> own)
        {
            var same = EqualityComparer<T>.Default;
            var changed = new List<string>();
            foreach (var action in others)
            {
                if (!Array.Exists(quick, q => same.Equals(keys[q], keys[action]))) continue;
                var key = default(T);
                foreach (var from in others.Concat(quick))
                {
                    var wanted = own[from];
                    bool taken = Array.Exists(quick, q => same.Equals(keys[q], wanted)) || Array.Exists(others, o => o != action && same.Equals(keys[o], wanted));
                    if (!taken && (from == action || same.Equals(key, default(T)))) key = wanted;
                }
                keys[action] = key;
                changed.Add(action);
            }
            return changed;
        }
    }

    /// The words the quick bar and the item tooltip use.
    public static class QuickWords
    {
        /// A length of time in as few letters as say it, never less than is
        /// left: 0.4 is "1s", 90 is "1:30", 7500 is "2h 5m".
        public static string Time(double seconds)
        {
            if (seconds <= 0 || double.IsNaN(seconds)) return "0s";
            var s = (long)Math.Ceiling(Math.Min(seconds, 1e9) - 1e-6);
            if (s < 60) return s + "s";
            if (s < 3600) return s / 60 + ":" + (s % 60).ToString("00");
            var m = (s + 59) / 60;
            if (m < 1440) return m / 60 + "h" + (m % 60 == 0 ? "" : " " + m % 60 + "m");
            var h = (m + 59) / 60;
            return h / 24 + "d" + (h % 24 == 0 ? "" : " " + h % 24 + "h");
        }

        /// A set length as it is, with a tenth where it has one: "1.5s".
        public static string Length(double seconds) => seconds < 60 && Math.Abs(seconds - Math.Round(seconds)) > .04
            ? seconds.ToString("0.0", System.Globalization.CultureInfo.InvariantCulture) + "s" : Time(Math.Round(seconds));

        /// A key as it is written on the keyboard.
        public static string Key(string name)
        {
            if (string.IsNullOrEmpty(name) || name == "None") return "";
            if (name.StartsWith("Alpha", StringComparison.Ordinal) && name.Length == 6) return name.Substring(5);
            return name.StartsWith("Keypad", StringComparison.Ordinal) ? "Num " + name.Substring(6) : name;
        }

        /// Why a press did nothing, or null when there was something to use.
        public static string Empty(QuickSlot slot, string name)
        {
            if (!slot.Filled) return "Nothing in this slot";
            if (slot.Ready) return null;
            if (slot.left > 0) return name + ": ready in " + Time(slot.left);
            return name + ": no charges left";
        }

        /// Why the server turned a request down, or null when it didn't. name is
        /// what was in the slot, and slot is how it stands now.
        public static string Refused(string answer, string name, QuickSlot slot)
        {
            switch (answer)
            {
                case null: case "": return null;
                case StaticVoidUseAnswer.Hands: return name + ": your off hand is taken";
                case StaticVoidUseAnswer.Empty: return slot.Ready ? name + ": not ready yet" : Empty(slot, name);
                case StaticVoidUseAnswer.Busy: return name + ": not in the middle of something";
                case StaticVoidUseAnswer.Held: return name + ": not while climbing or riding";
                case StaticVoidUseAnswer.Silenced: return name + ": you are silenced";
                case StaticVoidUseAnswer.Slot: return "Nothing to use in this slot";
                case StaticVoidUseAnswer.Place: return name + ": it can't lie here";
                case StaticVoidUseAnswer.Changed: return name + ": it is no longer in this slot";
                default: return name + ": can't be used now";
            }
        }

        /// What an item is, does and has left, a line for each. Whatever the
        /// game's item list doesn't say of it is left out.
        public static List<string> Tooltip(string name, ItemUse use, QuickSlot now)
        {
            var lines = new List<string> { name };
            if (use == null) return lines;
            var what = string.IsNullOrEmpty(use.kind) ? "" : char.ToUpperInvariant(use.kind[0]) + use.kind.Substring(1);
            if (use.passive) what += (what == "" ? "Works" : ", works") + " by itself while worn";
            else if (use.charges > 0) what += (what == "" ? "Needs" : ", needs") + " a free off hand";
            if (what != "") lines.Add(what);
            if (!string.IsNullOrEmpty(use.text)) lines.Add(use.text);
            if (use.cast > 0) lines.Add("Takes " + Length(use.cast) + " to use");
            if (now.counted)
            {
                var count = now.charges + " of " + now.max + (now.max == 1 ? " charge" : " charges");
                lines.Add(now.every > 0 ? count + ", one back every " + Length(now.every) : count + ", used up for good");
                if (now.left > 0) lines.Add("Next in " + Time(now.left));
            }
            return lines;
        }
    }

    /// What a game's item list says of using an item. Only for the screen: the
    /// server's rules decide, so a list that disagrees changes nothing.
    [Serializable]
    public class ItemUse
    {
        /// What sort of thing it is ("potion"), and one sentence of what it does.
        public string kind = "", text = "";
        /// The sound it shares with others like it (UseSoundTable), "" for its
        /// kind's.
        public string cue = "";
        /// How many charges it holds, and seconds for each to come back.
        public int charges;
        public float every;
        /// Seconds before it takes effect.
        public float cast;
        /// Goes off by itself while it is worn, rather than by a key.
        public bool passive;
    }
}
