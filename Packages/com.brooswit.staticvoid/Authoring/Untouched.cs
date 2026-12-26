using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace StaticVoid.Authoring
{
    /// What nobody described in a record stays in it as it was, and so does
    /// whatever it is in: nothing here can tell what such a field is for. The
    /// save goes by the same (project/untouched.cjs), which says more, and
    /// project/cases/untouched.json holds both to it.
    public static class Untouched
    {
        const string Stays = "Nothing can check this field, so it has to stay as it was.";
        static bool Record(FieldType f, JsonNode v) => f?.Kind == "record" && v?.Kind == JsonKind.Object;
        static bool List(FieldType f, JsonNode v) => f?.Kind == "list" && v?.Kind == JsonKind.Array;
        // A field that is described and still not to be changed is as one that isn't.
        static IEnumerable<FieldType> Known(FieldType f) => f.Fields.Where(x => x.Fixed == "");
        static IEnumerable<string> Strange(FieldType f, JsonNode v) => v.Members.Select(m => m.Key).Where(k => Known(f).All(x => x.Key != k)).Distinct().OrderBy(k => k, StringComparer.Ordinal);

        /// A value however it is spaced, with its numbers as they are written.
        static string All(JsonNode v)
        {
            if (v == null) return "";
            if (!v.Holds) return v.Kind == JsonKind.String ? JsonText.Quote(v.Text) : v.Text;
            var parts = v.Members.Select(m => (m.Key == null ? "" : JsonText.Quote(m.Key) + ":") + All(m.Value));
            return v.Kind == JsonKind.Object ? "{" + string.Join(",", parts) + "}" : "[" + string.Join(",", parts) + "]";
        }
        /// Whether they are alike in that, which is asked at every key that is pressed.
        static bool Same(JsonNode a, JsonNode b)
        {
            if (a == null || b == null) return a == b;
            if (a.Kind != b.Kind || !a.Holds) return a.Kind == b.Kind && a.Text == b.Text;
            if (a.Members.Count != b.Members.Count) return false;
            for (int i = 0; i < a.Members.Count; i++) if (a.Members[i].Key != b.Members[i].Key || !Same(a.Members[i].Value, b.Members[i].Value)) return false;
            return true;
        }
        /// All in a value that nobody described, or null: wherever in a list it is.
        static string Hidden(FieldType f, JsonNode v)
        {
            List<string> all;
            if (Record(f, v))
            {
                all = Known(f).Select(x => (x.Key, Hidden(x, v[x.Key]))).Where(x => x.Item2 != null).Select(x => JsonText.Quote(x.Item1) + ":" + x.Item2).ToList();
                all.AddRange(Strange(f, v).Select(k => JsonText.Quote(k) + "=" + All(v[k])));
            }
            else if (List(f, v)) all = v.Members.Select(m => Hidden(f.Of, m.Value)).Where(h => h != null).OrderBy(h => h, StringComparer.Ordinal).ToList();
            else return v != null && v.Holds ? "=" + All(v) : null;
            return all.Count == 0 ? null : "(" + string.Join(",", all) + ")";
        }
        /// A value without any of it.
        static string Plain(FieldType f, JsonNode v) =>
            v == null ? "" : Record(f, v) ? "{" + string.Join(",", Known(f).Where(x => v[x.Key] != null).Select(x => JsonText.Quote(x.Key) + ":" + Plain(x, v[x.Key]))) + "}"
            : List(f, v) ? "[" + string.Join(",", v.Members.Select(m => Plain(f.Of, m.Value))) + "]" : v.Holds ? "null" : All(v);

        /// The path to the first of it in a value of a field, or null if all of
        /// it is described. Empty: the value itself isn't what it should be.
        public static string[] First(FieldType f, JsonNode v)
        {
            if (Hidden(f, v) == null) return null;
            if (Record(f, v))
            {
                foreach (var x in Known(f)) { var at = First(x, v[x.Key]); if (at != null) return at.Prepend(x.Key).ToArray(); }
                return new[] { Strange(f, v).First() };
            }
            for (int i = 0; List(f, v); i++) { var at = First(f.Of, v.Members[i].Value); if (at != null) return at.Prepend(Step(i)).ToArray(); }
            return new string[0];
        }
        /// Why a value can't be taken out of a record, or null.
        public static string Within(FieldType f, JsonNode v)
        {
            var at = First(f, v);
            return at == null ? null : at.Length == 0 ? "This has to stay, as nothing can check what is in it." : "This has to stay, as nothing can check \"" + at[at.Length - 1] + "\" in it.";
        }
        static string Step(int i) => i.ToString(CultureInfo.InvariantCulture);

        /// What a change to a record lost, changed or put in of what nobody described.
        public static List<(string[] path, string text)> Look(ResourceType type, JsonNode before, JsonNode after)
        {
            var all = new List<(string[], string)>();
            if (type.Fields != null) Look(new FieldType { Kind = "record", Fields = type.Fields }, before, after, new string[0], all);
            return all;
        }
        static void Look(FieldType f, JsonNode a, JsonNode b, string[] path, List<(string[], string)> all)
        {
            if (Same(a, b)) return;
            if (Record(f, a) && Record(f, b))
            {
                foreach (var x in Known(f)) Look(x, a[x.Key], b[x.Key], path.Append(x.Key).ToArray(), all);
                foreach (var k in Strange(f, a).Union(Strange(f, b))) if (!Same(a[k], b[k])) all.Add((path.Append(k).ToArray(), f.Fields.FirstOrDefault(x => x.Key == k)?.Fixed ?? Stays));
            }
            else if (List(f, a) && List(f, b)) Entries(f.Of, a, b, path, all);
            else if (Hidden(f, a) != null) { if (Hidden(f, a) != Hidden(f, b)) all.Add((path, Within(f, a))); }
            else Added(f, b, path, all);
        }
        // A value that isn't what it should be is said by who checks those.
        static void Added(FieldType f, JsonNode v, string[] path, List<(string[], string)> all)
        {
            var at = First(f, v);
            if (at != null && at.Length > 0) all.Add((path.Concat(at).ToArray(), Stays));
        }

        sealed class Entry { public JsonNode Node; public int I; public string All, Hidden, Plain; }
        static void Entries(FieldType f, JsonNode a, JsonNode b, string[] path, List<(string[], string)> all)
        {
            Func<JsonNode, List<Entry>> entries = l => l.Members.Select((m, i) => new Entry { Node = m.Value, I = i, All = All(m.Value), Hidden = Hidden(f, m.Value), Plain = Plain(f, m.Value) }).ToList();
            List<Entry> old = entries(a), now = new List<Entry>();
            foreach (var e in entries(b)) { int i = old.FindIndex(o => o.All == e.All); if (i < 0) now.Add(e); else old.RemoveAt(i); }
            var left = old.Where(o => o.Hidden != null).ToList();
            int before = all.Count;
            foreach (var e in now)
            {
                var was = left.Find(o => o.Hidden == e.Hidden && o.I == e.I) ?? left.Find(o => o.Hidden == e.Hidden)
                    ?? (a.Members.Count == b.Members.Count ? left.Find(o => o.I == e.I && now.All(n => n.Hidden != o.Hidden)) : null);
                left.Remove(was);
                bool moved = was != null && was.I != e.I && was.Plain != e.Plain && (old.Any(o => o != was && o.Plain == e.Plain) || now.Any(o => o != e && o.Plain == was.Plain));
                if (was != null && !moved) Look(f, was.Node, e.Node, path.Append(Step(e.I)).ToArray(), all);
                else Added(f, e.Node, path.Append(Step(e.I)).ToArray(), all);
            }
            if (all.Count == before) foreach (var o in left) all.Add((path, "#" + Step(o.I + 1) + Within(f, o.Node).Substring("This".Length)));
        }
    }
}
