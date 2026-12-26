using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;

namespace StaticVoid.Authoring
{
    public enum JsonKind { Object, Array, String, Number, Bool, Null }

    /// One value of a JSON file and where it stands in the file's text.
    public sealed class JsonNode
    {
        public JsonKind Kind;
        /// First character, and the one after the last.
        public int Start, End;
        /// A string's value, or a number or word as it is written.
        public string Text;
        /// What an object or a list holds. An object's have keys.
        public readonly List<JsonMember> Members = new List<JsonMember>();

        public bool Holds => Kind == JsonKind.Object || Kind == JsonKind.Array;
        /// The member of that key, or of that number in a list. Of two with one
        /// key the last counts, as it does for whoever loads the file.
        public JsonNode this[string step]
        {
            get { int i = IndexOf(step); return i < 0 ? null : Members[i].Value; }
        }
        public int IndexOf(string step)
        {
            if (Kind == JsonKind.Array)
                return int.TryParse(step, NumberStyles.None, CultureInfo.InvariantCulture, out int n) && n < Members.Count ? n : -1;
            for (int i = Members.Count - 1; i >= 0; i--) if (Members[i].Key == step) return i;
            return -1;
        }
        public JsonNode At(IEnumerable<string> path)
        {
            var node = this;
            foreach (var step in path) { node = node[step]; if (node == null) return null; }
            return node;
        }
        public bool TryNumber(out double value)
        {
            value = 0;
            return Kind == JsonKind.Number && double.TryParse(Text, NumberStyles.Float, CultureInfo.InvariantCulture, out value);
        }
    }

    public sealed class JsonMember
    {
        public string Key;
        public int KeyStart, KeyEnd;
        public JsonNode Value;
        /// Where it starts: its key in an object, its value in a list.
        public int Start => Key == null ? Value.Start : KeyStart;
    }

    /// One change to a text: what stood there and what stands there now.
    public struct TextChange
    {
        public int At;
        public string Removed, Added;
        public string On(string text) => text.Substring(0, At) + Added + text.Substring(At + Removed.Length);
        public TextChange Back => new TextChange { At = At, Removed = Added, Added = Removed };
    }

    /// A JSON file that keeps every character nobody changed: its order, its
    /// spacing, how its numbers are written, and whatever nothing here knows.
    /// A change replaces the characters of that value and no others.
    public sealed class JsonText
    {
        public string Text { get; private set; }
        public JsonNode Root { get; private set; }

        public JsonText(string text) { Root = JsonReader.Read(text); Text = text; }

        public void Apply(TextChange change)
        {
            string next = change.On(Text);
            Root = JsonReader.Read(next);
            Text = next;
        }
        public string Raw(JsonNode node) => Text.Substring(node.Start, node.End - node.Start);

        TextChange Splice(int from, int to, string added) => new TextChange { At = from, Removed = Text.Substring(from, to - from), Added = added };

        /// Another value where one stands.
        public TextChange Replace(JsonNode node, string raw) => Splice(node.Start, node.End, raw);

        /// A new member of an object, spaced as its neighbours are. order: the
        /// keys as a file usually has them, to put it where a person would.
        public TextChange Add(JsonNode holder, string key, string raw, IList<string> order = null)
        {
            int at = holder.Members.Count;
            int mine = order == null ? -1 : order.IndexOf(key);
            if (mine >= 0)
                for (int i = 0; i < holder.Members.Count; i++)
                    if (order.IndexOf(holder.Members[i].Key) > mine) { at = i; break; }
            string colon = holder.Members.Count > 0 ? Text.Substring(holder.Members[0].KeyEnd, holder.Members[0].Value.Start - holder.Members[0].KeyEnd) : Colon();
            return Put(holder, at, Quote(key) + colon + raw);
        }
        /// A new entry of a list, before the one that is there.
        public TextChange Insert(JsonNode list, int at, string raw) => Put(list, at, raw);

        TextChange Put(JsonNode holder, int at, string entry)
        {
            var all = holder.Members;
            if (all.Count == 0) return Splice(holder.Start + 1, holder.End - 1, entry);
            string between = Between(holder, Math.Min(Math.Max(at, 1), all.Count - 1));
            return at < all.Count ? Splice(all[at].Start, all[at].Start, entry + between)
                : Splice(all[all.Count - 1].Value.End, all[all.Count - 1].Value.End, between + entry);
        }
        // What stands between two entries, or would between one and a second.
        string Between(JsonNode holder, int after)
        {
            var all = holder.Members;
            if (all.Count > 1) return Text.Substring(all[after - 1].Value.End, all[after].Start - all[after - 1].Value.End);
            string lead = Text.Substring(holder.Start + 1, all[0].Start - holder.Start - 1);
            return "," + (lead.IndexOf('\n') >= 0 ? lead : Colon().Length > 1 ? " " : "");
        }
        // How the file writes a colon, by the first there is.
        string Colon()
        {
            var node = Root;
            while (node.Kind == JsonKind.Array && node.Members.Count > 0) node = node.Members[0].Value;
            return node.Kind == JsonKind.Object && node.Members.Count > 0
                ? Text.Substring(node.Members[0].KeyEnd, node.Members[0].Value.Start - node.Members[0].KeyEnd) : ": ";
        }

        public TextChange Remove(JsonNode holder, int index)
        {
            var all = holder.Members;
            if (all.Count == 1) return Splice(holder.Start + 1, holder.End - 1, "");
            return index > 0 ? Splice(all[index - 1].Value.End, all[index].Value.End, "") : Splice(all[0].Start, all[1].Start, "");
        }

        /// Another name for a member of an object.
        public TextChange Rename(JsonNode holder, int index, string key) => Splice(holder.Members[index].KeyStart, holder.Members[index].KeyEnd, Quote(key));

        public static string Quote(string value)
        {
            var s = new StringBuilder("\"");
            foreach (char c in value)
                switch (c)
                {
                    case '"': s.Append("\\\""); break;
                    case '\\': s.Append("\\\\"); break;
                    case '\n': s.Append("\\n"); break;
                    case '\r': s.Append("\\r"); break;
                    case '\t': s.Append("\\t"); break;
                    default: if (c < ' ') s.Append("\\u").Append(((int)c).ToString("x4")); else s.Append(c); break;
                }
            return s.Append('"').ToString();
        }
        /// Whether some text is one number as JSON writes them.
        public static bool IsNumber(string text)
        {
            try { return JsonReader.Read(text).Kind == JsonKind.Number; } catch (FormatException) { return false; }
        }
    }

    /// Reads what JSON.parse reads and refuses what it refuses.
    sealed class JsonReader
    {
        readonly string text;
        int at, deep;
        JsonReader(string text) { this.text = text; }

        public static JsonNode Read(string text)
        {
            var r = new JsonReader(text);
            if (text.Length > 0 && text[0] == '\uFEFF') r.at = 1;
            r.Space();
            var root = r.Value();
            r.Space();
            if (r.at < text.Length) throw r.Bad("more after its end");
            return root;
        }
        FormatException Bad(string what)
        {
            int line = 1;
            for (int i = 0; i < at && i < text.Length; i++) if (text[i] == '\n') line++;
            return new FormatException("Not valid JSON on line " + line + ": " + what + ".");
        }
        void Space() { while (at < text.Length && (text[at] == ' ' || text[at] == '\n' || text[at] == '\r' || text[at] == '\t')) at++; }
        char Next => at < text.Length ? text[at] : '\0';

        JsonNode Value()
        {
            var node = new JsonNode { Start = at };
            char c = Next;
            if (c == '{' || c == '[')
            {
                if (++deep > 256) throw Bad("too much inside each other");
                node.Kind = c == '{' ? JsonKind.Object : JsonKind.Array;
                char close = c == '{' ? '}' : ']';
                at++;
                Space();
                if (Next == close) at++;
                else
                    while (true)
                    {
                        var m = new JsonMember();
                        if (close == '}')
                        {
                            m.KeyStart = at;
                            m.Key = String();
                            m.KeyEnd = at;
                            Space();
                            if (Next != ':') throw Bad("a key without a colon");
                            at++;
                            Space();
                        }
                        m.Value = Value();
                        node.Members.Add(m);
                        Space();
                        if (Next == close) { at++; break; }
                        if (Next != ',') throw Bad("a comma or a closing bracket is missing");
                        at++;
                        Space();
                    }
                deep--;
            }
            else if (c == '"') { node.Kind = JsonKind.String; node.Text = String(); }
            else if (c == '-' || (c >= '0' && c <= '9')) { node.Kind = JsonKind.Number; Number(); node.Text = text.Substring(node.Start, at - node.Start); }
            else
            {
                foreach (var word in new[] { "true", "false", "null" })
                    if (string.CompareOrdinal(text, at, word, 0, word.Length) == 0) { node.Text = word; at += word.Length; break; }
                if (node.Text == null) throw Bad("a value is missing");
                node.Kind = node.Text == "null" ? JsonKind.Null : JsonKind.Bool;
            }
            node.End = at;
            return node;
        }
        int Digits() { int from = at; while (Next >= '0' && Next <= '9') at++; return at - from; }
        void Number()
        {
            if (Next == '-') at++;
            if (Next == '0') at++; else if (Digits() == 0) throw Bad("a number without digits");
            if (Next == '.') { at++; if (Digits() == 0) throw Bad("a number that ends in a point"); }
            if (Next == 'e' || Next == 'E') { at++; if (Next == '+' || Next == '-') at++; if (Digits() == 0) throw Bad("a number that ends in an e"); }
        }
        string String()
        {
            if (Next != '"') throw Bad("a key without quotes");
            var s = new StringBuilder();
            for (at++; ; at++)
            {
                char c = Next;
                if (at >= text.Length || c < ' ') throw Bad("a text without an end");
                if (c == '"') { at++; return s.ToString(); }
                if (c != '\\') { s.Append(c); continue; }
                at++;
                int plain = "\"\\/bfnrt".IndexOf(Next);
                if (Next == 'u' && at + 4 < text.Length && ushort.TryParse(text.Substring(at + 1, 4), NumberStyles.AllowHexSpecifier, CultureInfo.InvariantCulture, out ushort code)) { s.Append((char)code); at += 4; }
                else if (plain >= 0 && Next != '\0') s.Append("\"\\/\b\f\n\r\t"[plain]);
                else throw Bad("an unknown escape in a text");
            }
        }
    }
}
