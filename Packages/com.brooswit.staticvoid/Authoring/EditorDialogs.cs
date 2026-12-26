using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace StaticVoid.Authoring
{
    /// What the editor asks and shows over everything else: pickers, what was
    /// changed, and the way from there to a saved file.
    public sealed partial class EditorScreen
    {
        /// Drawn over the window while there is one, and nothing under it can be pressed.
        Action<Box> popup;
        EditorKey popupKey;
        EditorKey Pressed() { var k = popupKey; popupKey = EditorKey.None; return k; }

        /// A sheet in the middle, with a title. A press beside it puts it away.
        Box Sheet(Box window, float w, float h, string title, out bool closed)
        {
            w = Math.Min(w, window.W - 40);
            h = Math.Min(h, window.H - 40);
            var box = new Box((window.W - w) / 2, (window.H - h) / 2, w, h);
            Around(box, out closed);
            C.Line(box.In(20, 0).Top(56, out _), title, Look.Title, Look.Ink, Align.Left, true);
            return new Box(box.X + 20, box.Y + 56, box.W - 40, box.H - 76);
        }
        void Around(Box box, out bool closed)
        {
            C.S.Fill(new Box(box.X - 6, box.Y - 6, box.W + 12, box.H + 12), 0x0c0d0f);
            C.S.Fill(box, Look.Panel);
            C.Frame(box, Look.Line);
            closed = C.Pointer.Down && !box.Has(C.Pointer.X, C.Pointer.Y);
        }
        void Close() { C.Drop(); popup = null; }

        // ---- picking one of many

        /// A list to search and pick from: what each is called, and a word on it. not: why one can't be picked, or null.
        void PickFrom<T>(string title, List<T> all, Func<T, string> name, Func<T, string> more, Func<T, int?> colour, Func<string, List<T>> search, Func<T, bool> now, Action<T> pick, Func<T, string> not = null)
        {
            string typed = "";
            var shown = all;
            var scroll = new Scroll();
            int at = Math.Max(0, all.FindIndex(x => now(x)));
            Controls.Show(scroll, at * 32, at * 32 + 32, 300);
            C.Open("pick", "");
            popup = window =>
            {
                var box = Sheet(window, 520, 520, title, out bool closed);
                if (C.Field("pick", box.Top(34, out var rest), typed, out var text, "Search")) { typed = text; shown = text.Trim() == "" ? all : search(text); at = 0; scroll.At = 0; }
                rest = new Box(rest.X, rest.Y + 8, rest.W, rest.H - 8);
                // Room for that below the list, once one of those is chosen.
                string why = at < shown.Count ? not?.Invoke(shown[at]) : null;
                if (why != null)
                {
                    var below = new Box(rest.X, rest.Bottom - 76, rest.W, 76);
                    rest = new Box(rest.X, rest.Y, rest.W, rest.H - 84);
                    C.S.Fill(below, Look.BadBack);
                    C.Words(below.X + 10, below.Y + 8, below.W - 20, why, Look.Small, Look.Ink);
                }
                var key = Pressed();
                if (key == EditorKey.Down || key == EditorKey.Up) { at = Math.Max(0, Math.Min(shown.Count - 1, at + (key == EditorKey.Down ? 1 : -1))); Controls.Show(scroll, at * 32, at * 32 + 32, rest.H); }
                bool done = key == EditorKey.Enter && shown.Count > 0;
                float y = C.BeginScroll("pick list", rest, scroll);
                for (int i = Math.Max(0, (int)((rest.Y - y) / 32)); i < shown.Count && y + i * 32 < rest.Bottom; i++)
                {
                    var row = new Box(rest.X, y + i * 32, rest.W - 12, 32);
                    if (C.Item("pick " + i, row, i == at)) { at = i; done = true; }
                    var inner = row.In(10, 0);
                    if (colour(shown[i]) is int rgb) { var sw = inner.Left(16, out inner); inner = new Box(inner.X + 8, inner.Y, inner.W - 8, inner.H); C.S.Fill(new Box(sw.X, sw.Y + 8, 16, 16), rgb); }
                    string note = more(shown[i]);
                    var right = inner.Cut(note == "" ? 0 : Math.Min(inner.W / 2, C.S.Wide(note, Look.Small) + 8), out inner);
                    C.Line(inner, name(shown[i]), Look.Text, not?.Invoke(shown[i]) != null ? Look.Off : now(shown[i]) ? Look.Accent : Look.Ink);
                    C.Line(right, note, Look.Small, Look.Dim, Align.Right);
                }
                if (shown.Count == 0) C.Words(rest.X + 10, rest.Y + 10, rest.W - 20, "Nothing has \"" + typed.Trim() + "\" in it.", Look.Text, Look.Dim);
                C.EndScroll("pick list", rest, scroll, y + shown.Count * 32);
                if (done && not?.Invoke(shown[at]) == null) { var what = shown[at]; Close(); pick(what); }
                else if (closed) Close();
            };
        }
        /// One of a few that only one can have: the free ones first, then who has the
        /// others. One that nothing here can change isn't to be picked; another
        /// record's can be, for two to trade.
        void PickFree(FormRow row)
        {
            var f = row.Field;
            var others = Data.Others(Record);
            Func<string, ProjectData.Holder> who = o => others.OrderByDescending(h => h.Held).FirstOrDefault(h => h.Value == o);
            var all = f.Options.OrderBy(o => who(o) == null ? 0 : who(o).Held ? 2 : 1).ToList();
            PickFrom(row.Label, all, f.Say, o => who(o)?.By ?? "", o => null, t => all.Where(o => f.Say(o).IndexOf(t.Trim(), StringComparison.OrdinalIgnoreCase) >= 0).OrderBy(o => !ProjectData.Alike(f.Say(o), t.Trim())).ToList(),
                o => ProjectData.Alike(o, row.Value.Text), o => Change(row.Path, JsonText.Quote(o)), o => who(o)?.Held == true ? Data.Alike(Record, others, who(o)) : null);
        }
        void PickKind() => PickFrom("What to show", ToShow().OrderByDescending(t => t.Saves).ToList(), t => t.Label,
            t => Data.Records(t).Count + (t.Saves ? "" : ", to look at"), t => null, text => ToShow().Where(t => t.Label.IndexOf(text.Trim(), StringComparison.OrdinalIgnoreCase) >= 0).ToList(),
            t => t == kind, Show);

        /// Another file of the game for a field that names one: by its own name, beside the folder it is in.
        void PickAsset(FormRow row)
        {
            // Those that can't be used come last, and say why.
            var not = Data.Unusable(row.Field.Asset);
            var all = Data.Assets(row.Field.Asset).Concat(not.Keys).ToList();
            PickFrom("Which " + row.Field.Asset, all, FileOf, o => not.ContainsKey(o) ? "can't be used" : o.Substring(0, Math.Max(0, o.Length - FileOf(o).Length - 1)), o => null,
                text => all.Where(o => text.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries).All(w => o.IndexOf(w, StringComparison.OrdinalIgnoreCase) >= 0)).ToList(),
                o => ProjectData.Alike(o, row.Value.Text), o => Change(row.Path, JsonText.Quote(o)), o => not.TryGetValue(o, out var why) ? why : null);
        }
        static string FileOf(string name) => name.Substring(name.LastIndexOf('/') + 1);

        /// Another record for a field that holds the key of one.
        void PickRecord(FormRow row)
        {
            var all = Data.Choices(Record, row.Field, row.To, row.Path.Last());
            if (row.Field.What != "")
            {
                // By what they have in common, once each.
                var some = all.SelectMany(r => ProjectData.Calls(row.Field, r).Select(word => new KeyValuePair<string, ResourceRecord>(word, r))).GroupBy(p => p.Key, p => p.Value).Where(g => g.Key != "").ToDictionary(g => g.Key, g => g.ToList());
                PickFrom(row.Label, some.Keys.ToList(), o => o, o => some[o].Count == 1 ? NameOf(some[o][0]) : some[o].Count + " " + Plural(row.To.Label.ToLowerInvariant()), o => null,
                    text => some.Keys.Where(o => o.IndexOf(text.Trim(), StringComparison.OrdinalIgnoreCase) >= 0).ToList(), o => o == row.Value.Text, o => Change(row.Path, JsonText.Quote(o)));
                return;
            }
            // What doesn't go there comes last, and can't be had.
            Func<object, bool> misfit = x => x is ResourceRecord r && Data.Misfit(row.Field, row.Path.Last(), r.Key);
            PickFrom<object>(row.Label, row.Others.Cast<object>().Concat(all).OrderBy(misfit).ToList(),
                x => x is ResourceRecord r ? NameOf(r) : (string)x == "" ? Empty(row) : row.Field.Say((string)x), x => misfit(x) ? "doesn't go there" : x is ResourceRecord r ? Under(r) : "", x => x is ResourceRecord r && Swatch(r, out int rgb) ? rgb : (int?)null,
                text => row.Others.Where(o => (o == "" ? Empty(row) : row.Field.Say(o)).IndexOf(text.Trim(), StringComparison.OrdinalIgnoreCase) >= 0).Cast<object>().Concat(all.Select(r => r.Type).Distinct().SelectMany(t => Found(text, t)).Where(all.Contains)).OrderBy(misfit).ToList(),
                x => row.Value != null && (x is ResourceRecord r ? ProjectData.Calls(row.Field, r).Contains(row.Value.Text) : (string)x == row.Value.Text),
                x => Change(row.Path, x is ResourceRecord r ? Form.KeyOf(r, row.Value, row.Field) : JsonText.Quote((string)x)),
                x => misfit(x) ? "The game's rules don't let this item go there." : null);
        }

        /// One of what a field of the record that is open could name, for a picture to paint with.
        internal void PickOne(FieldType f, string title, string now, Action<string> pick)
        {
            var type = Data.TypeOf(f.To);
            var all = Data.Choices(Record, f, type);
            PickFrom(title, all, NameOf, Under, r => Swatch(r, out int rgb) ? rgb : (int?)null, text => Found(text, type).Where(all.Contains).ToList(), r => r.Key == now, r => pick(r.Key));
        }

        /// A record to go by, for one more of what goes by those: a job for a unit, some of an item.
        void PickKey(FormRow row)
        {
            var type = Data.TypeOf(row.Field.Keys.To);
            Action<string> add = key => { var path = row.Path.Append(key).ToArray(); if (Change(path, Alone(row.Field.Of) ? Form.KeyOf(Data.Records(type).First(r => r.Key == key), null) : Form.Fresh(Data, row.Field.Of, null, Record, null, key))) Pick(path); };
            if (row.Field.Keys.What != "")
            {
                // Words that they have in common, once each.
                var words = Data.KeysLeft(Record, row.Field.Keys, row.Value).ToList();
                PickFrom(row.Label, words, w => w, w => "", w => null, text => words.Where(w => w.IndexOf(text.Trim(), StringComparison.OrdinalIgnoreCase) >= 0).ToList(), w => false, add);
                return;
            }
            // Two towns may each have one of the same name, and they go by that.
            var all = Data.KeysLeft(Record, row.Field.Keys, row.Value).Select(k => Data.Records(type).First(r => r.Key == k)).Where(r => !Alone(row.Field.Of) || ProjectData.Fits(row.Field.Of, r)).ToList();
            PickFrom(row.Label, all, NameOf, Under, r => Swatch(r, out int rgb) ? rgb : (int?)null, text => Found(text, type).Where(all.Contains).ToList(), r => false, r => add(r.Key));
        }
        // One that has to be like the record it is for is that one itself at first.
        static bool Alone(FieldType of) => of.Same.Length + of.Has.Length > 0;

        /// What a new record goes by, where its kind goes by others: the tile that a price is for.
        void PickMade(ResourceType type)
        {
            var of = Data.TypeOf(type.KeyTo);
            var all = Data.Unmade(type);
            PickFrom(New(type), all, NameOf, Under, r => Swatch(r, out int rgb) ? rgb : (int?)null, text => Found(text, of).Where(r => all.Any(a => a.Is(r))).ToList(), r => false, r => Make(type, r));
        }

        // ---- a colour

        void PickColour(FormRow row, Box from)
        {
            int rgb = Colour(row.Value) ?? 0x808080;
            Hsv(rgb, out float hue, out float sat, out float val);
            var path = row.Path;
            var used = Data.Records(Record.Type).SelectMany(r => Colours(r.Node)).GroupBy(c => c).OrderByDescending(g => g.Count()).Take(20).Select(g => g.Key).ToList();
            var here = Colours(Record.Node).Distinct().Take(10).ToList();
            popup = window =>
            {
                const float w = 264;
                float h = 300 + (here.Count > 0 ? 44 : 0);
                float x = Math.Max(10, Math.Min(from.X, window.W - w - 10)), y = from.Bottom + 6 + h < window.H ? from.Bottom + 6 : Math.Max(10, from.Y - 6 - h);
                Around(new Box(x, y, w, h), out bool closed);
                bool moved = false;
                // Rows of ever darker, columns of ever fuller.
                var field = new Box(x + 12, y + 12, 240, 130);
                for (int i = 0; i < 24; i++) for (int j = 0; j < 13; j++) C.S.Fill(new Box(field.X + i * 10, field.Y + j * 10, 10, 10), Rgb(hue, i / 23f, 1 - j / 12f));
                C.Down("sv", field);
                if (C.Drags("sv")) { sat = Part(C.Pointer.X, field.X, field.W); val = 1 - Part(C.Pointer.Y, field.Y, field.H); moved = true; }
                C.Frame(new Box(field.X + sat * 230, field.Y + (1 - val) * 120, 10, 10), val > .6f ? 0 : 0xffffff);
                var bar = new Box(field.X, field.Bottom + 8, 240, 16);
                for (int i = 0; i < 48; i++) C.S.Fill(new Box(bar.X + i * 5, bar.Y, 5, 16), Rgb(i / 48f, 1, 1));
                C.Down("hue", bar);
                if (C.Drags("hue")) { hue = Math.Min(.999f, Part(C.Pointer.X, bar.X, bar.W)); moved = true; }
                C.Frame(new Box(bar.X + hue * 236 - 1, bar.Y - 2, 6, 20), 0xffffff);
                if (moved) rgb = Rgb(hue, sat, val);
                float at = bar.Bottom + 10;
                C.S.Fill(new Box(field.X, at, 40, 28), rgb);
                if (C.Field("hex", new Box(field.X + 48, at, 110, 28), Hex(rgb), out var typed) && Form.Parse(row.Field, null, typed, out _) is string raw && typed.Trim().Length == 7)
                { rgb = Colour(new JsonText(raw).Root) ?? rgb; Hsv(rgb, out hue, out sat, out val); moved = true; }
                bool done = C.Button("colour done", new Box(field.X + 166, at, 74, 28), "Done", true, true);
                at += 36;
                foreach (var some in new[] { (title: "In this one", all: here), (title: "Used most", all: used) })
                {
                    if (some.all.Count == 0) continue;
                    C.Line(new Box(field.X, at, 240, 18), some.title, Look.Small, Look.Dim);
                    at += 20;
                    for (int i = 0; i < some.all.Count; i++)
                    {
                        var sw = new Box(field.X + i % 10 * 24, at + i / 10 * 24, 22, 22);
                        C.S.Fill(sw, some.all[i]);
                        if (C.Over(sw)) C.Frame(sw, 0xffffff);
                        if (C.Press("used " + some.title + i, sw)) { rgb = some.all[i]; Hsv(rgb, out hue, out sat, out val); moved = true; }
                    }
                    at += 24 * ((some.all.Count + 9) / 10);
                }
                if (moved) Change(path, row.Field.AsText ? JsonText.Quote(Hex(rgb)) : rgb.ToString(CultureInfo.InvariantCulture), "colour " + string.Join("/", path));
                if (done || closed || Pressed() == EditorKey.Enter) { Close(); Data.Settle(); }
            };
        }
        static float Part(float at, float from, float all) => Math.Max(0, Math.Min(1, (at - from) / all));
        static IEnumerable<int> Colours(JsonNode n)
        {
            foreach (var m in n.Members)
                if (m.Value.Holds) { foreach (int c in Colours(m.Value)) yield return c; }
                else if ((m.Value.Kind == JsonKind.String || m.Key != null && m.Key.EndsWith("rgb", StringComparison.OrdinalIgnoreCase)) && Colour(m.Value) is int rgb) yield return rgb;
        }
        internal static string Hex(int rgb) => "#" + rgb.ToString("x6", CultureInfo.InvariantCulture);
        static int Rgb(float h, float s, float v)
        {
            Func<int, int> of = n => { float k = (n + h * 6) % 6; return (int)Math.Round(255 * (v - v * s * Math.Max(0, Math.Min(1, Math.Min(k, 4 - k))))); };
            return of(5) << 16 | of(3) << 8 | of(1);
        }
        static void Hsv(int rgb, out float h, out float s, out float v)
        {
            float r = (rgb >> 16 & 255) / 255f, g = (rgb >> 8 & 255) / 255f, b = (rgb & 255) / 255f, most = Math.Max(r, Math.Max(g, b)), range = most - Math.Min(r, Math.Min(g, b));
            v = most;
            s = most == 0 ? 0 : range / most;
            h = range == 0 ? 0 : most == r ? (g - b) / range : most == g ? 2 + (b - r) / range : 4 + (r - g) / range;
            h = (h < 0 ? h + 6 : h) / 6;
        }

        // ---- what was changed

        void Changed()
        {
            C.Leave();
            sheet.At = 0;
            popup = window =>
            {
                var box = Sheet(window, 560, Math.Min(520, 170 + changes.Count * 44), "Changed since the last save", out bool closed);
                var buttons = new Box(box.X, box.Bottom - 32, box.W, 32);
                box = new Box(box.X, box.Y, box.W, box.H - 44);
                float y = C.BeginScroll("changed", box, sheet);
                int n = 0;
                foreach (var c in changes.ToList())
                {
                    var row = new Box(box.X, y, box.W - 12, 44);
                    y += 44;
                    if (!C.Shows(row)) continue;
                    var r = c.Record;
                    if (C.Item("change " + n++, row, false) && r != null) { Close(); Go(r); return; }
                    C.Line(row.In(8, 4).Top(18, out var low), c.Type.Label + " " + (r == null ? c.Name : NameOf(r)));
                    C.Line(low, (c.What == "new" ? "New" : c.What == "gone" ? "Taken out" : c.What) + ", in " + c.File, Look.Small, Look.Dim);
                }
                C.EndScroll("changed", box, sheet, y);
                bool save = C.Button("save these", ref buttons, "Save", true, true, true), back = C.Button("drop", ref buttons, "Drop them all", true), close = C.Button("close", ref buttons, "Close");
                if (save) { Close(); Save(); }
                else if (back) Ask("Drop all changes?", "Everything goes back to how the files are now. This can't be undone.", "Drop them", () => { Say("Opened again as the files are."); Open(); });
                else if (close || closed) Close();
            };
        }
        void Ask(string title, string text, string yes, Action act)
        {
            popup = window =>
            {
                float h = C.S.Tall(text, Look.Text, 440);
                var box = Sheet(window, 480, 130 + h, title, out _);
                C.Words(box.X, box.Y, box.W, text, Look.Text, Look.Dim);
                var buttons = new Box(box.X, box.Bottom - 32, box.W, 32);
                bool done = C.Button("yes", ref buttons, yes, true, true, true), no = C.Button("no", ref buttons, "Cancel", true);
                if (done) { Close(); act(); } else if (no) Close();
            };
        }

        // ---- saving

        /// The files as they are now, if nothing is known to be wrong with what was changed.
        void Save() => Save(null);
        /// agree: what stands for all that saved rooms lose by it, once the user has said that it may go.
        void Save(string agree)
        {
            if (saving) return;
            if (!Data.Changed) { Say("There is nothing to save."); return; }
            Work();
            foreach (var c in changes)
            {
                var r = c.Record;
                var problem = r == null ? null : Data.Problems(r).FirstOrDefault();
                if (problem == null) continue;
                Go(r, problem.Path);
                Say("Not saved. " + c.Type.Label + " " + NameOf(r) + ": " + problem.Text, true);
                return;
            }
            // What was right until something else changed: a tile with a sign that its tileset no longer has.
            foreach (var problem in Data.Beside().Take(1))
            {
                Go(problem.Record, problem.Path);
                Say("Not saved. " + problem.Record.Type.Label + " " + NameOf(problem.Record) + ": " + problem.Text, true);
                return;
            }
            foreach (var r in Data.Types.Where(t => t.Saves).SelectMany(t => Data.Records(t)).Where(Data.Counts))
            {
                var problem = Data.Problems(r).FirstOrDefault();
                if (problem == null) continue;
                Go(r, problem.Path);
                Say("Not saved. " + r.Type.Label + " " + NameOf(r) + ", which was there already: " + problem.Text + " The game takes all of " + r.File + " or nothing.", true);
                return;
            }
            var files = Data.Unsaved();
            saving = true;
            since.Restart();
            Say("");
            host.Save(root, files, trust, agree, a =>
            {
                saving = false;
                if (a.Ok)
                {
                    Data.MarkSaved();
                    Data.Takes = a.Takes;
                    made = -1;
                    Say("Saved " + string.Join(", ", files.Select(f => f.file)) + ". The engine takes the game as it is now.");
                    return;
                }
                if (a.Agree != null)
                {
                    Say("Not saved.");
                    Ask("Saved rooms may lose their towns", a.Problem + " Nothing is saved until you say so.", "Save anyway", () => Save(a.Agree));
                    return;
                }
                trust = null;
                if (a.RulesHash != null) { Trust(a); return; }
                // Where the answer is lost, nobody knows whether it was saved.
                if (a.Code == "lost") { Say(a.Problem, true); return; }
                Say("Not saved. " + a.Problem, true);
                if (a.Problems.Count > 0) { var p = a.Problems[0]; Go(p.at < 0 ? Data.Find(p.type, p.key, p.file) : Data.Records(Data.TypeOf(p.type)).Where(r => r.File == p.file).ElementAtOrDefault(p.at), p.path); Say("Not saved. " + a.Problem, true); }
                else if (a.Code == "changed") Ask("The files were changed by something else", a.Problem + " Opening the game again shows what they are now, and drops what you changed here.", "Open again", () => { Say(""); Open(); });
            });
        }

        /// The engine can only check a game by running its rules, which are a program.
        void Trust(SaveAnswer a)
        {
            Say("Not saved yet.");
            sheet.At = 0;
            var lines = a.RulesText.Replace("\r", "").Split('\n');
            popup = window =>
            {
                var box = Sheet(window, 760, 620, "Run this game's rules?", out _);
                string text = "Before it saves, the engine checks the game, and that runs its rules: " + a.RulesFile + ", " + lines.Length + " lines. They are a program that can do anything you can on this computer. Go on only if you know who wrote them.";
                float h = C.Words(box.X, box.Y, box.W, text);
                var buttons = new Box(box.X, box.Bottom - 32, box.W, 32);
                var code = new Box(box.X, box.Y + h + 12, box.W, box.H - h - 56);
                C.S.Fill(code, Look.Back);
                C.Frame(code, Look.Line);
                code = code.In(1);
                float y = C.BeginScroll("rules", code, sheet);
                for (int i = Math.Max(0, (int)((code.Y - y) / 17)); i < lines.Length && y + i * 17 < code.Bottom; i++)
                    C.Line(new Box(code.X + 10, y + i * 17, code.W - 30, 17), lines[i].Replace("\t", "  "), Look.Small, Look.Dim);
                C.EndScroll("rules", code, sheet, y + lines.Length * 17);
                bool yes = C.Button("trust", ref buttons, "Trust them and save", true, true, true), no = C.Button("no", ref buttons, "Don't save", true);
                if (yes) { Close(); trust = a.RulesHash; Save(); }
                else if (no) { Close(); Say("Not saved. The rules weren't run.", true); }
            };
        }
    }
}
