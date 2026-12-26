using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace StaticVoid.Authoring
{
    /// A picture to look at and to work in, for a type or a field whose
    /// "view" is the name it is registered under (EditorScreen.Views).
    public interface IView
    {
        /// How tall it wants to be when it is so wide. 0: nothing to show of this one.
        float Tall(EditorScreen screen, ResourceRecord record, string[] path, float width);
        void Draw(EditorScreen screen, Box box, ResourceRecord record, string[] path);
    }

    /// The editor as people see it: what there is, one record's form, and its
    /// pictures. It goes by the kinds of data that the host describes and
    /// knows no game, and no window either: whoever has one calls Draw in
    /// every pass (Surface.cs) and Tick now and then.
    public sealed partial class EditorScreen
    {
        /// By name. A game's own kinds can have views too, in code that uses the editor.
        public readonly Dictionary<string, IView> Views = new Dictionary<string, IView>();
        public readonly Controls C = new Controls();
        public ProjectData Data { get; private set; }
        /// The record that is open, or null.
        public ResourceRecord Record { get; private set; }

        readonly IHost host;
        string root = "", failed, said = "";
        bool copy, opening, saving, saidBad;
        // How long the save that is under way has taken.
        readonly System.Diagnostics.Stopwatch since = new System.Diagnostics.Stopwatch();
        string trust;

        // What is listed.
        ResourceType kind;
        string words = "";
        readonly Scroll kinds = new Scroll(), list = new Scroll(), form = new Scroll(), side = new Scroll(), sheet = new Scroll();
        readonly List<ResourceRecord> visited = new List<ResourceRecord>();

        public EditorScreen(IHost host)
        {
            this.host = host;
            Views["boxes"] = new BoxesView();
            Views["drawing"] = new DrawingView();
            Views["wall"] = new WallView();
            Views["cells"] = new CellsView();
            Open();
        }

        /// Opens the game as its folder has it now. What wasn't saved is gone.
        void Open()
        {
            opening = true;
            failed = null;
            host.Open(root == "" ? null : root, game =>
            {
                opening = false;
                if (game == null) Choose(); else Show(game);
            }, problem => { opening = false; failed = problem; });
        }
        void Show(OpenedGame game)
        {
            var back = Record;
            Data = game.Data;
            root = game.Root;
            copy = game.Copy;
            visited.Clear();
            made = -1;
            popup = null;
            kind = Data.TypeOf(kind?.Id ?? "") ?? Data.Types.FirstOrDefault(t => t.Saves && Data.Records(t).Count > 0) ?? Data.Types.FirstOrDefault(t => Data.Records(t).Count > 0) ?? Data.Types.FirstOrDefault(Data.CanMake);
            Record = back == null ? null : Data.Like(back);
            if (Record == null && kind != null) Record = Data.Records(kind).FirstOrDefault(r => Data.Locked(r) == null) ?? Data.Records(kind).FirstOrDefault();
            reveal = true;
        }

        /// While the user picks a game. The one that is open stays as it is until another is.
        GamePicker picker;
        void Choose()
        {
            C.Leave();
            picker = new GamePicker(host, C, Data == null || failed != null ? null : Data.Name, game =>
            {
                picker = null;
                failed = null;
                // Nothing of the other game goes along, and least of all that its rules may run.
                Record = null;
                kind = null;
                words = "";
                trust = null;
                picked = null;
                list.At = form.At = side.At = kinds.At = 0;
                Say("");
                Show(game);
            }, () => picker = null);
        }

        public void Say(string text, bool bad = false) { said = text; saidBad = bad; }

        /// Opens a record, and shows one of its fields.
        public void Go(ResourceRecord r, string[] path = null)
        {
            if (r == null) return;
            C.Leave();
            r = Data.Again(r) ?? r;
            if (Record != null && !Record.Is(r)) { visited.Add(Record); if (visited.Count > 100) visited.RemoveAt(0); form.At = side.At = 0; picked = null; }
            Record = r;
            if (kind != null && kind != r.Type) { kind = r.Type; words = ""; }
            reveal = true;
            if (path != null) Pick(path);
        }

        // ---- what is worked out from the data, until it changes

        int made = -1;
        ResourceRecord madeFor;
        string madeWords;
        ResourceType madeKind;
        List<FormRow> rows = new List<FormRow>();
        List<ResourceRecord> usedBy = new List<ResourceRecord>(), found = new List<ResourceRecord>();
        List<RecordChange> changes = new List<RecordChange>();
        HashSet<string> changed = new HashSet<string>();
        readonly Dictionary<string, string> named = new Dictionary<string, string>();
        void Work()
        {
            bool other = made != Data.Version;
            if (other)
            {
                // What was said is of the data as it was then.
                if (made >= 0) Say("");
                changes = Data.Changes();
                changed = new HashSet<string>(changes.Where(c => c.Record != null).Select(c => Where(c.Record)));
                // What a record is called where something else has a name for it.
                named.Clear();
                foreach (var t in Data.Types) if (t.KeyTo != "" && t.Title != "")
                    foreach (var r in Data.Records(t)) if (r.Title != "") named[t.KeyTo + "|" + r.Key] = r.Title;
                Record = Data.Again(Record);
            }
            if (other || madeFor != Record)
            {
                rows = Record == null ? new List<FormRow>() : Form.Of(Data, Record);
                usedBy = Record == null ? new List<ResourceRecord>() : Data.UsedBy(Record);
            }
            if (other || madeWords != words || madeKind != kind)
                found = words.Trim() == "" ? kind == null ? new List<ResourceRecord>() : Data.Records(kind).ToList() : Found(words, kind);
            made = Data.Version;
            madeFor = Record;
            madeWords = words;
            madeKind = kind;
        }
        List<ResourceRecord> Found(string text, ResourceType only)
        {
            var all = Data.Search(text, only);
            var parts = text.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
            // By what it is called here, which its own data may not hold.
            var called = (only == null ? Data.Types : new[] { only }).SelectMany(t => Data.Records(t))
                .Where(r => { string name = NameOf(r); return parts.All(w => name.IndexOf(w, StringComparison.OrdinalIgnoreCase) >= 0); })
                .OrderBy(r => r.Key == text.Trim() ? 0 : 1).ToList();
            called.AddRange(all.Where(a => !called.Any(r => r.Is(a))).ToList());
            return called;
        }
        /// What to call a record in a list or a button.
        public string NameOf(ResourceRecord r) =>
            r.Title != "" ? r.Name : named.TryGetValue(r.Type.Id + "|" + r.Key, out var n) ? n + " (" + r.Key + ")"
            : r.Type.Fields?.FirstOrDefault(f => f.Key == r.Type.Key) is FieldType own && own.Said.Count > 0 && r.Key != "" ? own.Say(r.Key) : OfOther(r) is ResourceRecord other && other.Title != "" ? NameOf(other) : r.Name;
        bool IsChanged(ResourceRecord r) => changed.Contains(Where(r));
        static string Where(ResourceRecord r) => r.File + "|" + r.Type.Id + "|" + string.Join("/", r.Path);

        // ---- one pass

        /// The window is that of the surface, with a bar on top and three columns.
        public void Draw(ISurface s)
        {
            C.Begin(s);
            var window = new Box(0, 0, s.Width, s.Height);
            s.Fill(window, Look.Back);
            if (picker != null)
            {
                picker.Draw(window, s.Key);
                C.End();
                return;
            }
            if (Data == null || failed != null)
            {
                Waiting(window);
                C.End();
                return;
            }
            Work();
            C.Live = popup == null && !saving && !opening;
            Keys(s.Key);
            var bar = window.Top(48, out var rest);
            var foot = new Box(0, window.H - 28, window.W, 28);
            rest = new Box(rest.X, rest.Y, rest.W, rest.H - foot.H);
            bool narrow = window.W < 1080;
            var left = rest.Left(narrow ? 0 : 190, out rest);
            var middle = rest.Left(narrow ? 220 : 260, out rest);
            var right = rest.Cut(Math.Max(260, Math.Min(420, rest.W * .42f)), out rest);
            if (!narrow) Kinds(left);
            Records(middle, narrow);
            Side(right);
            FormPane(rest);
            Bar(bar);
            Foot(foot);
            if (popup != null) { C.Live = !saving; popup(window); }
            C.End();
            C.Live = true;
        }

        void Waiting(Box window)
        {
            var box = new Box(window.W / 2 - 280, window.H / 2 - 80, 560, 200);
            if (failed == null) { C.Line(box, "Opening the game…", Look.Title, Look.Dim, Align.Middle); return; }
            C.Line(box.Top(36, out var rest), "The game can't be opened", Look.Title, Look.Ink, Align.Left, true);
            float h = C.Words(rest.X, rest.Y + 4, rest.W, failed, Look.Text, Look.Bad);
            if (C.Button("again", new Box(rest.X, rest.Y + h + 16, 120, 32), "Try again", !opening, true)) { Open(); return; }
            if (C.Button("another", new Box(rest.X + 128, rest.Y + h + 16, 200, 32), "Choose another game", !opening)) Choose();
        }

        void Keys(EditorKey key)
        {
            if (key == EditorKey.None || !C.Live && popup == null) return;
            if (popup != null) { popupKey = key; if (key == EditorKey.Escape) { C.Drop(); popup = null; } return; }
            switch (key)
            {
                case EditorKey.Escape: if (C.Types) { if (C.Editing("search")) words = ""; C.Drop(); Data.Settle(); } break;
                case EditorKey.Undo: C.Drop(); Shown(Data.Undo()); break;
                case EditorKey.Redo: C.Drop(); Shown(Data.Redo()); break;
                case EditorKey.Save: C.Leave(); Save(); break;
                case EditorKey.Find: C.Open("search", words); break;
                case EditorKey.Enter: if (C.Editing("search")) { if (found.Count > 0) Go(found[0]); } C.Leave(); break;
                case EditorKey.Next: Tab(1); break;
                case EditorKey.Before: Tab(-1); break;
                case EditorKey.Up: Step(-1); break;
                case EditorKey.Down: Step(1); break;
                case EditorKey.PageUp: Step(-10); break;
                case EditorKey.PageDown: Step(10); break;
            }
            Work();
        }
        void Shown(ResourceRecord r) { if (r != null) Go(r); }
        // Up and down in the list, also while its search is typed in.
        void Step(int by)
        {
            if (C.Types && !C.Editing("search") || found.Count == 0) return;
            int at = Record == null ? -1 : found.FindIndex(r => r.Is(Record));
            string was = words;
            var to = found[Math.Max(0, Math.Min(found.Count - 1, at + by))];
            C.Drop();
            Go(to);
            words = was;
        }

        // ---- the bar on top and the line below

        void Bar(Box bar)
        {
            C.S.Fill(bar, Look.Panel);
            C.S.Fill(new Box(bar.X, bar.Bottom - 1, bar.W, 1), Look.Line);
            var row = bar.In(12, 9);
            bool any = Data.Changed;
            if (C.Button("save", ref row, saving ? "Saving…" : "Save", true, any && !saving, any)) Save();
            if (C.Button("changes", ref row, changes.Count == 0 ? "No changes" : changes.Count == 1 ? "1 change" : changes.Count + " changes", true, any)) Changed();
            if (C.Button("redo", ref row, "Redo", true, Data.CanRedo != null)) { C.Drop(); Shown(Data.Redo()); }
            if (C.Button("undo", ref row, "Undo", true, Data.CanUndo != null)) { C.Drop(); Shown(Data.Undo()); }
            if (C.Button("back", ref row, "Back", true, visited.Count > 0))
            {
                var to = Data.Again(visited[visited.Count - 1]);
                visited.RemoveAt(visited.Count - 1);
                int n = visited.Count;
                Go(to);
                if (visited.Count > n) visited.RemoveAt(visited.Count - 1);
            }
            if (C.Button("games", ref row, "Games"))
            {
                if (any) Ask("Choose another game?", "What you changed in " + Data.Name + " isn't saved. It is still here if you come back, and it is dropped once you open another game.", "Choose another", Choose); else Choose();
            }
            row = new Box(row.X + 6, row.Y, row.W - 6, row.H);
            float w = Math.Min(row.W * .5f, C.S.Wide(Data.Name, 16, true));
            C.Line(new Box(row.X, row.Y, w + 1, row.H), Data.Name, 16, Look.Ink, Align.Left, true);
            row = new Box(row.X + w + 12, row.Y, row.W - w - 24, row.H);
            C.Line(row, C.End(copy ? "Copy in " : "", root, Look.Small, row.W), Look.Small, copy ? Look.Dim : Look.Note);
        }

        void Foot(Box foot)
        {
            C.S.Fill(foot, Look.Panel);
            C.S.Fill(new Box(foot.X, foot.Y, foot.W, 1), Look.Line);
            string text = said;
            if (saving)
            {
                // It takes seconds, and longer on a busy computer: that it goes on is to be seen.
                double time = since.Elapsed.TotalSeconds;
                float w = Math.Min(160, foot.W / 3);
                C.S.Fill(new Box(foot.X + (foot.W - w) * (float)(.5 - .5 * Math.Cos(time * 2)), foot.Y, w, 2), Look.Accent);
                C.Line(foot.In(12, 0), "Saving: the engine checks the whole game with your changes" + (time < 1 ? "" : ", " + (int)time + " s so far") + ". Your files stay as they are until it agrees.", Look.Small, Look.Ink);
                return;
            }
            if (text == "") text = copy ? "You're working on a copy. The game it was made from stays as it is." : "This is the game itself, not a copy.";
            C.Line(foot.In(12, 0), text, Look.Small, said != "" && saidBad ? Look.Bad : said != "" ? Look.Good : Look.Dim);
        }

        // ---- kinds and records

        // Those there are some of, or could be.
        List<ResourceType> ToShow() => Data.Types.Where(t => Data.Records(t).Count > 0 || Data.CanMake(t)).ToList();
        void Show(ResourceType t)
        {
            C.Leave();
            kind = t; words = ""; list.At = 0;
            // What is open stays, but beside a kind with nothing in it that would be taken for one of them.
            if (Record != null && Data.Records(t).Count == 0) { visited.Add(Record); Record = null; }
        }
        static string New(ResourceType t) => "New " + t.Label.ToLowerInvariant();
        void Make(ResourceType t) { C.Leave(); if (t.KeyTo != "") PickMade(t); else Make(t, null); }
        void Make(ResourceType t, ResourceRecord of) { ResourceRecord to = null; if (Try(() => to = Data.New(t, of))) Go(to); }

        void Kinds(Box pane)
        {
            C.S.Fill(pane, Look.Panel);
            C.S.Fill(new Box(pane.Right - 1, pane.Y, 1, pane.H), Look.Line);
            float y = C.BeginScroll("kinds", pane, kinds);
            y += 8;
            foreach (bool saves in new[] { true, false })
            {
                var some = ToShow().Where(t => t.Saves == saves).ToList();
                if (some.Count == 0) continue;
                C.Line(new Box(pane.X + 12, y, pane.W - 24, 24), saves ? "Can be changed" : "To look at", Look.Small, Look.Dim, Align.Left, true);
                y += 24;
                foreach (var t in some)
                {
                    var row = new Box(pane.X, y, pane.W - 1, 26);
                    y += 26;
                    if (!C.Shows(row)) continue;
                    if (C.Item("kind " + t.Id, row, t == kind)) Show(t);
                    var count = row.In(12, 0).Cut(44, out var name);
                    C.Line(name, t.Label, Look.Text, t == kind ? Look.Ink : Look.Shade(Look.Ink, .85f));
                    C.Line(count, Data.Records(t).Count.ToString(CultureInfo.InvariantCulture), Look.Small, Look.Dim, Align.Right);
                }
                y += 10;
            }
            C.EndScroll("kinds", pane, kinds, y);
        }

        bool reveal;
        void Records(Box pane, bool narrow)
        {
            C.S.Fill(pane, Look.Panel);
            C.S.Fill(new Box(pane.Right - 1, pane.Y, 1, pane.H), Look.Line);
            var head = pane.Top(narrow ? 88 : 52, out var rest).In(10, 10);
            // Where the window has no room for the kinds, a button for them.
            if (narrow && C.Button("kinds", head.Top(30, out head), kind?.Label ?? "Kind")) PickKind();
            if (narrow) head = new Box(head.X, head.Y + 6, head.W, 32);
            if (C.Field("search", head, words, out var now, "Search " + (kind == null ? "" : Plural(kind.Label.ToLowerInvariant())))) { words = now; list.At = 0; Work(); }
            if (kind != null && Data.CanMake(kind))
            {
                var foot = new Box(rest.X, rest.Bottom - 50, rest.W, 50);
                rest = rest.Top(rest.H - 50, out _);
                C.S.Fill(new Box(foot.X, foot.Y, foot.W - 1, 1), Look.Line);
                if (C.Button("new", foot.In(10, 10), New(kind))) Make(kind);
            }
            const float high = 38;
            int at = Record == null ? -1 : found.FindIndex(r => r.Is(Record));
            if (reveal && at >= 0) Controls.Show(list, at * high, (at + 1) * high, rest.H);
            reveal = false;
            float y = C.BeginScroll("list", rest, list);
            for (int i = Math.Max(0, (int)((rest.Y - y) / high)); i < found.Count && y + i * high < rest.Bottom; i++)
            {
                var r = found[i];
                var row = new Box(rest.X, y + i * high, rest.W - 1, high);
                if (C.Item("record " + r.File + "/" + string.Join("/", r.Path), row, i == at)) { string was = words; Go(r); words = was; }
                var inner = row.In(12, 3);
                if (Swatch(OfOther(r) ?? r, out int rgb)) { var sw = inner.Left(16, out inner); inner = new Box(inner.X + 8, inner.Y, inner.W - 8, inner.H); sw = new Box(sw.X, sw.Y + 8, 16, 16); C.S.Fill(sw, rgb); C.Frame(sw, Look.Line); }
                if (IsChanged(r)) { var dot = inner.Cut(10, out inner); C.S.Fill(new Box(dot.X + 2, dot.Y + dot.H / 2 - 3, 6, 6), Look.Note); }
                string under = Under(r);
                if (under == "") C.Line(inner, NameOf(r));
                else { C.Line(inner.Top(18, out var low), NameOf(r)); C.Line(low, under, Look.Small, Look.Dim); }
            }
            float end = y + found.Count * high;
            if (found.Count == 0) end += 20 + C.Words(rest.X + 12, y + 10, rest.W - 24, words.Trim() == "" ? "There are none yet." : "Nothing here has \"" + words.Trim() + "\" in it.", Look.Text, Look.Dim);
            C.EndScroll("list", rest, list, end);
        }
        static string Plural(string label) => label.EndsWith("s") ? label : label.EndsWith("y") && !label.EndsWith("ay") && !label.EndsWith("ey") ? label.Substring(0, label.Length - 1) + "ies" : label + "s";
        internal static bool Swatch(ResourceRecord r, out int rgb)
        {
            rgb = 0;
            if (r.Node.Kind != JsonKind.Object) return false;
            var n = r.Node["rgb"] ?? r.Node["color"];
            // A thing of parts looks as its largest part does.
            if (n == null && r.Node["boxes"]?.Kind == JsonKind.Array)
                n = r.Node["boxes"].Members.Where(m => m.Value.Kind == JsonKind.Object && m.Value["rgb"] != null).OrderByDescending(m => Size(m.Value)).Select(m => m.Value["rgb"]).FirstOrDefault();
            if (!(Colour(n) is int c)) return false;
            rgb = c;
            return true;
        }
        static double Size(JsonNode b) { double all = 1; foreach (var k in new[] { "width", "depth", "height" }) all *= b[k] != null && b[k].TryNumber(out double v) ? v : 0; return all; }
        // The first choice of its kind that it isn't listed by says what it is, or else the file it is in when there are several.
        static string Called(FieldType f, string choice) => choice != null && f.Said.TryGetValue(choice, out var name) ? name : choice;
        string Under(ResourceRecord r)
        {
            // Two tilesets may each have a wall.
            if (r.Inside) return "in " + (Data.HomeOf(r)?.Name ?? r.HomePath.Last());
            var f = r.Type.Fields?.FirstOrDefault(x => x.Kind == "choice" && x.Key != r.Type.Key && x.Not.Length == 0);
            string what = f == null || r.Node.Kind != JsonKind.Object ? "" : Called(f, r.Node[f.Key]?.Text) ?? (r.Type.Fields.Any(x => x.Not.Contains(f.Key)) ? "" : "no " + (f.Label == "" ? f.Key : f.Label).ToLowerInvariant());
            return words.Trim() != "" && what == "" ? r.Type.Label : what;
        }

        // ---- the pictures and what uses it

        void Side(Box pane)
        {
            C.S.Fill(pane, Look.Panel);
            C.S.Fill(new Box(pane.X, pane.Y, 1, pane.H), Look.Line);
            if (Record == null) return;
            float y = C.BeginScroll("side", pane, side) + 12;
            float x = pane.X + 14, w = pane.W - 30;
            y = View(Record.Type.View, Record, new string[0], "", x, y, w);
            if (OfOther(Record) is ResourceRecord other)
            {
                y = View(other.Type.View, other, new string[0], "", x, y, w);
                y = Link("other", "What it is for", other, x, y, w);
            }
            if (Record == null) { C.EndScroll("side", pane, side, y); return; }
            foreach (var f in Record.Type.Fields ?? new FieldType[0])
                if (Record != null && f.View != "" && Record.Node.Kind == JsonKind.Object && Record.Node[f.Key] != null) y = View(f.View, Record, new[] { f.Key }, f.Label == "" ? Form.Spoken(f.Key) : f.Label, x, y, w);
            if (Record == null) { C.EndScroll("side", pane, side, y); return; }
            if (Data.HomeOf(Record) is ResourceRecord home)
                y = Link("home", "Part of", home, x, y, w);
            if (usedBy.Count == 0 && Record.Type.KeyTo != "") { C.EndScroll("side", pane, side, y); return; }
            C.Line(new Box(x, y, w, 24), usedBy.Count == 0 ? "Nothing in the data uses it" : "Used by " + usedBy.Count, Look.Small, Look.Dim, Align.Left, true);
            y += 26;
            foreach (var r in usedBy.Take(60).ToList())
            {
                var row = new Box(x - 6, y, w + 6, 24);
                y += 24;
                if (!C.Shows(row)) continue;
                if (C.Item("used " + r.File + "/" + string.Join("/", r.Path), row, false)) Go(r);
                C.Line(row.In(6, 0), r.Type.Label + ": " + NameOf(r), Look.Text, Look.Shade(Look.Accent, 1));
            }
            if (usedBy.Count > 60) { C.Line(new Box(x, y, w, 24), "and " + (usedBy.Count - 60) + " more", Look.Small, Look.Dim); y += 24; }
            C.EndScroll("side", pane, side, y + 12);
        }
        /// The record that another goes by the key of, if its kind does.
        ResourceRecord OfOther(ResourceRecord r) => r.Type.KeyTo == "" ? null : Data.Find(r.Type.KeyTo, r.Key);
        float Link(string id, string title, ResourceRecord to, float x, float y, float w)
        {
            C.Line(new Box(x, y, w, 24), title, Look.Small, Look.Dim, Align.Left, true);
            var row = new Box(x - 6, y + 26, w + 6, 24);
            if (C.Shows(row))
            {
                string name = NameOf(to);
                if (C.Item(id, row, false)) Go(to);
                C.Line(row.In(6, 0), to.Type.Label + ": " + name, Look.Text, Look.Accent);
            }
            return y + 60;
        }
        float View(string name, ResourceRecord r, string[] path, string title, float x, float y, float w)
        {
            if (name == "" || !Views.TryGetValue(name, out var view)) return y;
            float h = view.Tall(this, r, path, w);
            if (h <= 0) return y;
            if (title != "") { C.Line(new Box(x, y, w, 24), title, Look.Small, Look.Dim, Align.Left, true); y += 24; }
            view.Draw(this, new Box(x, y, w, h), r, path);
            return y + h + 14;
        }
    }
}
