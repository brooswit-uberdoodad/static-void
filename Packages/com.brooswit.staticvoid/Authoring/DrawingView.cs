using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace StaticVoid.Authoring
{
    /// Rows of signs as what they stand for, from above, to paint in. It goes
    /// by the fields that are described as drawn: how large they are, and what
    /// each sign is, are said by the record that this one is in. Beside them it
    /// shows what the engine has under objects, void and stations: things, holes and
    /// places to work at on a cell.
    public sealed class DrawingView : IView
    {
        const float Side = 58, Line = 20, Pot = 28;
        // What is painted with, and in which of the drawings. Kept from one tile to the next.
        string brush, layer = "";
        int lastX, lastZ;

        sealed class Sign
        {
            /// Null: nothing. Void: a hole in the floor.
            public string Key;
            public JsonNode Is;
            public int? Rgb;
            public string Name = "Nothing", More = "";
            public bool Void => Is != null && Is.Kind == JsonKind.Object && Is["void"] != null;
        }

        static List<FieldType> Layers(ResourceRecord r) => (r.Type.Fields ?? new FieldType[0]).Where(f => f.DrawnSize != "" && (r.Node[f.Key] != null || f.GivenKey == "" || r.Home[f.GivenKey] != null)).ToList();
        static List<Sign> Signs(EditorScreen screen, ResourceRecord r, FieldType f)
        {
            var all = new List<Sign>();
            var legend = r.Home[f.DrawnSigns];
            if (legend == null || legend.Kind != JsonKind.Object) return all;
            var home = screen.Data.HomeOf(r)?.Type;
            foreach (var m in legend.Members)
            {
                var sign = new Sign { Key = m.Key, Is = m.Value };
                if (sign.Void) sign.Name = "No floor there";
                else if (m.Value.Kind == JsonKind.Object)
                {
                    var tile = Named(screen, home, f.DrawnSigns, m.Value);
                    sign.Name = tile == null ? "Something that isn't there" : screen.NameOf(tile);
                    // Two that look the same may be at other heights.
                    sign.More = string.Concat(home.Fields.First(x => x.Key == f.DrawnSigns).Of.Fields.Where(x => x.Kind == "int" && x.Key != "turns" && m.Value[x.Key] != null).Select(x => ", " + x.Label.ToLowerInvariant() + " " + m.Value[x.Key].Text));
                    sign.Rgb = tile != null && EditorScreen.Swatch(tile, out int rgb) ? rgb : 0x808080;
                }
                all.Add(sign);
            }
            return all;
        }
        // What the entries of a field name, such as the tile that a sign stands for.
        static ResourceRecord Named(EditorScreen screen, ResourceType type, string field, JsonNode entry)
        {
            var f = type?.Fields?.FirstOrDefault(x => x.Key == field)?.Of?.Fields.FirstOrDefault(x => x.Kind == "ref");
            return f == null || entry[f.Key] == null ? null : screen.Data.Find(f.To, entry[f.Key].Text);
        }
        // One that is nothing: as the drawing has it already, or as nobody has to say.
        static string Blank(List<Sign> signs) => signs.FirstOrDefault(s => s.Is.Kind == JsonKind.Null)?.Key ?? ProjectData.Blank.FirstOrDefault(b => signs.All(s => s.Key != b));

        static List<List<string>> Rows(ResourceRecord r, FieldType f, int size)
        {
            var node = r.Node[f.Key];
            var rows = new List<List<string>>();
            for (int i = 0; i < size; i++)
            {
                var row = node != null && node.Kind == JsonKind.Array && i < node.Members.Count && node.Members[i].Value.Kind == JsonKind.String ? ProjectData.Signs(node.Members[i].Value.Text) : new List<string>();
                while (row.Count < size) row.Add(null);
                rows.Add(row.Take(size).ToList());
            }
            return rows;
        }
        static int Whole(JsonNode n) => n != null && n.TryNumber(out double v) && v == Math.Floor(v) && Math.Abs(v) < 1000 ? (int)v : -1;

        static float Cell(float width, int size) => (float)Math.Floor(Math.Min((width - 2 * Side) / size, 46));
        static int Across(float width) => Math.Max(1, (int)((width + 4) / (Pot + 4)));

        public float Tall(EditorScreen screen, ResourceRecord r, string[] path, float width)
        {
            var layers = Layers(r);
            int size = layers.Count == 0 ? 0 : ProjectData.DrawnSize(r.Home, layers[0]);
            if (size == 0) return 0;
            int pots = Signs(screen, r, layers[0]).Count(s => s.Is.Kind != JsonKind.Null) + 1;
            return 22 + (layers.Count > 1 ? 32 : 0) + 2 * Line + Cell(width, size) * size + 12 + (pots + Across(width) - 1) / Across(width) * (Pot + 4) + 22 + 34;
        }

        public void Draw(EditorScreen screen, Box box, ResourceRecord r, string[] path)
        {
            var c = screen.C;
            var layers = Layers(r);
            var on = layers.FirstOrDefault(f => f.Key == layer) ?? layers[0];
            int size = ProjectData.DrawnSize(r.Home, on);
            var signs = Signs(screen, r, on);
            string blank = Blank(signs);
            if (brush != null && signs.All(s => s.Key != brush || s.Is.Kind == JsonKind.Null)) brush = null;
            bool free = screen.Data.Locked(r, new[] { on.Key }) == null;

            c.Line(box.Top(22, out var rest), "From above, north is up", Look.Small, Look.Off);
            if (layers.Count > 1)
            {
                var bar = rest.Top(28, out rest);
                rest = new Box(rest.X, rest.Y + 4, rest.W, rest.H - 4);
                foreach (var f in layers) if (c.Button("layer " + f.Key, ref bar, f.Label, false, true, false, f == on)) { c.Leave(); layer = f.Key; }
            }

            // What each side shows, on that side.
            float k = Cell(box.W, size), all = k * size;
            var grid = new Box((float)Math.Floor(box.X + (box.W - all) / 2), (float)Math.Floor(rest.Y + Line), all, all);
            var sides = r.Node["sockets"];
            Func<int, string> side = i => sides != null && sides.Kind == JsonKind.Array && i < sides.Members.Count && sides.Members[i].Value.Kind == JsonKind.String ? sides.Members[i].Value.Text : "";
            c.Line(new Box(box.X, rest.Y, box.W, Line), side(0), Look.Small, Look.Dim, Align.Middle);
            c.Line(new Box(box.X, grid.Bottom, box.W, Line), side(2), Look.Small, Look.Dim, Align.Middle);
            Beside(c, new Box(grid.X - Side, grid.Y, Side - 6, grid.H), side(3), Align.Right);
            Beside(c, new Box(grid.Right + 6, grid.Y, Side - 6, grid.H), side(1), Align.Left);

            c.S.Fill(grid, Look.Back);
            var by = signs.ToDictionary(s => s.Key);
            foreach (var f in layers.OrderBy(f => f == on ? 1 : 0))
            {
                var rows = Rows(r, f, size);
                for (int i = 0; i < size; i++) for (int j = 0; j < size; j++)
                    if (rows[i][j] != null) Cell(c, new Box(grid.X + j * k, grid.Y + i * k, k, k), rows[i][j], by.TryGetValue(rows[i][j], out var s) ? s : null, f == on, layers.IndexOf(f) < layers.IndexOf(on));
            }
            for (int i = 0; i <= size; i++)
            {
                c.S.Fill(new Box(grid.X + i * k, grid.Y, 1, grid.H + 1), Look.Line);
                c.S.Fill(new Box(grid.X, grid.Y + i * k, grid.W + 1, 1), Look.Line);
            }
            foreach (var hole in Entries(r.Node["void"])) if (On(grid, size, k, hole, out var cell)) Hole(c, cell);
            foreach (var thing in Entries(r.Node["objects"])) if (On(grid, size, k, thing, out var cell))
            {
                var tile = Named(screen, r.Type, "objects", thing);
                cell = cell.In(k * .22f);
                c.S.Fill(cell, tile != null && EditorScreen.Swatch(tile, out int rgb) ? rgb : 0x808080);
                c.Frame(cell, Look.Ink);
                Front(c, cell, Whole(thing["turns"]), Look.Ink);
            }
            // Where somebody works, and at what.
            foreach (var place in Entries(r.Node["stations"])) if (On(grid, size, k, place, out var cell))
            {
                c.Frame(cell.In(2), Look.Accent);
                c.Line(cell.In(3), place["kind"]?.Text ?? "", Look.Small, Look.Ink, Align.Middle);
            }

            if (free) Paint(screen, r, on, grid, k, size, blank);
            rest = new Box(box.X, grid.Bottom + Line + 12, box.W, 0);
            if (free) Pots(c, rest, signs, blank);
            int lines = (signs.Count(s => s.Is.Kind != JsonKind.Null) + Across(box.W)) / Across(box.W);
            float y = rest.Y + lines * (Pot + 4);
            var what = signs.Find(s => s.Key == brush);
            if (free) c.Line(new Box(box.X, y, box.W, 22), what == null ? "Nothing" : (what.Key == " " ? "space" : what.Key) + "  " + what.Name + Turned(what) + what.More, Look.Small, Look.Ink);
            c.Words(box.X, y + (free ? 20 : 0), box.W, !free ? "A mark on an edge is the side something faces." : signs.Any(s => s.Is.Kind != JsonKind.Null) ? "Pick what to paint with, then press or drag in the drawing." : "What there is to paint with is said in its " + screen.Data.HomeOf(r).Type.Label.ToLowerInvariant() + ".", Look.Small, Look.Dim);
        }
        // Several words of a side, one under the other, as there is little room for them.
        static void Beside(Controls c, Box b, string words, Align align)
        {
            var each = words.Split('|');
            float y = b.Y + (b.H - each.Length * 16) / 2;
            for (int i = 0; i < each.Length; i++) c.Line(new Box(b.X, y + i * 16, b.W, 16), each[i] + (i < each.Length - 1 ? " |" : ""), Look.Small, Look.Dim, align);
        }
        static string Turned(Sign s) => Whole(s.Is["turns"]) >= 0 && Whole(s.Is["turns"]) < 4 ? ", facing " + Facing[Whole(s.Is["turns"])] : "";
        static readonly string[] Facing = { "north", "west", "south", "east" };
        static IEnumerable<JsonNode> Entries(JsonNode list) => list == null || list.Kind != JsonKind.Array ? new JsonNode[0] : list.Members.Select(m => m.Value).Where(v => v.Kind == JsonKind.Object);
        // The south-west cell is 0, 0, and the first row the most northern.
        static bool On(Box grid, int size, float k, JsonNode e, out Box cell)
        {
            int x = Whole(e["x"]), z = Whole(e["z"]);
            cell = new Box(grid.X + x * k, grid.Y + (size - 1 - z) * k, k, k);
            return x >= 0 && z >= 0 && x < size && z < size;
        }

        // under: it is below what is worked on, and otherwise above it.
        static void Cell(Controls c, Box cell, string key, Sign s, bool on, bool under)
        {
            if (s == null) { if (!ProjectData.Blank.Contains(key)) { c.S.Fill(cell, Look.BadBack); c.Line(cell, key, Look.Small, Look.Bad, Align.Middle); } return; }
            if (s.Void) { Hole(c, cell); return; }
            if (!(s.Rgb is int rgb)) return;
            if (!on && !under) cell = cell.In(cell.W * .36f);
            if (!on && under) rgb = Look.Shade(rgb, .4f);
            c.S.Fill(cell, rgb);
            if (!on) return;
            c.Line(cell, key, Look.Small, Look.On(rgb), Align.Middle);
            Front(c, cell, Whole(s.Is["turns"]), Look.On(rgb));
        }
        static void Hole(Controls c, Box cell) { c.S.Fill(cell, Look.Back); c.Frame(cell.In(3), Look.Note); }
        // North, west, south, east, as the engine turns things.
        static void Front(Controls c, Box b, int turns, int rgb)
        {
            float w = b.W * .4f, m = (b.W - w) / 2;
            if (turns == 0) c.S.Fill(new Box(b.X + m, b.Y + 2, w, 2), rgb);
            else if (turns == 1) c.S.Fill(new Box(b.X + 2, b.Y + m, 2, w), rgb);
            else if (turns == 2) c.S.Fill(new Box(b.X + m, b.Bottom - 4, w, 2), rgb);
            else if (turns == 3) c.S.Fill(new Box(b.Right - 4, b.Y + m, 2, w), rgb);
        }

        void Pots(Controls c, Box from, List<Sign> signs, string blank)
        {
            int n = 0, across = Across(from.W);
            foreach (var s in new Sign[] { null }.Concat(signs.Where(s => s.Is.Kind != JsonKind.Null)))
            {
                var pot = new Box(from.X + n % across * (Pot + 4), from.Y + n / across * (Pot + 4), Pot, Pot);
                n++;
                if (s == null && blank == null) continue;
                bool picked = s?.Key == brush;
                if (!c.Shows(pot)) continue;
                if (s == null) { c.S.Fill(pot, Look.Back); c.Line(pot, "×", Look.Small, Look.Dim, Align.Middle); }
                else if (s.Void) Hole(c, pot);
                else { c.S.Fill(pot, s.Rgb.Value); c.Line(pot, s.Key, Look.Small, Look.On(s.Rgb.Value), Align.Middle); Front(c, pot, Whole(s.Is["turns"]), Look.On(s.Rgb.Value)); }
                c.Frame(pot, picked ? Look.Accent : c.Over(pot) ? Look.Ink : Look.Line);
                if (picked) c.Frame(new Box(pot.X - 1, pot.Y - 1, pot.W + 2, pot.H + 2), Look.Accent);
                if (c.Press("pot " + (s == null ? "" : s.Key), pot)) { c.Leave(); brush = s?.Key; }
            }
        }

        void Paint(EditorScreen screen, ResourceRecord r, FieldType f, Box grid, float k, int size, string blank)
        {
            var c = screen.C;
            string id = "draw " + f.Key;
            int x = (int)Math.Floor((c.Pointer.X - grid.X) / k), z = (int)Math.Floor((c.Pointer.Y - grid.Y) / k);
            if (c.Down(id, grid)) { c.Leave(); lastX = x; lastZ = z; }
            else if (!c.Drags(id)) return;
            string sign = brush ?? blank;
            if (sign != null)
            {
                // Every cell on the way, however fast it went.
                var rows = Rows(r, f, size);
                var touched = new HashSet<int>();
                int steps = Math.Max(1, Math.Max(Math.Abs(x - lastX), Math.Abs(z - lastZ)));
                for (int i = 0; i <= steps; i++)
                {
                    int cx = lastX + (int)Math.Round((double)(x - lastX) * i / steps), cz = lastZ + (int)Math.Round((double)(z - lastZ) * i / steps);
                    if (cx < 0 || cz < 0 || cx >= size || cz >= size || rows[cz][cx] == sign) continue;
                    // Nothing where there is nothing already, by another sign for it.
                    if (brush == null && (rows[cz][cx] == null || Means(r, f, rows[cz][cx]) == null)) continue;
                    rows[cz][cx] = sign;
                    touched.Add(cz);
                }
                var node = r.Node[f.Key];
                bool whole = node != null && node.Kind == JsonKind.Array && node.Members.Count == size && node.Members.All(m => m.Value.Kind == JsonKind.String && ProjectData.Signs(m.Value.Text).Count == size);
                Func<List<string>, string> text = row => JsonText.Quote(string.Concat(row.Select(s => s ?? blank ?? sign)));
                if (touched.Count > 0 && whole) foreach (int i in touched) screen.Change(new[] { f.Key, i.ToString(CultureInfo.InvariantCulture) }, text(rows[i]), "paint");
                else if (touched.Count > 0) screen.Change(new[] { f.Key }, "[" + string.Join(", ", rows.Select(text)) + "]", "paint");
            }
            lastX = x; lastZ = z;
            if (c.Pointer.Up) screen.Settle();
        }
        // What a sign stands for there, or null where that is nothing.
        static JsonNode Means(ResourceRecord r, FieldType f, string sign)
        {
            var n = r.Home[f.DrawnSigns]?[sign];
            return n == null ? ProjectData.Blank.Contains(sign) ? null : r.Home : n.Kind == JsonKind.Null ? null : n;
        }
    }
}
