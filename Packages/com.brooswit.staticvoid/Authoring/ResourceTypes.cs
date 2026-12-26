using System;
using System.Collections.Generic;

namespace StaticVoid.Authoring
{
    /// What one field of a record is, for its form (project/resource-types.json).
    /// Only its key and kind are certain; the rest helps people. Asset: what kind
    /// of file of the game's Resources it names. Over: another field of the same
    /// record that it has to be more than. None: what to call an empty one, which a
    /// colour can only be with it. Stands: for a list of places, the field of the same
    /// record that names what they are in, which is the record itself without it.
    public sealed class FieldType
    {
        public string Key = "", Kind = "", Label = "", Help = "", To = "", View = "", Stands = "", Asset = "", Over = "", None = "";
        public double? Min, Max, Above, Step;
        /// What a text has to look like, from its start to its end, and how to say that.
        public string Pattern = "", Says = "";
        /// Why it is only shown: it is described, and still has to stay as it was.
        public string Fixed = "";
        /// Why what a list had when it was saved stays in its places as it is, and
        /// the one field of an entry that this is about ("": all of it).
        public string Kept = "", KeptBy = "";
        /// The list beside this one that has to end with what this was before it
        /// can be anything else, and why.
        public string Past = "", PastSays = "";
        /// The field by which a reference calls a record, where that isn't its key.
        public string As = "";
        /// What stands between several words in that field, where a reference is to any one of them.
        public string Split = "";
        /// What to call that then, where it isn't a record of its own: several tiles make up a group.
        public string What = "";
        /// Other fields of the same record that it can't be there with.
        public string[] Not = { };
        /// A yes that is taken out for a no.
        public bool Only;
        public bool Required, Long;
        /// Text that can't be empty.
        public bool Filled;
        /// A part with fields that may as well say it is nothing.
        public bool Nothing;
        /// Of a list of rows: which fields of the record that this one is in say how
        /// many cells there are each way, and what each sign in them stands for.
        public string DrawnSize = "", DrawnSigns = "";
        /// A field that the record this one is in must have, and why.
        public string GivenKey = "", GivenSays = "";
        /// Other fields of the same record that it can't be there without.
        public string[] Needs = { };
        /// A reference only to those that are in the same record as this one, or in it.
        public bool Here;
        /// What a new one is, as JSON.
        public string First = "";
        /// What to call the entries of a list that has one for each of these.
        public string[] Names = { };
        public string[] Options = { };
        /// What people call those choices that don't say it themselves.
        public Dictionary<string, string> Said = new Dictionary<string, string>();
        public string Say(string option) => Said.TryGetValue(option, out var name) ? name : Form.Spoken(option);
        /// A colour that the data has as "#a0c040", and not as a number.
        public bool AsText;
        /// A choice that the data has as a number, and not as text.
        public bool AsNumber;
        /// One of the Options as the data has it.
        public string Written(string option) => AsNumber ? option : JsonText.Quote(option);
        /// Beside the keys of its kind, what else a reference may say.
        public string[] Other = { };
        /// Whether those are written as numbers.
        public bool OtherNumber;
        /// Other kinds of record, beside To, that a reference may be to.
        public string[] Or = { };
        /// A reference that may be any name where the game has no such records at all.
        public bool Free;
        /// Whether it is an item that is in the place that it goes by, and so has to go there (ProjectData.Takes).
        public bool Goes;
        /// The field of the same record that names the one a reference can only be to something in.
        public string In = "";
        /// Fields of the records a reference is to, any of whose values it may say as well.
        public string[] By = { };
        /// What an entry of a list is.
        public FieldType Of;
        /// Of a list: the field of the record that this one is in which says how many entries it has.
        public string AsMany = "";
        /// Of records in this one: each goes by a name before it, and not by its place in a list.
        public bool Named;
        /// What something goes by here instead of a sign: one of the Options, a
        /// name as Pattern has it, or a record of the kind To, if there are any.
        public FieldType Keys;
        /// One more of those goes by a record to pick out of all there are, not by one of a few places.
        public bool Picks => Keys != null && Keys.Options.Length == 0;
        public FieldType[] Fields = { };
        /// Another field of the same record and the values it must have for this one to mean anything.
        /// Of a reference: only to one that has one of these in each of these fields, and what to say of any other.
        public readonly Dictionary<string, string[]> Where = new Dictionary<string, string[]>();
        public string Fits = "";
        /// Of a reference that something goes by another record of its kind to: what the two have the same of, and what both have or neither.
        public string[] Same = { }, Has = { };
        /// A reference that can't be to the record it is in.
        public bool Another;
        public string WhenKey;
        public string[] WhenValues = { };
        /// What a new record has here at first, by what it has in another field of its own.
        public string StartBy;
        public Dictionary<string, string> Starts = new Dictionary<string, string>();

        internal static FieldType Read(JsonNode n)
        {
            var f = new FieldType
            {
                Key = Text(n, "key"), Kind = Text(n, "kind"), Label = Text(n, "label"), Help = Text(n, "help"), To = Text(n, "to"),
                View = Text(n, "view"), Stands = Text(n, "stands"), Asset = Text(n, "asset"), Over = Text(n, "over"), None = Text(n, "none"), Pattern = Text(n, "pattern"), Says = Text(n, "says"), Fixed = Text(n, "fixed"), As = Text(n, "as"), Fits = Text(n, "fits"), Split = Text(n, "split"), What = Text(n, "what"), Only = Yes(n, "only"), Not = Texts(n["not"]), Step = Number(n, "step"), Required = Yes(n, "required"), Long = Yes(n, "long"), Filled = Yes(n, "filled"), AsText = Text(n, "written") == "text", AsNumber = Text(n, "written") == "number",
                Min = Number(n, "min"), Max = Number(n, "max"), Above = Number(n, "above"), Options = Texts(n["options"]), Other = Texts(n["other"]), Or = Texts(n["or"]), By = Texts(n["by"]),
                Of = n["of"] == null ? null : Read(n["of"]), Keys = n["keys"] == null ? null : Read(n["keys"]), Fields = All(n["fields"]),
            };
            if (n["said"] != null) foreach (var m in n["said"].Members) f.Said[m.Key] = m.Value.Text;
            f.Another = Yes(n, "another"); if (n["like"] != null) { f.Same = Texts(n["like"]["same"]); f.Has = Texts(n["like"]["has"]); }
            f.Nothing = Yes(n, "nothing"); f.Here = Yes(n, "here"); f.In = Text(n, "in"); f.Free = Yes(n, "free"); f.Goes = Yes(n, "goes"); f.Needs = Texts(n["needs"]); f.Names = Texts(n["names"]); f.AsMany = Text(n, "asMany"); f.Named = Yes(n, "named"); f.OtherNumber = n["other"] != null && n["other"].Members.Exists(m => m.Value.Kind == JsonKind.Number);
            if (n["drawn"] != null) { f.DrawnSize = Text(n["drawn"], "size"); f.DrawnSigns = Text(n["drawn"], "signs"); }
            if (n["given"] != null) { f.GivenKey = Text(n["given"], "key"); f.GivenSays = Text(n["given"], "says"); }
            if (n["kept"] != null) { f.Kept = Text(n["kept"], "says"); f.KeptBy = Text(n["kept"], "by"); }
            if (n["past"] != null) { f.Past = Text(n["past"], "in"); f.PastSays = Text(n["past"], "says"); }
            if (n["first"] != null) f.First = Plain(n["first"]);
            var when = n["when"];
            if (when != null && when.Members.Count == 1) { f.WhenKey = when.Members[0].Key; f.WhenValues = Texts(when.Members[0].Value); }
            if (n["where"] != null) foreach (var m in n["where"].Members) f.Where[m.Key] = Texts(m.Value);
            var start = n["start"];
            if (start != null && start.Members.Count == 1) { f.StartBy = start.Members[0].Key; foreach (var m in start.Members[0].Value.Members) f.Starts[m.Key] = m.Value.Text; }
            return f;
        }
        // A value as a new one is written, which is of numbers and words alone.
        static string Plain(JsonNode n) => n.Kind == JsonKind.String ? JsonText.Quote(n.Text) : n.Kind != JsonKind.Object ? n.Text
            : "{" + string.Join(", ", n.Members.ConvertAll(m => JsonText.Quote(m.Key) + ": " + Plain(m.Value))) + "}";
        internal static FieldType[] All(JsonNode list) => list == null ? null : list.Members.ConvertAll(m => Read(m.Value)).ToArray();
        internal static string Text(JsonNode n, string key) => n[key]?.Text ?? "";
        internal static bool Yes(JsonNode n, string key) => n[key]?.Text == "true";
        internal static double? Number(JsonNode n, string key) => n[key] != null && n[key].TryNumber(out double v) ? v : (double?)null;
        internal static string[] Texts(JsonNode list) => list == null ? new string[0] : list.Members.ConvertAll(m => m.Value.Text ?? "").ToArray();
    }

    /// Where in a record there is the key of a record of another type. In
    /// At, "*" is every entry and "#" the entry's own key.
    public sealed class Reference
    {
        public string[] At;
        public string To;
        /// What may stand there that is no record.
        public string[] Other;
    }

    /// Values of a field that the engine has a use of its own for.
    public sealed class Held { public string By, Document; public string[] Keys, At; }

    /// One kind of record: in which kind of document, where, and what it has.
    public sealed class ResourceType
    {
        /// Note: what to know of a record of KeyTo that has one of these.
        public string Id, Label, Document, Shape, Key, Title, View, KeyTo, Note;
        /// What a record of KeyTo needs for one of these to go by it, or "".
        public string KeyHas;
        public string[] At, Keys;
        /// How many there can be in one place, and have to be, where that has an end.
        public double? Max, Min;
        /// Several may have the same key: it only says what to list them by, and
        /// nothing else in the game goes by it, so that any can be taken out.
        public bool Many;
        /// The kind that there must be one of before there can be any of this, or null.
        public string With;
        /// The game has something of its own in place of one that isn't there,
        /// and nothing else goes by it: any can be taken out, the last as well.
        public bool Spare;
        /// Of those, which fields no two should have alike, and why not.
        public string[] Once;
        public string OnceSays;
        /// The field whose every choice the game has something of its own for, where
        /// no record says it: those count as well, but of OnceAmong's only as many
        /// as the file has in the list it is for.
        public string OnceUnsaid;
        public Dictionary<string, string[]> OnceAmong = new Dictionary<string, string[]>();
        /// What the engine itself has some of them for, in no file and so not to be
        /// changed here: all the time, or in games with a kind of document that has
        /// something at a place.
        public Held[] OnceHeld = { };
        /// Whether whoever saves the game can tell if a change to one is right
        /// (project/validate.cjs). The rest can only be looked at.
        public bool Saves;
        /// Null where nobody has described them: the form goes by what is there.
        public FieldType[] Fields;
        /// All of it as one field: a record with those fields, or, where it has none that
        /// everyone knows, what goes by the names in it. Null where nobody described it.
        public FieldType Body;
        public Reference[] References;
        /// Of those that go by a name before them in the file: what such a name has
        /// to be, as a field. Null where nobody described that.
        public FieldType Name;

        internal static ResourceType Read(JsonNode n)
        {
            var type = Each(n);
            if (n["body"] != null) { type.Body = FieldType.Read(n["body"]); type.Fields = new FieldType[0]; }
            else if (type.Fields != null) type.Body = new FieldType { Kind = "record", Fields = type.Fields };
            if (n["once"]?["among"] != null) foreach (var m in n["once"]["among"].Members) type.OnceAmong[m.Key] = FieldType.Texts(m.Value);
            if (n["once"]?["held"] != null)
                type.OnceHeld = n["once"]["held"].Members.ConvertAll(m => new Held
                {
                    Keys = FieldType.Texts(m.Value["keys"]), By = FieldType.Text(m.Value, "by"),
                    Document = m.Value["where"] == null ? "" : FieldType.Text(m.Value["where"], "document"), At = FieldType.Texts(m.Value["where"]?["at"]),
                }).ToArray();
            return type;
        }

        static FieldType Called(JsonNode n)
        {
            var f = n == null ? null : FieldType.Read(n);
            if (f != null) f.Kind = "text";
            return f;
        }
        static ResourceType Each(JsonNode n) => new ResourceType
        {
            Id = FieldType.Text(n, "id"), Label = FieldType.Text(n, "label"), Document = FieldType.Text(n, "document"), Shape = FieldType.Text(n, "shape"),
            Key = FieldType.Text(n, "key"), Title = FieldType.Text(n, "title"), View = FieldType.Text(n, "view"), KeyTo = FieldType.Text(n, "keyTo"), KeyHas = FieldType.Text(n, "keyHas"), Note = FieldType.Text(n, "note"), Many = FieldType.Yes(n, "many"), With = FieldType.Text(n, "with"), Spare = FieldType.Yes(n, "spare"), Saves = FieldType.Yes(n, "saves"), Max = FieldType.Number(n, "max"), Min = FieldType.Number(n, "min"),
            Once = FieldType.Texts(n["once"]?["fields"]), OnceSays = n["once"] == null ? "" : FieldType.Text(n["once"], "says"), OnceUnsaid = n["once"] == null ? "" : FieldType.Text(n["once"], "unsaid"),
            At = FieldType.Texts(n["at"]), Keys = FieldType.Texts(n["keys"]), Fields = FieldType.All(n["fields"]), Name = Called(n["name"]),
            References = n["refs"] == null ? new Reference[0]
                : n["refs"].Members.ConvertAll(m => new Reference { At = FieldType.Texts(m.Value["at"]), To = FieldType.Text(m.Value, "to"), Other = FieldType.Texts(m.Value["other"]) }).ToArray(),
        };
    }

    /// A kind of file, and why it can't be changed here if it can't. Format:
    /// the only one that can be checked, where such files say which they are in.
    /// Whole: the game takes all that is in such a file, or nothing.
    /// Note: what to know of all that is in such a file.
    public sealed class DocumentType { public string Id, Label, ReadOnly, Format, Note; public bool Whole; }

    /// Records, or fields of them, that a tool writes over.
    public sealed class Generated
    {
        public string File, Type, By, From;
        /// Null for every record, and for every field.
        public HashSet<string> Keys, Fields;
    }
}
