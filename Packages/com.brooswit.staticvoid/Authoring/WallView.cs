using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace StaticVoid.Authoring
{
    /// What stands along the sides of a tile, one side at a time as it is seen
    /// from outside, to paint in. It goes by a kind whose whole record is a map
    /// from a word to columns of blocks, each from the floor up, with as many
    /// columns as the record that it is in says (asMany).
    public sealed class WallView : IView
    {
        const float Pot = 28;
        const int Highest = 24;
        // What is painted with, and along which side. Kept from one to the next.
        string brush, side = "";
        int lastX, lastY;
        // How high the drawing is while something is painted, as it would move away under the pointer.
        int held;

        static FieldType Column(ResourceRecord r) => r.Type.Body?.Of?.Of;
        static FieldType Block(ResourceRecord r) => Column(r)?.Of;
        static string Nothing(ResourceRecord r) => Block(r).Other.FirstOrDefault() ?? "0";
        static int Size(ResourceRecord r) => r.Type.Body?.Of == null || Block(r) == null || r.Node.Kind != JsonKind.Object ? 0 : ProjectData.Many(r, r.Type.Body.Of) ?? 0;
        /// Those that have something first, as the file has them, and then what its tiles have besides.
        static List<string> Sides(EditorScreen screen, ResourceRecord r) =>
            r.Node.Members.Select(m => m.Key).Concat(r.Type.Body.Keys == null ? new string[0] : screen.Data.KeysLeft(r, r.Type.Body.Keys, r.Node)).Distinct().ToList();
        string On(List<string> sides) => sides.Contains(side) ? side : sides.FirstOrDefault();

        static List<JsonNode> Columns(ResourceRecord r, string on)
        {
            var node = on == null ? null : r.Node[on];
            return node == null || node.Kind != JsonKind.Array ? new List<JsonNode>() : node.Members.Select(m => m.Value).ToList();
        }
        static List<JsonNode> Cells(List<JsonNode> columns, int i) => i < columns.Count && columns[i].Kind == JsonKind.Array ? columns[i].Members.Select(m => m.Value).ToList() : new List<JsonNode>();
        static int Storey(ResourceRecord r) => r.Home?["storeyHeight"] != null && r.Home["storeyHeight"].TryNumber(out double n) && n > 0 && n < Highest ? (int)n : 0;
        int High(ResourceRecord r, string on, int size)
        {
            if (held > 0) return held;
            var columns = Columns(r, on);
            return Math.Min(Highest, Math.Max(Storey(r) + 2, Enumerable.Range(0, size).Max(i => Cells(columns, i).Count) + 1));
        }

        /// The blocks that the walls beside this one are made of, too, so that they are at hand.
        List<string> Blocks(EditorScreen screen, ResourceRecord r)
        {
            var home = screen.Data.HomeOf(r);
            var all = (home == null ? new List<ResourceRecord> { r } : screen.Data.In(home, r.Type).ToList()).Where(w => w.Node.Kind == JsonKind.Object)
                .SelectMany(w => w.Node.Members).SelectMany(m => Each(m.Value)).SelectMany(Each).Where(v => !v.Holds).Select(v => v.Text).Where(t => t != "" && !Block(r).Other.Contains(t));
            return (brush == null || Block(r).Other.Contains(brush) ? all : all.Concat(new[] { brush })).Distinct().Where(t => Named(screen, r, t) != null).ToList();
        }
        static IEnumerable<JsonNode> Each(JsonNode list) => list.Kind == JsonKind.Array ? list.Members.Select(m => m.Value) : new JsonNode[0];
        static ResourceRecord Named(EditorScreen screen, ResourceRecord r, string key) => screen.Data.Find(Block(r).To, key);

        static float Cell(float width, int size) => (float)Math.Floor(Math.Min(width / size, 40));
        static int Across(float width) => Math.Max(1, (int)((width + 4) / (Pot + 4)));
        /// The buttons for the sides, in as many lines as they take. Draws them only where it is told to.
        float Tabs(EditorScreen screen, ResourceRecord r, List<string> sides, Box box, bool draw)
        {
            var c = screen.C;
            float x = box.X, y = box.Y;
            string on = On(sides);
            foreach (string s in sides)
            {
                string text = (r.Node[s] == null ? "+ " : "") + s;
                float w = Math.Min(box.W, c.S.Wide(text, Look.Text) + 24);
                if (x > box.X && x + w > box.Right) { x = box.X; y += 32; }
                if (draw && c.Button("side " + s, new Box(x, y, w, 28), text, true, false, s == on)) { c.Leave(); side = s; }
                x += w + 6;
            }
            return y + 32 - box.Y;
        }

        public float Tall(EditorScreen screen, ResourceRecord r, string[] path, float width)
        {
            int size = Size(r);
            if (size == 0) return 0;
            var sides = Sides(screen, r);
            if (sides.Count == 0) return 0;
            int pots = Blocks(screen, r).Count + 1;
            return 22 + Tabs(screen, r, sides, new Box(0, 0, width, 0), false) + 4 + Cell(width, size) * High(r, On(sides), size) + 12 + (pots + Across(width) - 1) / Across(width) * (Pot + 4) + 26 + 34 + 34;
        }

        public void Draw(EditorScreen screen, Box box, ResourceRecord r, string[] path)
        {
            var c = screen.C;
            int size = Size(r);
            var sides = Sides(screen, r);
            string on = On(sides), nothing = Nothing(r);
            var blocks = Blocks(screen, r);
            if (brush == null || brush != nothing && !blocks.Contains(brush)) brush = blocks.FirstOrDefault() ?? nothing;
            bool free = screen.Data.Locked(r, new[] { on }) == null;

            c.Line(box.Top(22, out var rest), "One side of a tile from outside, the floor at the bottom", Look.Small, Look.Off);
            float y = rest.Y + Tabs(screen, r, sides, rest, true) + 4;
            on = On(sides);
            var columns = Columns(r, on);
            int high = High(r, on, size), storey = Storey(r);
            float k = Cell(box.W, size);
            var grid = new Box((float)Math.Floor(box.X + (box.W - k * size) / 2), (float)Math.Floor(y), k * size, k * high);
            c.S.Fill(grid, Look.Back);
            for (int i = 0; i < size; i++)
            {
                var cells = Cells(columns, i);
                for (int j = 0; j < Math.Min(high, cells.Count); j++)
                {
                    var cell = new Box(grid.X + i * k, grid.Bottom - (j + 1) * k, k, k);
                    if (cells[j].Holds || cells[j].Text != nothing) One(screen, r, cell, cells[j].Holds ? "?" : cells[j].Text);
                }
            }
            for (int i = 0; i <= size; i++) c.S.Fill(new Box(grid.X + i * k, grid.Y, 1, grid.H + 1), Look.Line);
            for (int j = 0; j <= high; j++) c.S.Fill(new Box(grid.X, grid.Y + j * k, grid.W + 1, 1), Look.Line);
            // Where the next storey begins.
            if (storey > 0 && storey < high) c.S.Fill(new Box(grid.X - 6, grid.Bottom - storey * k - 1, grid.W + 13, 2), Look.Note);

            if (free) Paint(screen, r, on, grid, k, size, high);
            y = grid.Bottom + 12;
            if (free)
            {
                int n = 0, across = Across(box.W);
                foreach (string b in new[] { nothing }.Concat(blocks))
                {
                    var pot = new Box(box.X + n % across * (Pot + 4), y + n / across * (Pot + 4), Pot, Pot);
                    n++;
                    if (!c.Shows(pot)) continue;
                    if (b == nothing) { c.S.Fill(pot, Look.Back); c.Line(pot, "×", Look.Small, Look.Dim, Align.Middle); }
                    else One(screen, r, pot, b);
                    c.Frame(pot, b == brush ? Look.Accent : c.Over(pot) ? Look.Ink : Look.Line);
                    if (b == brush) c.Frame(new Box(pot.X - 1, pot.Y - 1, pot.W + 2, pot.H + 2), Look.Accent);
                    if (c.Press("pot " + b, pot)) { c.Leave(); brush = b; }
                }
                y += (n + across - 1) / across * (Pot + 4);
                var bar = new Box(box.X, y, box.W, 24);
                if (c.Button("another block", ref bar, "Another block…", true)) { c.Leave(); screen.PickOne(Block(r), "Paint with", brush, key => brush = key); }
                var with = Named(screen, r, brush);
                c.Line(bar, "With: " + (brush == nothing || with == null ? "nothing" : screen.NameOf(with)), Look.Small, Look.Ink);
                y += 28;
            }
            string lines = storey > 0 && storey < high ? " The line is where the next storey begins." : "";
            int tallest = Enumerable.Range(0, size).Max(i => Cells(columns, i).Count);
            c.Words(box.X, y, box.W, (!free ? "" : columns.Count > 0 && columns.Count != size ? "It has " + columns.Count + " columns. Painting makes that " + size + "." : columns.Count == 0 ? "Nothing stands there yet. Pick a block, then press or drag in the drawing." : "Pick a block, then press or drag in the drawing.") +
                lines + (tallest > high ? " It goes on above what is shown here." : ""), Look.Small, Look.Dim);
        }

        static void One(EditorScreen screen, ResourceRecord r, Box cell, string key)
        {
            var c = screen.C;
            var tile = Named(screen, r, key);
            if (tile == null) { c.S.Fill(cell, Look.BadBack); c.Line(cell, key, Look.Small, Look.Bad, Align.Middle); return; }
            int rgb = EditorScreen.Swatch(tile, out int its) ? its : 0x808080;
            c.S.Fill(cell, rgb);
            c.Line(cell, key, Look.Small, Look.On(rgb), Align.Middle);
        }

        void Paint(EditorScreen screen, ResourceRecord r, string on, Box grid, float k, int size, int high)
        {
            var c = screen.C;
            string id = "paint " + on, nothing = Nothing(r);
            int x = (int)Math.Floor((c.Pointer.X - grid.X) / k), y = (int)Math.Floor((grid.Bottom - c.Pointer.Y) / k);
            if (c.Down(id, grid)) { c.Leave(); lastX = x; lastY = y; held = high; }
            else if (!c.Drags(id)) { held = 0; return; }
            var columns = Columns(r, on);
            var named = Named(screen, r, brush);
            string raw = named == null ? nothing : Form.KeyOf(named, null, Block(r));
            // Every cell on the way, however fast it went.
            var now = new Dictionary<int, List<string>>();
            var cells = new List<KeyValuePair<int, int>>();
            int steps = Math.Max(1, Math.Max(Math.Abs(x - lastX), Math.Abs(y - lastY)));
            for (int i = 0; i <= steps; i++)
            {
                int cx = lastX + (int)Math.Round((double)(x - lastX) * i / steps), cy = lastY + (int)Math.Round((double)(y - lastY) * i / steps);
                if (cx < 0 || cy < 0 || cx >= size || cy >= high) continue;
                if (!now.TryGetValue(cx, out var column)) now[cx] = column = Cells(columns, cx).Select(Raw).ToList();
                if (cy < column.Count ? column[cy] == raw : raw == nothing) continue;
                while (column.Count <= cy) column.Add(nothing);
                column[cy] = raw;
                // Nothing on top of a column is no part of it.
                if (raw == nothing && cy == column.Count - 1) while (column.Count > 0 && column[column.Count - 1] == nothing) column.RemoveAt(column.Count - 1);
                cells.Add(new KeyValuePair<int, int>(cx, cy));
            }
            if (cells.Count > 0 && columns.Count == size && columns.All(v => v.Kind == JsonKind.Array))
                foreach (int i in cells.Select(e => e.Key).Distinct())
                {
                    string at = Step(i);
                    // Only the blocks that are others now, where it is as high as it was, so that the rest is as the file has it.
                    if (now[i].Count == columns[i].Members.Count) foreach (int j in cells.Where(e => e.Key == i).Select(e => e.Value).Distinct()) screen.Change(new[] { on, at, Step(j) }, now[i][j], "paint");
                    else screen.Change(new[] { on, at }, "[" + string.Join(", ", now[i]) + "]", "paint");
                }
            else if (cells.Count > 0)
                screen.Change(new[] { on }, "[" + string.Join(", ", Enumerable.Range(0, size).Select(i => "[" + string.Join(", ", now.TryGetValue(i, out var column) ? column : Cells(columns, i).Select(Raw).ToList()) + "]")) + "]", "paint");
            lastX = x; lastY = y;
            if (c.Pointer.Up) { held = 0; screen.Settle(); }
        }
        static string Step(int i) => i.ToString(CultureInfo.InvariantCulture);
        static string Raw(JsonNode v) => v.Kind == JsonKind.String ? JsonText.Quote(v.Text) : v.Holds ? "null" : v.Text;
    }
}
