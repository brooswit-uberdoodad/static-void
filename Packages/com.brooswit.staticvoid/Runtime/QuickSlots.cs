using System;
using System.Collections.Generic;

namespace StaticVoid
{
    /// How many charges one usable item had when the server last wrote it, and
    /// when the next one is back. next is the server's own time, so what is
    /// left of a recharge is the same after a reload, a reconnect or a move to
    /// another slot. Times are microseconds since the Unix epoch, which a
    /// double holds exactly.
    [Serializable]
    public struct StaticVoidItemCharge
    {
        public string id;
        public int charges, max;
        /// When the next charge is back, 0 with all of them there.
        public double next;
        /// How long each charge takes, 0 for one that never comes back.
        public double every;

        /// How many are there now, and how many microseconds until one more is
        /// (0 when none is coming). The server counts the same way, so nothing
        /// is written each time a charge comes back.
        public int At(double now, out double left)
        {
            left = 0;
            int most = Math.Max(0, max), have = Math.Max(0, Math.Min(charges, most));
            if (have >= most || next <= 0) return have;
            if (now < next) { left = next - now; return have; }
            have++;
            if (every <= 0) return Math.Min(have, most);
            var more = Math.Floor((now - next) / every);
            if (more >= most - have) return most;
            have += (int)more;
            left = next + (more + 1) * every - now;
            return have;
        }
    }

    /// The charges of what this player carries, as the server last sent them.
    /// now is the server's time as it wrote this player's stamp: a stamp seen
    /// before says nothing new. An item with no row has every charge it can.
    [Serializable]
    public sealed class StaticVoidChargesFrame
    {
        public string roomId;
        public double now;
        public StaticVoidItemCharge[] rows;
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

        /// A frame of charges, and the page's running time in seconds.
        public void Apply(StaticVoidChargesFrame frame, double seconds)
        {
            charges.Clear();
            if (frame == null) { clock.Forget(); return; }
            foreach (var row in frame.rows ?? Array.Empty<StaticVoidItemCharge>())
                if (!string.IsNullOrEmpty(row.id)) charges[row.id] = row;
            clock.Hear(frame.now, seconds);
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
            if (!look.known) { look.charges = Math.Max(0, Math.Min(row.charges, row.max)); return look; }
            double left;
            look.charges = row.At(clock.At(seconds), out left);
            look.left = left / 1e6;
            return look;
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
            return name + ": no charges" + (slot.known || slot.every <= 0 ? " left" : " yet");
        }

        /// What an item is, does and has left, a line for each. Whatever the
        /// game's item list doesn't say of it is left out.
        public static List<string> Tooltip(string name, ItemUse use, QuickSlot now)
        {
            var lines = new List<string> { name };
            if (use == null) return lines;
            var what = string.IsNullOrEmpty(use.kind) ? "" : char.ToUpperInvariant(use.kind[0]) + use.kind.Substring(1);
            if (use.passive) what += (what == "" ? "Works" : ", works") + " by itself while worn";
            else if (use.hands > 0) what += (what == "" ? "Needs" : ", needs") + (use.hands == 1 ? " a free hand" : " both hands free");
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
        /// Seconds before it takes effect, and how many hands must be free.
        public float cast;
        public int hands;
        /// Goes off by itself while it is worn, rather than by a key.
        public bool passive;
    }
}
