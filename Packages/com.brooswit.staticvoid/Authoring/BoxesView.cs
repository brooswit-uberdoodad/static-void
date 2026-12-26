using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace StaticVoid.Authoring
{
    /// A list of boxes from above and from the south. A box can be pressed to
    /// mark it, dragged to move it, and dragged by an edge to make it larger.
    /// It goes by the fields that a box has in the engine: its middle x and z,
    /// its bottom base, and width, depth and height, one to a cell.
    public sealed class BoxesView : IView
    {
        const double Snap = .05;
        sealed class Solid
        {
            public int I, Rgb;
            public double X, Z, Base, W, D, H;
        }
        // What is being dragged: its box as it was, where it began, and by which edges.
        Solid held;
        string where;
        int edgeX, edgeY;
        float fromX, fromY;
        double scale, left, top;
        bool moved;
        int before;

        static double Of(JsonNode n, string key) => n[key] != null && n[key].TryNumber(out double v) ? v : 0;
        static List<Solid> All(JsonNode list)
        {
            var all = new List<Solid>();
            for (int i = 0; list != null && list.Kind == JsonKind.Array && i < list.Members.Count; i++)
            {
                var b = list.Members[i].Value;
                if (b.Kind == JsonKind.Object) all.Add(new Solid { I = i, Rgb = b["rgb"] != null ? (int)Of(b, "rgb") & 0xffffff : 0x808080, X = Of(b, "x"), Z = Of(b, "z"), Base = Of(b, "base"), W = Of(b, "width"), D = Of(b, "depth"), H = Of(b, "height") });
            }
            return all;
        }

        public float Tall(EditorScreen screen, ResourceRecord r, string[] path, float width)
        {
            var list = r.Node.At(path);
            return list == null || list.Kind != JsonKind.Array || list.Members.Count == 0 ? 0 : 2 * 22 + Above(width) + South(width) + 8 + 36;
        }
        static float Above(float w) => Math.Min(300, w * .8f);
        static float South(float w) => Math.Min(260, w * .7f);

        public void Draw(EditorScreen screen, Box box, ResourceRecord r, string[] path)
        {
            var c = screen.C;
            bool free = screen.Data.Locked(r, path) == null;
            var all = All(r.Node.At(path));
            c.Line(box.Top(22, out var rest), "From above, north is up", Look.Small, Look.Off);
            Panel(screen, r, path, rest.Top(Above(box.W), out rest), all, true, free);
            rest = new Box(rest.X, rest.Y + 8, rest.W, rest.H - 8);
            c.Line(rest.Top(22, out rest), "From the south", Look.Small, Look.Off);
            Panel(screen, r, path, rest.Top(South(box.W), out rest), all, false, free);
            c.Words(rest.X, rest.Y + 4, rest.W, free ? "Drag a box to move it, or its edge to change its size. Each square is one block." : "Each square is one block.", Look.Small, Look.Dim);
        }

        // Up is north from above, and up from the south. y grows downward on the screen.
        static double Low(Solid s, bool above) => above ? s.Z - s.D / 2 : s.Base;
        static double High(Solid s, bool above) => above ? s.Z + s.D / 2 : s.Base + s.H;

        void Panel(EditorScreen screen, ResourceRecord r, string[] path, Box box, List<Solid> all, bool above, bool free)
        {
            var c = screen.C;
            string id = (above ? "above " : "south ") + string.Join("/", path);
            c.S.Fill(box, Look.Back);
            if (!c.Shows(box) && where != id) return;
            // As large as it can be drawn, with a cell's worth of it at least. It stays put while something is dragged.
            double x0 = Math.Min(-.5, all.Min(s => s.X - s.W / 2)), x1 = Math.Max(.5, all.Max(s => s.X + s.W / 2));
            double y0 = Math.Min(above ? -.5 : 0, all.Min(s => Low(s, above))), y1 = Math.Max(above ? .5 : 1, all.Max(s => High(s, above)));
            double k = Math.Min((box.W - 28) / (x1 - x0), (box.H - 28) / (y1 - y0));
            double ox = box.X + box.W / 2 - (x0 + x1) / 2 * k, oy = box.Y + box.H / 2 + (y0 + y1) / 2 * k;
            if (where == id && held != null) { k = scale; ox = left; oy = top; }
            Func<Solid, Box> on = s => new Box((float)(ox + (s.X - s.W / 2) * k), (float)(oy - High(s, above) * k), (float)Math.Max(1, s.W * k), (float)Math.Max(1, (High(s, above) - Low(s, above)) * k));

            c.Clip(box);
            // Cells: half a block beyond a middle from above, whole blocks from the ground up.
            double half = above ? .5 : 0;
            if (k > 6)
            {
                for (double g = Math.Ceiling((box.X - ox) / k - .5) + .5; ox + g * k < box.Right; g++) c.S.Fill(new Box((float)(ox + g * k), box.Y, 1, box.H), Look.Raised);
                for (double g = Math.Ceiling((oy - box.Bottom) / k - half) + half; oy - g * k > box.Y; g++) c.S.Fill(new Box(box.X, (float)(oy - g * k), box.W, 1), !above && Math.Abs(g) < .01 ? Look.Dim : Look.Raised);
            }
            // The nearest is drawn last, and pressed first.
            var order = (above ? all.OrderBy(s => s.Base + s.H) : all.OrderByDescending(s => s.Z - s.D / 2)).ToList();
            int marked = screen.PickedIn(path);
            foreach (var s in order)
            {
                var b = on(s);
                c.S.Fill(b, above ? s.Rgb : Look.Shade(s.Rgb, .75f));
                if (b.W > 4 && b.H > 4) c.Frame(b, Look.Shade(s.Rgb, .5f));
            }
            var mark = all.Find(s => s.I == marked);
            if (mark != null) { var b = on(mark); c.Frame(new Box(b.X - 1, b.Y - 1, b.W + 2, b.H + 2), Look.Accent); c.Frame(new Box(b.X - 2, b.Y - 2, b.W + 4, b.H + 4), Look.Accent); }

            if (c.Down(id, box))
            {
                float px = c.Pointer.X, py = c.Pointer.Y;
                // The one that is marked keeps the press while it is under it, also when it is behind others.
                var hit = mark != null && Near(on(mark), px, py) ? mark : order.AsEnumerable().Reverse().FirstOrDefault(s => on(s).Has(px, py));
                held = hit;
                where = id;
                moved = false;
                before = marked;
                if (hit != null)
                {
                    var b = on(hit);
                    float edge = Math.Min(6, Math.Min(b.W, b.H) / 4);
                    edgeX = px < b.X + edge ? -1 : px > b.Right - edge ? 1 : 0;
                    edgeY = py < b.Y + edge ? 1 : py > b.Bottom - edge ? -1 : 0;
                    fromX = px; fromY = py; scale = k; left = ox; top = oy;
                    if (marked != hit.I) screen.Pick(Entry(path, hit.I));
                }
            }
            if (where == id && c.Drags(id) && held != null)
            {
                if (free && (moved || Math.Abs(c.Pointer.X - fromX) + Math.Abs(c.Pointer.Y - fromY) > 3)) { moved = true; Drag(screen, r, path, above, (c.Pointer.X - fromX) / scale, (fromY - c.Pointer.Y) / scale); }
                if (c.Pointer.Up)
                {
                    screen.Settle();
                    // Pressed again without a drag: the next one under it.
                    if (!moved && before == held.I)
                    {
                        var under = order.AsEnumerable().Reverse().Where(s => on(s).Has(c.Pointer.X, c.Pointer.Y)).ToList();
                        int i = under.FindIndex(s => s.I == held.I);
                        if (under.Count > 1) screen.Pick(Entry(path, under[(i + 1) % under.Count].I));
                    }
                }
            }
            if (where == id && !c.Drags(id) || c.Pointer.Up) { if (where == id) { where = null; held = null; } }
            c.Unclip();
            c.Frame(box, Look.Line);
        }
        static bool Near(Box b, float x, float y) => new Box(b.X - 3, b.Y - 3, b.W + 6, b.H + 6).Has(x, y);
        static string[] Entry(string[] list, int i) => list.Append(i.ToString(CultureInfo.InvariantCulture)).ToArray();

        void Drag(EditorScreen screen, ResourceRecord r, string[] path, bool above, double dx, double dy)
        {
            var at = Entry(path, held.I);
            var type = ProjectData.FieldAt(r.Type, at);
            Action<string, double, double> set = (key, was, now) =>
            {
                var f = type?.Fields.FirstOrDefault(x => x.Key == key);
                if (f != null) now = EditorScreen.Within(f, now);
                var there = screen.Record.Node.At(at.Append(key).ToArray());
                // Its own number again where it is back, and nothing where it never left.
                if (there == null ? Math.Abs(now) < 1e-9 : there.TryNumber(out double v) && Math.Abs(v - now) < 1e-9) return;
                screen.Change(at.Append(key).ToArray(), EditorScreen.Number(now), "drag");
            };
            Side(edgeX, held.X - held.W / 2, held.W, dx, edgeX == 0 && edgeY == 0, (low, size) => { set("x", held.X, low + size / 2); set("width", held.W, size); });
            if (above) Side(edgeY, held.Z - held.D / 2, held.D, dy, edgeX == 0 && edgeY == 0, (low, size) => { set("z", held.Z, low + size / 2); set("depth", held.D, size); });
            else Side(edgeY, held.Base, held.H, dy, edgeX == 0 && edgeY == 0, (low, size) => { set("base", held.Base, low); set("height", held.H, size); });
        }
        // Along one way: all of it goes along, or one end does, in steps from where it was.
        static void Side(int edge, double low, double size, double by, bool whole, Action<double, double> to)
        {
            by = Math.Round(by / Snap) * Snap;
            if (whole) to(low + by, size);
            else if (edge > 0) to(low, Math.Max(Snap, size + by));
            else if (edge < 0) { double now = Math.Max(Snap, size - by); to(low + size - now, now); }
        }
    }
}
