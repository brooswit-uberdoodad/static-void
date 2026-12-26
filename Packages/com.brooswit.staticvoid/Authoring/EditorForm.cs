using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace StaticVoid.Authoring
{
    /// The form of the record that is open: a control for each kind of field,
    /// and for those that nobody described by what is in them.
    public sealed partial class EditorScreen
    {
        const float LabelWide = 150, RemoveWide = 26;
        /// The field or entry that was pressed last, as its path with "/" between.
        string picked;
        bool bring;
        readonly HashSet<string> open = new HashSet<string>();
        // What was typed that isn't right, and where. It isn't in the data.
        string wrongAt, wrong;
        // The fields that can be typed in, from top to bottom.
        sealed class TextField { public string Id, Shown; }
        readonly List<TextField> fields = new List<TextField>();
        static string Id(string[] path) => string.Join("/", path);

        /// Shows a field or an entry, and marks it.
        public void Pick(string[] path)
        {
            picked = Id(path);
            bring = true;
            for (int i = 1; i <= path.Length; i++) open.Add(Id(path.Take(i).ToArray()));
        }
        /// Which entry of a list is marked, or -1.
        public int PickedIn(string[] list)
        {
            string from = Id(list) + "/";
            if (picked == null || !picked.StartsWith(from, StringComparison.Ordinal)) return -1;
            return int.TryParse(picked.Substring(from.Length).Split('/')[0], NumberStyles.None, CultureInfo.InvariantCulture, out int i) ? i : -1;
        }

        /// One change to the record that is open. merge: those of one drag, or of
        /// typing in one field, are taken back as one.
        public bool Change(string[] path, string raw, string merge = null) => Try(() => Data.Set(Record, path, raw, merge));
        public void Settle() => Data.Settle();
        /// Another entry at the end of a list, which is then the one that is marked.
        public bool Add(string[] list, string raw)
        {
            int n = Record.Node.At(list).Members.Count;
            if (!Try(() => Data.AddTo(Record, list, raw))) return false;
            Pick(list.Append(n.ToString(CultureInfo.InvariantCulture)).ToArray());
            return true;
        }
        /// Takes an entry out of its list.
        public void TakeOut(string[] entry) { if (Try(() => Data.Remove(Record, entry))) Gone(entry); }
        bool Try(Action act)
        {
            try { act(); }
            catch (InvalidOperationException e) { Say(e.Message, true); return false; }
            Record = Data.Again(Record);
            if (saidBad) Say("");
            return true;
        }

        void Tab(int by)
        {
            if (fields.Count == 0) return;
            int at = fields.FindIndex(f => C.Editing(f.Id));
            if (at < 0 && picked != null) at = fields.FindIndex(f => f.Id == picked || f.Id.StartsWith(picked + "/", StringComparison.Ordinal)) - (by > 0 ? 1 : 0);
            else if (at < 0 && by < 0) at = 0;
            var to = fields[((at + by) % fields.Count + fields.Count) % fields.Count];
            C.Open(to.Id, to.Shown, t => Left());
            picked = to.Id;
            bring = true;
        }
        void Left() { wrongAt = null; Data.Settle(); }

        void FormPane(Box pane)
        {
            fields.Clear();
            if (Record == null) 
            {
                bool none = kind == null || Data.Records(kind).Count == 0;
                C.Line(new Box(pane.X, pane.Y + pane.H / 2 - 44, pane.W, 28), none ? "Nothing here yet" : "Pick one from the list", Look.Title, Look.Off, Align.Middle);
                if (kind != null && Data.CanMake(kind))
                {
                    float wide = Math.Min(pane.W - 32, C.S.Wide(New(kind), Look.Text) + 40);
                    if (C.Button("first", new Box(pane.X + (pane.W - wide) / 2, pane.Y + pane.H / 2, wide, 34), New(kind), true, true)) Make(kind);
                }
                return;
            }
            var r = Record;
            string locked = Data.Locked(r);
            var head = pane.In(16, 10).Top(40, out _);
            // Taken from the right, so the name gets what is left.
            var bar = new Box(head.X, head.Y + 4, head.W, 30);
            // One that nothing else goes by can always go. The rest only while they are new.
            bool own = (r.Type.Many || r.Type.Spare) && r.Type.Saves || changes.Any(c => c.What == "new" && r.Is(c.Record));
            if (r.Type.Shape != "record")
            {
                if (own && C.Button("delete", ref bar, "Delete", true, locked == null)) { C.Drop(); Try(() => Data.Delete(r)); }
                if (r.Type.KeyTo == "" && C.Button("duplicate", ref bar, "Duplicate", true, locked == null)) { C.Leave(); ResourceRecord to = null; if (Try(() => to = Data.Duplicate(r))) Go(to); }
            }
            string name = NameOf(r), type = r.Type.Label;
            bool same = name == type;
            C.Line(new Box(bar.X, head.Y, bar.W, 24), same ? name : type + " " + name, 17, Look.Ink, Align.Left, true);
            C.Line(new Box(bar.X, head.Y + 23, bar.W, 16), r.File + (r.Inside ? ", in " + (Data.HomeOf(r)?.Name ?? r.HomePath.Last()) : ""), Look.Small, Look.Off);

            var body = new Box(pane.X, pane.Y + 56, pane.W, pane.H - 56);
            C.S.Fill(new Box(body.X, body.Y - 1, body.W, 1), Look.Line);
            float y = C.BeginScroll("form", body, form), x = body.X + 16, w = body.W - 36, top = y;
            y += 10;
            if (locked != null)
            {
                // Often it is a field or two that a script makes, and the rest can be changed.
                var those = rows.Where(row => row.Locked == locked).ToList();
                y += Banner(x, y, w, those.Count == 0 || those.Count == rows.Count ? locked : "Not to be changed here: " + string.Join(", ", those.Select(row => row.Label)) + ". " + locked, false);
            }
            var document = Data.DocumentOf(r);
            if (locked == null && document.Note != "") y += Banner(x, y, w, document.Note, false);
            foreach (var t in Data.Types)
                if (t.KeyTo == r.Type.Id && t.Note != "" && Data.Find(t.Id, r.Key) != null) y += Banner(x, y, w, t.Note, false);
            at = -1;
            if (locked == null && Data.CanRename(r)) y = Named(r, x, y, w);
            if (rows.Count == 0) C.Words(x, y, w, "There is nothing in it.", Look.Text, Look.Dim);
            else y = Rows(rows, x, y, w, locked);
            if (bring && at >= 0) Controls.Show(form, Math.Max(0, at - top - 40), at - top + 120, body.H);
            bring = false;
            C.EndScroll("form", body, form, y + 20);
        }
        /// The name that a new record goes by in its file, for as long as it can have another.
        float Named(ResourceRecord r, float x, float y, float w)
        {
            const string id = "its name";
            float label = Math.Min(LabelWide, w * .36f), under = x + label, wide = w - label - RemoveWide;
            C.Words(x, y + (Look.Row - C.S.Tall("x", Look.Text, 1000)) / 2, label - 10, r.Type.Name.Label, Look.Text, Look.Ink);
            var box = new Box(under, y + 1, wide, Look.Row - 2);
            fields.Add(new TextField { Id = id, Shown = r.Key });
            if (C.Pointer.Down && C.Inside(box)) picked = id;
            if (C.Field(id, box, r.Key, out var text, "", wrongAt == id, t => Left()))
                try { wrongAt = null; Record = Data.Rename(r, text); }
                catch (InvalidOperationException e) { wrongAt = id; wrong = e.Message + " Until then it stays " + r.Key + "."; }
            y += Look.Row;
            if (wrongAt == id) y += C.Words(under, y, wide, wrong, Look.Small, Look.Bad) + 3;
            if (r.Type.Name.Help != "") y += C.Words(under, y, wide, r.Type.Name.Help, Look.Small, Look.Dim) + 3;
            return y + 5;
        }
        // Where the marked row is.
        float at;

        float Banner(float x, float y, float w, string text, bool bad)
        {
            float h = C.S.Tall(text, Look.Text, w - 24) + 16;
            C.S.Fill(new Box(x, y, w, h), bad ? Look.BadBack : Look.NoteBack);
            C.S.Fill(new Box(x, y, 3, h), bad ? Look.Bad : Look.Note);
            C.Words(x + 14, y + 8, w - 24, text, Look.Text, Look.Ink);
            return h + 10;
        }

        float Rows(List<FormRow> some, float x, float y, float w, string above)
        {
            foreach (var row in some) if (row.Value != null) y = Row(row, x, y, w, above);
            // What it hasn't got, and could.
            var more = some.Where(r => r.Value == null && r.Locked == null).ToList();
            float left = x;
            foreach (var row in more)
            {
                float wide = Math.Min(w, C.S.Wide("+ " + row.Label, Look.Small) + 20);
                if (left > x && left + wide > x + w) { left = x; y += 30; }
                var box = new Box(left, y + 4, wide, 24);
                left += wide + 6;
                string raw = Form.Fresh(Data, row.Field, null, Record, null, row.Path.Last());
                bool needed = row.Field.Required;
                if (Chip("add " + Id(row.Path), box, "+ " + row.Label, false, raw != null, needed)) { C.Leave(); if (Change(row.Path, raw)) Pick(row.Path); }
            }
            return more.Count > 0 ? y + 36 : y;
        }
        bool Chip(string id, Box box, string text, bool on, bool enabled = true, bool bad = false)
        {
            bool over = enabled && C.Over(box);
            C.S.Fill(box, on ? Look.AccentBack : over ? Look.Over : Look.Raised);
            if (on || bad) C.Frame(box, bad ? Look.Bad : Look.Accent);
            C.Line(box.In(8, 0), text, Look.Small, enabled ? Look.Ink : on ? Look.Dim : Look.Off, Align.Middle);
            return enabled && C.Press(id, box);
        }

        float Row(FormRow row, float x, float y, float w, string above)
        {
            var f = row.Field;
            string id = Id(row.Path);
            bool here = id == picked || picked != null && IsDrawn(row) && picked.StartsWith(id + "/", StringComparison.Ordinal);
            if (here) at = y;
            bool nested = row.Value.Holds && !Chips(row) && !IsDrawn(row);
            if (nested) return Group(row, id, x, y, w, above);
            float start = y;
            float label = Math.Min(LabelWide, w * .36f);
            // What it stands in place of, as that is told apart by its colour too.
            var from = Alone(f) && row.To != null ? Data.Records(row.To).FirstOrDefault(r => r.Key == row.Path.Last()) : null;
            float past = from != null && Dot(from, x, y + 1) ? 24 : 0;
            float tall = C.S.Tall(row.Label, Look.Text, label - 10 - past), high = Math.Max(Look.Row, tall + 10);
            var line = new Box(x, y, w, high);
            if (here && C.Shows(line)) C.S.Fill(new Box(x - 10, y, 3, high - 4), Look.Accent);
            C.Words(x + past, y + (Look.Row - C.S.Tall("x", Look.Text, 1000)) / 2, label - 10 - past, row.Label, Look.Text, row.Locked == null ? Look.Ink : Look.Dim);
            var control = new Box(x + label, y + 1, w - label - RemoveWide, Look.Row - 2);
            y += Math.Max(Look.Row, Control(row, id, control));
            if (row.CanRemove && Cross("remove " + id, new Box(x + w - RemoveWide + 4, start + 1, RemoveWide - 4, Look.Row - 2))) { C.Drop(); Try(() => Data.Remove(Record, row.Path)); }
            string problem = wrongAt == id ? wrong : IsDrawn(row) ? Inside(row) : row.Problem;
            float under = x + label, wide = w - label - RemoveWide;
            if (problem != null) y += C.Words(under, y, wide, problem, Look.Small, Look.Bad) + 3;
            string why = row.Locked != null && row.Locked != above ? row.Locked : null;
            if (why != null) y += C.Words(under, y, wide, why, Look.Small, Look.Note) + 3;
            // What is too long for its field is there to be read as a whole.
            if (f.Long && row.Value?.Kind == JsonKind.String && C.S.Wide(row.Value.Text, Look.Text) > control.W - 16) y += C.Words(under, y, wide, row.Value.Text, Look.Small, Look.Ink) + 3;
            if (f.Help != "") y += C.Words(under, y, wide, f.Help, Look.Small, Look.Dim) + 3;
            return Math.Max(y, start + high) + 5;
        }
        bool Cross(string id, Box box)
        {
            bool over = C.Over(box);
            if (over) C.S.Fill(box, Look.BadBack);
            C.Line(box, "×", 16, over ? Look.Bad : Look.Off, Align.Middle);
            return C.Press(id, box);
        }

        // Rows of signs are for the picture beside the form.
        static bool IsDrawn(FormRow row) => (row.Field.DrawnSize != "" || row.Field.AsMany != "") && row.Value.Kind == JsonKind.Array;
        // What is wrong in one is said here, as what is in it has no rows of its own.
        static string Inside(FormRow row, string at = "") => row.Problem != null ? at + row.Problem : row.Rows.Select((r, i) => Inside(r, at == "" && row.Field.AsMany != "" ? "Column " + (i + 1) + ": " : at)).FirstOrDefault(p => p != null);
        // Few values out of a few: all of them, to press.
        static bool Chips(FormRow row) => row.Value.Kind == JsonKind.Array && row.Field.Of?.Kind == "choice" && row.Value.Members.All(m => m.Value.Kind == (row.Field.Of.AsNumber ? JsonKind.Number : JsonKind.String) && row.Field.Of.Options.Contains(m.Value.Text));

        /// A list or a part with fields of its own: a line for it, and its rows further in.
        float Group(FormRow row, string id, float x, float y, float w, string above)
        {
            bool list = row.Value.Kind == JsonKind.Array, entry = row.Field.Key == "" && row.Path.Length > 1;
            int n = row.Value.Members.Count;
            // Long lists begin closed, entry by entry.
            bool folds = entry, shut = folds && !open.Contains(id);
            var head = new Box(x, y, w, 28);
            if (C.Shows(head))
            {
                if (id == picked) C.S.Fill(new Box(x - 10, y, 3, 28), Look.Accent);
                if (folds) { if (C.Over(head)) C.S.Fill(head, Look.Raised); C.Line(new Box(x + 4, y, 14, 28), shut ? "►" : "▼", 9, Look.Dim); }
            }
            float right = 0;
            if (row.CanRemove) { right = RemoveWide; if (Cross("remove " + id, new Box(head.Right - RemoveWide + 4, y + 1, RemoveWide - 4, 26))) { C.Drop(); TakeOut(row.Path); return y + 32; } }
            if (folds && C.Press("fold " + id, new Box(x, y, w - right, 28))) { if (!shut && id == picked) open.Remove(id); else Pick(row.Path); bring = false; picked = id; }
            var words = new Box(x + (folds ? 22 : 0), y, w - right - (folds ? 22 : 0), 28);
            if (!entry) C.Line(words, row.Label + (list ? " (" + n + ")" : ""), Look.Text, Look.Ink, Align.Left, true);
            else if (C.Shows(head))
            {
                var number = words.Left(Math.Max(34, C.S.Wide(row.Label, Look.Text) + 14), out words);
                C.Line(number, row.Label, Look.Text, row.Problem != null || row.Rows.Any(Wrong) ? Look.Bad : Look.Dim);
                if ((Colours(row.Value).Cast<int?>().FirstOrDefault() ?? Shown(row)) is int rgb) { C.S.Fill(new Box(words.X, y + 7, 14, 14), rgb); words = new Box(words.X + 22, y, words.W - 22, 28); }
                if (shut) C.Line(words, Short(row), Look.Small, Look.Dim);
            }
            y += 30;
            if (row.Problem != null) y += C.Words(x, y, w, row.Problem, Look.Small, Look.Bad) + 4;
            var owed = row.Field.Past != "" ? Data.Owes(Record, row.Path) : null;
            if (owed != null)
            {
                string put = "Add it as it was to \"" + Data.LabelOf(Record, owed.Value.path) + "\"";
                if (Chip("owed " + id, new Box(x, y + 2, Math.Min(w, C.S.Wide(put, Look.Small) + 24), 24), put, false)) { C.Leave(); Try(() => Data.Pay(Record, row.Path)); return y + 34; }
                y += 34;
            }
            if (row.Locked != null && row.Locked != above) y += C.Words(x, y, w, row.Locked, Look.Small, Look.Note) + 4;
            if (row.Stays != null && row.Stays != above && !shut) y += C.Words(x, y, w, row.Stays, Look.Small, Look.Note) + 4;
            if (row.Field.Help != "") y += C.Words(x, y, w, row.Field.Help, Look.Small, Look.Dim) + 4;
            if (shut) return y;
            float from = y;
            if (row.Field.Kind == "records") y = Those(row, x + 16, y, w - 16);
            y = Rows(row.Rows, x + 16, y, w - 16, row.Locked ?? row.Stays ?? above);
            // One that may as well be nothing, as a sign for an empty cell.
            if (row.Field.Nothing && row.Locked == null && row.Stays == null && Untouched.First(row.Field, row.Value) == null)
            {
                if (Chip("nothing " + id, new Box(x + 16, y + 2, Math.Min(w - 16, C.S.Wide("Make it nothing", Look.Small) + 24), 24), "Make it nothing", false)) { C.Leave(); Change(row.Path, "null"); }
                y += 32;
            }
            if (row.CanAdd && row.Field.Kind == "records")
            {
                var type = Data.TypeOf(row.Field.To);
                var box = new Box(x + 16, y + 2, Math.Min(w - 16, C.S.Wide(New(type), Look.Small) + 24), 24);
                if (Chip("add to " + id, box, New(type), false)) { C.Leave(); ResourceRecord to = null; if (Try(() => to = Data.AddIn(Record, row.Path, type))) Go(to); return y + 36; }
                y += 32;
            }
            else if (row.CanAdd && row.Field.Kind == "signs")
            {
                if (Chip("add to " + id, new Box(x + 16, y + 2, Math.Min(w - 16, C.S.Wide("+ Add", Look.Small) + 24), 24), "+ Add", false))
                {
                    C.Leave();
                    if (row.Field.Picks) { PickKey(row); return y + 36; }
                    var path = row.Path.Append(Form.FreeSign(Data, Record, row.Field, row.Value)).ToArray();
                    if (Change(path, Form.Fresh(Data, row.Field.Of, null, Record, null, path.Last()))) Pick(path);
                }
                y += 32;
            }
            else if (row.CanAdd)
            {
                var box = new Box(x + 16, y + 2, Math.Min(w - 16, C.S.Wide("+ Add", Look.Small) + 24), 24);
                if (Chip("add to " + id, box, "+ Add", false)) { C.Leave(); if (Try(() => Data.AddTo(Record, row.Path, Another(row)))) Pick(row.Path.Append(n.ToString(CultureInfo.InvariantCulture)).ToArray()); }
                y += 32;
            }
            else if (row.Nothing != null) y += C.Words(x + 16, y + 2, w - 16, row.Nothing, Look.Small, Look.Note) + 6;
            if (y > from) C.S.Fill(new Box(x + 4, from, 1, y - from - 4), Look.Line);
            return y + 4;
        }
        // Records that are in this one, each to go to.
        float Those(FormRow row, float x, float y, float w)
        {
            foreach (var r in Data.In(Record, Data.TypeOf(row.Field.To)))
            {
                var line = new Box(x, y, w, 24);
                y += 24;
                if (!C.Shows(line)) continue;
                if (C.Item("in " + string.Join("/", r.Path), line, false)) Go(r);
                C.Line(line.In(6, 0), NameOf(r), Look.Text, Look.Accent);
            }
            return y;
        }
        static bool Wrong(FormRow row) => row.Problem != null || row.Rows.Any(Wrong);
        // Like the last one, which is most often nearer to what is wanted than
        // an empty one, unless it has something that nobody described.
        string Another(FormRow list)
        {
            var last = list.Value.Members.Count == 0 ? null : list.Value.Members[list.Value.Members.Count - 1].Value;
            bool like = last != null && last.Kind == JsonKind.Object && (list.Field.Of == null || Untouched.First(list.Field.Of, last) == null);
            return like || list.Field.Of == null ? null : Form.Fresh(Data, list.Field, list.Value, Record);
        }
        // The entries after one that is gone have other numbers now.
        void Gone(string[] path) { string list = Id(path.Take(path.Length - 1).ToArray()) + "/"; open.RemoveWhere(o => o.StartsWith(list, StringComparison.Ordinal)); picked = null; }
        string Short(FormRow row) => string.Join(", ", row.Rows.Where(r => r.Value != null && r.Field.Kind != "colour" && !r.Value.Holds).Select(r => To(r) is ResourceRecord to && to.Title != "" ? to.Title : r.Field.Said.ContainsKey(r.Value.Text) && r.Field.Key == "" ? r.Field.Say(r.Value.Text) : r.Label.ToLowerInvariant() + " " + (r.Field.Kind == "choice" ? r.Field.Say(r.Value.Text) : r.Value.Text)));
        // What an entry looks like where that is up to the record it names.
        int? Shown(FormRow row) => row.Rows.Where(r => r.Value != null).Select(To).Where(r => r != null).Select(r => Swatch(r, out int rgb) ? rgb : (int?)null).FirstOrDefault(c => c != null);
        ResourceRecord To(FormRow row) => row.To == null || row.Value.Holds || row.Field.Split != "" ? null : Data.Choices(Record, row.Field, row.To, row.Path.Last()).FirstOrDefault(r => ProjectData.Calls(row.Field, r).Contains(row.Value.Text));

        // ---- one value

        /// Gives how tall it is, where that is more than a line.
        float Control(FormRow row, string id, Box box)
        {
            var f = row.Field;
            var v = row.Value;
            bool free = row.Locked == null;
            if (Chips(row)) return ChipRow(row, id, box);
            if (row.Field.AsMany != "" && IsDrawn(row))
            {
                C.Line(box, row.Value.Members.Count + (row.Value.Members.Count == 1 ? " column" : " columns") + ", painted in the picture", Look.Text, Look.Dim);
                return 0;
            }
            if (IsDrawn(row))
            {
                int size = ProjectData.DrawnSize(Record.Home, row.Field);
                C.Line(box, (size != row.Value.Members.Count ? row.Value.Members.Count + " rows" : size + " by " + size + " cells") + ", drawn in the picture", Look.Text, Look.Dim);
                return 0;
            }
            if (v.Kind == JsonKind.Null && f.Kind == "record")
            {
                var it = box.Left(70, out box);
                C.Line(it, "nothing", Look.Text, Look.Off);
                string raw = free ? Form.Fresh(Data, f, null, Record) : null;
                if (raw != null && Chip("something " + id, new Box(box.X, box.Y + 2, Math.Min(box.W, C.S.Wide("Make it something", Look.Small) + 24), 24), "Make it something", false)) { C.Leave(); if (Change(row.Path, raw)) Pick(row.Path); }
                return 0;
            }
            if (row.To != null) { Reference(row, id, box); return 0; }
            if (!free)
            {
                if (f.Kind == "colour" && Colour(v) is int rgb) { C.S.Fill(new Box(box.X, box.Y + 6, 16, 16), rgb); C.Line(new Box(box.X + 24, box.Y, box.W - 24, box.H), Hex(rgb), Look.Text, Look.Dim); return 0; }
                string text = v.Kind == JsonKind.Null ? "nothing" : v.Kind == JsonKind.Bool ? v.Text == "true" ? "Yes" : "No" : v.Text == "" ? f.None != "" ? f.None : "empty" : f.Kind == "choice" && f.Said.ContainsKey(v.Text) ? f.Say(v.Text) : v.Text;
                // One long word can't go on in another line.
                if (text.IndexOf(' ') < 0) { C.Line(box, text, Look.Text, Look.Dim); return 0; }
                return C.Words(box.X, box.Y + 5, box.W, text, Look.Text, Look.Dim) + 10;
            }
            switch (f.Kind)
            {
                case "int":
                case "number":
                    box = new Box(box.X, box.Y, Math.Min(box.W - 62, 160), box.H);
                    if (C.Button("less " + id, new Box(box.Right + 4, box.Y, 28, box.H), "−")) Nudge(row, -1);
                    if (C.Button("more " + id, new Box(box.Right + 34, box.Y, 28, box.H), "+")) Nudge(row, 1);
                    Typed(row, id, box, v.Text);
                    return 0;
                case "colour":
                    var swatch = box.Left(38, out box);
                    var now = Colour(v);
                    C.S.Fill(swatch, now ?? (f.AsText ? Look.Panel : 0));
                    C.Frame(swatch, C.Over(swatch) ? Look.Ink : Look.Line);
                    if (C.Press("colour " + id, swatch)) { C.Leave(); picked = id; PickColour(row, swatch); }
                    Typed(row, id, new Box(box.X + 6, box.Y, Math.Min(box.W - 6, 116), box.H), now is int c && !f.AsText ? Hex(c) : v.Text);
                    return 0;
                case "bool": Options(row, id, box, f.Only ? new[] { "true" } : new[] { "true", "false" }, new[] { "Yes", "No" }, o => o); return 0;
                case "choice":
                    var names = f.Options.Select(f.Say).ToArray();
                    if (f.Options.Length <= 5 && names.Sum(n => C.S.Wide(n, Look.Text) + 22) <= box.W) { Options(row, id, box, f.Options, names, f.Written); return 0; }
                    if (C.Button("choose " + id, box, f.Say(v.Text) + "  ▼")) { C.Leave(); if (row.Path.Length == 1 && Record.Type.OnceUnsaid != "" && f.Key == Record.Type.Once[0]) PickFree(row); else PickFrom(row.Label, f.Options.ToList(), f.Say, o => "", o => null, t => f.Options.Where(o => f.Say(o).IndexOf(t.Trim(), StringComparison.OrdinalIgnoreCase) >= 0).ToList(), o => o == v.Text, o => Change(row.Path, f.Written(o))); }
                    return 0;
                case "asset":
                    if (Data.Assets(f.Asset) == null) goto default;
                    if (C.Button("choose " + id, box, (v.Text == "" ? "None" : FileOf(v.Text)) + "  ▼")) { C.Leave(); picked = id; PickAsset(row); }
                    return 0;
                case "null": C.Line(box, "nothing", Look.Text, Look.Off); return 0;
                default:
                    Typed(row, id, box, v.Text);
                    return 0;
            }
        }
        static int? Colour(JsonNode v) => v == null ? null : v.Kind == JsonKind.String ? ProjectData.IsHex(v.Text) ? int.Parse(v.Text.Substring(1), NumberStyles.AllowHexSpecifier, CultureInfo.InvariantCulture) : (int?)null
            : v.TryNumber(out double n) && n >= 0 && n <= 0xffffff ? (int)n : (int?)null;

        void Typed(FormRow row, string id, Box box, string shown)
        {
            fields.Add(new TextField { Id = id, Shown = shown });
            if (C.Pointer.Down && C.Inside(box)) picked = id;
            if (!C.Field(id, box, shown, out var text, row.Field.None, wrongAt == id || row.Problem != null, t => Left())) return;
            string raw = Form.Parse(row.Field, row.Value, text, out string problem);
            wrongAt = raw == null ? id : null;
            wrong = raw == null ? problem + " Until then it stays " + shown + "." : null;
            if (raw != null) Change(row.Path, raw, "type " + id);
        }
        void Nudge(FormRow row, int way)
        {
            C.Leave();
            picked = Id(row.Path);
            if (!row.Value.TryNumber(out double was)) return;
            Change(row.Path, Number(Within(row.Field, was + way * (row.Field.Step ?? (row.Field.Kind == "int" ? 1 : .1)))), "nudge " + picked);
        }
        /// As near to a number as a field allows.
        internal static double Within(FieldType f, double v)
        {
            double step = f.Step ?? (f.Kind == "int" ? 1 : .05);
            if (f.Step != null) v = Math.Round(v / step) * step;
            if (f.Above != null && v <= f.Above) v = f.Above.Value + step;
            if (f.Min != null) v = Math.Max(v, f.Min.Value);
            if (f.Max != null) v = Math.Min(v, f.Max.Value);
            return v;
        }
        internal static string Number(double v) { string s = Math.Round(v, 4).ToString("0.####", CultureInfo.InvariantCulture); return s == "-0" ? "0" : s; }

        void Options(FormRow row, string id, Box box, string[] options, string[] names, Func<string, string> raw)
        {
            for (int i = 0; i < options.Length; i++)
            {
                var one = box.Left(C.S.Wide(names[i], Look.Text) + 20, out box);
                box = new Box(box.X + 2, box.Y, box.W - 2, box.H);
                bool on = row.Value.Text == options[i];
                if (C.Button(id + "=" + options[i], one, names[i], true, false, on) && !on) { C.Leave(); picked = id; Change(row.Path, raw(options[i])); }
            }
        }
        static readonly Dictionary<string, string> Ways = new Dictionary<string, string> { ["n"] = "North", ["e"] = "East", ["s"] = "South", ["w"] = "West" };
        float ChipRow(FormRow row, string id, Box box)
        {
            var options = row.Field.Of.Options;
            // Sides are written as one letter and read as words.
            bool ways = options.All(Ways.ContainsKey);
            float x = box.X, y = box.Y + 2;
            foreach (var o in options)
            {
                string name = ways ? Ways[o] : row.Field.Of.Say(o);
                float w = Math.Min(box.W, C.S.Wide(name, Look.Small) + 20);
                if (x > box.X && x + w > box.Right) { x = box.X; y += 28; }
                int i = row.Value.Members.FindIndex(m => m.Value.Text == o);
                if (Chip(id + "=" + o, new Box(x, y, w, 24), name, i >= 0, row.Locked == null))
                {
                    C.Leave();
                    picked = id;
                    if (i < 0) Try(() => Data.AddTo(Record, row.Path, row.Field.Of.Written(o))); else Try(() => Data.Remove(Record, row.Path.Append(i.ToString(CultureInfo.InvariantCulture)).ToArray()));
                }
                x += w + 4;
            }
            return y + 28 - box.Y;
        }
        /// The colour that a record is known by, in a row of the form, if it has one.
        bool Dot(ResourceRecord r, float x, float y)
        {
            if (!Swatch(r, out int rgb)) return false;
            var dot = new Box(x, y + (Look.Row - 2 - 16) / 2, 16, 16);
            if (C.Shows(dot)) { C.S.Fill(dot, rgb); C.Frame(dot, Look.Line); }
            return true;
        }
        static string Empty(FormRow row) => row.Field.None == "" ? "None" : row.Field.None;
        void Reference(FormRow row, string id, Box box)
        {
            // What several of them have in common is no one of them to go to.
            var to = row.Field.What != "" ? null : To(row);
            var go = to == null ? new Box(box.Right, box.Y, 0, box.H) : box.Cut(44, out box);
            if (to != null) box = new Box(box.X, box.Y, box.W - 4, box.H);
            string name = to != null ? NameOf(to) : row.Value.Text == "" ? Empty(row) : row.Others.Contains(row.Value.Text) ? row.Field.Say(row.Value.Text) : row.Value.Text;
            if (to != null && to.Title == "" && name == to.Key) name = to.Type.Label + " " + name;
            if (row.Locked != null) C.Line(box, name, Look.Text, Look.Dim);
            else if (C.Button("pick " + id, box, name + "  ▼")) { C.Leave(); picked = id; PickRecord(row); }
            if (to != null && row.Locked == null) Dot(to, box.X + 8, box.Y);
            if (to != null && C.Button("go " + id, go, "Go")) Go(to);
        }
    }
}
