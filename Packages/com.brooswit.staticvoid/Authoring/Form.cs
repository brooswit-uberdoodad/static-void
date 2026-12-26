using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;

namespace StaticVoid.Authoring
{
    /// One line of a record's form.
    public sealed class FormRow
    {
        public string[] Path;
        /// How it is described, or as much as can be told from what is there. Never null.
        public FieldType Field;
        public string Label;
        /// Null where the record hasn't got it: it could be added.
        public JsonNode Value;
        /// Whose key it is, for a picker.
        public ResourceType To;
        /// What else it may say, beside such a key.
        public string[] Others = { };
        public string Problem, Locked;
        /// Why it can't be taken out, where that is for what is in it.
        public string Stays;
        /// Why nothing can be added to a list, where that is for what the game has.
        public string Nothing;
        public bool CanRemove, CanAdd;
        /// Rows under this one.
        public List<FormRow> Rows = new List<FormRow>();
    }

    /// The form of a record: the fields that are described, in their order,
    /// then whatever else the record has, so that nothing in it goes unseen.
    public static class Form
    {
        public static List<FormRow> Of(ProjectData project, ResourceRecord record)
        {
            var problems = project.Problems(record);
            if (record.Type.Body != null && record.Type.Body.Kind != "record") return new List<FormRow> { Row(project, record, record.Type.Body, record.Type.Body.Label, record.Node, new string[0], problems, false) };
            return Fields(project, record, record.Node, record.Type.Fields, new string[0], problems, record.Type.Shape == "record" ? record.Type.Keys : null);
        }

        static List<FormRow> Fields(ProjectData project, ResourceRecord record, JsonNode node, FieldType[] fields, string[] path, List<Problem> problems, string[] only)
        {
            var rows = new List<FormRow>();
            if (node.Kind != JsonKind.Object) return rows;
            foreach (var f in fields ?? new FieldType[0])
                if (node[f.Key] != null || ProjectData.Applies(f, node) && (f.GivenKey == "" || record.Home[f.GivenKey] != null))
                    rows.Add(Row(project, record, f, f.Label == "" ? Spoken(f.Key) : f.Label, node[f.Key], path.Append(f.Key).ToArray(), problems, !f.Required || !ProjectData.Applies(f, node)));
            foreach (var m in node.Members)
                if ((fields == null || fields.All(f => f.Key != m.Key)) && (only == null || only.Contains(m.Key)) && node[m.Key] == m.Value)
                    rows.Add(Row(project, record, Guess(m.Key, m.Value), Spoken(m.Key), m.Value, path.Append(m.Key).ToArray(), problems, true));
            return rows;
        }

        static FormRow Row(ProjectData project, ResourceRecord record, FieldType f, string label, JsonNode value, string[] path, List<Problem> problems, bool optional)
        {
            var row = new FormRow { Path = path, Field = f, Label = label, Value = value, Locked = project.Locked(record, path) };
            if (value == null || !value.Holds) row.To = project.RefersTo(record, path, out row.Others);
            row.Problem = problems.FirstOrDefault(p => p.Path.SequenceEqual(path))?.Text;
            if (row.Locked == null && value != null && optional) row.Stays = Untouched.Within(f, value) ?? project.Lasts(record, path);
            row.CanRemove = row.Locked == null && value != null && optional && row.Stays == null;
            if (value == null) return row;
            if (f.Kind == "signs" && value.Kind == JsonKind.Object)
            {
                row.CanAdd = row.Locked == null && (f.Keys == null ? FreeSign(project, record, f, value) != null : f.Picks && project.KeysLeft(record, f.Keys, value).Any());
                foreach (var m in value.Members)
                {
                    var one = Row(project, record, f.Of, f.Keys != null ? project.Called(f.Keys, m.Key) : m.Key == " " ? "space" : m.Key, m.Value, path.Append(m.Key).ToArray(), problems, true);
                    // Without it, what is drawn with it is nothing at all.
                    int n = one.CanRemove && !(m.Value.Kind == JsonKind.Null && ProjectData.Blank.Contains(m.Key)) ? project.Drawn(record, f.Key, m.Key) : 0;
                    if (n > 0) { one.CanRemove = false; one.Stays = "It is drawn in " + n + (n == 1 ? " tile" : " tiles") + ", so it can't be taken out."; }
                    row.Rows.Add(one);
                }
                // One for each place that has nothing yet, as for a field that isn't there.
                if (f.Keys != null && !f.Picks)
                    foreach (string key in project.KeysLeft(record, f.Keys, value)) row.Rows.Add(Row(project, record, f.Of, project.Called(f.Keys, key), null, path.Append(key).ToArray(), problems, true));
            }
            // They have forms of their own.
            else if (f.Kind == "records" && value.Kind == (f.Named ? JsonKind.Object : JsonKind.Array)) row.CanAdd = row.Locked == null && (f.Max == null || value.Members.Count < f.Max);
            else if (value.Kind == JsonKind.Object) row.Rows = Fields(project, record, value, f.Kind == "record" ? f.Fields : null, path, problems, null);
            else if (value.Kind == JsonKind.Array)
            {
                row.CanAdd = row.Locked == null && (f.Max == null || value.Members.Count < f.Max) && (Fresh(project, f, value, record) != null || (f.Of == null && value.Members.Count > 0));
                if (row.Locked == null && f.Of?.Kind == "asset" && project.Assets(f.Of.Asset)?.Count == 0)
                    row.Nothing = "The game has no " + f.Of.Asset + " that could be used here." + string.Concat(project.Unusable(f.Of.Asset).Values.Take(1).Select(why => " " + why));
                foreach (var e in ProjectData.Entries(value))
                {
                    var of = f.Kind == "list" && f.Of != null ? f.Of : Guess("", e.node);
                    int i = int.Parse(e.step, CultureInfo.InvariantCulture);
                    bool named = i < f.Names.Length;
                    row.Rows.Add(Row(project, record, of, named ? f.Names[i] : "#" + (i + 1), e.node, path.Append(e.step).ToArray(), problems, !named || f.Min != f.Max));
                }
            }
            return row;
        }

        /// A sign that stands for nothing yet: a letter or a digit that no drawing has either.
        public static string FreeSign(ProjectData project, ResourceRecord record, FieldType f, JsonNode signs) =>
            "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789".Select(c => c.ToString()).FirstOrDefault(s => signs[s] == null && project.Drawn(record, f.Key, s) == 0);

        static FieldType Guess(string key, JsonNode value)
        {
            string kind = value.Kind == JsonKind.Object ? "record" : value.Kind == JsonKind.Array ? "list" : value.Kind == JsonKind.String ? "text"
                : value.Kind == JsonKind.Bool ? "bool" : value.Kind == JsonKind.Null ? "null" : "number";
            // Every colour in the engine's data is a number under such a key.
            if (kind == "number" && key.EndsWith("rgb", StringComparison.OrdinalIgnoreCase)) kind = "colour";
            return new FieldType { Key = key, Kind = kind };
        }

        /// "solidHeight" as "Solid height".
        public static string Spoken(string key)
        {
            var s = new StringBuilder();
            foreach (char c in key)
            {
                if (char.IsUpper(c) && s.Length > 0 && !char.IsUpper(s[s.Length - 1]) && s[s.Length - 1] != ' ') s.Append(' ').Append(char.ToLowerInvariant(c));
                else if (c == '_' || c == '-') s.Append(' ');
                else s.Append(s.Length == 0 ? char.ToUpperInvariant(c) : c);
            }
            return s.ToString();
        }

        /// A record's key as JSON, to put where another refers to it. was: what
        /// stands there now, which may write as text what its own file has as a number.
        public static string KeyOf(ResourceRecord r, JsonNode was, FieldType f = null)
        {
            if (f != null && f.As != "") return JsonText.Quote(ProjectData.Calls(f, r).FirstOrDefault() ?? "");
            var own = r.Type.Shape == "list" && r.Node.Kind == JsonKind.Object ? r.Node[r.Type.Key] : null;
            // As it stood where nobody has described it, as it may be meant so there.
            bool number = was != null && !was.Holds && was.Text != "" && (f == null || own == null) ? was.Kind == JsonKind.Number : own != null && own.Kind == JsonKind.Number;
            return number ? r.Key : JsonText.Quote(r.Key);
        }

        /// What a person typed as JSON for a field, or what is wrong with it.
        public static string Parse(FieldType f, JsonNode was, string typed, out string problem)
        {
            string raw;
            problem = null;
            if (f.Kind == "colour" && f.AsText)
            {
                raw = typed.Trim();
                if (ProjectData.IsHex("#" + raw)) raw = "#" + raw;
                raw = JsonText.Quote(raw);
                problem = ProjectData.WrongIn(f, new JsonText(raw).Root);
                return problem == null ? raw : null;
            }
            bool number = f.Kind == "int" || f.Kind == "number" || f.Kind == "colour" || (f.Kind == "ref" && was != null && was.Kind == JsonKind.Number);
            if (f.Kind == "colour" && typed.Trim().StartsWith("#") && typed.Trim().Length == 7 &&
                int.TryParse(typed.Trim().Substring(1), NumberStyles.AllowHexSpecifier, CultureInfo.InvariantCulture, out int rgb)) raw = rgb.ToString(CultureInfo.InvariantCulture);
            else if (number)
            {
                raw = typed.Trim().Replace(',', '.');
                // As people write them: .5, +2, 3.
                if (raw.StartsWith("+")) raw = raw.Substring(1);
                if (raw.StartsWith(".")) raw = "0" + raw;
                if (raw.StartsWith("-.")) raw = "-0" + raw.Substring(1);
                if (raw.EndsWith(".")) raw = raw.Substring(0, raw.Length - 1);
                if (!JsonText.IsNumber(raw)) { problem = f.Kind == "colour" ? "Type a colour like #a0c040." : "Type a number."; return null; }
            }
            else if (f.Kind == "bool" || f.Kind == "null") raw = typed;
            else raw = JsonText.Quote(typed);
            problem = ProjectData.WrongIn(f, new JsonText(raw).Root);
            return problem == null ? raw : null;
        }

        /// A first value for a field that a record hasn't got, or for one more
        /// entry of a list. Null when nothing says what it would look like, or
        /// when it would be like the last one there.
        /// sign: what it goes by there, where that tells what it can be.
        public static string Fresh(ProjectData project, FieldType f, JsonNode list = null, ResourceRecord of = null, JsonNode home = null, string sign = null)
        {
            if (list != null)
            {
                if (f.Of != null)
                {
                    // The first choice that isn't there yet.
                    if (f.Of.Kind == "choice") return f.Of.Options.Where(o => list.Members.All(m => m.Value.Text != o)).Select(f.Of.Written).FirstOrDefault();
                    if (f.Of.Kind == "asset" && project.Assets(f.Of.Asset) is IReadOnlyList<string> some) return some.Where(o => list.Members.All(m => !ProjectData.Alike(m.Value.Text, o))).Select(JsonText.Quote).FirstOrDefault();
                    // The first of the words that others have, too.
                    if (f.Of.Kind == "ref" && f.Of.What != "" && of != null && project.TypeOf(f.Of.To) is ResourceType kind)
                        return project.Choices(of, f.Of, kind).SelectMany(r => ProjectData.Calls(f.Of, r)).Where(w => w != "" && list.Members.All(m => m.Value.Text != w)).Select(JsonText.Quote).FirstOrDefault();
                    return Fresh(project, f.Of, null, of);
                }
                return null;
            }
            if (f.First != "") return f.First;
            if (f.DrawnSize != "")
            {
                // As large as it has to be, with nothing in it.
                int size = home != null ? ProjectData.DrawnSize(home, f) : of == null ? 0 : ProjectData.DrawnSize(of.Home, f);
                return size == 0 ? null : "[" + string.Join(", ", Enumerable.Repeat(JsonText.Quote(new string('.', size)), size)) + "]";
            }
            // As many as it has to have, each with nothing in it.
            if (f.AsMany != "") return of != null && f.Of != null && ProjectData.Many(of, f) is int many && Fresh(project, f.Of, null, of) is string each ? "[" + string.Join(", ", Enumerable.Repeat(each, many)) + "]" : null;
            if (f.Named) return "{}";
            switch (f.Kind)
            {
                case "int":
                case "number":
                    double n = f.Min != null ? Math.Max(0, f.Min.Value) : f.Above != null ? f.Above.Value + 1 : 0;
                    return (f.Kind == "int" ? Math.Ceiling(n) : n).ToString(CultureInfo.InvariantCulture);
                case "colour": return f.AsText ? "\"#808080\"" : "8421504";
                case "choice": return f.Options.Length > 0 ? f.Written(f.Options[0]) : null;
                case "asset": return f.Filled && project.Assets(f.Asset) is IReadOnlyList<string> files ? files.Take(1).Select(JsonText.Quote).FirstOrDefault() : "\"\"";
                case "text": return "\"\"";
                case "bool": return "true";
                // Which other record it would be is for whoever makes it to say.
                case "list": return f.Min >= 1 && f.Of != null && f.Of.Kind != "ref" && Fresh(project, f.Of, null, of) is string one ? "[" + string.Join(", ", Enumerable.Repeat(one, (int)f.Min)) + "]" : "[]";
                case "signs": return f.Keys != null && f.Min >= 1 ? "{" + string.Join(", ", project.KeysLeft(of, f.Keys, null).Select(k => new { k, it = Fresh(project, f.Of, null, of, null, k) }).Where(o => o.it != null).Take(1).Select(o => JsonText.Quote(o.k) + ": " + o.it)) + "}" : "{}";
                case "records": return f.Min >= 1 && project.TypeOf(f.To) is ResourceType its ? "[" + Fresh(project, its.Fields, new Dictionary<string, string> { [its.Key] = JsonText.Quote("new-" + its.Label.ToLowerInvariant().Replace(' ', '-')) }, null, home) + "]" : "[]";
                case "record": return Fresh(project, f.Fields, new Dictionary<string, string>(), of, home);
                case "ref":
                    if (f.Other.Contains("")) return "\"\"";
                    var to = project.TypeOf(f.To);
                    // For one that is only being made, out of the first of those that it is to be in, as that is the one it gets.
                    var first = to == null || of == null && f.Here ? null : of != null ? project.Choices(of, f, to).FirstOrDefault(r => !project.Misfit(f, sign, r.Key))
                        : project.Records(to).FirstOrDefault(r => ProjectData.Fits(f, r) && (f.In == "" || project.HomeOf(r) is ResourceRecord holder && project.Records(holder.Type)[0].Is(holder)));
                    // Nor is there anything here to say its name where the game has none of those.
                    return first == null ? project.Unsaid(f) ? "\"\"" : null : KeyOf(first, null, f);
                default: return null;
            }
        }
        /// A record with the fields that it needs. its: what is known of them already, as JSON.
        internal static string Fresh(ProjectData project, FieldType[] fields, Dictionary<string, string> its, ResourceRecord of = null, JsonNode home = null)
        {
            Func<string> all = () => "{" + string.Join(", ", fields.Where(f => its.ContainsKey(f.Key)).Select(f => JsonText.Quote(f.Key) + ": " + its[f.Key])) + "}";
            foreach (var f in fields)
                if (f.Required && f.WhenKey == null && !its.ContainsKey(f.Key))
                    its[f.Key] = f.StartBy != null && its.TryGetValue(f.StartBy, out var by) && f.Starts.TryGetValue(new JsonText(by).Root.Text, out var start) ? JsonText.Quote(start) : Fresh(project, f, null, of, f.Kind == "records" ? new JsonText(all()).Root : home) ?? "null";
            return all();
        }
    }
}
