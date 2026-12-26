using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.RegularExpressions;
using System.Text;

namespace StaticVoid.Authoring
{
    /// One record of a game, by where it stands. It stays good until something changes.
    public sealed class ResourceRecord
    {
        public ResourceType Type;
        public string File;
        public string[] Path;
        public JsonNode Node;
        /// What others call it by, and what people do.
        public string Key, Title;
        /// Of one that is in another record, which that is, and of any other this
        /// one itself. A tile of a building is drawn with the signs of its tileset.
        public string[] HomePath { get => home ?? Path; set => home = value; }
        string[] home;
        public JsonNode Home;
        public bool Inside => HomePath.Length < Path.Length;
        public string Name => Title == "" || Title == Key ? Key == "" ? Type.Label : Key : Key == "" ? Title : Title + " (" + Key + ")";
        public bool Is(ResourceRecord o) => o != null && o.Type == Type && o.File == File && o.Path.SequenceEqual(Path);
    }

    /// Something the engine would refuse or nobody would want, at one field.
    public sealed class Problem
    {
        public ResourceRecord Record;
        /// The field, from the record.
        public string[] Path;
        public string Text;
    }

    /// What was changed about one record since the files were last saved.
    public sealed class RecordChange
    {
        public ResourceType Type;
        public string File, Name;
        /// As it is now. Null once it is gone.
        public ResourceRecord Record;
        /// "new", "gone", or which of its fields are other than they were.
        public string What;
    }

    /// A game open in the editor: its data as text that keeps what nobody
    /// touched, the records in it, and what was done to them. It reads and
    /// writes no files; whoever has the game's directory does (project/open.cjs).
    public sealed class ProjectData
    {
        sealed class OpenFile { public string Name; public DocumentType Document; public JsonText Json; public string Saved;
            JsonText was;
            /// As it was when it was last saved.
            public JsonText Was => was != null && was.Text == Saved ? was : was = new JsonText(Saved);
            /// What led from how it was saved to how it is, in that order.
            readonly List<TextChange> since = new List<TextChange>();
            /// again: taken back or done again. What that undoes didn't happen, so a record that comes back is the one it was.
            public void Apply(TextChange change, bool again = false)
            {
                Json.Apply(change);
                int last = since.Count - 1;
                if (again && last >= 0 && since[last].Back.Equals(change)) since.RemoveAt(last);
                else since.Add(change);
            }
            public void MarkSaved() { Saved = Json.Text; since.Clear(); }
            /// What something in it was when it was last saved, whatever has become of what is in it, or null for what was
            /// put there since. It is told by where it stood: the changes since say where to.
            public JsonNode Origin(JsonNode node)
            {
                int at = node.Start;
                for (int i = since.Count - 1; i >= 0; i--)
                {
                    var c = since[i];
                    if (at < c.At) continue;
                    if (at < c.At + c.Added.Length) return null;
                    at += c.Removed.Length - c.Added.Length;
                }
                var here = Was.Root;
                while (here != null && here.Start != at) here = here.Members.Select(m => m.Value).FirstOrDefault(o => o.Start <= at && at < o.End);
                return here;
            }
        }
        sealed class Step { public string Label, Merge; public readonly List<(OpenFile file, TextChange change)> Changes = new List<(OpenFile, TextChange)>(); /* Was: before it had another name. */ public ResourceRecord Record, Was; }

        public string Name { get; }
        public IReadOnlyList<ResourceType> Types { get; }
        readonly Dictionary<string, DocumentType> documents = new Dictionary<string, DocumentType>();
        readonly List<OpenFile> files = new List<OpenFile>();
        readonly List<Generated> generated = new List<Generated>();
        readonly HashSet<string> authored = new HashSet<string>();
        readonly Dictionary<string, string[]> assets = new Dictionary<string, string[]>();
        readonly Dictionary<string, Dictionary<string, string>> unusable = new Dictionary<string, Dictionary<string, string>>();
        readonly string manifest;
        readonly List<Step> done = new List<Step>(), undone = new List<Step>();
        /// Raised by one with every change, undone ones as well.
        public int Version { get; private set; }

        /// description: what openProject says of the directory, as JSON.
        /// read: the text of one of its files, by the name it has there.
        public ProjectData(string description, Func<string, string> read)
        {
            var d = new JsonText(description).Root;
            Name = FieldType.Text(d, "name");
            manifest = FieldType.Text(d, "manifest");
            if (d["authored"] != null) authored.UnionWith(FieldType.Texts(d["authored"]));
            if (d["assets"] != null) foreach (var m in d["assets"].Members) assets[m.Key] = FieldType.Texts(m.Value);
            if (d["unusable"] != null) foreach (var m in d["unusable"].Members) unusable[m.Key] = m.Value.Members.ToDictionary(x => x.Key, x => x.Value.Text);
            var types = d["types"];
            foreach (var m in types["documents"].Members)
                documents[FieldType.Text(m.Value, "id")] = new DocumentType { Id = FieldType.Text(m.Value, "id"), Label = FieldType.Text(m.Value, "label"), ReadOnly = FieldType.Text(m.Value, "readOnly"), Format = FieldType.Text(m.Value, "format"), Note = FieldType.Text(m.Value, "note"), Whole = FieldType.Yes(m.Value, "whole") };
            Types = types["types"].Members.ConvertAll(m => ResourceType.Read(m.Value));
            foreach (var m in d["documents"].Members)
            {
                string file = FieldType.Text(m.Value, "file"), text = read(file);
                try { files.Add(new OpenFile { Name = file, Document = documents[FieldType.Text(m.Value, "document")], Json = new JsonText(text), Saved = text }); }
                catch (FormatException e) { throw new FormatException(file + ": " + e.Message); }
            }
            if (d["generated"] != null)
                foreach (var m in d["generated"].Members)
                    generated.Add(new Generated
                    {
                        File = FieldType.Text(m.Value, "file"), Type = FieldType.Text(m.Value, "type"), By = FieldType.Text(m.Value, "by"), From = FieldType.Text(m.Value, "from"),
                        Keys = m.Value["keys"] == null ? null : new HashSet<string>(FieldType.Texts(m.Value["keys"])),
                        Fields = m.Value["fields"] == null ? null : new HashSet<string>(FieldType.Texts(m.Value["fields"])),
                    });
        }

        /// The same game as it was when its files were last saved.
        ProjectData(ProjectData now)
        {
            Name = now.Name; manifest = now.manifest; authored = now.authored; assets = now.assets; unusable = now.unusable; documents = now.documents; generated = now.generated; Types = now.Types;
            foreach (var f in now.files) files.Add(f.Json.Text == f.Saved ? f : new OpenFile { Name = f.Name, Document = f.Document, Json = new JsonText(f.Saved), Saved = f.Saved });
        }

        public string TextOf(string file) => files.Find(f => f.Name == file)?.Json.Text;
        /// What data says for a file may be in other letters: Unity finds Feet/tap as feet/TAP too.
        public static bool Alike(string one, string other) => string.Equals(one, other, StringComparison.OrdinalIgnoreCase);
        /// The files of a kind that the game can load by name, by those names. Null: nobody has looked.
        public IReadOnlyList<string> Assets(string kind) => assets.TryGetValue(kind, out var all) ? all : null;
        /// Of what else there is of a kind, by name, why nothing should name it.
        public IReadOnlyDictionary<string, string> Unusable(string kind) => unusable.TryGetValue(kind, out var all) ? all : None;
        static readonly Dictionary<string, string> None = new Dictionary<string, string>();
        public ResourceType TypeOf(string id) => Types.FirstOrDefault(t => t.Id == id);

        // ---- records

        int listed = -1;
        readonly Dictionary<ResourceType, List<ResourceRecord>> records = new Dictionary<ResourceType, List<ResourceRecord>>();
        /// Every record of a kind, in the order of its files.
        public IReadOnlyList<ResourceRecord> Records(ResourceType type)
        {
            if (listed != Version) { records.Clear(); listed = Version; }
            if (records.TryGetValue(type, out var list)) return list;
            list = new List<ResourceRecord>();
            foreach (var f in files) if (f.Document.Id == type.Document) Collect(type, f.Name, f.Json.Root, list);
            records[type] = list;
            return list;
        }
        static void Collect(ResourceType type, string file, JsonNode root, List<ResourceRecord> into)
        {
            var at = new List<(JsonNode node, string[] path)> { (root, new string[0]) };
            foreach (var step in type.At)
            {
                var next = new List<(JsonNode, string[])>();
                foreach (var a in at)
                    if (step == "*") next.AddRange(Entries(a.node).Select(e => (e.node, a.path.Append(e.step).ToArray())));
                    else if (a.node.Kind == JsonKind.Object && a.node[step] != null) next.Add((a.node[step], a.path.Append(step).ToArray()));
                at = next;
            }
            foreach (var a in at)
            {
                var node = a.node;
                var path = a.path;
                bool inside = type.Shape != "record" && type.At.Contains("*");
                var home = inside ? path.Take(path.Length - 1).ToArray() : null;
                var its = inside ? root.At(home) : null;
                if (type.Shape == "record") { if (node.Kind == JsonKind.Object && type.Keys.Any(k => node[k] != null)) into.Add(Make(type, file, path, node, "", home, its)); }
                else if (node.Kind == (type.Shape == "map" ? JsonKind.Object : JsonKind.Array))
                    foreach (var e in Entries(node))
                        into.Add(Make(type, file, path.Append(e.step).ToArray(), e.node, type.Shape == "map" ? e.step : type.Key != "" ? e.node[type.Key]?.Text ?? "" : e.step, home, its));
            }
        }
        static ResourceRecord Make(ResourceType type, string file, string[] path, JsonNode node, string key, string[] home, JsonNode its) =>
            new ResourceRecord { HomePath = home, Home = its ?? node, Type = type, File = file, Path = path, Node = node, Key = key, Title = type.Title != "" && node.Kind == JsonKind.Object ? node[type.Title]?.Text ?? "" : "" };
        internal static IEnumerable<(string step, JsonNode node)> Entries(JsonNode node)
        {
            if (!node.Holds) yield break;
            for (int i = 0; i < node.Members.Count; i++)
                yield return (node.Kind == JsonKind.Object ? node.Members[i].Key : i.ToString(CultureInfo.InvariantCulture), node.Members[i].Value);
        }
        public DocumentType DocumentOf(ResourceRecord r) => File(r).Document;
        /// The record as it is now, after changes, or null once it is gone.
        public ResourceRecord Again(ResourceRecord r) => r == null ? null : Records(r.Type).FirstOrDefault(o => o.Is(r));
        /// The record that this one is in, or null.
        public ResourceRecord HomeOf(ResourceRecord r) => !r.Inside ? null : Types.Where(t => t.Document == r.Type.Document && t.Shape != "record" && t.At.Length + 1 == r.HomePath.Length)
            .SelectMany(t => Records(t)).FirstOrDefault(o => o.File == r.File && o.Path.SequenceEqual(r.HomePath));
        /// The records of a kind that are in this one.
        public List<ResourceRecord> In(ResourceRecord home, ResourceType type) => Records(type).Where(r => r.Inside && r.File == home.File && r.HomePath.SequenceEqual(home.Path)).ToList();
        static bool Together(ResourceRecord a, ResourceRecord b) => a.File == b.File && a.HomePath.SequenceEqual(b.HomePath);
        /// Whether a reference in a record can be to another by where that one is: beside it,
        /// or in the record that another field of its own names, as a plan's rooms are its tileset's.
        static bool Within(ResourceRecord r, FieldType f, ResourceRecord o) => (!f.Here || Together(r, o)) && (f.In == "" || o.Inside && o.HomePath.Last() == r.Node[f.In]?.Text);
        /// Whether that other field names no record there is. That is wrong by itself, and says nothing of the rest.
        bool Nowhere(ResourceRecord r, FieldType f) => f.In != "" && FieldAt(r.Type, new[] { f.In }) is FieldType home && !Records(TypeOf(home.To)).Any(o => o.Key == r.Node[f.In]?.Text);
        /// One more in a record that has a list of others. Gives the new one.
        public ResourceRecord AddIn(ResourceRecord home, string[] list, ResourceType type)
        {
            var none = type.Fields.FirstOrDefault(f => f.Required && f.Fits != "" && f.Here && !Records(TypeOf(f.To)).Any(r => r.HomePath.SequenceEqual(home.Path) && Fits(f, r)));
            if (none != null) throw new InvalidOperationException(none.Label + ": " + none.Fits + " There is none here yet.");
            var taken = new HashSet<string>(In(home, type).Select(r => r.Key));
            string key = Unlike("new-" + type.Label.ToLowerInvariant().Replace(' ', '-'), taken);
            string step = key;
            if (type.Shape == "map")
            {
                Free(home, list);
                Do(home, "Add to " + Words(list), File(home).Json.Add(home.Node.At(list), key, Form.Fresh(this, type.Body, null, home)), null);
            }
            else
            {
                step = home.Node.At(list).Members.Count.ToString(CultureInfo.InvariantCulture);
                AddTo(home, list, Form.Fresh(this, type.Fields, new Dictionary<string, string> { [type.Key] = JsonText.Quote(key) }, home));
            }
            return done[done.Count - 1].Record = Records(type).First(r => r.File == home.File && r.Path.SequenceEqual(home.Path.Concat(list).Append(step)));
        }
        /// How many of the drawings that go by a record's signs have this one in them.
        public int Drawn(ResourceRecord home, string signs, string sign)
        {
            int n = 0;
            foreach (var type in Types.Where(t => t.Document == home.Type.Document && t.Fields != null && t.At.Contains("*")))
                foreach (var f in type.Fields.Where(f => f.DrawnSigns == signs))
                    n += In(home, type).Count(r => r.Node[f.Key]?.Kind == JsonKind.Array && r.Node[f.Key].Members.Any(m => m.Value.Kind == JsonKind.String && Signs(m.Value.Text).Contains(sign)));
            return n;
        }
        /// A record that was there before the files were opened again.
        public ResourceRecord Like(ResourceRecord was)
        {
            var type = TypeOf(was.Type.Id);
            var all = type == null ? new List<ResourceRecord>() : Records(type).Where(r => r.File == was.File && r.Key == was.Key).ToList();
            return all.FirstOrDefault(r => r.HomePath.SequenceEqual(was.HomePath)) ?? all.FirstOrDefault();
        }
        public ResourceRecord Find(string type, string key, string file = null)
        {
            var t = TypeOf(type);
            return t == null ? null : Records(t).FirstOrDefault(r => r.Key == key && (file == null || r.File == file));
        }

        /// Records that have all the words: by key first, then by name, then by what is in them.
        public List<ResourceRecord> Search(string words, ResourceType only = null)
        {
            var all = words.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
            var exact = new List<ResourceRecord>();
            var named = new List<ResourceRecord>();
            var inside = new List<ResourceRecord>();
            foreach (var type in only == null ? Types : new[] { only })
                foreach (var r in Records(type))
                {
                    string name = r.Key + " " + r.Title + " " + type.Label;
                    if (all.All(w => Has(name, w))) (all.Contains(r.Key) ? exact : named).Add(r);
                    else if (all.All(w => Has(name, w) || Has(File(r).Json.Text, w, r.Node.Start, r.Node.End))) inside.Add(r);
                }
            exact.AddRange(named);
            exact.AddRange(inside);
            return exact;
        }
        static bool Has(string text, string word) => text.IndexOf(word, StringComparison.OrdinalIgnoreCase) >= 0;
        static bool Has(string text, string word, int from, int to) => text.IndexOf(word, from, to - from, StringComparison.OrdinalIgnoreCase) >= 0;
        OpenFile File(ResourceRecord r) => files.Find(f => f.Name == r.File);

        // ---- what may be changed

        /// Why a field of a record can't be changed here, or null. Without a
        /// path: why the record can't be taken away or another made of it.
        /// By what the game says of its data, as project/ownership.cjs has it:
        /// what it says nothing of can only be looked at.
        public string Locked(ResourceRecord r, string[] path = null) => Locked(File(r), r.Type, r.Key, path) ?? Kept(r, path, false) ?? (path != null && Known(r, path) ? "This stays: nothing here can tell what goes by it." : null);
        /// Why a value in a list whose entries go by their places can't be changed,
        /// or (whole) why what is there can't be taken out, or null: only what
        /// the game had when it was last saved.
        string Kept(ResourceRecord r, string[] path, bool whole)
        {
            if (r.Type.Fields == null || path == null) return null;
            for (int i = 1; i < path.Length; i++)
            {
                if (!(FieldAt(r.Type, path.Take(i).ToArray()) is FieldType f) || f.Kept == "" || Stood(r, path.Take(i + 1).ToArray()) == null) continue;
                if (f.KeptBy == "" || (path.Length == i + 1 ? whole : path[i + 1] == f.KeptBy)) return f.Kept;
            }
            if (!whole) return null;
            return Stood(r, path) is JsonNode was && FieldAt(r.Type, path) is FieldType own ? Untouched.Lost(own, was, null).Select(x => x.text).FirstOrDefault() : null;
        }
        /// Why something can't be taken out as saved games go by it, or null.
        public string Lasts(ResourceRecord r, string[] path) => Kept(r, path, true);
        /// What a record had somewhere when it was last saved. Only one that goes
        /// by its key is looked for: another is itself wherever it is.
        JsonNode Stood(ResourceRecord r, string[] path) => r.Type.Shape == "list" ? null : Former(r)?.At(path);
        /// Where something that was changed still has to go as it was, or null:
        /// the list, and what to put there.
        public (string[] path, string raw)? Owes(ResourceRecord r, string[] path)
        {
            if (!(FieldAt(r.Type, path) is FieldType f) || f.Past == "" || !Untouched.Lost(r.Type.Body, Stood(r, new string[0]), r.Node).Any(x => x.path.SequenceEqual(path))) return null;
            return (path.Take(path.Length - 1).Append(f.Past).ToArray(), File(r).Was.Raw(Stood(r, path)));
        }
        /// What a field is called.
        public string LabelOf(ResourceRecord r, string[] path) => FieldAt(r.Type, path)?.Label ?? Words(path);
        /// Puts it there.
        public void Pay(ResourceRecord r, string[] path)
        {
            var owed = Owes(r, path);
            if (owed == null) return;
            if (r.Node.At(owed.Value.path) == null) Set(r, owed.Value.path, "[" + owed.Value.raw + "]");
            else AddTo(r, owed.Value.path, owed.Value.raw);
        }
        /// Whether a field is what the game knows a record by. Such a record can't get another one, as a save has it
        /// (project/save.cjs), unless it had none, or shared it with another in the same list and so wasn't known by it.
        bool Known(ResourceRecord r, string[] path) => path.Length == 1 && r.Type.Shape == "list" && r.Type.Key != "" && path[0] == r.Type.Key && !r.Type.Many && !r.Type.Spare && r.Key != ""
            && ByName(r) && Former(File(r), ListOf(r)).Members.Count(m => KeyIn(r.Type, m.Value) == r.Key) == 1;
        /// Without a key: why there can't be another record of the kind.
        string Locked(OpenFile file, ResourceType type, string key, string[] path)
        {
            var document = file.Document;
            if (document.ReadOnly != "") return document.ReadOnly;
            foreach (var g in generated)
                if (g.File == file.Name && (g.Type == "" || g.Type == type.Id) && (g.Keys == null || key != null && g.Keys.Contains(key)) &&
                    (g.Fields == null || path == null || path.Length == 0 || g.Fields.Contains(path[0])))
                    return "Made by " + g.By + (g.From == "" ? "" : " from " + g.From) + ", which would write over a change here.";
            if (!authored.Contains(file.Name))
                return Name + " doesn't say whether this is made by hand or by a script, so it can only be looked at. Its " + manifest + " can say so (\"authored\", \"generated\").";
            if (!type.Saves) return "Nothing here can tell yet whether a change to this is right, so it can only be looked at.";
            if (document.Format != "" && file.Json.Root["format"]?.Text != document.Format)
                return "This file isn't in format " + document.Format + ", the only one that can be checked here, so it can only be looked at.";
            for (int i = 1; path != null && i <= path.Length; i++)
                if (FieldAt(type, path.Take(i).ToArray()) is FieldType f && f.Fixed != "") return f.Fixed;
            if (path != null && path.Length > 0 && type.Fields != null && FieldAt(type, path) == null)
                return "Nothing can check this field, so it has to stay as it was.";
            return null;
        }

        // ---- changes

        /// Puts a value, as JSON, at a field that is there or not yet. merge:
        /// one name for changes to a record that are one to a person, like a
        /// drag, until something else is done or Settle.
        public void Set(ResourceRecord r, string[] path, string raw, string merge = null)
        {
            Free(r, path);
            var json = File(r).Json;
            var node = r.Node.At(path);
            if (merge != null) merge += "|" + r.File + "|" + string.Join("/", r.Path);
            if (node != null) { if (json.Raw(node) != raw) Do(r, "Change " + Words(path), Whole(r, json.Replace(node, raw)), merge); return; }
            var holder = r.Node.At(path.Take(path.Length - 1));
            if (holder == null || holder.Kind != JsonKind.Object) throw new InvalidOperationException("There is nowhere to put " + Words(path) + ".");
            var fields = FieldsAt(r.Type, path.Take(path.Length - 1).ToArray());
            Do(r, "Add " + Words(path), Whole(r, json.Add(holder, path[path.Length - 1], raw, fields?.Select(f => f.Key).ToList())), merge);
        }
        public void Remove(ResourceRecord r, string[] path)
        {
            Free(r, path);
            var holder = r.Node.At(path.Take(path.Length - 1));
            int i = holder == null ? -1 : holder.IndexOf(path[path.Length - 1]);
            if (i >= 0) Do(r, "Remove " + Words(path), Whole(r, File(r).Json.Remove(holder, i)), null);
        }
        /// Another entry at the end of a list in a record: raw, or one like the last.
        public void AddTo(ResourceRecord r, string[] list, string raw = null)
        {
            Free(r, list);
            var node = r.Node.At(list);
            if (raw == null) raw = File(r).Json.Raw(node.Members[node.Members.Count - 1].Value);
            Do(r, "Add to " + Words(list), Whole(r, File(r).Json.Insert(node, node.Members.Count, raw)), null);
        }
        /// A change inside a record, unless it would lose, change or put in
        /// something that nobody described. The save refuses it as well.
        TextChange Whole(ResourceRecord r, TextChange change)
        {
            int from = change.At - r.Node.Start;
            string raw = File(r).Json.Raw(r.Node), now = raw.Substring(0, from) + change.Added + raw.Substring(from + change.Removed.Length);
            var lost = Untouched.Look(r.Type, r.Node, new JsonText(now).Root);
            if (lost.Count > 0) throw new InvalidOperationException((lost[0].path.Length == 0 ? "" : Words(lost[0].path) + ": ") + lost[0].text);
            return change;
        }

        /// Where a new record of a kind goes: the first file that has a place for
        /// one and may be changed, or null. list: null where the file has nothing
        /// of the kind yet, not even what those are in.
        OpenFile Place(ResourceType type, out JsonNode list)
        {
            list = null;
            // "*" is the place of another record.
            bool map = type.Shape == "map" && (type.Name != null || type.KeyTo != "");
            if (type.Shape != "list" && !map || type.Fields == null || type.At.Length == 0 || type.At.Contains("*")) return null;
            foreach (var f in files)
            {
                if (f.Document.Id != type.Document || Locked(f, type, null, null) != null) continue;
                var holder = f.Json.Root;
                foreach (var step in type.At.Take(type.At.Length - 1)) if (holder != null && holder.Kind == JsonKind.Object) holder = holder[step];
                if (holder != null && holder.Kind != JsonKind.Object) continue;
                list = holder?[type.At[type.At.Length - 1]];
                if (list == null || list.Kind == (map ? JsonKind.Object : JsonKind.Array) && !(list.Members.Count >= type.Max)) return f;
            }
            return null;
        }
        /// Whether there can be a new record of a kind, also where there is none to copy.
        public bool CanMake(ResourceType type) => Place(type, out _) != null && (type.KeyTo == "" || Unmade(type).Count > 0) && (type.Many || type.Key == "" || Unused(type) != null) && type.Fields.All(Has) && WithOthers(type);
        /// The records that a new one of this kind could go by: those that none does yet.
        public List<ResourceRecord> Unmade(ResourceType type)
        {
            var taken = Taken(type);
            return TypeOf(type.KeyTo) is ResourceType to ? Records(to).Where(r => r.Key != "" && !taken.Contains(r.Key) && (type.KeyHas == "" || r.Node[type.KeyHas] != null)).ToList() : new List<ResourceRecord>();
        }
        // What only stands beside others: without those, the engine takes none.
        bool WithOthers(ResourceType type) => type.With == null || !(TypeOf(type.With) is ResourceType other) || Records(other).Count > 0;
        // A field that has to name one of something, of which there is none, couldn't be right.
        bool Has(FieldType f) => !f.Required || f.WhenKey != null || f.Kind != "ref" || f.Other.Length > 0 || !(TypeOf(f.To) is ResourceType to) || Records(to).Any(r => Fits(f, r));
        /// The choice that no record of a kind has, or null. Of a key that isn't one of a few: "".
        string Unused(ResourceType type) => type.Fields.FirstOrDefault(f => f.Key == type.Key && f.Kind == "choice")?.Options.FirstOrDefault(o => !Taken(type).Contains(o)) ?? (type.Fields.Any(f => f.Key == type.Key && f.Kind == "choice") ? null : "");
        /// A new record with what it needs, at the end of the others. What it is
        /// to be is for whoever made it to say, and its problems say what is left of that.
        /// of: what it goes by, for a kind that goes by other records.
        public ResourceRecord New(ResourceType type, ResourceRecord of = null)
        {
            if (type.KeyTo != "" && (of == null || !Unmade(type).Any(r => r.Is(of)))) throw new InvalidOperationException("There can't be another " + type.Label.ToLowerInvariant() + " for this.");
            var file = Place(type, out var list);
            string key = file == null || type.Many || type.Key == "" ? "" : Unused(type);
            if (file == null || key == null || !type.Fields.All(Has) || !WithOthers(type)) throw new InvalidOperationException("There can't be another " + type.Label.ToLowerInvariant() + " here.");
            var its = new Dictionary<string, string>();
            string called = "New " + type.Label.ToLowerInvariant();
            var own = type.Many ? null : type.Fields.FirstOrDefault(f => f.Key == type.Key);
            if (own != null)
            {
                var taken = Taken(type);
                if (key == "" && own.Kind == "int")
                {
                    long n = (long)(own.Min ?? 1);
                    foreach (var r in Records(type)) if (long.TryParse(r.Key, NumberStyles.Integer, CultureInfo.InvariantCulture, out long o)) n = Math.Max(n, o + 1);
                    key = n.ToString(CultureInfo.InvariantCulture);
                }
                else if (key == "") key = Unlike(called.ToLowerInvariant().Replace(' ', '-'), taken);
                its[own.Key] = own.Kind == "int" ? key : JsonText.Quote(key);
            }
            var title = type.Fields.FirstOrDefault(f => f.Key == type.Title && f != own && f.Kind == "text" && f.Filled);
            if (title != null) its[title.Key] = JsonText.Quote(type.Once.Contains(title.Key) ? Unlike(called + " ", Titles(type), called) : called);
            // What only one can be for is for one that no other has yet, if there is any.
            var sole = type.Once.Length != 1 ? null : type.Fields.FirstOrDefault(f => f.Key == type.Once[0] && f.Kind == "ref" && f.Required && f.In == "" && !f.Here);
            if (sole != null)
            {
                var had = Records(type).Select(r => r.Node[sole.Key]?.Text).ToList();
                string free = Kinds(sole).SelectMany(Records).Where(r => Fits(sole, r)).SelectMany(r => Calls(sole, r)).FirstOrDefault(k => !had.Contains(k));
                if (free != null) its[sole.Key] = JsonText.Quote(free);
            }
            string raw = Form.Fresh(this, type.Fields, its);
            if (type.Shape == "map")
            {
                key = of != null ? of.Key : Unlike(called.ToLowerInvariant().Replace(' ', '-'), Taken(type));
                var one = new ResourceRecord { Type = type, File = file.Name, Path = type.At.Append(key).ToArray(), Key = key };
                Do(one, called, list == null ? Begin(file, type, "{" + JsonText.Quote(key) + ": " + raw + "}") : file.Json.Add(list, key, raw), null);
                return done[done.Count - 1].Record = Again(one);
            }
            int at = list == null ? 0 : list.Members.Count;
            var record = new ResourceRecord { Type = type, File = file.Name, Path = type.At.Append(at.ToString(CultureInfo.InvariantCulture)).ToArray(), Key = type.Many || own == null ? "" : key };
            Do(record, called, list == null ? Begin(file, type, "[" + raw + "]") : file.Json.Insert(list, at, raw), null);
            return done[done.Count - 1].Record = Records(type).First(r => r.File == file.Name && r.Path.SequenceEqual(record.Path));
        }

        // What the records of a kind are in, where the file has nothing of them yet.
        static TextChange Begin(OpenFile file, ResourceType type, string all)
        {
            var holder = file.Json.Root;
            int i = 0;
            while (i < type.At.Length - 1 && holder[type.At[i]] != null) holder = holder[type.At[i++]];
            for (int j = type.At.Length - 1; j > i; j--) all = "{" + JsonText.Quote(type.At[j]) + ": " + all + "}";
            return file.Json.Add(holder, type.At[i], all);
        }
        HashSet<string> Titles(ResourceType type) => new HashSet<string>(Records(type).Select(r => r.Title));

        /// Whether a record can have another name before it in its file.
        /// Only a new one can: what goes by those that the game has, nothing here can tell.
        public bool CanRename(ResourceRecord r) => r.Type.Shape == "map" && r.Type.Name != null && Locked(r) == null && !ByName(r);
        /// Gives a new record another name. Gives the record as it is then.
        public ResourceRecord Rename(ResourceRecord r, string name)
        {
            Free(r, null);
            if (!CanRename(r)) throw new InvalidOperationException("Its name has to stay: nothing here can tell what goes by it.");
            if (name == r.Key) return r;
            string wrong = WrongIn(r.Type.Name, new JsonText(JsonText.Quote(name)).Root);
            if (wrong != null) throw new InvalidOperationException(wrong);
            if (Taken(r.Type, r).Contains(name)) throw new InvalidOperationException("Another " + r.Type.Label.ToLowerInvariant() + " has this name.");
            var used = UsedBy(r);
            if (used.Count > 0) throw new InvalidOperationException("It is used as " + r.Key + " by " + Few(used.Select(u => u.Type.Label.ToLowerInvariant() + " " + u.Name)) + ".");
            var json = File(r).Json;
            var holder = json.Root.At(r.Path.Take(r.Path.Length - 1));
            var now = new ResourceRecord { Type = r.Type, File = r.File, Path = r.Path.Take(r.Path.Length - 1).Append(name).ToArray(), Key = name };
            Do(now, "Name it " + name, json.Rename(holder, holder.IndexOf(r.Key), name), "name|" + r.File + "|" + r.Type.Id);
            var step = done[done.Count - 1];
            step.Record = now;
            if (step.Was == null) step.Was = r;
            return Again(now);
        }

        /// Another record like this one, under a key nobody has. Gives the new one.
        public ResourceRecord Duplicate(ResourceRecord r)
        {
            Free(r, null);
            if (r.Type.Shape == "record") throw new InvalidOperationException("There is one of these.");
            if (r.Type.KeyTo != "") throw new InvalidOperationException("There is one for each.");
            var strange = r.Type.Body == null ? null : Untouched.First(r.Type.Body, r.Node);
            if (strange != null) throw new InvalidOperationException("There can't be another like it: nothing can check its " + string.Join(" ", strange) + ".");
            var json = File(r).Json;
            var holder = json.Root.At(r.Path.Take(r.Path.Length - 1));
            if (holder.Members.Count >= r.Type.Max) throw new InvalidOperationException(Most(r.Type));
            int at = holder.IndexOf(r.Path[r.Path.Length - 1]);
            string raw = json.Raw(r.Node), key = r.Type.Many ? null : FreeKey(r);
            var path = r.Path.ToArray();
            if (r.Type.Shape == "map")
            {
                Do(r, "Copy " + r.Name, json.Add(holder, key, raw), null);
                path[path.Length - 1] = key;
            }
            else
            {
                var own = r.Type.Key == "" ? null : r.Node[r.Type.Key];
                if (own != null && !r.Type.Many)
                    raw = raw.Substring(0, own.Start - r.Node.Start) + (own.Kind == JsonKind.Number ? key : JsonText.Quote(key)) + raw.Substring(own.End - r.Node.Start);
                // Nor should two have a name that no two should.
                var copy = new JsonText(raw);
                var title = r.Type.Once.Length == 1 && r.Type.Once[0] == r.Type.Title ? copy.Root[r.Type.Title] : null;
                if (title != null) copy.Apply(copy.Replace(title, JsonText.Quote(Unlike(r.Title + " ", Titles(r.Type), r.Title))));
                Do(r, "Copy " + r.Name, json.Insert(holder, at + 1, copy.Text), null);
                path[path.Length - 1] = (at + 1).ToString(CultureInfo.InvariantCulture);
            }
            return Records(r.Type).First(o => o.File == r.File && o.Path.SequenceEqual(path));
        }
        static string Most(ResourceType t) => "There can be at most " + Said(t.Max) + " of these.";
        public void Delete(ResourceRecord r)
        {
            Free(r, null);
            if (r.Type.Shape == "record") throw new InvalidOperationException("The game needs these.");
            var json = File(r).Json;
            var holder = json.Root.At(r.Path.Take(r.Path.Length - 1));
            if (holder.Members.Count <= r.Type.Min) throw new InvalidOperationException("There must be at least " + Said(r.Type.Min) + " of these.");
            if (HomeOf(r) is ResourceRecord home && FieldAt(home.Type, r.Path.Skip(r.HomePath.Length).Take(1).ToArray())?.Min is double least && holder.Members.Count <= least) throw new InvalidOperationException("There must be at least " + Said(least) + " of these.");
            // One that nothing goes by is only needed for what it is.
            if ((r.Type.Many || r.Type.Spare) && Untouched.Within(r.Type.Body, r.Node) is string stays) throw new InvalidOperationException(stays);
            if (!r.Type.Many && !r.Type.Spare && Former(r) != null) throw new InvalidOperationException("It can't be taken out: nothing here can tell what still needs it.");
            var used = UsedBy(r);
            if (used.Count > 0) throw new InvalidOperationException(r.Name + " is used by " + Few(used.Select(u => u.Type.Label.ToLowerInvariant() + " " + u.Name)) + ".");
            // With the first of a kind goes what was made for it to be in.
            int up = r.Path.Length - 1;
            while (up > (r.Inside ? r.HomePath.Length : 0) && json.Root.At(r.Path.Take(up)).Members.Count == 1 && Former(File(r), r.Path.Take(up).ToArray()) == null) up--;
            holder = json.Root.At(r.Path.Take(up));
            Do(r, "Delete " + r.Name, json.Remove(holder, holder.IndexOf(r.Path[up])), null);
        }
        /// What a record was when its file was last saved, or null for one that was made since. What only the game's
        /// code or a saved world goes by can't be seen from here. It is that one whatever was done to it since, and
        /// however like it another is.
        JsonNode Former(ResourceRecord r)
        {
            var file = File(r);
            if (r.Type.Shape != "list") return Former(file, r.Path);
            if (r.Type.Key == "") return null;
            var was = file.Origin(r.Node);
            if (was != null) return was;
            // Where its list was written anew as a whole, one that has the key of one that was there counts as that one,
            // unless another here is that one.
            var had = Former(file, ListOf(r))?.Members.Select(m => m.Value).Where(o => KeyIn(r.Type, o) == r.Key).ToList();
            if (had == null || had.Count == 0) return null;
            var here = file.Json.Root.At(ListOf(r)).Members.Select(m => file.Origin(m.Value)).ToList();
            return had.FirstOrDefault(o => !here.Contains(o));
        }
        /// The same for whatever is somewhere in a file. What is in an object is told by its name as well.
        static JsonNode Former(OpenFile file, string[] path)
        {
            var node = file.Json.Root.At(path);
            var was = node == null ? null : file.Origin(node);
            if (was != null || node == null) return was;
            if (path.Length == 0) return file.Was.Root;
            var holder = Former(file, path.Take(path.Length - 1).ToArray());
            return holder != null && holder.Kind == JsonKind.Object ? holder[path[path.Length - 1]] : null;
        }
        /// Whether it was there by the name that it has.
        bool ByName(ResourceRecord r)
        {
            var was = Former(r);
            return was != null && (r.Type.Shape != "map" ? KeyIn(r.Type, was) == r.Key : Former(File(r), ListOf(r))?[r.Key] == was);
        }
        static string[] ListOf(ResourceRecord r) => r.Path.Take(r.Path.Length - 1).ToArray();
        static string KeyIn(ResourceType type, JsonNode node) => node.Kind == JsonKind.Object ? node[type.Key]?.Text ?? "" : "";
        string FreeKey(ResourceRecord r)
        {
            var taken = Taken(r.Type, r);
            bool number = r.Type.Shape != "map" && r.Type.Key != "" && r.Node[r.Type.Key]?.Kind == JsonKind.Number;
            if (number && long.TryParse(r.Key, NumberStyles.Integer, CultureInfo.InvariantCulture, out long n))
            {
                do n++; while (taken.Contains(n.ToString(CultureInfo.InvariantCulture)));
                return n.ToString(CultureInfo.InvariantCulture);
            }
            // One of a few names: the first that nobody has.
            if (r.Type.Fields != null && Unused(r.Type) != "") return Unused(r.Type) ?? throw new InvalidOperationException("There is one of each already.");
            return Unlike(r.Key + "-copy", taken);
        }
        static string Unlike(string stem, HashSet<string> taken, string first = null)
        {
            string key = first ?? stem;
            for (int i = 2; taken.Contains(key); i++) key = stem + i;
            return key;
        }
        // The keys that a record has, or that a script gives to those it makes.
        // beside: only those that are where this one is, as two tilesets may each have a wall.
        HashSet<string> Taken(ResourceType type, ResourceRecord beside = null) => new HashSet<string>(Records(type).Where(o => beside == null || !beside.Inside || type.Shape != "map" || Together(o, beside)).Select(o => o.Key).Concat(generated.Where(g => g.Type == type.Id && g.Keys != null).SelectMany(g => g.Keys)));
        void Free(ResourceRecord r, string[] path) { var why = Locked(r, path); if (why != null) throw new InvalidOperationException(why); }
        static string Words(string[] path) => string.Join(" ", path.Select(p => p.All(char.IsDigit) ? "#" + (int.Parse(p, CultureInfo.InvariantCulture) + 1) : Form.Spoken(p).ToLowerInvariant()));
        static string Few(IEnumerable<string> names)
        {
            var all = names.Distinct().ToList();
            return string.Join(", ", all.Take(3)) + (all.Count > 3 ? " and " + (all.Count - 3) + " more" : "");
        }

        void Do(ResourceRecord r, string label, TextChange change, string merge)
        {
            var file = File(r);
            file.Apply(change);
            undone.Clear();
            var last = done.Count > 0 ? done[done.Count - 1] : null;
            if (merge == null || last == null || last.Merge != merge) done.Add(last = new Step { Label = label, Merge = merge, Record = r });
            last.Changes.Add((file, change));
            Version++;
        }
        /// Ends a drag: the next change is one of its own.
        public void Settle() { if (done.Count > 0) done[done.Count - 1].Merge = null; }

        /// What Undo and Redo would do, or null.
        public string CanUndo => done.Count > 0 ? done[done.Count - 1].Label : null;
        public string CanRedo => undone.Count > 0 ? undone[undone.Count - 1].Label : null;
        /// The record that was changed, to show it.
        public ResourceRecord Undo()
        {
            if (done.Count == 0) return null;
            var s = done[done.Count - 1];
            done.RemoveAt(done.Count - 1);
            for (int i = s.Changes.Count - 1; i >= 0; i--) s.Changes[i].file.Apply(s.Changes[i].change.Back, true);
            s.Merge = null;
            undone.Add(s);
            Version++;
            return Again(s.Record) ?? Again(s.Was);
        }
        public ResourceRecord Redo()
        {
            if (undone.Count == 0) return null;
            var s = undone[undone.Count - 1];
            undone.RemoveAt(undone.Count - 1);
            foreach (var c in s.Changes) c.file.Apply(c.change, true);
            done.Add(s);
            Version++;
            return Again(s.Record);
        }

        // ---- references

        /// The type a field holds the key of, or null, and what else it may say.
        public ResourceType RefersTo(ResourceRecord r, string[] path, out string[] others)
        {
            var f = FieldAt(r.Type, path);
            others = f == null ? new string[0] : f.Other;
            if (f != null && f.Kind == "ref")
            {
                if (Unsaid(f)) return null;
                var to = TypeOf(f.To);
                if (to != null && f.By.Length > 0)
                    others = others.Concat(f.By.SelectMany(by => Records(to).Select(o => Said(o, by))).Where(v => !string.IsNullOrEmpty(v)).Distinct().OrderBy(v => v, StringComparer.Ordinal)).Distinct().ToArray();
                return to;
            }
            foreach (var x in r.Type.References)
                if (x.At.Length == path.Length && !x.At.Contains("#") && x.At.Zip(path, (a, b) => a == "*" || a == b).All(same => same)) { others = x.Other; return TypeOf(x.To); }
            return null;
        }
        static string Said(ResourceRecord r, string field) => r.Node.Kind == JsonKind.Object ? r.Node[field]?.Text : null;
        /// The kinds of record that a reference may be to.
        IEnumerable<ResourceType> Kinds(FieldType f) => f.Or.Prepend(f.To).Select(TypeOf).Where(t => t != null);
        /// The records that a field of this one may say the key of. sign: what goes by another record to that field, if anything does.
        public List<ResourceRecord> Choices(ResourceRecord r, FieldType f, ResourceType to, string sign = null) => (f.Kind == "ref" ? Kinds(f) : new[] { to }).SelectMany(Records).Where(o => Within(r, f, o) && Fits(f, o) && !(f.Another && o.Is(r)) && Like(f, sign, o)).ToList();
        /// Which items go in each place that has to take them, or null while that isn't
        /// known: only the game's rules say so, and they run only in a check (project/check.cjs).
        public Dictionary<string, HashSet<string>> Takes;
        /// Whether an item is known not to go in the place that this field has it in.
        /// The check has the last word: this is for what is offered.
        internal bool Misfit(FieldType f, string place, string item) => f.Goes && Takes != null && place != null && Takes.TryGetValue(place, out var those) && !those.Contains(item);
        /// Whether a record can stand for the one that this goes by.
        internal bool Like(FieldType f, string sign, ResourceRecord to)
        {
            if (sign == null || f.Same.Length + f.Has.Length == 0) return true;
            var from = Records(to.Type).FirstOrDefault(o => o.Key == sign);
            return from != null && from.Node.Kind == JsonKind.Object && to.Node.Kind == JsonKind.Object &&
                f.Same.All(k => Plain(Counted(from, k)) == Plain(Counted(to, k))) && f.Has.All(k => Empty(Counted(from, k)) == Empty(Counted(to, k)));
        }
        /// What a record has in a field, or in one of a part of it ("ledge.base"), or null
        /// also where that means nothing for such a record, as the height of a floor.
        static JsonNode Counted(ResourceRecord r, string path)
        {
            var steps = path.Split('.');
            var field = r.Type.Fields?.FirstOrDefault(x => x.Key == steps[0]);
            return field != null && !Meant(field, r.Node) ? null : r.Node.At(steps);
        }
        // What two values have to have alike to be the same: a number however it is written, and a list in any order.
        static string Plain(JsonNode n) => n == null ? null : n.Kind == JsonKind.Array ? "[" + string.Join(",", n.Members.Select(m => Plain(m.Value)).OrderBy(x => x, StringComparer.Ordinal)) + "]"
            : n.TryNumber(out double d) ? d.ToString("R", CultureInfo.InvariantCulture) : n.Kind + " " + n.Text;
        static bool Empty(JsonNode n) => n == null || n.Kind == JsonKind.Null || n.Text == "" || n.Text == "false" || n.TryNumber(out double d) && d == 0;
        /// Whether a record has what a field wants of it. A star is for whatever it has there, if it has that at all.
        internal static bool Fits(FieldType f, ResourceRecord to) => f.Where.All(w => w.Value.Contains(Said(to, w.Key) ?? "") || w.Value.Contains("*") && Has(to, w.Key));
        static bool Has(ResourceRecord r, string field) => r.Node.Kind == JsonKind.Object && r.Node[field] != null && r.Node[field].Kind != JsonKind.Null;
        /// Whether any name will do, as nothing here says which there are.
        internal bool Unsaid(FieldType f) => f.Free && !Kinds(f).SelectMany(Records).Any();
        // number: whether that is how it is written, where that has to be right as well, as 4 is a tile and "4" is none.
        bool There(ResourceRecord from, FieldType f, string key, bool? number = null) => f.Other.Contains(key) && (number == null || number == f.OtherNumber) || TypeOf(f.To) == null || key != "" && (Unsaid(f) || Nowhere(from, f)) || Kinds(f).SelectMany(Records).Any(r => (Calls(f, r).Contains(key) && (number == null || f.As != "" || number == Numbered(r)) || f.By.Any(by => Said(r, by) == key)) && Within(from, f, r));
        static bool Numbered(ResourceRecord r) => r.Type.Shape == "list" && r.Node.Kind == JsonKind.Object && r.Node[r.Type.Key]?.Kind == JsonKind.Number;
        /// Whether something can go by this name.
        bool IsKey(ResourceRecord from, FieldType keys, string key) => key != "" && (keys.Options.Contains(key) || keys.Pattern != "" && Fits(key, keys.Pattern) || !Named(keys).Any() || Names(from, keys).Contains(key));
        IEnumerable<ResourceRecord> Named(FieldType keys) => TypeOf(keys.To) is ResourceType to ? Records(to) : new List<ResourceRecord>();
        IEnumerable<string> Names(ResourceRecord from, FieldType keys) => Named(keys).Where(r => from == null || Within(from, keys, r)).SelectMany(r => Calls(keys, r));
        /// What something could go by that isn't there yet, and what to call it.
        internal IEnumerable<string> KeysLeft(ResourceRecord from, FieldType keys, JsonNode value) => keys.Options.Concat(Names(from, keys)).Distinct().Where(k => k != "" && value?[k] == null && (keys.Where.Count == 0 || Named(keys).Any(o => o.Key == k && Fits(keys, o))));
        /// Two places may well say the same, two rings for one: then each goes by its key too.
        internal string Called(FieldType keys, string key)
        {
            if (keys.Said.ContainsKey(key)) return keys.Say(key);
            if (keys.As != "") return key;
            var one = Named(keys).FirstOrDefault(r => r.Key == key);
            if (one == null || one.Title == "") return one != null && Numbered(one) ? one.Type.Label + " " + key : key;
            return Named(keys).Any(r => r != one && r.Title == one.Title) ? one.Title + " (" + key + ")" : one.Title;
        }
        /// What a field may say for a record that it refers to: its key, or what the
        /// record has in some field, which may be a list, or several words in one.
        internal static List<string> Calls(FieldType f, ResourceRecord r)
        {
            if (f.As == "") return new List<string> { r.Key };
            var has = r.Node.Kind == JsonKind.Object ? r.Node[f.As] : null;
            var all = has == null ? new List<string>() : has.Kind == JsonKind.Array ? has.Members.Where(m => !m.Value.Holds).Select(m => m.Value.Text).ToList() : has.Holds ? new List<string>() : new List<string> { has.Text };
            return f.Split == "" ? all : all.SelectMany(s => s.Split(new[] { f.Split }, StringSplitOptions.None)).Distinct().ToList();
        }
        /// Records that hold this one's key where a key of its kind belongs, or
        /// a word that no other than this one has.
        public List<ResourceRecord> UsedBy(ResourceRecord r)
        {
            var all = new List<ResourceRecord>();
            if (r.Key == "") return all;
            foreach (var type in Types)
                foreach (var o in Records(type))
                    if (!o.Is(r) && (type.KeyTo == r.Type.Id && o.Key == r.Key || KeysIn(o).Any(k => k.to == r.Type.Id && (k.f == null ? k.key == r.Key : Calls(k.f, r).Contains(k.key) && Within(o, k.f, r) && (k.f.What == "" || !Choices(o, k.f, r.Type).Any(x => !x.Is(r) && Calls(k.f, x).Contains(k.key))))))) all.Add(o);
            return all;
        }
        IEnumerable<(string to, string key, string[] path, FieldType f)> KeysIn(ResourceRecord r)
        {
            foreach (var x in r.Type.References)
                foreach (var k in Follow(r.Node, x.At, 0, new string[0])) if (!x.Other.Contains(k.key)) yield return (x.To, k.key, k.path, null);
            if (r.Type.Body != null)
                foreach (var k in KeysIn(r.Node, r.Type.Body, new string[0])) yield return k;
        }
        static IEnumerable<(string to, string key, string[] path, FieldType f)> KeysIn(JsonNode node, FieldType[] fields, string[] path)
        {
            if (fields == null || node.Kind != JsonKind.Object) yield break;
            foreach (var f in fields)
                if (node[f.Key] != null)
                    foreach (var k in KeysIn(node[f.Key], f, path.Append(f.Key).ToArray())) yield return k;
        }
        static IEnumerable<(string to, string key, string[] path, FieldType f)> KeysIn(JsonNode node, FieldType f, string[] path)
        {
            if (f.Kind == "ref") { if (!node.Holds && !f.Other.Contains(node.Text)) foreach (string to in f.Or.Prepend(f.To)) yield return (to, node.Text, path, f); }
            else if (f.Kind == "record") { foreach (var k in KeysIn(node, f.Fields, path)) yield return k; }
            else if ((f.Kind == "list" || f.Kind == "signs") && f.Of != null)
                foreach (var e in Entries(node))
                {
                    if (f.Keys != null) yield return (f.Keys.To, e.step, path.Append(e.step).ToArray(), f.Keys.As == "" ? null : f.Keys);
                    foreach (var k in KeysIn(e.node, f.Of, path.Append(e.step).ToArray())) yield return k;
                }
        }
        static IEnumerable<(string key, string[] path)> Follow(JsonNode node, string[] at, int from, string[] path)
        {
            if (from == at.Length) { if (!node.Holds) yield return (node.Text, path); yield break; }
            foreach (var e in Entries(node))
                if (at[from] == "#") yield return (e.step, path.Append(e.step).ToArray());
                else if (at[from] == "*" || at[from] == e.step)
                    foreach (var k in Follow(e.node, at, from + 1, path.Append(e.step).ToArray())) yield return k;
        }

        // ---- fields

        /// How a field at a path of a record is described, or null.
        public static FieldType FieldAt(ResourceType type, string[] path)
        {
            var f = type.Body;
            var fields = type.Fields;
            foreach (var step in path)
            {
                f = f != null && (f.Kind == "list" || f.Kind == "signs") ? f.Of : fields?.FirstOrDefault(x => x.Key == step);
                if (f == null) return null;
                fields = f.Fields;
            }
            return f;
        }
        static FieldType[] FieldsAt(ResourceType type, string[] path) => path.Length == 0 ? type.Fields : FieldAt(type, path)?.Fields;

        /// What is wrong with a record, as far as its description tells. The
        /// engine's own check of the whole game is the last word (project/check.cjs).
        public List<Problem> Problems(ResourceRecord r)
        {
            var all = new List<Problem>();
            Action<string[], string> say = (path, text) => all.Add(new Problem { Record = r, Path = path, Text = text });
            if (r.Type.Body != null) Look(r, r.Node, r.Type.Body, new string[0], say);
            // Those that the game has already are right as they are.
            if (r.Type.Shape == "map" && r.Type.Name != null && !ByName(r) && WrongIn(r.Type.Name, new JsonText(JsonText.Quote(r.Key)).Root) is string wrong) say(new string[0], r.Type.Name.Label + ": " + wrong);
            if (r.Type.Shape == "list" && r.Type.Key != "" && !r.Type.Many && Records(r.Type).Count(o => o.File == r.File && o.Path.Take(o.Path.Length - 1).SequenceEqual(r.Path.Take(r.Path.Length - 1)) && o.Key == r.Key) > 1)
                say(new[] { r.Type.Key }, "Another " + r.Type.Label.ToLowerInvariant() + " has this too.");
            if (r.Type.Shape == "list" && int.Parse(r.Path[r.Path.Length - 1], CultureInfo.InvariantCulture) == r.Type.Max) say(new string[0], Most(r.Type));
            if (r.Type.OnceUnsaid != "")
            {
                var others = Others(r);
                string mine = Said(r.Type.Fields.First(f => f.Key == r.Type.Once[0]), r);
                if (mine != null) foreach (var o in others.Where(o => o.Value == mine)) say(new[] { r.Type.Once[0] }, Alike(r, others, o));
            }
            else if (r.Type.Once.Length > 0 && r.Node.Kind == JsonKind.Object && Records(r.Type).Any(o => o.File == r.File && !o.Is(r) && o.Node.Kind == JsonKind.Object && r.Type.Once.All(k => Reads(o.Node[k]).Intersect(Reads(r.Node[k])).Any())))
                say(new[] { r.Type.Once[0] }, r.Type.OnceSays);
            foreach (var x in r.Type.References)
                foreach (var k in Follow(r.Node, x.At, 0, new string[0]))
            {
                var to = TypeOf(x.To);
                // An empty one says "any" or "none".
                if (to != null && !x.Other.Contains(k.key) && !string.IsNullOrEmpty(k.key) && Find(x.To, k.key) == null) say(k.path, "There is no " + to.Label.ToLowerInvariant() + " " + k.key + ".");
            }
            foreach (var rule in Rules) if (rule.Type == r.Type.Id) rule.Look(this, r, say);
            if (r.Type.Body != null && r.Type.Shape != "list") foreach (var x in Untouched.Lost(r.Type.Body, Stood(r, new string[0]), r.Node)) say(x.path, x.text);
            return all;
        }
        /// Who has a value of the field that no two of a kind should have alike:
        /// a record, or the engine, for a choice that no record says or (Held) for
        /// something that is in no file.
        public sealed class Holder { public string Value, By; public ResourceRecord Record; public bool Held; }
        /// Everybody but a record who has such a value in its game, or null where
        /// the kind isn't one that the game has something of its own for.
        /// As alikeInAll in project/save.cjs.
        public List<Holder> Others(ResourceRecord r)
        {
            if (r.Type.OnceUnsaid == "") return null;
            var by = r.Type.Fields.First(f => f.Key == r.Type.OnceUnsaid);
            var it = r.Type.Fields.First(f => f.Key == r.Type.Once[0]);
            var root = files.First(f => f.Name == r.File).Json.Root;
            var not = r.Type.OnceAmong.SelectMany(a => a.Value.Skip(root[a.Key] == null || root[a.Key].Kind != JsonKind.Array ? 0 : root[a.Key].Members.Count(m => m.Value.Kind == JsonKind.String && m.Value.Text != ""))).ToList();
            var records = Records(r.Type).Where(o => o.File == r.File && Said(it, o) != null).ToList();
            var all = r.Type.OnceHeld.Where(Goes).SelectMany(h => h.Keys.Select(k => new Holder { Value = k, By = h.By, Held = true })).ToList();
            string mine = r.Node.Kind == JsonKind.Object ? r.Node[by.Key]?.Text : null;
            foreach (var choice in by.Options.Where(o => !not.Contains(o)))
            {
                var other = records.LastOrDefault(o => o.Node[by.Key]?.Text == choice);
                if (choice != mine) all.Add(new Holder { Value = other == null ? it.Starts[choice] : Said(it, other), By = by.Say(choice), Record = other });
                // One that the game goes by another record for, has nothing.
                else if (other != null && !other.Is(r)) return new List<Holder>();
            }
            return mine == null || not.Contains(mine) ? new List<Holder>() : all;
        }
        bool Goes(Held h) => h.Document == "" || files.Any(f => f.Document.Id == h.Document && (h.At.Length == 0 || Read(f.Json.Root.At(h.At)) != ""));
        // As the field has it, in whatever letters the record does.
        static string Said(FieldType f, ResourceRecord o) => o.Node.Kind == JsonKind.Object && o.Node[f.Key] != null ? f.Options.FirstOrDefault(k => string.Equals(k, o.Node[f.Key].Text, StringComparison.OrdinalIgnoreCase)) : null;
        /// Why one shouldn't have a value that another has, or null.
        public string Alike(ResourceRecord r, List<Holder> others, Holder one)
        {
            if (one == null) return null;
            if (one.Record != null) return r.Type.OnceSays;
            if (!one.Held) return "\"" + one.By + "\" has this key already. It is the engine's own for it, as long as it has none here.";
            var it = r.Type.Fields.First(f => f.Key == r.Type.Once[0]);
            var free = it.Options.Where(o => o != Said(it, r) && others.All(h => h.Value != o)).Take(5).Select(it.Say);
            return "\"" + one.By + "\" has this key already, and can't get another. Free are " + string.Join(", ", free) + " and more.";
        }

        // Of a list, any entry that both have is one too many.
        static IEnumerable<string> Reads(JsonNode n) => n != null && n.Kind == JsonKind.Array ? n.Members.Select(m => Read(m.Value)) : new[] { Read(n) };
        // As the game reads it: a field that isn't there is nothing, which is 0 or empty.
        static string Read(JsonNode n) => n == null || !n.Holds && (n.Text == "" || n.Text == "false" && n.Kind == JsonKind.Bool || n.Kind == JsonKind.Null) ? ""
            : n.TryNumber(out double v) ? v == 0 ? "" : v.ToString("R", CultureInfo.InvariantCulture) : n.Kind + " " + n.Text;
        /// Every problem in the files.
        public List<Problem> Problems() => Types.SelectMany(t => Records(t)).SelectMany(r => Problems(r)).ToList();

        /// What a kind needs beyond what its description can say, by whoever knows it.
        public sealed class Rule { public string Type; public Action<ProjectData, ResourceRecord, Action<string[], string>> Look; }
        public readonly List<Rule> Rules = new List<Rule>();

        void Look(ResourceRecord r, JsonNode node, FieldType[] fields, string[] path, Action<string[], string> say)
        {
            if (node.Kind != JsonKind.Object) { say(path, "This must have fields."); return; }
            foreach (var f in fields)
            {
                var at = path.Append(f.Key).ToArray();
                var value = node[f.Key];
                if (value == null) { if (f.Required && Applies(f, node)) say(at, "This is needed."); }
                else
                {
                    var beside = f.Not.FirstOrDefault(k => node[k] != null);
                    if (beside != null) say(at, "This can't go with \"" + fields.First(x => x.Key == beside).Label + "\".");
                    if (f.GivenKey != "" && r.Home[f.GivenKey] == null) say(at, f.GivenSays);
                    var lacks = value.Text == "false" && value.Kind == JsonKind.Bool ? null : f.Needs.FirstOrDefault(k => node[k] == null);
                    if (lacks != null) say(at, "This needs \"" + fields.First(x => x.Key == lacks).Label + "\" as well.");
                    if (!Meant(f, node)) say(at, "This is only for " + Form.Spoken(f.WhenKey).ToLowerInvariant() + " " + string.Join(" or ", f.WhenValues) + ".");
                    Look(r, value, f, at, say);
                    var over = f.Over == "" ? null : fields.FirstOrDefault(x => x.Key == f.Over);
                    if (over != null && node[over.Key] != null && WrongIn(f, value) == null && WrongIn(over, node[over.Key]) == null &&
                        value.TryNumber(out double most) && node[over.Key].TryNumber(out double least) && (float)most <= (float)least)
                        say(at, "This must be more than \"" + over.Label + "\", which is " + Said(least) + ".");
                }
            }
        }
        void Look(ResourceRecord r, JsonNode value, FieldType f, string[] at, Action<string[], string> say)
        {
            var what = WrongIn(f, value);
            if (what != null) { say(at, what); return; }
            if (f.Kind == "record") { if (value.Kind != JsonKind.Null) Look(r, value, f.Fields, at, say); }
            else if (f.Kind == "signs")
            {
                foreach (var e in Entries(value))
                {
                    var one = at.Append(e.step).ToArray();
                    if (f.Keys != null) { if (!IsKey(r, f.Keys, e.step)) say(one, f.Keys.Options.Length == 0 ? "There is no " + (f.Keys.What != "" ? f.Keys.What : f.Keys.To.Replace('-', ' ')) + " " + e.step + "." : "The game has no " + (e.step == "" ? "place without a name" : e.step) + " to put this in."); else if (f.Keys.Where.Count > 0 && !Named(f.Keys).Any(o => o.Key == e.step && Fits(f.Keys, o))) say(one, f.Keys.Fits); }
                    else if (Signs(e.step).Count != 1) say(one, "Each of these goes by one sign, such as a letter.");
                    Look(r, e.node, f.Of, one, say);
                    if (TypeOf(f.Of.To) is ResourceType its && Records(its).FirstOrDefault(o => o.Key == e.node.Text) is ResourceRecord stands && Fits(f.Of, stands) && !Like(f.Of, e.step, stands)) say(one, f.Of.Fits);
                }
                if (f.Min != null && value.Members.Count < f.Min) say(at, "There must be at least " + Said(f.Min) + ".");
            }
            else if (f.Kind == "ref" && !There(r, f, value.Text, value.Kind == JsonKind.Number)) say(at, value.Text == "" ? "This can't be empty." : "There is no " + (f.What != "" ? f.What : string.Join(" or ", f.Or.Prepend(f.To)).Replace('-', ' ')) + " " + (value.Kind == JsonKind.Null ? "null" : value.Text) + (f.In == "" ? "" : " in " + r.Node[f.In]?.Text) + ".");
            else if (f.Another && value.Text == r.Key) say(at, "This can't be the " + r.Type.Label.ToLowerInvariant() + " itself.");
            else if (f.Where.Count > 0 && !f.Other.Contains(value.Text) && TypeOf(f.To) is ResourceType to && !Records(to).Any(o => Calls(f, o).Contains(value.Text) && Within(r, f, o) && Fits(f, o))) say(at, f.Fits);
            else if (f.Kind == "asset" && value.Text != "" && Assets(f.Asset)?.Any(o => Alike(o, value.Text)) == false) say(at, Unusable(f.Asset).Where(o => Alike(o.Key, value.Text)).Select(o => o.Value).FirstOrDefault() ?? "The game has no " + f.Asset + " " + value.Text + " in a folder called Resources.");
            else if (f.DrawnSize != "") { if (WrongDrawn(r, f, value) is string bad) say(at, bad); }
            else if (f.Kind == "list" || f.Kind == "records")
            {
                if (f.Min != null && value.Members.Count < f.Min) say(at, "There must be at least " + Said(f.Min) + ".");
                if (f.Max != null && value.Members.Count > f.Max) say(at, "There can be at most " + Said(f.Max) + ".");
                if (Many(r, f) is int many && value.Members.Count != many) say(at, "There must be " + many + " of these.");
                if (f.Of != null) foreach (var e in Entries(value)) Look(r, e.node, f.Of, at.Append(e.step).ToArray(), say);
            }
        }
        /// How many entries a list has to have because of the record that it is in, or null.
        public static int? Many(ResourceRecord r, FieldType f) => f.AsMany != "" && r.Home?[f.AsMany] != null && r.Home[f.AsMany].TryNumber(out double n) && n == Math.Floor(n) && n >= 0 && n <= 64 ? (int)n : (int?)null;
        /// The signs of a row that is drawn. One may be two of what a text is made of.
        public static List<string> Signs(string row)
        {
            var all = new List<string>();
            for (int i = 0; i < row.Length; i += all[all.Count - 1].Length) all.Add(char.IsHighSurrogate(row[i]) && i + 1 < row.Length && char.IsLowSurrogate(row[i + 1]) ? row.Substring(i, 2) : row.Substring(i, 1));
            return all;
        }
        /// What stands for nothing in a drawing without anybody saying so.
        public static readonly string[] Blank = { ".", " " };
        /// How many cells a drawing has each way, or 0 where nothing says that.
        public static int DrawnSize(JsonNode home, FieldType f) => home?[f.DrawnSize] != null && home[f.DrawnSize].TryNumber(out double n) && n == Math.Floor(n) && n > 0 && n <= 64 ? (int)n : 0;
        // Rows of signs, each a cell: as many as its home says, and no sign it has nothing for.
        static string WrongDrawn(ResourceRecord r, FieldType f, JsonNode rows)
        {
            bool texts = rows.Members.All(m => m.Value.Kind == JsonKind.String), whole = r.Home[f.DrawnSize] != null && r.Home[f.DrawnSize].TryNumber(out double n) && n == Math.Floor(n);
            var size = r.Home[f.DrawnSize];
            if (!texts || whole && (!Is(size, rows.Members.Count) || rows.Members.Any(m => !Is(size, Signs(m.Value.Text).Count)))) return "This must be " + (size?.Text ?? "undefined") + " rows of " + (size?.Text ?? "undefined") + " signs.";
            var known = r.Home[f.DrawnSigns];
            var strange = rows.Members.SelectMany(m => Signs(m.Value.Text)).FirstOrDefault(s => !Blank.Contains(s) && (known == null || known.Kind != JsonKind.Object || known[s] == null));
            return strange == null ? null : "Nothing says what \"" + strange + "\" stands for.";
        }
        static bool Is(JsonNode size, int n) => size.TryNumber(out double v) && v == n;
        internal static bool Applies(FieldType f, JsonNode holder) => Meant(f, holder) && f.Not.All(k => holder[k] == null);
        static bool Meant(FieldType f, JsonNode holder) => f.WhenKey == null || f.WhenValues.Contains(holder[f.WhenKey]?.Text ?? "");
        static string Said(double? n) => n.Value.ToString(CultureInfo.InvariantCulture);
        // So many choices are all said. More would only hide what is wrong.
        const int AllSaid = 20;
        /// Whether a text is a colour as "#a0c040".
        public static bool IsHex(string text) => text.Length == 7 && text[0] == '#' && text.Skip(1).All(Uri.IsHexDigit);
        // As JavaScript has it, where the end is the very end.
        static bool Fits(string text, string pattern) { var m = Regex.Match(text, pattern, RegexOptions.CultureInvariant); return m.Success && m.Length == text.Length; }
        /// What is wrong with one value for a field, or null.
        public static string WrongIn(FieldType f, JsonNode value)
        {
            switch (f.Kind)
            {
                case "int":
                case "number":
                case "colour":
                    if (f.AsText) return value.Kind == JsonKind.String && (IsHex(value.Text) || value.Text == "" && f.None != "") ? null : "This must be a colour such as #a0c040.";
                    // The client keeps numbers in 32 bits.
                    if (!value.TryNumber(out double n) || float.IsInfinity((float)n) || float.IsNaN((float)n)) return "This must be a number.";
                    if (f.Kind != "number" && n != Math.Floor(n)) return "This must be a whole number.";
                    if (f.Kind == "colour") return n < 0 || n > 0xffffff ? "This isn't a colour." : null;
                    if (f.Min != null && n < f.Min) return "This must be " + Said(f.Min) + " or more.";
                    if (f.Above != null && (float)n <= f.Above) return "This must be more than " + Said(f.Above) + ".";
                    if (f.Max != null && n > f.Max) return "This must be " + Said(f.Max) + " or less.";
                    if (f.Step != null && n % f.Step != 0) return "This must be in steps of " + Said(f.Step) + ".";
                    return f.Kind == "int" && f.Max == null && Math.Abs(n) > int.MaxValue ? "This number is too big." : null;
                case "choice":
                    if (value.Kind == (f.AsNumber ? JsonKind.Number : JsonKind.String) && f.Options.Contains(value.Text)) return null;
                    return f.Options.Length <= AllSaid ? "This must be " + string.Join(", ", f.AsNumber ? f.Options.Select(f.Say) : f.Options) + "." : value.Kind == JsonKind.String ? "There is no " + f.Label.ToLowerInvariant() + " called \"" + value.Text + "\"." : "This must be text.";
                case "text":
                case "asset": return value.Kind != JsonKind.String ? "This must be text." : f.Filled && value.Text == "" ? "This can't be empty." : f.Pattern != "" && !Fits(value.Text, f.Pattern) ? f.Says : null;
                case "bool": return value.Kind != JsonKind.Bool ? "This must be yes or no." : f.Only && value.Text != "true" ? "This is yes, or taken out." : null;
                case "list":
                case "records":
                    if (f.Named) goto case "record";
                    return value.Kind == JsonKind.Array ? null : "This must be a list.";
                case "record":
                case "signs": return value.Kind == JsonKind.Object || value.Kind == JsonKind.Null && f.Nothing ? null : "This must have fields.";
                case "ref": return value.Holds ? "This must be one name or number." : null;
                default: return null;
            }
        }

        // ---- saving

        public bool Changed => files.Any(f => f.Json.Text != f.Saved);
        /// The files that are other than they were opened: as they were, for
        /// whoever writes them to see that nobody else has, and as they are to be.
        public List<(string file, string was, string text)> Unsaved() =>
            files.Where(f => f.Json.Text != f.Saved).Select(f => (f.Name, f.Saved, f.Json.Text)).ToList();
        /// Whether a record that nobody changed has to be right as well before
        /// its file is saved: the game would take nothing of it otherwise.
        public bool Counts(ResourceRecord r) { var f = File(r); return f.Document.Whole && f.Json.Text != f.Saved; }
        /// What a change to one record did wrong to another that is in it, or that
        /// it is in, or that refers to what is gone now: none of those was changed
        /// itself. As project/save.cjs has it.
        public List<Problem> Beside()
        {
            var all = new List<Problem>();
            foreach (var type in Types.Where(t => t.Saves && t.Fields != null))
                foreach (var f in files.Where(f => f.Document.Id == type.Document && f.Json.Text != f.Saved))
                {
                    bool inside = type.At.Contains("*") && type.Shape != "record", holds = type.Fields.Any(x => x.Kind == "records");
                    if (!inside && !holds) continue;
                    var was = new JsonText(f.Saved);
                    var old = new List<ResourceRecord>();
                    Collect(type, f.Name, was.Root, old);
                    foreach (var r in Records(type).Where(r => r.File == f.Name))
                    {
                        var before = old.Find(o => o.Key == r.Key && o.HomePath.SequenceEqual(r.HomePath));
                        if (before == null) continue;
                        if (holds && was.Raw(before.Node) != f.Json.Raw(r.Node)) { all.AddRange(Problems(r)); continue; }
                        if (!inside || was.Raw(before.Home) == f.Json.Raw(r.Home)) continue;
                        // What was wrong with it already isn't of this change.
                        var had = new HashSet<string>();
                        Look(before, before.Node, type.Body, new string[0], (path, text) => had.Add(string.Join("/", path) + ": " + text));
                        all.AddRange(Problems(r).Where(p => !had.Contains(string.Join("/", p.Path) + ": " + p.Text)));
                    }
                }
            var found = new HashSet<string>(all.Select(Whole));
            all.AddRange(Adrift().Where(p => found.Add(Whole(p))));
            return all;
        }
        static string Whole(Problem p) => p.Record.File + "\n" + string.Join("/", p.Record.Path) + "\n" + string.Join("/", p.Path) + "\n" + p.Text;
        /// What refers to something that isn't there any more, as a plan to a group
        /// of tiles when the last of them got another. What led nowhere before is left.
        IEnumerable<Problem> Adrift()
        {
            var kinds = new HashSet<string>(Types.Where(t => files.Any(f => f.Document.Id == t.Document && f.Json.Text != f.Saved)).Select(t => t.Id));
            if (kinds.Count == 0) yield break;
            var before = new ProjectData(this);
            foreach (var type in Types.Where(t => t.Saves && t.Fields != null && Referred(new[] { t.Body }).Any(kinds.Contains)))
            {
                var left = new Dictionary<string, ResourceRecord>();
                foreach (var o in before.Records(type)) left[before.Text(o)] = o;
                foreach (var r in Records(type).Where(r => left.ContainsKey(Text(r))))
                {
                    var now = Seen(r);
                    if (now.Count == 0) continue;
                    var had = new HashSet<string>(before.Seen(left[Text(r)]).Select(p => string.Join("/", p.Path) + ": " + p.Text));
                    foreach (var p in now) if (!had.Contains(string.Join("/", p.Path) + ": " + p.Text)) yield return p;
                }
            }
        }
        string Text(ResourceRecord r) => r.File + "\n" + (r.Inside ? string.Join("/", r.HomePath) : r.Key) + "\n" + File(r).Json.Raw(r.Node);
        List<Problem> Seen(ResourceRecord r)
        {
            var all = new List<Problem>();
            Look(r, r.Node, r.Type.Body, new string[0], (path, text) => all.Add(new Problem { Record = r, Path = path, Text = text }));
            return all;
        }
        // The kinds of record that fields refer to.
        static IEnumerable<string> Referred(IEnumerable<FieldType> fields) => (fields ?? new FieldType[0]).Where(f => f != null).SelectMany(f => Referred(f.Fields).Concat(Referred(new[] { f.Of, f.Keys })).Concat(f.Or).Append(f.To)).Where(k => k != "");
        public void MarkSaved() { foreach (var f in files) f.MarkSaved(); Settle(); }

        /// What has been changed, record by record, for people to look over.
        public List<RecordChange> Changes()
        {
            var all = new List<RecordChange>();
            foreach (var f in files)
            {
                if (f.Json.Text == f.Saved) continue;
                var was = new JsonText(f.Saved);
                foreach (var type in Types)
                {
                    if (type.Document != f.Document.Id) continue;
                    var before = new List<ResourceRecord>();
                    Collect(type, f.Name, was.Root, before);
                    var after = Records(type).Where(r => r.File == f.Name).ToList();
                    if (type.Many)
                    {
                        // Nothing says which is which but how they are: first those that are as they
                        // were, then those most like one that was.
                        Func<ResourceRecord, ResourceRecord, bool>[] like =
                        {
                            (o, r) => was.Raw(o.Node) == f.Json.Raw(r.Node), (o, r) => o.Is(r) && o.Name == r.Name, (o, r) => o.Name == r.Name, (o, r) => o.Is(r), (o, r) => o.Key == r.Key,
                        };
                        foreach (var alike in like)
                            foreach (var r in after.ToList())
                            {
                                var o = before.Find(x => alike(x, r));
                                if (o == null) continue;
                                before.Remove(o);
                                after.Remove(r);
                                var fields = Differ(was, o.Node, f.Json, r.Node, null, type);
                                if (fields.Count > 0) all.Add(Told(type, r, fields));
                            }
                        all.AddRange(after.Select(r => new RecordChange { Type = type, File = f.Name, Name = r.Name, Record = r, What = "new" }));
                        all.AddRange(before.Select(o => new RecordChange { Type = type, File = f.Name, Name = o.Name, What = "gone" }));
                        continue;
                    }
                    var old = Numbered(before);
                    var now = Numbered(after);
                    foreach (var r in now)
                        if (!old.TryGetValue(r.Key, out var o)) all.Add(new RecordChange { Type = type, File = f.Name, Name = r.Value.Name, Record = r.Value, What = "new" });
                        else if (was.Raw(o.Node) != f.Json.Raw(r.Value.Node))
                        {
                            var fields = Differ(was, o.Node, f.Json, r.Value.Node, type.Shape == "record" ? type.Keys : null, type);
                            if (fields.Count > 0) all.Add(Told(type, r.Value, fields));
                        }
                    foreach (var o in old) if (!now.ContainsKey(o.Key)) all.Add(new RecordChange { Type = type, File = f.Name, Name = o.Value.Name, What = "gone" });
                }
            }
            return all;
        }
        static RecordChange Told(ResourceType type, ResourceRecord r, List<string> fields) => new RecordChange
        {
            Type = type, File = r.File, Name = r.Name, Record = r, What = string.Join(", ", fields.Select(k => type.Fields?.FirstOrDefault(x => x.Key == k)?.Label ?? Form.Spoken(k))),
        };
        // By what they hang under and their key, and by which it is where several have one.
        static Dictionary<string, ResourceRecord> Numbered(List<ResourceRecord> list)
        {
            var all = new Dictionary<string, ResourceRecord>();
            foreach (var r in list)
            {
                string under = string.Join("/", r.Path.Take(r.Type.Shape == "record" ? r.Path.Length : r.Path.Length - 1)) + "/" + r.Key;
                int n = 0;
                while (all.ContainsKey(under + "#" + n)) n++;
                all.Add(under + "#" + n, r);
            }
            return all;
        }
        static List<string> Differ(JsonText was, JsonNode a, JsonText now, JsonNode b, string[] only, ResourceType type)
        {
            if (a.Kind != JsonKind.Object || b.Kind != JsonKind.Object) return new List<string> { "value" };
            var keys = a.Members.Concat(b.Members).Select(m => m.Key).Distinct().Where(k => only == null || only.Contains(k));
            // Records of their own are told as such.
            keys = keys.Where(k => a[k] == null || b[k] == null || type.Fields?.Any(f => f.Key == k && f.Kind == "records") != true);
            return keys.Where(k => a[k] == null || b[k] == null || was.Raw(a[k]) != now.Raw(b[k])).ToList();
        }
    }
}
