using System;
using System.Collections.Generic;
using UnityEngine;

namespace StaticVoid
{
    // Raises playtest events from what the server actually sent: each applied
    // window is a server-confirmed position, seed and set of chunks, and each
    // snapshot is the server's list of players in the room. Nothing here reads
    // the keyboard or a button, so a goal marked from these events means the
    // thing happened in the world. Events carry no player identities.
    //
    // world.chunkCrossed  fromChunk, toChunk, seed, room
    // world.regionReached region, kind, distance, seed, room   (within 3 cells)
    // world.regionEntered region, kind, x, z, seed, room
    // world.seedChanged   fromSeed, toSeed, layoutChanged, terrainChanged, seed, room
    // room.shared         players, seed, room
    // world.storeyReached region, storey, storeys, top, layout, seed, room
    // world.biomeReached  biome, height, seed, room   (worlds with a sea)
    // world.viewDrawn     cells, tiles, seed   (distant land, all on screen)
    //
    // biomeReached is raised the first time this player stands on a kind of
    // ground in a world (StreamedWorld.Biomes); height is whole cells above
    // the sea, below zero when wading.
    //
    // layoutChanged compares the WFC buildings and towers the server sent
    // around the start of each seed (each one's tiles or cubes, ids and turns
    // relative to its own footprint), independent of terrain: "true", "false",
    // or "unknown" when either seed showed no building there. terrainChanged
    // compares the heights of chunk (0,0).
    //
    // storeyReached is raised the first time the server's own motion row puts
    // this player's feet on a tower storey's floor (storey 1 is the ground
    // floor; top is "true" on the highest). layout is a hash of that tower's
    // cubes, so two players' reports can be compared for the same tower.
    //
    // Being near or inside a region, or sharing the room, is a standing state.
    // PlaytestEvents.Restate asks for those to be raised again (the goals panel
    // does it when tracking starts), so a goal met before tracking began is
    // still marked without the tester having to leave and come back.
    public static class PlaytestWorldEvents
    {
        public const int ReachCells = 3;
        static Watcher current;

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
        static void Hook()
        {
            current = null;
            StaticVoidSessionMenu.SessionStarted -= Watch;
            StaticVoidSessionMenu.SessionStarted += Watch;
            PlaytestEvents.RestateRequested -= Restate;
            PlaytestEvents.RestateRequested += Restate;
        }

        static void Restate() => current?.Restate();

        static void Watch(StaticVoidRoomSession session, StreamedWorld world)
        {
            var watcher = new Watcher();
            current = watcher;
            if (world != null) world.WindowApplied += watcher.Window;
            var land = world != null ? world.GetComponentInChildren<DistantLand>(true) : null;
            if (land != null) land.Shown += (cells, seed) => watcher.View(cells, land.Tiles, seed);
            if (session != null)
            {
                session.StateChanged += snapshot => watcher.Players(snapshot);
                session.MotionChanged += frame =>
                {
                    if (session.TryLocalMotion(out var row)) watcher.Feet(row.x, row.y, row.z);
                };
            }
        }

        public sealed class Watcher
        {
            long seed = -1;
            int x, z;
            string room;
            int players;
            bool sharedRaised;
            double feetX, feetY, feetZ;
            bool hasFeet;
            readonly HashSet<string> storeys = new HashSet<string>();
            WorldWindow last;
            readonly Dictionary<long, string> layouts = new Dictionary<long, string>();
            readonly Dictionary<long, uint> terrains = new Dictionary<long, uint>();
            readonly HashSet<int> biomes = new HashSet<int>();
            int viewCells, viewTiles;
            long viewSeed = -1;
            readonly HashSet<string> near = new HashSet<string>(), inside = new HashSet<string>();

            public void Window(WorldWindow w)
            {
                if (w == null || w.Chunks == null) return;
                // The first window of a seed is the one around the start.
                if (!layouts.ContainsKey(w.Seed)) layouts[w.Seed] = Buildings(w.Chunks);
                foreach (var c in w.Chunks)
                    if (c.cx == 0 && c.cz == 0 && !terrains.ContainsKey(w.Seed)) terrains[w.Seed] = Heights(c);
                if (w.Seed != seed)
                {
                    if (seed >= 0)
                        PlaytestEvents.Raise("world.seedChanged", ("fromSeed", seed), ("toSeed", w.Seed),
                            ("layoutChanged", Compare(layouts, seed, w.Seed, "")),
                            ("terrainChanged", Compare(terrains, seed, w.Seed, 0u)),
                            ("seed", w.Seed), ("room", w.RoomId));
                    near.Clear();
                    inside.Clear();
                    storeys.Clear();
                    biomes.Clear();
                    hasFeet = false;
                    sharedRaised = false;
                }
                else if (w.RoomId == room)
                {
                    int fx = Chunk(x), fz = Chunk(z), tx = Chunk(w.X), tz = Chunk(w.Z);
                    // A walk, not a teleport: the server moved this player a few cells.
                    if ((fx != tx || fz != tz) && Math.Abs(w.X - x) + Math.Abs(w.Z - z) <= 4)
                        PlaytestEvents.Raise("world.chunkCrossed", ("fromChunk", fx + "," + fz),
                            ("toChunk", tx + "," + tz), ("seed", w.Seed), ("room", w.RoomId));
                }
                seed = w.Seed;
                room = w.RoomId;
                x = w.X;
                z = w.Z;
                last = w;
                Regions();
                Storey();
                Biome();
                SharedCheck();
            }

            /// The server's latest position for this player, feet height included.
            public void Feet(double fx, double fy, double fz)
            {
                feetX = fx;
                feetY = fy;
                feetZ = fz;
                hasFeet = true;
                Storey();
            }

            public void Players(StaticVoidRoomSnapshot snapshot)
            {
                players = snapshot?.players?.Length ?? 0;
                if (players < 2) sharedRaised = false;
                SharedCheck();
            }

            /// Raise the standing states again: regions this player is near or in,
            /// and a shared room.
            public void Restate()
            {
                near.Clear();
                inside.Clear();
                storeys.Clear();
                biomes.Clear();
                sharedRaised = false;
                if (last == null) return;
                Regions();
                Storey();
                Biome();
                if (viewSeed == seed) View(viewCells, viewTiles, viewSeed);
                SharedCheck();
            }

            void Regions()
            {
                foreach (var c in last.Chunks)
                    foreach (var r in c.regions ?? Array.Empty<WorldRegion>())
                    {
                        string key = r.name + "@" + r.minX + "," + r.minZ;
                        int d = r.Distance(x, z);
                        if (d <= ReachCells && near.Add(key))
                            PlaytestEvents.Raise("world.regionReached", ("region", r.name), ("kind", r.kind),
                                ("distance", d), ("seed", seed), ("room", room));
                        if (d == 0 && inside.Add(key))
                            PlaytestEvents.Raise("world.regionEntered", ("region", r.name), ("kind", r.kind),
                                ("x", x), ("z", z), ("seed", seed), ("room", room));
                        if (d > 0) inside.Remove(key);
                        if (d > ReachCells) near.Remove(key);
                    }
            }

            /// Feet standing on a storey's floor inside a tower: raise it once.
            void Storey()
            {
                if (!hasFeet || last == null) return;
                int cx = (int)Math.Round(feetX), cz = (int)Math.Round(feetZ);
                foreach (var c in last.Chunks)
                    foreach (var r in c.regions ?? Array.Empty<WorldRegion>())
                    {
                        if (!r.IsTower || r.storeyHeight <= 0 || r.storeys <= 0 || !r.Contains(cx, cz)) continue;
                        int s = StoreyOf(r, feetY);
                        if (s < 1) continue;
                        string key = r.name + "@" + r.minX + "," + r.minZ + "#" + s;
                        if (!storeys.Add(key)) continue;
                        PlaytestEvents.Raise("world.storeyReached", ("region", r.name), ("storey", s),
                            ("storeys", r.storeys), ("top", s == r.storeys ? "true" : "false"),
                            ("layout", Tower(r, last.Chunks).ToString("x8")), ("seed", seed), ("room", room));
                    }
            }

            /// The kind of ground at the player's own cell: raise each once.
            void Biome()
            {
                const int stride = StreamedWorld.Size + 1;
                int cx = Chunk(x), cz = Chunk(z);
                foreach (var c in last.Chunks)
                {
                    if (c.cx != cx || c.cz != cz || !c.HasLand) continue;
                    int at = (z - cz * StreamedWorld.Size) * stride + x - cx * StreamedWorld.Size, biome = c.land[at] - '0';
                    if (biome < 0 || biome >= StreamedWorld.Biomes.Length || !biomes.Add(biome)) return;
                    PlaytestEvents.Raise("world.biomeReached", ("biome", StreamedWorld.Biomes[biome]),
                        ("height", Mathf.FloorToInt(c.heights[at] - c.sea)), ("seed", seed), ("room", room));
                    return;
                }
            }

            /// Every tile of a view is on screen.
            public void View(int cells, int tiles, long of)
            {
                viewCells = cells;
                viewTiles = tiles;
                viewSeed = of;
                if (cells > 0) PlaytestEvents.Raise("world.viewDrawn", ("cells", cells), ("tiles", tiles), ("seed", of));
            }

            /// The storey (1 = ground floor) whose floor these feet stand on, or 0
            /// on a stair between floors or outside the tower's height.
            public static int StoreyOf(WorldRegion r, double feet)
            {
                double above = (feet - r.@base) / r.storeyHeight;
                int s = (int)Math.Round(above);
                if (Math.Abs(above - s) * r.storeyHeight > 0.05) return 0;
                return s >= 0 && s < r.storeys ? s + 1 : 0;
            }

            /// A tower's cubes relative to its footprint and base: equal only for
            /// the same maze.
            static uint Tower(WorldRegion r, IReadOnlyList<ChunkData> chunks)
            {
                var cells = new List<string>();
                foreach (var c in chunks)
                    foreach (var q in c.cubes ?? Array.Empty<WorldCube>())
                        if (r.Contains(q.x, q.z))
                            cells.Add(q.id + ":" + (q.x - r.minX) + ":" + (q.y - r.@base) + ":" + (q.z - r.minZ) + ":" + (q.turns & 3));
                cells.Sort(StringComparer.Ordinal);
                return Hash(string.Join(";", cells));
            }

            void SharedCheck()
            {
                if (sharedRaised || players < 2 || seed < 0) return;
                sharedRaised = true;
                PlaytestEvents.Raise("room.shared", ("players", players), ("seed", seed), ("room", room));
            }

            static string Compare<T>(Dictionary<long, T> seen, long a, long b, T none)
            {
                if (!seen.TryGetValue(a, out var x) || !seen.TryGetValue(b, out var y)) return "unknown";
                if (EqualityComparer<T>.Default.Equals(x, none) || EqualityComparer<T>.Default.Equals(y, none)) return "unknown";
                return EqualityComparer<T>.Default.Equals(x, y) ? "false" : "true";
            }

            static int Chunk(int cell) => (int)Math.Floor((double)cell / StreamedWorld.Size);

            /// Every WFC building and tower in the window, each as its tiles or
            /// cubes relative to its own footprint, sorted: equal only for the
            /// same layouts. Empty when the window holds neither.
            static string Buildings(IReadOnlyList<ChunkData> chunks)
            {
                var regions = new Dictionary<string, WorldRegion>();
                foreach (var c in chunks)
                    foreach (var r in c.regions ?? Array.Empty<WorldRegion>())
                        if (r.kind == "wfc" || r.IsTower) regions[r.name + "@" + r.minX + "," + r.minZ] = r;
                var buildings = new List<string>();
                foreach (var r in regions.Values)
                {
                    if (r.IsTower)
                    {
                        buildings.Add(r.name + "/" + (r.maxX - r.minX + 1) + "x" + (r.maxZ - r.minZ + 1) + "/" + Tower(r, chunks));
                        continue;
                    }
                    var cells = new List<string>();
                    foreach (var c in chunks)
                        foreach (var t in c.tiles ?? Array.Empty<WorldTile>())
                            if (r.Contains(t.x, t.z)) cells.Add(t.id + ":" + (t.x - r.minX) + ":" + (t.z - r.minZ) + ":" + (t.turns & 3));
                    cells.Sort(StringComparer.Ordinal);
                    buildings.Add(r.name + "/" + (r.maxX - r.minX + 1) + "x" + (r.maxZ - r.minZ + 1) + "/" + Hash(string.Join(";", cells)));
                }
                buildings.Sort(StringComparer.Ordinal);
                return string.Join("|", buildings);
            }

            static uint Heights(ChunkData c)
            {
                uint h = 2166136261;
                foreach (var y in c.heights ?? Array.Empty<float>()) h = Add(h, Mathf.RoundToInt(y * 100));
                return h == 0 ? 1 : h;
            }

            static uint Hash(string s)
            {
                uint h = 2166136261;
                foreach (char ch in s) h = Add(h, ch);
                return h;
            }

            static uint Add(uint h, int v)
            {
                unchecked { for (int i = 0; i < 4; i++) { h ^= (byte)(v >> (8 * i)); h *= 16777619; } }
                return h;
            }
        }
    }
}
