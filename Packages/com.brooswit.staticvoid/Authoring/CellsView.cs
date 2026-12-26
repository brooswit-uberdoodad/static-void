using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace StaticVoid.Authoring
{
    /// A list of places in the cells of a structure, from above: where the
    /// creatures of a camp come, where a structure's own do, and where its parts
    /// stand. One can be pressed to mark it and dragged to another cell, and
    /// where they are no more than a cell each, an empty cell gives one more.
    /// The structure is the one that the record is, or that its field names
    /// which the list has as "stands". How its parts and buildings lie in it
    /// is as in the engine (structures.ts, survey.ts).
    public sealed class CellsView : IView
    {
        /// Cells that something takes, from the first to the last.
        struct Plot
        {
            public int X0, Z0, X1, Z1;
            /// Where its middle comes to be, with quarter turns.
            public Plot At(int x, int z, int turns)
            {
                var p = this;
                for (int i = 0; i < (turns & 3); i++) p = new Plot { X0 = -p.Z1, X1 = -p.Z0, Z0 = p.X0, Z1 = p.X1 };
                return new Plot { X0 = p.X0 + x, X1 = p.X1 + x, Z0 = p.Z0 + z, Z1 = p.Z1 + z };
            }
            public static Plot Round(int reach) => new Plot { X0 = -reach, Z0 = -reach, X1 = reach, Z1 = reach };
        }
        sealed class Place { public int I, X, Z, Reach; public string Name; }

        const int Most = 24;
        string where;
        // What is being dragged, and where it and the pointer were at first.
        int held, atX, atZ, shown;
        float fromX, fromY;

        static int Of(JsonNode n, string key) => n != null && n.Kind == JsonKind.Object && n[key] != null && n[key].TryNumber(out double v) && Math.Abs(v) < 1e6 ? (int)Math.Round(v) : 0;
        static IEnumerable<JsonNode> Entries(JsonNode list) => list == null || list.Kind != JsonKind.Array ? new JsonNode[0] : list.Members.Select(m => m.Value).Where(o => o.Kind == JsonKind.Object);
        static FieldType Field(ResourceType type, string key) => type.Fields?.FirstOrDefault(f => f.Key == key);
        static ResourceRecord Named(EditorScreen screen, FieldType f, JsonNode value) =>
            f == null || value == null || value.Holds || screen.Data.TypeOf(f.To) == null ? null : screen.Data.Records(screen.Data.TypeOf(f.To)).FirstOrDefault(r => ProjectData.Calls(f, r).Contains(value.Text));

        /// What the places are in, or null where that isn't there.
        static ResourceRecord Ground(EditorScreen screen, ResourceRecord r, string[] path)
        {
            var list = ProjectData.FieldAt(r.Type, path);
            if (r.Node.Kind != JsonKind.Object || list == null) return null;
            return list.Stands == "" ? r : Named(screen, Field(r.Type, list.Stands), r.Node[list.Stands]);
        }
        /// The field of an entry that names a structure, for a list of parts.
        static FieldType Part(ResourceRecord ground, FieldType list) => list?.Of?.Fields?.FirstOrDefault(f => f.Kind == "ref" && f.To == ground.Type.Id);
        static int Reach(ResourceRecord structure) => structure == null ? 0 : Math.Max(0, Math.Min(Most, Of(structure.Node, "radius")));

        static List<Place> Places(EditorScreen screen, ResourceRecord ground, FieldType list, JsonNode node)
        {
            var all = new List<Place>();
            var part = Part(ground, list);
            for (int i = 0; node != null && node.Kind == JsonKind.Array && i < node.Members.Count; i++)
            {
                var o = node.Members[i].Value;
                if (o.Kind != JsonKind.Object) continue;
                var its = part == null ? null : Named(screen, part, o[part.Key]);
                all.Add(new Place { I = i, X = Of(o, "x"), Z = Of(o, "z"), Reach = Reach(its), Name = its == null ? "" : its.Title });
            }
            return all;
        }
        /// The buildings in a structure, also those of its parts. Which way one looks is up to each world.
        static void Buildings(EditorScreen screen, ResourceRecord s, int x, int z, int turns, int depth, List<Plot> into)
        {
            foreach (string kind in new[] { "build", "tower" })
            {
                var b = s.Node[kind];
                var set = b == null || b.Kind != JsonKind.Object ? null : Named(screen, Field(s.Type, kind)?.Fields?.FirstOrDefault(f => f.Key == "tileset"), b["tileset"]);
                int size = set == null ? 0 : Math.Min(8, Of(set.Node, "tileSize")), w = size * Math.Min(16, Of(b, "width")), d = size * Math.Min(16, Of(b, "depth"));
                if (w > 0 && d > 0) into.Add(new Plot { X0 = -(w / 2), Z0 = -(d / 2), X1 = w - 1 - w / 2, Z1 = d - 1 - d / 2 }.At(x, z, turns));
            }
            var part = Part(s, Field(s.Type, "children"));
            if (part == null || depth > 4) return;
            foreach (var c in Entries(s.Node["children"]))
            {
                var its = Named(screen, part, c[part.Key]);
                if (its == null) continue;
                var at = Plot.Round(0).At(Of(c, "x"), Of(c, "z"), 0).At(x, z, turns);
                Buildings(screen, its, at.X0, at.Z0, turns + Of(c, "turns"), depth + 1, into);
            }
        }

        public float Tall(EditorScreen screen, ResourceRecord r, string[] path, float width)
        {
            var node = r.Node.At(path);
            return node == null || node.Kind != JsonKind.Array || Ground(screen, r, path) == null ? 0 : 22 + High(width) + 6 + 30 + 54;
        }
        static float High(float w) => Math.Min(320, w);

        public void Draw(EditorScreen screen, Box box, ResourceRecord r, string[] path)
        {
            var c = screen.C;
            var ground = Ground(screen, r, path);
            var list = ProjectData.FieldAt(r.Type, path);
            var node = r.Node.At(path);
            var all = Places(screen, ground, list, node);
            bool free = screen.Data.Locked(r, path) == null, parts = Part(ground, list) != null;
            int reach = Reach(ground);
            Func<Place, bool> outside = p => Math.Max(Math.Abs(p.X), Math.Abs(p.Z)) + p.Reach > reach;

            c.Line(box.Top(22, out var rest), "From above, north is up" + (ground == r ? "" : ": " + screen.NameOf(ground)), Look.Small, Look.Off);
            var pane = rest.Top(High(box.W), out rest);
            string id = "cells " + string.Join("/", path);
            // All of it and a cell around it, or as far out as something stands. It stays put while something is dragged.
            int n = Math.Min(Most, all.Aggregate(reach, (m, p) => Math.Max(m, Math.Max(Math.Abs(p.X), Math.Abs(p.Z)) + p.Reach))) + 1;
            if (where == id) n = shown;
            float k = (float)Math.Floor(Math.Min(pane.W, pane.H) / (2 * n + 1)), ox = (float)Math.Floor(pane.X + (pane.W - k) / 2), oy = (float)Math.Floor(pane.Y + (pane.H - k) / 2);
            Func<Plot, Box> on = p => new Box(ox + p.X0 * k, oy - p.Z1 * k, (p.X1 - p.X0 + 1) * k, (p.Z1 - p.Z0 + 1) * k);
            int marked = screen.PickedIn(path);

            c.S.Fill(pane, Look.Back);
            c.Clip(pane);
            var land = on(Plot.Round(reach));
            c.S.Fill(land, Look.Raised);
            // Its parts, where it is something else that is put into it here.
            if (!parts)
            {
                var its = Field(ground.Type, "children");
                foreach (var p in Places(screen, ground, its, ground.Node["children"])) Area(c, on(Plot.Round(p.Reach).At(p.X, p.Z, 0)), p.Name, false, false);
            }
            var buildings = new List<Plot>();
            Buildings(screen, ground, 0, 0, 0, 0, buildings);
            foreach (var b in buildings) { var at = on(b); c.S.Fill(at, Look.Shade(Look.Note, .35f)); c.Frame(at, Look.Shade(Look.Note, .7f)); }
            for (int i = -reach; i <= reach + 1 && k > 5; i++) { c.S.Fill(new Box(ox + i * k, land.Y, 1, land.H), Look.Line); c.S.Fill(new Box(land.X, oy + (1 - i) * k, land.W, 1), Look.Line); }
            c.Frame(land, Look.Off);
            // Its middle.
            var middle = on(Plot.Round(0));
            c.S.Fill(new Box(middle.X + k / 2 - 1, middle.Y + k / 4, 2, k / 2), Look.Dim);
            c.S.Fill(new Box(middle.X + k / 4, middle.Y + k / 2 - 1, k / 2, 2), Look.Dim);
            // The marked one is drawn last, and pressed first.
            var order = all.OrderBy(p => p.I == marked).ThenByDescending(p => p.Reach).ToList();
            foreach (var p in order)
            {
                var at = on(Plot.Round(p.Reach).At(p.X, p.Z, 0));
                if (parts) { Area(c, at, p.Name, p.I == marked, outside(p)); continue; }
                c.S.Fill(k > 8 ? at.In(2) : at, outside(p) ? Look.Bad : p.I == marked ? Look.Accent : Look.Good);
                if (p.I == marked) c.Frame(at, Look.Ink);
            }

            bool full = node.Members.Count >= (list.Max ?? double.MaxValue);
            if (c.Down(id, pane))
            {
                var hit = order.AsEnumerable().Reverse().FirstOrDefault(p => on(Plot.Round(p.Reach).At(p.X, p.Z, 0)).Has(c.Pointer.X, c.Pointer.Y));
                int x = (int)Math.Floor((c.Pointer.X - ox) / k), z = -(int)Math.Floor((c.Pointer.Y - oy) / k);
                c.Leave();
                if (hit != null) { Hold(id, hit.I, hit.X, hit.Z, n, c); screen.Pick(Entry(path, hit.I)); }
                else if (free && !parts && !full && land.Has(c.Pointer.X, c.Pointer.Y) && Add(screen, r, path, list, node, x, z)) Hold(id, node.Members.Count, x, z, n, c);
            }
            else if (where == id && c.Drags(id))
            {
                var now = free ? all.Find(p => p.I == held) : null;
                if (now != null)
                {
                    // Within the structure, and not where another one is, which would hide it.
                    int most = Math.Max(0, reach - now.Reach);
                    int x = Within(atX + (int)Math.Round((c.Pointer.X - fromX) / k), most), z = Within(atZ - (int)Math.Round((c.Pointer.Y - fromY) / k), most);
                    bool moved = Math.Abs(c.Pointer.X - fromX) + Math.Abs(c.Pointer.Y - fromY) > k / 2;
                    if ((moved || now.X != atX || now.Z != atZ) && (x != now.X || z != now.Z) && !all.Any(p => p != now && p.X == x && p.Z == z))
                    {
                        if (x != now.X) screen.Change(Entry(path, held).Append("x").ToArray(), EditorScreen.Number(x), "drag");
                        if (z != now.Z) screen.Change(Entry(path, held).Append("z").ToArray(), EditorScreen.Number(z), "drag");
                    }
                }
                if (c.Pointer.Up) { screen.Settle(); where = null; }
            }
            else if (where == id) where = null;
            c.Unclip();
            c.Frame(pane, Look.Line);

            rest = new Box(rest.X, rest.Y + 6, rest.W, rest.H - 6);
            var bar = rest.Top(24, out rest);
            rest = new Box(rest.X, rest.Y + 6, rest.W, rest.H - 6);
            var mark = all.Find(p => p.I == marked);
            if (mark != null)
            {
                if (free && c.Button("cells out", ref bar, "Take out", true, node.Members.Count > (list.Min ?? 0))) { c.Leave(); screen.TakeOut(Entry(path, marked)); }
                c.Line(bar, "#" + (marked + 1) + ": " + Said(mark.X, "east", "west") + ", " + Said(mark.Z, "north", "south"), Look.Small, Look.Ink);
            }
            int gone = all.Count(outside);
            string wrong = gone == 0 ? "" : (gone == 1 ? "One is" : gone + " are") + " not within the structure, and can't be saved like that. ";
            string how = !free ? "" : parts ? "Drag a part to where it should stand." : full ? "Drag one to another cell. There can't be more of them." : "Press a cell for one more, or drag one to another.";
            c.Words(rest.X, rest.Y, rest.W, wrong + how + (buildings.Count > 0 ? " Brown is a building." : ""), Look.Small, gone > 0 ? Look.Bad : Look.Dim);
        }
        void Hold(string id, int i, int x, int z, int n, Controls c) { where = id; held = i; atX = x; atZ = z; shown = n; fromX = c.Pointer.X; fromY = c.Pointer.Y; }
        static int Within(int v, int most) => Math.Max(-most, Math.Min(most, v));
        static string Said(int v, string more, string less) => v == 0 ? "0 " + more : Math.Abs(v) + " " + (v > 0 ? more : less);
        static string[] Entry(string[] list, int i) => list.Append(i.ToString(CultureInfo.InvariantCulture)).ToArray();

        static void Area(Controls c, Box at, string name, bool marked, bool wrong)
        {
            c.S.Fill(at, marked ? Look.AccentBack : Look.Over);
            c.Frame(at, wrong ? Look.Bad : marked ? Look.Accent : Look.Off);
            if (at.W > 30 && at.H > 14) c.Line(at.In(3, 0), name, Look.Small, marked ? Look.Ink : Look.Dim, Align.Middle);
        }

        /// One more, like the last one but for where it is.
        static bool Add(EditorScreen screen, ResourceRecord r, string[] path, FieldType list, JsonNode node, int x, int z)
        {
            var last = node.Members.Count == 0 ? null : node.Members[node.Members.Count - 1].Value;
            string raw = last != null && last.Kind == JsonKind.Object && Untouched.First(list.Of, last) == null
                ? screen.Data.TextOf(r.File).Substring(last.Start, last.End - last.Start) : Form.Fresh(screen.Data, list, node, r);
            var one = new JsonText(raw);
            foreach (var at in new[] { (key: "x", value: x), (key: "z", value: z) })
                one.Apply(one.Root[at.key] != null ? one.Replace(one.Root[at.key], EditorScreen.Number(at.value)) : one.Add(one.Root, at.key, EditorScreen.Number(at.value)));
            return screen.Add(path, one.Text);
        }
    }
}
