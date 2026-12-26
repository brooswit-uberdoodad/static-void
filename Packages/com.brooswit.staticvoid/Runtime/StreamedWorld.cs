using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace StaticVoid
{
    [Serializable] public sealed class WorldTile { public int id, x, z, turns; }
    /// An object standing on whole cubes (a tower): its cell and the height
    /// of its bottom, in cells. Its catalog definition's shape says what it
    /// fills (network/world/walk.ts Span).
    [Serializable] public sealed class WorldCube { public int id, x, y, z, turns; }
    [Serializable] public sealed class TileBox
    {
        public float width, depth, height, @base;
        /// Cube objects only: where its middle is, from the middle of the cube.
        public float x, z;
        public int rgb;
    }
    [Serializable] public sealed class TileDefinition
    {
        public int id, halfX, halfZ;
        public float solidHeight;
        public TileBox[] boxes;
        /// Cube objects only: "block" fills height cubes, "floor" is a slab
        /// under its cube, "ramp" rises one cube toward the side its turns
        /// face. Empty for a flat tile. rgb colours the cube's faces. A block
        /// with boxes is drawn as those instead, from the bottom of its cube
        /// (a table, a rack). It still stops people as the whole cube, so the
        /// boxes should reach its sides and its top. "beam" is a bar through
        /// the middle of its cube.
        public string shape;
        public int height, rgb;
        /// Optional different material on the top of a full block, e.g. finished flooring.
        public int capRgb;
        /// Optional game-defined terrain material, from paid town surface records.
        public int terrainPaint;
        /// A block's climbable sides, "n", "e", "s" and "w" in its own frame
        /// (walk.ts climbFaces), drawn in climbRgb (0: a darker rgb).
        public string[] climb;
        public int climbRgb;
        /// A block's ledge, and what a beam is. Drawn plain in rgb, unless it
        /// has boxes: those are then all of it, and reach as far as it does.
        public TileLedge ledge;
        public TileBeam beam;
    }
    [Serializable] public sealed class WorldCatalog
    {
        public int format;
        public TileDefinition[] definitions;
    }
    /// The bounds of a generated building, in inclusive world cells. kind "wfc"
    /// marks a wave function collapse building from the world pack; kind
    /// "tower" stands on cubes, with its ground at height base and storeys of
    /// storeyHeight cubes.
    [Serializable] public sealed class WorldRegion
    {
        public string name, kind;
        public int minX, minZ, maxX, maxZ;
        public int @base, storeys, storeyHeight;
        public bool IsTower => kind == "tower";
        public bool Contains(int x, int z) => x >= minX && x <= maxX && z >= minZ && z <= maxZ;
        /// Cells between a cell and the region's edge; zero inside.
        public int Distance(int x, int z) =>
            Math.Max(Math.Max(minX - x, x - maxX), Math.Max(Math.Max(minZ - z, z - maxZ), 0));
    }
    [Serializable] public sealed class ChunkData
    {
        public int format, cx, cz, natural;
        public long seed;
        public string roomId;
        public float[] heights;
        public string catalog;
        public WorldTile[] tiles;
        public WorldRegion[] regions;
        public WorldCube[] cubes;
        /// Worlds with a sea only (network/world/land.ts): its level, and a
        /// biome digit for each height, an index into StreamedWorld.Biomes.
        /// land is empty in every other world.
        public float sea;
        public string land;
        /// How much the ground may rise over one cell before nobody can stand
        /// on it (network/world/walk.ts Slopes); 0 in a world without the rule.
        public double steep;
        public bool HasLand => !string.IsNullOrEmpty(land);
    }
    /// One applied window: the server-confirmed cell and the nine chunks around it.
    public sealed class WorldWindow
    {
        public string RoomId;
        public int X, Z;
        public long Seed;
        public IReadOnlyList<ChunkData> Chunks;
    }

    // Receive only complete SDK frames; the server chooses all vertices,
    // placements, rotations and building tiles. The seed only names the world:
    // this client never generates anything from it.
    public sealed partial class StreamedWorld : MonoBehaviour, IWalkTerrain
    {
        [Serializable] sealed class Frame
        {
            public string roomId;
            public int x, z;
            public ChunkData[] chunks;
        }

        public const int Size = 32;
        public Material surface;
        /// The kinds of ground in a world with a sea, by the digit the server
        /// sends (network/world/land.ts, append only), and what a game wants
        /// each coloured; near and distant ground both use them.
        public static readonly string[] Biomes = { "deep", "shallows", "beach", "grass", "forest", "hills", "rock", "snow" };
        public static Color32[] BiomeColors =
        {
            new Color32(20, 44, 74, 255), new Color32(48, 104, 128, 255), new Color32(214, 196, 142, 255), new Color32(104, 140, 70, 255),
            new Color32(58, 98, 54, 255), new Color32(128, 132, 84, 255), new Color32(118, 112, 106, 255), new Color32(238, 242, 248, 255),
        };
        /// A kind of ground this client doesn't know yet looks like grass.
        public static Color32 BiomeColor(int digit) =>
            BiomeColors[digit >= 0 && digit < BiomeColors.Length ? digit : Math.Min(3, BiomeColors.Length - 1)];
        public event Action<ChunkData,Transform,IReadOnlyDictionary<int,TileDefinition>> Placed;
        private readonly Dictionary<int,TileDefinition> definitions = new Dictionary<int,TileDefinition>();
        private string catalogHash;
        // How far a solid footprint reaches from its tile (survey.ts reach).
        private int reach;

        public void Configure(TextAsset source)
        {
            if (catalogHash != null) throw new InvalidOperationException("Catalog already bound.");
            var data = JsonUtility.FromJson<WorldCatalog>(source.text);
            if (data.format != 2) throw new ArgumentException("Unknown world catalog version.");
            foreach (var item in data.definitions)
            {
                definitions.Add(item.id,item);
                if (item.solidHeight > 0) reach = Math.Max(reach, Math.Max(item.halfX, item.halfZ));
            }
            using (var sha = System.Security.Cryptography.SHA256.Create())
                catalogHash = BitConverter.ToString(sha.ComputeHash(source.bytes)).Replace("-", "").ToLowerInvariant();
        }
        public event Action<int,int> Positioned;
        /// After every applied window, with the chunks it holds.
        public event Action<WorldWindow> WindowApplied;
        /// The seed of the world on screen; -1 before the first window.
        public long Seed { get; private set; } = -1;
        // Keep ownership of the generated mesh, not a potentially reassigned sharedMesh.
        readonly Dictionary<Vector2Int,(GameObject tile, Mesh mesh, Mesh cubes)> cache =
            new Dictionary<Vector2Int,(GameObject, Mesh, Mesh)>();
        // A chunk's ground as drawn, where floors lie in it (GroundCut).
        readonly Dictionary<Vector2Int,Mesh> cuts = new Dictionary<Vector2Int,Mesh>();
        // Every floor on screen, by the height of its top: a tower's, a building's, a town's.
        readonly HashSet<(int x, int y, int z)> floors = new HashSet<(int, int, int)>();
        // Chunks whose ground is to be drawn again.
        readonly HashSet<Vector2Int> recut = new HashSet<Vector2Int>();
        // Heights of the resident chunks, so players and creatures stand on the ground.
        readonly Dictionary<Vector2Int,float[]> heights = new Dictionary<Vector2Int,float[]>();
        // Cells under each resident chunk's solid tiles, as the world server
        // counts them for walking (network/world/survey.ts solidCells). A
        // footprint can reach into a neighbouring chunk.
        readonly Dictionary<Vector2Int,HashSet<Vector2Int>> solids = new Dictionary<Vector2Int,HashSet<Vector2Int>>();
        // How high the solid tiles over those cells stand on their ground.
        readonly Dictionary<Vector2Int,Dictionary<Vector2Int,float>> walls = new Dictionary<Vector2Int,Dictionary<Vector2Int,float>>();
        // Towers over each resident chunk, for floor-aware walking: their
        // regions, and the spans of every cell that holds cubes
        // (network/world/survey.ts towersOf).
        readonly Dictionary<Vector2Int,(WorldRegion[] regions, Dictionary<Vector2Int,WalkColumn> columns)> towers =
            new Dictionary<Vector2Int,(WorldRegion[], Dictionary<Vector2Int,WalkColumn>)>();
        readonly Dictionary<int,WalkColumn> empty = new Dictionary<int,WalkColumn>();
        // What each resident chunk was sent as, to place it again when one of its
        // trees is felled.
        readonly Dictionary<Vector2Int,ChunkData> sent = new Dictionary<Vector2Int,ChunkData>();
        string room;

        // Match the module's half-open cells, including negative coordinates.
        static int ChunkAt(int cell) => (int)Math.Floor((double)cell / Size);

        bool ValidWindow(Frame frame, Dictionary<Vector2Int,ChunkData> window)
        {
            const int limit = 9_999_800; // network/world/index.ts: confirmed position, not halo
            foreach (var chunk in frame.chunks ?? Array.Empty<ChunkData>())
                if (chunk?.tiles != null && chunk.cubes != null)
                    foreach (var p in chunk.tiles)
                        if (p != null && definitions.TryGetValue(p.id, out var flat) && IsCube(flat)) return false;
            const int stride = Size + 1;
            if (string.IsNullOrEmpty(frame.roomId) || frame.chunks?.Length != 9 ||
                (room != null && room != frame.roomId) || catalogHash == null ||
                frame.x < -limit || frame.x > limit || frame.z < -limit || frame.z > limit)
                return false;

            int cx = ChunkAt(frame.x), cz = ChunkAt(frame.z);
            var occupied = new HashSet<Vector2Int>();
            foreach (var chunk in frame.chunks)
            {
                if (chunk == null || chunk.format != 2 || chunk.roomId != frame.roomId ||
                    chunk.catalog != catalogHash || chunk.heights?.Length != stride*stride ||
                    chunk.tiles == null || chunk.tiles.Length > Size*Size ||
                    chunk.seed < 0 || chunk.seed > uint.MaxValue || chunk.seed != frame.chunks[0].seed || chunk.steep != frame.chunks[0].steep || chunk.natural != frame.chunks[0].natural ||
                    chunk.cx < cx-1 || chunk.cx > cx+1 || chunk.cz < cz-1 || chunk.cz > cz+1)
                    return false;
                var key = new Vector2Int(chunk.cx,chunk.cz);
                if (window.ContainsKey(key)) return false;
                window.Add(key,chunk);
                foreach (float h in chunk.heights)
                    if (float.IsNaN(h) || float.IsInfinity(h)) return false;
                if (double.IsNaN(chunk.steep) || double.IsInfinity(chunk.steep) || chunk.steep < 0) return false;
                if (chunk.HasLand)
                {
                    if (chunk.land.Length != stride*stride || float.IsNaN(chunk.sea) || float.IsInfinity(chunk.sea)) return false;
                    foreach (char c in chunk.land) if (c < '0' || c > '9') return false;
                }
                foreach (var p in chunk.tiles)
                    if (p == null || !definitions.ContainsKey(p.id) || p.turns < 0 || p.turns > 3 ||
                        ChunkAt(p.x) != chunk.cx || ChunkAt(p.z) != chunk.cz ||
                        !occupied.Add(new Vector2Int(p.x,p.z))) return false;
                if (chunk.regions != null)
                {
                    if (chunk.regions.Length > 64) return false;
                    foreach (var r in chunk.regions)
                        if (r == null || r.minX > r.maxX || r.minZ > r.maxZ ||
                            (r.IsTower && (Math.Abs(r.@base) > CubeLimit || r.storeys < 1 || r.storeyHeight < 1))) return false;
                }
                // A column holds flat tiles or cubes, never both but for a floor
                // in the ground under a flat tile, and one cube per cell.
                if (chunk.cubes != null && chunk.cubes.Length > 0)
                {
                    if (chunk.cubes.Length > Size*Size*64) return false;
                    var cells = new HashSet<(int,int,int)>();
                    foreach (var c in chunk.cubes)
                        if (c == null || !definitions.TryGetValue(c.id, out var d) || !IsCube(d) ||
                            c.turns < 0 || c.turns > 3 || Math.Abs(c.y) > CubeLimit ||
                            ChunkAt(c.x) != chunk.cx || ChunkAt(c.z) != chunk.cz ||
                            (occupied.Contains(new Vector2Int(c.x,c.z)) && !(d.shape == "floor" && LiesAt(chunk, c.x, c.z, c.y))) ||
                            !cells.Add((c.x,c.y,c.z))) return false;
                }
            }

            // Nine unique in-range addresses cover the square. Check each seam once.
            foreach (var chunk in frame.chunks)
            {
                if (window.TryGetValue(new Vector2Int(chunk.cx+1,chunk.cz), out var east))
                    for (int z=0; z<=Size; z++)
                        if (chunk.heights[z*stride+Size] != east.heights[z*stride]) return false;
                if (window.TryGetValue(new Vector2Int(chunk.cx,chunk.cz+1), out var north))
                    for (int x=0; x<=Size; x++)
                        if (chunk.heights[Size*stride+x] != north.heights[x]) return false;
            }
            return true;
        }

        public void ApplyWindow(string json)
        {
            long began = Probes.Begin();
            // Missing position fields must not silently select the origin.
            var frame = new Frame { x = int.MinValue, z = int.MinValue };
            try { JsonUtility.FromJsonOverwrite(json,frame); }
            catch (ArgumentException) { ClearWorld(""); return; }
            var window = new Dictionary<Vector2Int,ChunkData>(9);
            if (!ValidWindow(frame,window)) { ClearWorld(""); return; }
            room = frame.roomId;
            // A new seed is a new world: the same addresses hold different chunks.
            long seed = frame.chunks[0].seed;
            if (seed != Seed) foreach (var key in new List<Vector2Int>(cache.Keys)) Retire(key);
            Seed = seed;
            steepest = frame.chunks[0].steep;
            naturalTerrain = frame.chunks[0].natural == 1;
            foreach (var key in new List<Vector2Int>(cache.Keys))
                if (!window.ContainsKey(key)) Retire(key);
            foreach (var chunk in frame.chunks)
            {
                if (!cache.ContainsKey(new Vector2Int(chunk.cx,chunk.cz))) Place(chunk);
            }
            ShowTowns();
            while (recut.Count > 0) CutNext();
            Probes.End(Probe.WorldWindow, began);
            Probes.Finish(Probe.NetFirstWindow);
            Positioned?.Invoke(frame.x,frame.z);
            WindowApplied?.Invoke(new WorldWindow { RoomId = frame.roomId, X = frame.x, Z = frame.z, Seed = seed, Chunks = frame.chunks });
        }

        // Everything one chunk shows and stops: its ground, tiles and cubes, less
        // the trees that have been felled (StreamedTowns.cs).
        void Place(ChunkData chunk)
        {
            long began = Probes.Begin();
            var key = new Vector2Int(chunk.cx,chunk.cz);
            sent.Add(key,chunk);
            chunk = Cleared(chunk);
            var tile = new GameObject("World " + key);
            tile.transform.SetParent(transform,false);
            tile.transform.localPosition = new Vector3(chunk.cx*Size,0,chunk.cz*Size);
            var mesh = Surface(chunk);
            tile.AddComponent<MeshFilter>().sharedMesh = mesh;
            tile.AddComponent<MeshCollider>().sharedMesh = mesh;
            tile.AddComponent<MeshRenderer>().sharedMaterial = surface;
            var solid = new HashSet<Vector2Int>();
            var wall = new Dictionary<Vector2Int,float>();
            foreach (var p in chunk.tiles)
            {
                var d = definitions[p.id];
                if (d.solidHeight <= 0) continue;
                int x = p.x - chunk.cx*Size, z = p.z - chunk.cz*Size;
                var y = chunk.heights[z*(Size+1)+x];
                var box = tile.AddComponent<BoxCollider>();
                box.center = new Vector3(x, y+(d.solidHeight-1)*.5f, z);
                bool turn = (p.turns & 1) != 0;
                int hx = turn?d.halfZ:d.halfX, hz = turn?d.halfX:d.halfZ;
                box.size = new Vector3(2*hx+1, d.solidHeight+1, 2*hz+1);
                for (int sx = p.x-hx; sx <= p.x+hx; sx++)
                    for (int sz = p.z-hz; sz <= p.z+hz; sz++)
                    {
                        var cell = new Vector2Int(sx,sz);
                        solid.Add(cell);
                        wall.TryGetValue(cell, out var high);
                        wall[cell] = Mathf.Max(high, d.solidHeight);
                    }
            }
            // Deep water holds a walker back like a solid tile (survey.ts waterOf).
            if (chunk.HasLand)
                for (int z = 0; z < Size; z++)
                    for (int x = 0; x < Size; x++)
                        if (FarMesh.TooDeep(chunk.heights[z*(Size+1)+x], chunk.sea))
                            solid.Add(new Vector2Int(chunk.cx*Size+x, chunk.cz*Size+z));
            Mesh cubeMesh = null;
            if (chunk.cubes != null && chunk.cubes.Length > 0)
            {
                cubeMesh = Cubes(Array.ConvertAll(chunk.cubes, c => new Cube { d = definitions[c.id], x = c.x, y = c.y, z = c.z, turns = c.turns, tone = 1 }), Filled(chunk));
                foreach (var c in chunk.cubes) if (definitions[c.id].shape == "floor") Floor(c.x, c.y, c.z, true);
                var built = new GameObject("Cubes");
                built.transform.SetParent(tile.transform,false);
                built.transform.localPosition = new Vector3(-chunk.cx*Size,0,-chunk.cz*Size);
                built.AddComponent<MeshFilter>().sharedMesh = cubeMesh;
                built.AddComponent<MeshCollider>().sharedMesh = cubeMesh;
                built.AddComponent<MeshRenderer>().sharedMaterial = surface;
            }
            cache.Add(key,(tile,mesh,cubeMesh));
            recut.Add(key);
            heights.Add(key,chunk.heights);
            solids.Add(key,solid);
            walls.Add(key,wall);
            towers.Add(key,Columns(chunk));
            Stumps(chunk,tile.transform);
            Probes.End(Probe.WorldChunk, began);
            Placed?.Invoke(chunk,tile.transform,definitions);
        }

        /// Ground height at a world cell, in this component's local space, if its chunk is loaded.
        public bool TryHeight(int x, int z, out float height)
        {
            var key = new Vector2Int(ChunkAt(x), ChunkAt(z));
            height = 0;
            if (!heights.TryGetValue(key, out var h)) return false;
            height = h[(z - key.y*Size)*(Size+1) + (x - key.x*Size)];
            return true;
        }

        /// The ground at a world cell as walkers take it (StaticVoidWalk), the
        /// same as the server's (survey.ts gradeAt): not known in a chunk that
        /// is not loaded, and never steep under a tower.
        public WalkGrade Slope(int x, int z)
        {
            var key = new Vector2Int(ChunkAt(x), ChunkAt(z));
            if (!heights.TryGetValue(key, out var h)) return default;
            int n = (z - key.y*Size)*(Size+1) + (x - key.x*Size);
            var grade = new WalkGrade { Known = true, Y = h[n] };
            if (steepest <= 0 || !StaticVoidWalk.TooSteep(h[n], h[n+1], h[n+Size+1], h[n+Size+2], steepest)) return grade;
            grade.Steep = true;
            if (towers.TryGetValue(key, out var t) && t.regions != null)
                foreach (var r in t.regions) if (r.Contains(x, z)) grade.Steep = false;
            return grade;
        }

        // How steep the ground may be in the world shown; 0 for as it likes.
        double steepest;
        bool naturalTerrain;

        /// Whether this world has ground too steep to stand on.
        public bool HasSlopes => steepest > 0;

        /// Whether a walker may not stand in a world cell, as far as this
        /// client knows, by the world server's hold-until-loaded rule
        /// (StaticVoidWalk.Held, walk.ts held): solid if a chunk that could
        /// hold a footprint over the cell is not loaded, or one marks it. The
        /// server decides; this only predicts.
        public bool IsSolid(int x, int z)
        {
            return StaticVoidWalk.Held(x, z, reach, Size,
                (cx, cz) => solids.ContainsKey(new Vector2Int(cx, cz)),
                (cx, cz, cellX, cellZ) => solids[new Vector2Int(cx, cz)].Contains(new Vector2Int(cellX, cellZ)));
        }

        /// How high the solid tile over a world cell stands on its ground, in
        /// cells, as the server has it for a wallrun (walk.ts Wallrun): 0 where
        /// there is none, and in a chunk that is not loaded.
        public double WallHeight(int x, int z)
        {
            float high = 0;
            var cell = new Vector2Int(x, z);
            for (int cx = ChunkAt(x - reach); cx <= ChunkAt(x + reach); cx++)
                for (int cz = ChunkAt(z - reach); cz <= ChunkAt(z + reach); cz++)
                    if (walls.TryGetValue(new Vector2Int(cx, cz), out var chunk) && chunk.TryGetValue(cell, out var here)) high = Mathf.Max(high, here);
            return high;
        }

        /// Ground height anywhere on the surface, in this component's local
        /// space, on the same triangles as the drawn mesh (each square split
        /// from (x,z) to (x+1,z+1)). False if a corner's chunk is not loaded.
        public bool TryGround(double x, double z, out float height)
        {
            int x0 = (int)Math.Floor(x), z0 = (int)Math.Floor(z);
            float fx = (float)(x - x0), fz = (float)(z - z0);
            height = 0;
            if (!TryHeight(x0, z0, out var h00) || !TryHeight(x0+1, z0+1, out var h11)) return false;
            if (fz >= fx)
            {
                if (!TryHeight(x0, z0+1, out var h01)) return false;
                height = h00 + fz*(h01-h00) + fx*(h11-h01);
            }
            else
            {
                if (!TryHeight(x0+1, z0, out var h10)) return false;
                height = h00 + fx*(h10-h00) + fz*(h11-h10);
            }
            return true;
        }

        // Same triangle interpolation as TryGround, using doubles over the
        // streamed float vertices so server and predictor quantize alike.
        double? IWalkTerrain.GroundAt(double x,double z)
        {
            if (!naturalTerrain) return null;
            int x0=(int)Math.Floor(x), z0=(int)Math.Floor(z);
            double fx=x-x0, fz=z-z0;
            if (!TryHeight(x0,z0,out var h00) || !TryHeight(x0+1,z0+1,out var h11)) return null;
            double a=h00, c=h11;
            if(fz>=fx)
            {
                if(!TryHeight(x0,z0+1,out var h01)) return null;
                double b=h01;
                return a+fz*(b-a)+fx*(c-b);
            }
            else
            {
                if(!TryHeight(x0+1,z0,out var h10)) return null;
                double b=h10;
                return a+fx*(b-a)+fz*(c-b);
            }
        }

        /// The column of a world cell inside a tower or a town, of a stump, or of a town's outpost, for floor-aware walking
        /// (StaticVoidWalk.Climb), or null on open terrain or in a chunk that
        /// is not loaded. Same as the server's (network/world/index.ts walk).
        public WalkColumn Column(int x, int z)
        {
            if (!towers.TryGetValue(new Vector2Int(ChunkAt(x), ChunkAt(z)), out var t) || t.regions == null) return null;
            foreach (var r in t.regions)
            {
                if (!r.Contains(x, z)) continue;
                t.columns.TryGetValue(new Vector2Int(x, z), out var column);
                return WithTown(column ?? Bare(r.@base), x, z);
            }
            return StumpColumn(x, z) ?? RaisedColumn(x, z);
        }

        // A column with nothing in it, ground so high.
        WalkColumn Bare(int ground)
        {
            if (!empty.TryGetValue(ground, out var column))
                empty.Add(ground, column = new WalkColumn { Base = ground, Spans = Array.Empty<WalkSpan>() });
            return column;
        }

        // Whether something solid is so high in a cell; ground that is not loaded is.
        bool Shut(int x, int z, double h)
        {
            var column = Column(x, z);
            float ground = 0;
            return column == null && !TryHeight(x, z, out ground) || StaticVoidAim.Shut(column, ground, WallHeight(x, z), h);
        }

        readonly List<WorldTile> about = new List<WorldTile>();
        readonly List<StaticVoidAim.Thing> things = new List<StaticVoidAim.Thing>();

        /// The object a stroke that way (whole numbers, as they are sent) is
        /// for, by somebody whom the server has at x, z and y: of those within
        /// the reach asked for each (0 for one nobody is after), and no tree
        /// that has been felled. The server chooses by the same rule
        /// (StaticVoidAim; townsfolk.ts near).
        public bool TryObject(double x, double z, double y, int ax, int az, Func<int, double> reachOf, out WorldTile found)
        {
            found = null;
            if (!TryFeet(x, z, y, out var feet)) return false;
            about.Clear(); things.Clear();
            int far = Mathf.CeilToInt(reach) + 3;
            for (int cx = ChunkAt(StaticVoidWalk.CellOf(x) - far); cx <= ChunkAt(StaticVoidWalk.CellOf(x) + far); cx++)
                for (int cz = ChunkAt(StaticVoidWalk.CellOf(z) - far); cz <= ChunkAt(StaticVoidWalk.CellOf(z) + far); cz++)
                {
                    if (!sent.TryGetValue(new Vector2Int(cx, cz), out var chunk)) continue;
                    foreach (var p in chunk.tiles)
                    {
                        var within = reachOf(p.id);
                        if (within <= 0 || Math.Abs(p.x - x) > within || Math.Abs(p.z - z) > within || stumps.ContainsKey(new Vector2Int(p.x, p.z))) continue;
                        var column = Column(p.x, p.z);
                        float ground = 0;
                        if (column == null && !TryHeight(p.x, p.z, out ground)) continue;
                        about.Add(p);
                        things.Add(new StaticVoidAim.Thing { X = p.x, Z = p.z, Reach = within, Ground = column != null ? column.Base : ground });
                    }
                }
            var at = StaticVoidAim.Aimed(things, x, z, feet, ax, az, Shut);
            if (at >= 0) found = about[at];
            return found != null;
        }

        /// Where to draw a walker's feet, in this component's local space: its
        /// height y on a tower's cubes, else the terrain under it. False if
        /// the terrain under it is not loaded.
        public bool TryFeet(double x, double z, double y, out float height)
        {
            if (Column(StaticVoidWalk.CellOf(x), StaticVoidWalk.CellOf(z)) != null) { height = (float)y; return true; }
            // On open terrain y is 0, or the height of a jump over the ground.
            if (!TryGround(x, z, out height)) return false;
            height += (float)y;
            return true;
        }

        // Cube heights in cells stay well inside float precision.
        const int CubeLimit = 4096;
        static bool IsCube(TileDefinition d) => TileShapes.IsCube(d.shape, d.height, d.beam);

        // survey.ts towersOf / spanOf: the tower regions over a chunk and the
        // spans each cell's cubes fill, in payload order.
        static readonly int[,] Rise = { { 0, 1 }, { -1, 0 }, { 0, -1 }, { 1, 0 } };
        (WorldRegion[], Dictionary<Vector2Int,WalkColumn>) Columns(ChunkData chunk)
        {
            var regions = chunk.regions == null ? Array.Empty<WorldRegion>() : Array.FindAll(chunk.regions, r => r.IsTower);
            var columns = new Dictionary<Vector2Int,WalkColumn>();
            if (chunk.cubes == null) return (regions, columns);
            foreach (var c in chunk.cubes)
            {
                var cell = new Vector2Int(c.x, c.z);
                if (!columns.TryGetValue(cell, out var column))
                {
                    var r = Array.Find(regions, region => region.Contains(c.x, c.z));
                    columns.Add(cell, column = new WalkColumn { Base = r?.@base ?? 0, Spans = new List<WalkSpan>() });
                }
                column.Spans.Add(SpanOf(definitions[c.id], c));
            }
            return (regions, columns);
        }

        static WalkSpan SpanOf(TileDefinition d, WorldCube c) =>
            TileShapes.Span(d.shape, d.height, d.climb, d.ledge, d.beam, c.x, c.y, c.z, c.turns);

        static bool LiesAt(ChunkData chunk, int x, int z, int y) =>
            Mathf.Abs(chunk.heights[(z - chunk.cz*Size)*(Size+1) + x - chunk.cx*Size] - y) < .01f;

        // A floor came on screen or went. If it lies in the ground, the ground
        // isn't drawn there; a cell on a chunk's edge is half its neighbour's.
        void Floor(int x, int y, int z, bool there) => Lies(floors, x, y, z, there);
        void Lies(HashSet<(int x, int y, int z)> among, int x, int y, int z, bool there)
        {
            if (!(there ? among.Add((x, y, z)) : among.Remove((x, y, z)))) return;
            for (int dx = -1; dx <= 0; dx++) for (int dz = -1; dz <= 0; dz++)
                recut.Add(new Vector2Int(ChunkAt(x + dx), ChunkAt(z + dz)));
        }

        // Draw one chunk's ground again, without what floors lie in.
        void CutNext()
        {
            Vector2Int key = default;
            foreach (var k in recut) { key = k; break; }
            recut.Remove(key);
            if (!cache.TryGetValue(key, out var owned) || !owned.tile) return;
            long began = Probes.Begin();
            var ground = heights[key];
            var cut = GroundCut.Of(Size, (x, z) =>
            {
                float h = ground[z*(Size+1)+x];
                int y = Mathf.RoundToInt(h);
                if (Mathf.Abs(h - y) < .01f && floors.Contains((key.x*Size + x, y, key.y*Size + z))) return new GroundCut.Bed(y - StaticVoidWalk.Slab, y);
                return town?.Bed(key.x*Size + x, key.y*Size + z, h, Drawn);
            }, (x, z) => ground[z*(Size+1)+x], (x,z) => town?.PaintAt(key.x*Size+x,key.y*Size+z) != null);
            Mesh drawn = null;
            if (cut != null)
            {
                Vector3[] corners = owned.mesh.vertices, facing = owned.mesh.normals;
                var paint = owned.mesh.colors;
                var at = cut.Points.ConvertAll(p => (corners[p.a] + corners[p.b]) * .5f);
                var normals = cut.Points.ConvertAll(p => (facing[p.a] + facing[p.b]).normalized);
                var colors = cut.Points.ConvertAll(p => Color.Lerp(paint[p.a], paint[p.b], .5f));
                var triangles = cut.Triangles;
                var hints = new List<Vector2>();
                for (int i = 0; i < at.Count; i++) hints.Add(Vector2.zero);
                // At the half-cell boundaries we duplicate only visual vertices, so
                // adjacent terrain materials never smear together. Their heights and
                // normals come from the very same original terrain triangles.
                for (int i = 0; i < cut.PaintCorners.Count; i++)
                {
                    int c = cut.PaintCorners[i];
                    if (c < 0) continue;
                    var marked = town?.PaintAt(key.x*Size+c%(Size+1),key.y*Size+c/(Size+1));
                    if (!marked.HasValue) continue;
                    var b = marked.Value;
                    int rgb = definitions[b.Id].rgb;
                    var color = new Color(((rgb >> 16) & 255)/255f, ((rgb >> 8) & 255)/255f, (rgb & 255)/255f);
                    for (int k = i*3; k < i*3+3; k++)
                    {
                        int a = triangles[k];
                        triangles[k] = at.Count;
                        at.Add(at[a]); normals.Add(normals[a]); colors.Add(color);
                        hints.Add(new Vector2(b.Paint,0));
                    }
                }
                // Earth, a little darker than what grows on it.
                for (int i = 0; i < cut.Sides.Count; i += 3)
                {
                    for (int k = 0; k < 3; k++)
                    {
                        var side = cut.Sides[i + k];
                        triangles.Add(at.Count);
                        at.Add(new Vector3((float)side.X, (float)side.Y, (float)side.Z));
                        colors.Add(Color.Lerp(Color.black, paint[side.Corner], .7f));
                        hints.Add(Vector2.zero);
                    }
                    int last = at.Count - 1;
                    var normal = Vector3.Cross(at[last - 1] - at[last - 2], at[last] - at[last - 2]).normalized;
                    for (int k = 0; k < 3; k++) normals.Add(normal);
                }
                drawn = new Mesh { indexFormat = at.Count > 65535 ? IndexFormat.UInt32 : IndexFormat.UInt16,
                    vertices = at.ToArray(), normals = normals.ToArray(), colors = colors.ToArray(), triangles = triangles.ToArray() };
                drawn.SetUVs(1, hints);
                drawn.RecalculateBounds();
            }
            owned.tile.GetComponent<MeshFilter>().sharedMesh = drawn ? drawn : owned.mesh;
            Uncut(key);
            if (drawn) cuts.Add(key, drawn);
            Probes.End(Probe.WorldGround, began);
        }

        void Uncut(Vector2Int key)
        {
            if (!cuts.TryGetValue(key, out var old)) return;
            cuts.Remove(key);
            if (Application.isPlaying) Destroy(old); else DestroyImmediate(old);
        }

        // One cube to draw: where it is, how high its bottom, and how much of
        // its colour is left (a damaged block's is darker).
        struct Cube
        {
            public TileDefinition d;
            public int x, z, turns, topPaint, topRgb;
            public float y, tone;
        }

        // A floor lies in the top of the block under it and is what is seen there: it covers that block's top, and so much over it.
        const float Skin = .001f;

        // Whether it fills its cube to look at, so what touches it can't be seen.
        static bool Hides(TileDefinition d) => d.shape == "block" && (d.boxes == null || d.boxes.Length == 0);

        // Whether a chunk's own blocks cover a face at a cell, from lo to hi.
        Func<int,int,float,float,bool> Filled(ChunkData chunk)
        {
            var filled = new Dictionary<Vector2Int,List<(float lo, float hi)>>();
            foreach (var c in chunk.cubes)
            {
                var d = definitions[c.id];
                bool lies = d.shape == "floor";
                if (!lies && !Hides(d)) continue;
                var cell = new Vector2Int(c.x, c.z);
                if (!filled.TryGetValue(cell, out var list)) filled.Add(cell, list = new List<(float, float)>());
                list.Add(lies ? (c.y, c.y + Skin) : (c.y, c.y + d.height));
            }
            return (x, z, lo, hi) =>
            {
                if (!filled.TryGetValue(new Vector2Int(x, z), out var list)) return false;
                foreach (var b in list) if (b.lo <= lo && b.hi >= hi) return true;
                return false;
            };
        }

        // One mesh for some cubes, in world cells: blocks and slabs as boxes,
        // ramps as wedges, each face in its definition's colour. A face against
        // a block that covers it is left out.
        static Mesh Cubes(IReadOnlyList<Cube> cubes, Func<int,int,float,float,bool> Covered)
        {
            var points = new List<Vector3>();
            var normals = new List<Vector3>();
            var colors = new List<Color>();
            var styles = new List<Vector2>();
            var triangles = new List<int>();
            int currentStyle = 0, currentRgb = 0;
            void Face(Vector3 a, Vector3 b, Vector3 c, Vector3 e, Vector3 normal, Color color)
            {
                int i = points.Count;
                points.Add(a); points.Add(b); points.Add(c); points.Add(e);
                bool painted = currentStyle > 0 && normal.y > .55f;
                if (painted) color = Paint(currentRgb);
                for (int k = 0; k < 4; k++) { normals.Add(normal); colors.Add(color); styles.Add(new Vector2(painted ? currentStyle : 0,0)); }
                // Unity draws a triangle's front where its corners run clockwise,
                // which is where Cross(b-a, c-a) points.
                bool flip = Vector3.Dot(Vector3.Cross(b - a, c - a), normal) < 0;
                if (flip) { triangles.Add(i); triangles.Add(i+2); triangles.Add(i+1); triangles.Add(i); triangles.Add(i+3); triangles.Add(i+2); }
                else { triangles.Add(i); triangles.Add(i+1); triangles.Add(i+2); triangles.Add(i); triangles.Add(i+2); triangles.Add(i+3); }
            }
            void Tri(Vector3 a, Vector3 b, Vector3 c, Vector3 normal, Color color)
            {
                int i = points.Count;
                points.Add(a); points.Add(b); points.Add(c);
                for (int k = 0; k < 3; k++) { normals.Add(normal); colors.Add(color); styles.Add(Vector2.zero); }
                bool flip = Vector3.Dot(Vector3.Cross(b - a, c - a), normal) < 0;
                triangles.Add(i); triangles.Add(flip ? i+2 : i+1); triangles.Add(flip ? i+1 : i+2);
            }
            Color Shade(Color tone, float k) => new Color(tone.r * k, tone.g * k, tone.b * k, 1);
            Color Paint(int rgb) => new Color(((rgb >> 16) & 255) / 255f, ((rgb >> 8) & 255) / 255f, (rgb & 255) / 255f);
            // hidden: sides to leave out, as bits like Climb's.
            void Solid(Vector3 low, Vector3 high, Color tint, bool bottom, int hidden)
            {
                Vector3 At(int px, int py, int pz) => new Vector3(px == 0 ? low.x : high.x, py == 0 ? low.y : high.y, pz == 0 ? low.z : high.z);
                Face(At(0, 1, 0), At(0, 1, 1), At(1, 1, 1), At(1, 1, 0), Vector3.up, tint);
                if (bottom) Face(At(0, 0, 0), At(1, 0, 0), At(1, 0, 1), At(0, 0, 1), Vector3.down, Shade(tint, .6f));
                if ((hidden & 1) == 0) Face(At(1, 0, 0), At(1, 0, 1), At(1, 1, 1), At(1, 1, 0), Vector3.right, Shade(tint, .85f));
                if ((hidden & 2) == 0) Face(At(0, 0, 0), At(0, 1, 0), At(0, 1, 1), At(0, 0, 1), Vector3.left, Shade(tint, .85f));
                if ((hidden & 4) == 0) Face(At(0, 0, 1), At(1, 0, 1), At(1, 1, 1), At(0, 1, 1), Vector3.forward, Shade(tint, .75f));
                if ((hidden & 8) == 0) Face(At(0, 0, 0), At(0, 1, 0), At(1, 1, 0), At(1, 0, 0), Vector3.back, Shade(tint, .75f));
            }
            var parts = new List<TileShapes.Part>();
            foreach (var c in cubes)
            {
                var d = c.d;
                currentStyle = c.topPaint; currentRgb = c.topRgb;
                var color = Shade(Paint(d.rgb), c.tone);
                if ((d.shape == "block" || d.shape == "beam") && d.boxes != null && d.boxes.Length > 0)
                {
                    foreach (var b in d.boxes)
                    {
                        // The server's quarter turns: (x, z) to (-z, x).
                        float bx = b.x, bz = b.z, hx = b.width / 2, hz = b.depth / 2;
                        for (int k = c.turns & 3; k > 0; k--) { (bx, bz) = (-bz, bx); (hx, hz) = (hz, hx); }
                        Vector3 low = new Vector3(c.x + bx - hx, c.y + b.@base, c.z + bz - hz), high = low + new Vector3(2 * hx, b.height, 2 * hz);
                        Solid(low, high, Shade(Paint(b.rgb), c.tone), b.@base > 0, 0);
                    }
                    continue;
                }
                if (d.shape == "beam" || TileShapes.Has(d.ledge))
                {
                    parts.Clear();
                    TileShapes.Parts(TileShapes.Span(d.shape, d.height, null, d.ledge, d.beam, c.x, 0, c.z, c.turns), parts);
                    foreach (var p in parts)
                        Solid(new Vector3(c.x + (float)p.X0, c.y + (float)p.Lo, c.z + (float)p.Z0), new Vector3(c.x + (float)p.X1, c.y + (float)p.Hi, c.z + (float)p.Z1), color, true, p.Hidden);
                    if (d.shape == "beam") continue;
                }
                float x0 = c.x - .5f, x1 = c.x + .5f, z0 = c.z - .5f, z1 = c.z + .5f;
                if (d.shape == "ramp")
                {
                    // Low edge at y, high edge one cube up on the side it faces.
                    float y0 = c.y, y1 = c.y + 1;
                    int dx = Rise[c.turns & 3, 0], dz = Rise[c.turns & 3, 1];
                    // Corners of the cell, each with its height on the slope.
                    float H(float px, float pz) => y0 + Mathf.Clamp01((px - c.x) * dx + (pz - c.z) * dz + .5f);
                    var a = new Vector3(x0, H(x0, z0), z0); var b = new Vector3(x1, H(x1, z0), z0);
                    var e = new Vector3(x1, H(x1, z1), z1); var f = new Vector3(x0, H(x0, z1), z1);
                    var slope = Vector3.Cross(e - a, b - f).normalized;
                    if (slope.y < 0) slope = -slope;
                    Face(a, b, e, f, slope, color);
                    Face(new Vector3(x0, y0, z0), new Vector3(x1, y0, z0), new Vector3(x1, y0, z1), new Vector3(x0, y0, z1), Vector3.down, Shade(color, .7f));
                    // The tall face and the two triangular sides.
                    foreach (var (nx, nz) in new[] { (1, 0), (-1, 0), (0, 1), (0, -1) })
                    {
                        float sx = nx > 0 ? x1 : x0, sz = nz > 0 ? z1 : z0;
                        Vector3 p, q;
                        if (nx != 0) { p = new Vector3(sx, y0, z0); q = new Vector3(sx, y0, z1); }
                        else { p = new Vector3(x0, y0, sz); q = new Vector3(x1, y0, sz); }
                        var hp = H(p.x, p.z); var hq = H(q.x, q.z);
                        var normal = new Vector3(nx, 0, nz);
                        if (hp - y0 < 1e-4f && hq - y0 < 1e-4f) continue;
                        if (hp - y0 < 1e-4f) Tri(p, q, new Vector3(q.x, hq, q.z), normal, Shade(color, .85f));
                        else if (hq - y0 < 1e-4f) Tri(p, q, new Vector3(p.x, hp, p.z), normal, Shade(color, .85f));
                        else Face(p, q, new Vector3(q.x, hq, q.z), new Vector3(p.x, hp, p.z), normal, Shade(color, .85f));
                    }
                    continue;
                }
                float lo = d.shape == "block" ? c.y : c.y - (float)StaticVoidWalk.Slab;
                float hi = d.shape == "block" ? c.y + d.height : c.y;
                // Climbable faces stand out: their own colour, or a darker one.
                var climb = d.shape == "block" ? StaticVoidWalk.ClimbFaces(d.climb, c.turns) : 0;
                var climbColor = d.climbRgb != 0
                    ? Shade(Paint(d.climbRgb), c.tone)
                    : Shade(color, .5f);
                Color Side(int bit, float k) => (climb & bit) != 0 ? Shade(climbColor, k) : Shade(color, k);
                if (!Covered(c.x, c.z, hi, hi + Skin) || d.shape != "block")
                    Face(new Vector3(x0, hi, z0), new Vector3(x0, hi, z1), new Vector3(x1, hi, z1), new Vector3(x1, hi, z0), Vector3.up, d.capRgb != 0 && d.shape == "block" ? Shade(Paint(d.capRgb), c.tone) : color);
                Face(new Vector3(x0, lo, z0), new Vector3(x1, lo, z0), new Vector3(x1, lo, z1), new Vector3(x0, lo, z1), Vector3.down, Shade(color, .6f));
                if (!Covered(c.x + 1, c.z, lo, hi))
                    Face(new Vector3(x1, lo, z0), new Vector3(x1, lo, z1), new Vector3(x1, hi, z1), new Vector3(x1, hi, z0), Vector3.right, Side(1, .85f));
                if (!Covered(c.x - 1, c.z, lo, hi))
                    Face(new Vector3(x0, lo, z0), new Vector3(x0, hi, z0), new Vector3(x0, hi, z1), new Vector3(x0, lo, z1), Vector3.left, Side(2, .85f));
                if (!Covered(c.x, c.z + 1, lo, hi))
                    Face(new Vector3(x0, lo, z1), new Vector3(x1, lo, z1), new Vector3(x1, hi, z1), new Vector3(x0, hi, z1), Vector3.forward, Side(4, .75f));
                if (!Covered(c.x, c.z - 1, lo, hi))
                    Face(new Vector3(x0, lo, z0), new Vector3(x0, hi, z0), new Vector3(x1, hi, z0), new Vector3(x1, lo, z0), Vector3.back, Side(8, .75f));
            }
            var mesh = new Mesh { indexFormat = points.Count > 65535 ? IndexFormat.UInt32 : IndexFormat.UInt16 };
            mesh.SetVertices(points);
            mesh.SetNormals(normals);
            mesh.SetColors(colors);
            mesh.SetUVs(1,styles);
            mesh.SetTriangles(triangles, 0);
            mesh.RecalculateBounds();
            return mesh;
        }

        static Mesh Surface(ChunkData chunk)
        {
            var heights = chunk.heights;
            var points = new Vector3[heights.Length];
            var colors = new Color[points.Length];
            var triangles = new int[Size*Size*6];
            int n=0;
            for (int z=0; z<=Size; z++)
            for (int x=0; x<=Size; x++)
            {
                int i=z*(Size+1)+x;
                points[i] = new Vector3(x,heights[i],z);
                colors[i] = chunk.HasLand ? (Color)BiomeColor(chunk.land[i] - '0') : Color.Lerp(new Color(.11f,.32f,.41f),new Color(.53f,.72f,.49f),.48f+heights[i]*.15f);
                if (x==Size || z==Size) continue;
                int next=i+Size+1;
                triangles[n++]=i; triangles[n++]=next; triangles[n++]=next+1;
                triangles[n++]=i; triangles[n++]=next+1; triangles[n++]=i+1;
            }
            var mesh = new Mesh { vertices=points, colors=colors, triangles=triangles };
            mesh.RecalculateNormals();
            return mesh;
        }

        void Retire(Vector2Int key)
        {
            var owned = cache[key];
            cache.Remove(key);
            if (sent[key].cubes != null)
                foreach (var c in sent[key].cubes) if (definitions[c.id].shape == "floor") Floor(c.x, c.y, c.z, false);
            Uncut(key);
            heights.Remove(key);
            solids.Remove(key);
            walls.Remove(key);
            towers.Remove(key);
            sent.Remove(key);
            if (owned.tile) owned.tile.SetActive(false);
            if (!Application.isPlaying)
            {
                if (owned.mesh) DestroyImmediate(owned.mesh);
                if (owned.cubes) DestroyImmediate(owned.cubes);
                if (owned.tile) DestroyImmediate(owned.tile);
                return;
            }
            if (owned.mesh) Destroy(owned.mesh);
            if (owned.cubes) Destroy(owned.cubes);
            if (owned.tile) Destroy(owned.tile);
        }

        public void ClearWorld(string unused)
        {
            foreach (var key in new List<Vector2Int>(cache.Keys)) Retire(key);
            room = null;
            Seed = -1;
            naturalTerrain = false;
            ShowTowns();
        }

        void OnDisable() { ClearWorld(""); ClearTowns(); }
    }
}
