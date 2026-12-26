using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace StaticVoid
{
    // Draws the land past the detailed chunks from the coarse tiles the world
    // server sends (network/world/horizon.ts), and the sea. Display only: no
    // colliders, no game objects on it, and the chunk window stays as it is.
    //
    // A new view is built hidden, a couple of tiles a frame, and swapped in
    // whole, so land never blinks. The squares under the loaded chunks are cut
    // out in the same frame the chunks arrive (FarMesh.cs), and with them the
    // boxes of the buildings on them (FarBuilt.cs), which each tile brings along.
    public sealed class DistantLand : MonoBehaviour
    {
        const int BuildsPerFrame = 2;
        static readonly int ViewId = Shader.PropertyToID("_StaticVoidView");

        sealed class Drawn
        {
            public FarMesh.Tile Shape;
            public GameObject Object;
            public Mesh Mesh;
            public int Finer, Triangles;
            public bool Holed;
            // The buildings on it, if any.
            public int[] Boxes;
            public Mesh Built;
            public int BuiltTriangles;
        }

        StaticVoidRoomSession session;
        StreamedWorld world;
        Material land, water, built;
        readonly Dictionary<string, Drawn> tiles = new Dictionary<string, Drawn>();
        // Which built tiles are on screen, by level and place.
        readonly Dictionary<(int, int, int), Drawn> shown = new Dictionary<(int, int, int), Drawn>();
        HashSet<string> wanted = new HashSet<string>();
        readonly Dictionary<string, StaticVoidLandShape> waiting = new Dictionary<string, StaticVoidLandShape>();
        readonly List<string> dropped = new List<string>();
        readonly Dictionary<Vector2Int, ChunkData> chunks = new Dictionary<Vector2Int, ChunkData>();
        long seed = -1;
        int expected;
        bool settled;
        float view;
        GameObject riser, sheet;
        Mesh riserMesh, sheetMesh;
        int riserTriangles;

        /// How far land is drawn, in cells (0: only the chunks), and the most
        /// this world allows; 0 when it has no distant land.
        public int Cells { get; private set; }
        public int Most { get; private set; }
        /// Whether every tile of the view is on screen.
        public bool Settled => settled && world != null && world.Seed == seed;
        public int Tiles => shown.Count;
        public int Triangles { get; private set; }
        /// Every tile of a view (cells, seed) is on screen.
        public event Action<int, long> Shown;

        internal void Bind(StaticVoidRoomSession source, StreamedWorld target, Material landMaterial, Material seaMaterial, Material builtMaterial)
        {
            session = source;
            world = target;
            land = landMaterial;
            water = seaMaterial;
            built = builtMaterial;
            session.LandChanged += Changed;
            world.WindowApplied += Window;
            Shader.SetGlobalFloat(ViewId, 0);
            gameObject.AddComponent<ViewDistanceMeter>().Bind(session, this, world);
        }

        void OnDestroy()
        {
            if (session != null) session.LandChanged -= Changed;
            if (world != null) world.WindowApplied -= Window;
            Clear();
            if (riserMesh != null) Destroy(riserMesh);
            if (sheetMesh != null) Destroy(sheetMesh);
            Shader.SetGlobalFloat(ViewId, 0);
        }

        void Changed(StaticVoidLandFrame frame)
        {
            if (land == null) return;
            // Another world: its first tiles may show as they come.
            if (frame.seed != seed) { Clear(); seed = frame.seed; }
            Cells = frame.cells;
            Most = frame.most;
            expected = frame.tiles;
            settled = false;
            wanted = new HashSet<string>(frame.keys);
            foreach (var row in frame.add)
            {
                if (row == null || row.tile == null || string.IsNullOrEmpty(row.key) || tiles.ContainsKey(row.key)) continue;
                if (row.tile.format != 1 || row.tile.seed != seed || !FarMesh.Valid(Shape(row.tile)))
                {
                    Debug.LogWarning("Distant land tile refused: " + row.key);
                    continue;
                }
                waiting[row.key] = row.tile;
            }
            dropped.Clear();
            foreach (var key in waiting.Keys) if (!wanted.Contains(key)) dropped.Add(key);
            foreach (var key in dropped) waiting.Remove(key);
        }

        static FarMesh.Tile Shape(StaticVoidLandShape t) =>
            new FarMesh.Tile { Level = t.level, X = t.x, Z = t.z, Heights = t.heights, Land = t.land };

        void Update()
        {
            if (world == null) return;
            bool here = seed >= 0 && world.Seed == seed;
            for (int n = 0; here && n < BuildsPerFrame && waiting.Count > 0; n++) Build(Nearest());
            if (here && !settled) Swap();
            if (!here && shown.Count > 0) Hide();
            Sea();
            // The haze follows the view out and in, faster than anyone walks.
            float to = here && shown.Count > 0 ? Cells : 0;
            view = to <= 0 ? 0 : Mathf.MoveTowards(Mathf.Max(view, Mathf.Min(to, 96)), to, 500 * Time.unscaledDeltaTime);
            Shader.SetGlobalFloat(ViewId, view);
            var eye = Camera.main;
            if (eye != null && eye.farClipPlane < Cells + 64) eye.farClipPlane = Cells + 64;
        }

        string Nearest()
        {
            string best = null;
            float least = float.MaxValue;
            var eye = Eye();
            foreach (var pair in waiting)
            {
                float half = FarMesh.Quads * pair.Value.step * .5f, size = half * 2;
                float d = Mathf.Max(Mathf.Abs(pair.Value.x * size + half - eye.x), Mathf.Abs(pair.Value.z * size + half - eye.z)) - half;
                if (d < least) { least = d; best = pair.Key; }
            }
            return best;
        }

        Vector3 Eye()
        {
            var eye = Camera.main;
            return eye != null ? transform.InverseTransformPoint(eye.transform.position) : Vector3.zero;
        }

        void Build(string key)
        {
            long began = Probes.Begin();
            var sent = waiting[key].built;
            var shape = Shape(waiting[key]);
            waiting.Remove(key);
            var tile = new GameObject("Distant " + shape.Level + " " + shape.X + "," + shape.Z);
            tile.SetActive(false);
            tile.transform.SetParent(transform, false);
            tile.transform.localPosition = new Vector3(shape.Left, 0, shape.Bottom);
            var mesh = new Mesh { name = "Distant land" };
            var drawn = new Drawn { Shape = shape, Object = tile, Mesh = mesh };
            Fill(drawn, true);
            if (built != null && sent != null && FarBuilt.Count(sent.boxes) > 0)
            {
                if (FarBuilt.Valid(sent.colors, sent.boxes))
                {
                    drawn.Boxes = sent.boxes;
                    drawn.Built = BuiltMesh(sent.colors, sent.boxes);
                    var on = new GameObject("Built");
                    on.transform.SetParent(tile.transform, false);
                    Renderer(on, drawn.Built, built);
                }
                else Debug.LogWarning("Distant buildings refused: " + key);
            }
            Cut(drawn, true);
            Renderer(tile, mesh, land);
            tiles.Add(key, drawn);
            Probes.End(Probe.WorldFarMesh, began);
        }

        static readonly List<Vector3> corners = new List<Vector3>();
        static readonly List<Color32> paints = new List<Color32>();
        /// The corners of some distant boxes, each face in its shade; which of
        /// them to draw (its triangles) is the caller's.
        internal static Mesh BuiltMesh(int[] colors, int[] boxes)
        {
            corners.Clear();
            paints.Clear();
            for (int box = 0; box < FarBuilt.Count(boxes); box++)
            {
                int rgb = colors[boxes[box * FarBuilt.Numbers + 6]];
                for (int n = 0; n < FarBuilt.Corners; n++)
                {
                    FarBuilt.Corner(boxes, box, n, out float x, out float y, out float z, out int face);
                    float k = FarBuilt.Shade[face];
                    corners.Add(new Vector3(x, y, z));
                    paints.Add(new Color32((byte)(((rgb >> 16) & 255) * k), (byte)(((rgb >> 8) & 255) * k), (byte)((rgb & 255) * k), 255));
                }
            }
            var mesh = new Mesh { name = "Distant buildings" };
            mesh.SetVertices(corners);
            mesh.SetColors(paints);
            return mesh;
        }

        internal static void Renderer(GameObject on, Mesh mesh, Material material)
        {
            on.AddComponent<MeshFilter>().sharedMesh = mesh;
            var renderer = on.AddComponent<MeshRenderer>();
            renderer.sharedMaterial = material;
            renderer.shadowCastingMode = ShadowCastingMode.Off;
            renderer.receiveShadows = false;
            renderer.lightProbeUsage = LightProbeUsage.Off;
            renderer.reflectionProbeUsage = ReflectionProbeUsage.Off;
        }

        // On screen: every built tile of the wanted view. The first view of a
        // world comes up as it is built; a later one only when it is whole.
        void Swap()
        {
            int built = 0;
            foreach (var key in wanted) if (tiles.ContainsKey(key)) built++;
            bool whole = built == wanted.Count && waiting.Count == 0;
            bool stays = false;
            foreach (var pair in tiles) stays |= pair.Value.Object.activeSelf && !wanted.Contains(pair.Key);
            if (stays && !whole) return;
            bool changed = false;
            dropped.Clear();
            foreach (var pair in tiles) if (!wanted.Contains(pair.Key)) dropped.Add(pair.Key);
            foreach (var key in dropped)
            {
                var old = tiles[key];
                changed |= shown.Remove((old.Shape.Level, old.Shape.X, old.Shape.Z));
                Drop(old);
                tiles.Remove(key);
            }
            foreach (var drawn in tiles.Values)
            {
                if (drawn.Object.activeSelf) continue;
                drawn.Object.SetActive(true);
                shown[(drawn.Shape.Level, drawn.Shape.X, drawn.Shape.Z)] = drawn;
                changed = true;
            }
            if (changed) Join();
            if (!whole || shown.Count < expected) return;
            settled = true;
            Shown?.Invoke(Cells, seed);
        }

        // Edges beside finer tiles, holes under the chunks, and the risers round them.
        void Join()
        {
            Func<int, int, int, bool> has = (level, x, z) => shown.ContainsKey((level, x, z));
            foreach (var drawn in shown.Values)
            {
                int finer = FarMesh.Finer(drawn.Shape, has);
                if (finer != drawn.Finer) { drawn.Finer = finer; Fill(drawn, false); }
            }
            Holes();
        }

        void Holes()
        {
            Triangles = 0;
            foreach (var drawn in shown.Values) { Cut(drawn, false); Triangles += drawn.Triangles + drawn.BuiltTriangles; }
            Risers();
            Triangles += riserTriangles;
        }

        static readonly Vector3[] points = new Vector3[FarMesh.Corners * FarMesh.Corners];
        static readonly Vector3[] normals = new Vector3[points.Length];
        static readonly Color32[] colors = new Color32[points.Length];
        static readonly Vector4[] coarse = new Vector4[points.Length], tints = new Vector4[points.Length];
        static readonly List<int> triangles = new List<int>(FarMesh.Quads * FarMesh.Quads * 6);

        static Vector3 Up(float slopeX, float slopeZ) => new Vector3(-slopeX, 1, -slopeZ).normalized;

        static void Fill(Drawn drawn, bool all)
        {
            var t = drawn.Shape;
            float from = FarMesh.BendFrom[t.Level], to = FarMesh.BendTo[t.Level];
            for (int j = 0; j < FarMesh.Corners; j++)
                for (int i = 0; i < FarMesh.Corners; i++)
                {
                    int n = j * FarMesh.Corners + i;
                    var c = FarMesh.At(t, i, j, drawn.Finer);
                    points[n] = new Vector3(c.X, c.Y, c.Z);
                    normals[n] = Up(c.SlopeX, c.SlopeZ);
                    colors[n] = StreamedWorld.BiomeColor(c.Biome);
                    coarse[n] = new Vector4(c.CoarseY, c.CoarseSlopeX, c.CoarseSlopeZ, from);
                    var tint = Color.Lerp(StreamedWorld.BiomeColor(c.CoarseA), StreamedWorld.BiomeColor(c.CoarseB), .5f);
                    tints[n] = new Vector4(tint.r, tint.g, tint.b, to);
                }
            if (all)
            {
                drawn.Mesh.SetVertices(points);
                drawn.Mesh.SetNormals(normals);
                drawn.Mesh.SetColors(colors);
            }
            drawn.Mesh.SetUVs(0, coarse);
            drawn.Mesh.SetUVs(1, tints);
        }

        bool Loaded(int cx, int cz) => chunks.ContainsKey(new Vector2Int(cx, cz));

        void Cut(Drawn drawn, bool first)
        {
            var t = drawn.Shape;
            bool over = false;
            foreach (var at in chunks.Keys)
                over |= at.x * StreamedWorld.Size >= t.Left && at.x * StreamedWorld.Size < t.Left + t.Size &&
                    at.y * StreamedWorld.Size >= t.Bottom && at.y * StreamedWorld.Size < t.Bottom + t.Size;
            if (!over && !drawn.Holed && !first) return;
            drawn.Holed = over;
            FarMesh.Triangles(t, StreamedWorld.Size, over ? Loaded : (Func<int, int, bool>)null, triangles);
            drawn.Mesh.SetTriangles(triangles, 0);
            drawn.Triangles = triangles.Count / 3;
            // Bending only moves a corner between its neighbours: the bounds hold.
            if (first) drawn.Mesh.RecalculateBounds();
            if (drawn.Boxes == null) return;
            FarBuilt.Triangles(drawn.Boxes, t.Left, t.Bottom, StreamedWorld.Size, over ? Loaded : (Func<int, int, bool>)null, triangles);
            drawn.Built.SetTriangles(triangles, 0);
            drawn.BuiltTriangles = triangles.Count / 3;
            if (first) drawn.Built.RecalculateBounds();
        }

        static readonly List<FarMesh.Post> posts = new List<FarMesh.Post>(StreamedWorld.Size + 1);
        static readonly (int side, int x, int z)[] Sides =
            { (FarMesh.West, -1, 0), (FarMesh.East, 1, 0), (FarMesh.South, 0, -1), (FarMesh.North, 0, 1) };

        // The slivers between the chunks' edges and the coarse land beside them.
        void Risers()
        {
            var at = new List<Vector3>();
            var up = new List<Vector3>();
            var paint = new List<Color32>();
            var same = new List<Vector4>();
            var tint = new List<Vector4>();
            var faces = new List<int>();
            Func<float, float, FarMesh.Tile> over = (x, z) =>
            {
                for (int level = 0; level < FarMesh.BendFrom.Length; level++)
                {
                    int size = FarMesh.Quads * (4 << level);
                    if (shown.TryGetValue((level, Mathf.FloorToInt(x / size), Mathf.FloorToInt(z / size)), out var drawn)) return drawn.Shape;
                }
                return null;
            };
            foreach (var pair in chunks)
                foreach (var (side, dx, dz) in Sides)
                {
                    if (!pair.Value.HasLand || Loaded(pair.Key.x + dx, pair.Key.y + dz) ||
                        !FarMesh.Riser(pair.Key.x, pair.Key.y, StreamedWorld.Size, pair.Value.heights, pair.Value.land, side, over, posts)) continue;
                    for (int k = 0; k < posts.Count; k++)
                    {
                        var p = posts[k];
                        var normal = Up(p.SlopeX, p.SlopeZ);
                        var color = StreamedWorld.BiomeColor(p.Biome);
                        foreach (float y in new[] { p.Near, p.Far })
                        {
                            at.Add(new Vector3(p.X, y, p.Z));
                            up.Add(normal);
                            paint.Add(color);
                            same.Add(new Vector4(y, p.SlopeX, p.SlopeZ, 0));
                            tint.Add(new Vector4(color.r / 255f, color.g / 255f, color.b / 255f, 1));
                        }
                        if (k == 0) continue;
                        // Seen from either side.
                        int d = at.Count - 1, c = d - 1, b = c - 1, a = b - 1;
                        faces.Add(a); faces.Add(b); faces.Add(d); faces.Add(a); faces.Add(d); faces.Add(c);
                        faces.Add(a); faces.Add(d); faces.Add(b); faces.Add(a); faces.Add(c); faces.Add(d);
                    }
                }
            riserTriangles = faces.Count / 3;
            if (riser == null)
            {
                if (faces.Count == 0) return;
                riser = new GameObject("Distant risers");
                riser.transform.SetParent(transform, false);
                riserMesh = new Mesh { name = "Distant risers" };
                Renderer(riser, riserMesh, land);
            }
            riserMesh.Clear();
            riserMesh.SetVertices(at);
            riserMesh.SetNormals(up);
            riserMesh.SetColors(paint);
            riserMesh.SetUVs(0, same);
            riserMesh.SetUVs(1, tint);
            riserMesh.SetTriangles(faces, 0);
            riserMesh.RecalculateBounds();
        }

        void Window(WorldWindow window)
        {
            // Most windows only move the player inside the same nine chunks.
            bool same = window.Chunks.Count == chunks.Count;
            foreach (var c in window.Chunks)
                same &= chunks.TryGetValue(new Vector2Int(c.cx, c.cz), out var old) && old.seed == c.seed;
            if (same) return;
            chunks.Clear();
            foreach (var c in window.Chunks) chunks[new Vector2Int(c.cx, c.cz)] = c;
            if (shown.Count > 0) Holes();
        }

        // One flat sheet under the viewer, as wide as the land.
        void Sea()
        {
            ChunkData any = null;
            foreach (var c in chunks.Values) { any = c; break; }
            bool on = water != null && any != null && any.HasLand && world.Seed == any.seed;
            if (sheet == null)
            {
                if (!on) return;
                sheet = new GameObject("Sea");
                sheet.transform.SetParent(transform, false);
                sheetMesh = new Mesh
                {
                    name = "Sea",
                    vertices = new[] { new Vector3(-1, 0, -1), new Vector3(-1, 0, 1), new Vector3(1, 0, 1), new Vector3(1, 0, -1) },
                    triangles = new[] { 0, 1, 2, 0, 2, 3 },
                };
                sheetMesh.RecalculateBounds();
                Renderer(sheet, sheetMesh, water);
            }
            if (sheet.activeSelf != on) sheet.SetActive(on);
            if (!on) return;
            var eye = Eye();
            float half = Mathf.Max(96, Cells);
            sheet.transform.localPosition = new Vector3(eye.x, any.sea, eye.z);
            sheet.transform.localScale = new Vector3(half, 1, half);
        }

        void Drop(Drawn drawn)
        {
            Destroy(drawn.Mesh);
            if (drawn.Built != null) Destroy(drawn.Built);
            Destroy(drawn.Object);
        }

        void Hide() => Clear(false);

        // Everything of one world. Its tiles stay wanted, so coming back to it
        // needs the server to send them again only if the seed changed.
        void Clear(bool forget = true)
        {
            foreach (var drawn in shown.Values) if (drawn.Object != null) drawn.Object.SetActive(false);
            shown.Clear();
            Triangles = riserTriangles = 0;
            if (riserMesh != null) riserMesh.Clear();
            settled = false;
            if (!forget) return;
            foreach (var drawn in tiles.Values) Drop(drawn);
            tiles.Clear();
            waiting.Clear();
            wanted.Clear();
        }
    }
}
