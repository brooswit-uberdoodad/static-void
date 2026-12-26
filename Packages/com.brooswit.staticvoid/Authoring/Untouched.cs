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
        static bool Record(FieldType f, JsonNode v) => (f?.Kind == "record" || f?.Kind == "signs") && v?.Kind == JsonKind.Object;
        static bool Records(FieldType f, JsonNode v) => f?.Kind == "records" && v?.Kind == (f.Named ? JsonKind.Object : JsonKind.Array);
        static bool List(FieldType f, JsonNode v) => f?.Kind == "list" && v?.Kind == JsonKind.Array;
        // A field that is described and still not to be changed is as one that isn't.
        // Where each name in it stands for the same kind of thing, all that are there are known.
        static IEnumerable<(string Key, FieldType Of)> Known(FieldType f, JsonNode v, JsonNode other = null) => f.Kind == "signs"
            ? v.Members.Concat(other == null ? new List<JsonMember>() : other.Members).Select(m => m.Key).Distinct().Select(k => (k, f.Of)) : f.Fields.Where(x => x.Fixed == "").Select(x => (x.Key, x));
        static IEnumerable<string> Strange(FieldType f, JsonNode v) => f.Kind == "signs" ? Enumerable.Empty<string>()
            : v.Members.Select(m => m.Key).Where(k => f.Fields.All(x => x.Key != k || x.Fixed != "")).Distinct().OrderBy(k => k, StringComparer.Ordinal);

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
            // Those are records of their own, and looked at as such.
            if (Records(f, v)) return null;
            if (Record(f, v))
            {
                all = Known(f, v).Select(x => (x.Key, Hidden(x.Of, v[x.Key]))).Where(x => x.Item2 != null).Select(x => JsonText.Quote(x.Item1) + ":" + x.Item2).ToList();
                all.AddRange(Strange(f, v).Select(k => JsonText.Quote(k) + "=" + All(v[k])));
            }
            else if (List(f, v)) all = v.Members.Select(m => Hidden(f.Of, m.Value)).Where(h => h != null).OrderBy(h => h, StringComparer.Ordinal).ToList();
            else return v != null && v.Holds ? "=" + All(v) : null;
            return all.Count == 0 ? null : "(" + string.Join(",", all) + ")";
        }
        /// A value without any of it.
        static string Plain(FieldType f, JsonNode v) =>
            v == null ? "" : Record(f, v) ? "{" + string.Join(",", Known(f, v).Where(x => v[x.Key] != null).Select(x => JsonText.Quote(x.Key) + ":" + Plain(x.Of, v[x.Key]))) + "}"
            : List(f, v) ? "[" + string.Join(",", v.Members.Select(m => Plain(f.Of, m.Value))) + "]" : v.Holds ? "null" : All(v);

        /// The path to the first of it in a value of a field, or null if all of
        /// it is described. Empty: the value itself isn't what it should be.
        public static string[] First(FieldType f, JsonNode v)
        {
            if (Hidden(f, v) == null) return null;
            if (Record(f, v))
            {
                foreach (var x in Known(f, v)) { var at = First(x.Of, v[x.Key]); if (at != null) return at.Prepend(x.Key).ToArray(); }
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
            if (type.Body != null) Look(type.Body, before, after, new string[0], all);
            return all;
        }
        static void Look(FieldType f, JsonNode a, JsonNode b, string[] path, List<(string[], string)> all)
        {
            if (Same(a, b) || Records(f, a) && Records(f, b)) return;
            if (Record(f, a) && Record(f, b))
            {
                foreach (var x in Known(f, a, b)) Look(x.Of, a[x.Key], b[x.Key], path.Append(x.Key).ToArray(), all);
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

        /// What saved games go by that a change from what was saved would lose:
        /// lists whose entries go by their places (kept), and what has to be the
        /// last in another list before it can be anything else (past).
        public static List<(string[] path, string text)> Lost(FieldType f, JsonNode before, JsonNode after)
        {
            var all = new List<(string[], string)>();
            Lost(f, before, after, new string[0], all);
            return all;
        }
        static void Lost(FieldType f, JsonNode a, JsonNode b, string[] path, List<(string[], string)> all)
        {
            if (a == null || Same(a, b)) return;
            if (f.Kept != "" && List(f, a) && List(f, b))
            {
                for (int i = 0; i < a.Members.Count; i++)
                    if (i >= b.Members.Count) { all.Add((path, f.Kept)); return; }
                    else if (!Same(As(f, a.Members[i].Value), As(f, b.Members[i].Value))) { all.Add((path.Append(Step(i)).ToArray(), f.Kept)); return; }
            }
            else if (f.Kind == "record" && Record(f, a) && Record(f, b))
                foreach (var x in f.Fields)
                {
                    var own = path.Append(x.Key).ToArray();
                    if (x.Past != "" && a[x.Key] != null && !Same(a[x.Key], b[x.Key]))
                    {
                        var had = b[x.Past];
                        if (had == null || had.Kind != JsonKind.Array || had.Members.Count == 0 || !Same(had.Members[had.Members.Count - 1].Value, a[x.Key])) all.Add((own, x.PastSays));
                    }
                    Lost(x, a[x.Key], b[x.Key], own, all);
                }
            else if (Lasting(f, a) is FieldType stays) all.Add((path, stays == f ? f.Kept : "This has to stay, as \"" + stays.Label + "\" in it has to."));
        }
        static JsonNode As(FieldType f, JsonNode v) => f.KeptBy != "" && v.Kind == JsonKind.Object ? v[f.KeptBy] : v;
        // The first in a value that has to stay, for one that is taken out whole.
        static FieldType Lasting(FieldType f, JsonNode v) => f.Kept != "" && List(f, v) && v.Members.Count > 0 ? f
            : f?.Kind == "record" && Record(f, v) ? f.Fields.Select(x => Lasting(x, v[x.Key])).FirstOrDefault(x => x != null) : null;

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
