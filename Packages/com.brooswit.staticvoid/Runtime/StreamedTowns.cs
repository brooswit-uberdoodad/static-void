using System;
using System.Collections.Generic;
using UnityEngine;

namespace StaticVoid
{
    // Towns over the streamed ground: blocks people place, damage and knock out
    // one at a time, and trees that become stumps. The server says what stands;
    // this draws it, gives it colliders and lets the player's own prediction
    // stand on it and walk through a breach as soon as it is open.
    public sealed partial class StreamedWorld
    {
        // Blocks drawn as one mesh: few enough to make again for one of them.
        const int Lot = 512;
        // Meshes made again in one frame, so a town coming into view doesn't stop it.
        const int LotsPerFrame = 3;

        /// Draws the towns' blocks; without one they use surface.
        public Material masonry;
        /// One block was placed (Was 0), mended (Now higher), damaged or knocked
        /// out (Now 0), while this player was near. Not raised for what already
        /// stood when they came.
        public event Action<TownBlocks.Change> BlockChanged;
        /// A tree near this player fell, and left a stump at its cell.
        public event Action<int,int> TreeFelled;

        sealed class Lots
        {
            public GameObject root;
            public (GameObject part, Mesh mesh)[] parts;
        }

        TownBlocks town;
        Transform townRoot;
        readonly Dictionary<TownBlocks.Work,Lots> drawn = new Dictionary<TownBlocks.Work,Lots>();
        readonly Dictionary<Vector2Int,StaticVoidStump> stumps = new Dictionary<Vector2Int,StaticVoidStump>();
        readonly Dictionary<Vector2Int,WalkColumn> merged = new Dictionary<Vector2Int,WalkColumn>();
        readonly Dictionary<Vector2Int,WalkColumn> stumpColumns = new Dictionary<Vector2Int,WalkColumn>();
        readonly Queue<(TownBlocks.Work work, int lot)> remake = new Queue<(TownBlocks.Work, int)>();
        readonly HashSet<(TownBlocks.Work, int)> waiting = new HashSet<(TownBlocks.Work, int)>();
        // The low blocks of the works that are drawn, which the ground under them is drawn by: at twice their height,
        // and one more for all but a floor, which may lie under one of the same height.
        readonly HashSet<(int x, int y, int z)> beds = new HashSet<(int, int, int)>();
        // Chunks that were here at the last frame: a stump in another was there before us.
        readonly HashSet<Vector2Int> seen = new HashSet<Vector2Int>();

        /// The works near this player, for a game that adds to them.
        public IReadOnlyList<TownBlocks.Work> Works => town == null ? Array.Empty<TownBlocks.Work>() : town.Works;

        /// Whether a work is here and none of its meshes waits to be made.
        internal bool Whole(string key)
        {
            var w = town?.Find(key);
            if (w == null) return false;
            foreach (var (work, _) in waiting) if (work == w) return false;
            return true;
        }
        internal bool Near(string key) => town?.Find(key) != null;

        WalkSpan? TownSpan(int id, int x, int y, int z, int turns) =>
            definitions.TryGetValue(id, out var d) && IsCube(d) ? SpanOf(d, new WorldCube { id = id, x = x, y = y, z = z, turns = turns }) : (WalkSpan?)null;

        /// One frame of StaticVoidRoomSession.ApplyTowns.
        public void ApplyTowns(StaticVoidTownsFrame frame)
        {
            if (frame == null) return;
            if (town == null) town = new TownBlocks(TownSpan, id => definitions.TryGetValue(id, out var d) && d.capRgb != 0, id => definitions.TryGetValue(id, out var p) ? p.terrainPaint : 0);
            var added = new List<TownBlocks.Work>();
            var removed = new List<TownBlocks.Work>();
            var changes = new List<TownBlocks.Change>();
            town.Apply(frame, added, removed, changes);
            foreach (var w in removed)
            {
                RecutWork(w);
                foreach (var b in w.Blocks) if (b.Paint > 0) PaintChanged(b);
                Drop(w);
            }
            foreach (var w in added)
            {
                RecutWork(w);
                foreach (var b in w.Blocks) if (b.Paint > 0 && b.Hits > 0) PaintChanged(b);
                for (int lot = 0; lot * Lot < w.Blocks.Length; lot++) Remake(w, lot);
            }
            foreach (var c in changes)
            {
                var b = c.Work.Blocks[c.Block];
                if (b.Paint > 0) PaintChanged(b);
                Remake(c.Work, c.Block / Lot);
                if ((c.Was == 0) == (c.Now == 0)) continue;
                // Its neighbours' faces show or hide with it.
                foreach (var (dx, dz) in new[] { (0, 0), (1, 0), (-1, 0), (0, 1), (0, -1) })
                    foreach (int i in c.Work.At(b.X + dx, b.Z + dz))
                        if (Math.Abs(c.Work.Blocks[i].Y - b.Y) <= 1) Remake(c.Work, i / Lot);
            }
            Felled(frame.stumps ?? Array.Empty<StaticVoidStump>());
            seen.Clear();
            seen.UnionWith(cache.Keys);
            ShowTowns();
            if (!Application.isPlaying)
            {
                while (remake.Count > 0) RemakeNext();
                while (recut.Count > 0) CutNext();
            }
            foreach (var c in changes) BlockChanged?.Invoke(c);
        }

        // Plans can excavate a cellar before there are any drawn blocks,
        // so their arrival/removal must recut the terrain independently.
        void RecutWork(TownBlocks.Work work)
        {
            if (work.Index < TownBlocks.Outside) return;
            for (int cx = ChunkAt(work.MinX - 1); cx <= ChunkAt(work.MaxX); cx++)
                for (int cz = ChunkAt(work.MinZ - 1); cz <= ChunkAt(work.MaxZ); cz++)
                    recut.Add(new Vector2Int(cx, cz));
        }

        // A coloured cell straddles up to four chunks. Its appearance is
        // rebuilt only when the placement state (or its frame) changes.
        void PaintChanged(TownBlocks.Block b)
        {
            for (int dx = -1; dx <= 0; dx++) for (int dz = -1; dz <= 0; dz++)
                recut.Add(new Vector2Int(ChunkAt(b.X + dx),ChunkAt(b.Z + dz)));
            if (town != null) foreach (var w in town.Works)
                foreach (int i in w.At(b.X,b.Z))
                    if (w.Blocks[i].Paint == 0) Remake(w,i / Lot);
        }

        // Trees that fell since the last frame, or that stand again in a new world.
        void Felled(StaticVoidStump[] rows)
        {
            var now = new Dictionary<Vector2Int,StaticVoidStump>();
            foreach (var s in rows) if (s != null) now[new Vector2Int(s.x, s.z)] = s;
            var again = new HashSet<Vector2Int>();
            var fell = new List<Vector2Int>();
            foreach (var at in stumps.Keys) if (!now.ContainsKey(at)) again.Add(new Vector2Int(ChunkAt(at.x), ChunkAt(at.y)));
            foreach (var pair in now)
                if (!stumps.TryGetValue(pair.Key, out var was) || was.@base != pair.Value.@base || was.@object != pair.Value.@object)
                {
                    again.Add(new Vector2Int(ChunkAt(pair.Key.x), ChunkAt(pair.Key.y)));
                    fell.Add(pair.Key);
                }
            if (again.Count == 0) return;
            stumps.Clear();
            stumpColumns.Clear();
            foreach (var pair in now)
            {
                stumps.Add(pair.Key, pair.Value);
                stumpColumns.Add(pair.Key, new WalkColumn { Base = pair.Value.@base,
                    Spans = new[] { new WalkSpan { Lo = pair.Value.@base, Hi = pair.Value.@base + 1 } } });
            }
            foreach (var key in again)
                if (sent.TryGetValue(key, out var chunk)) { Retire(key); Place(chunk); }
            foreach (var at in fell) if (seen.Contains(new Vector2Int(ChunkAt(at.x), ChunkAt(at.y)))) TreeFelled?.Invoke(at.x, at.y);
        }

        // The chunk without its felled trees; the chunk itself if it has none.
        ChunkData Cleared(ChunkData chunk)
        {
            if (stumps.Count == 0 || !Array.Exists(chunk.tiles, p => stumps.ContainsKey(new Vector2Int(p.x, p.z)))) return chunk;
            return new ChunkData { format = chunk.format, cx = chunk.cx, cz = chunk.cz, seed = chunk.seed, roomId = chunk.roomId,
                heights = chunk.heights, catalog = chunk.catalog, regions = chunk.regions, cubes = chunk.cubes, sea = chunk.sea, land = chunk.land,
                tiles = Array.FindAll(chunk.tiles, p => !stumps.ContainsKey(new Vector2Int(p.x, p.z))) };
        }

        void Stumps(ChunkData chunk, Transform tile)
        {
            foreach (var pair in stumps)
            {
                var s = pair.Value;
                if (ChunkAt(s.x) != chunk.cx || ChunkAt(s.z) != chunk.cz || !definitions.TryGetValue(s.@object, out var d) || !IsCube(d)) continue;
                var part = new GameObject("Stump");
                part.transform.SetParent(tile, false);
                part.transform.localPosition = new Vector3(-chunk.cx * Size, 0, -chunk.cz * Size);
                var mesh = Cubes(new[] { new Cube { d = d, x = s.x, z = s.z, y = (float)s.@base, tone = 1 } }, (x, z, lo, hi) => false);
                part.AddComponent<OwnedMesh>().mesh = mesh;
                part.AddComponent<MeshFilter>().sharedMesh = mesh;
                part.AddComponent<MeshCollider>().sharedMesh = mesh;
                part.AddComponent<MeshRenderer>().sharedMaterial = masonry ? masonry : surface;
            }
        }

        // A tower's column with what a town has built over it (index.ts columnsFor).
        WalkColumn WithTown(WalkColumn column, int x, int z)
        {
            var built = town?.Spans(x, z);
            if (built == null || built.Count == 0) return column;
            var cell = new Vector2Int(x, z);
            // The town's own list is a new one whenever anything over the cell changed.
            if (column.Spans.Count == 0)
            {
                if (merged.TryGetValue(cell, out var known) && ReferenceEquals(known.Spans, built) && known.Base == column.Base) return known;
                if (merged.Count > 20_000) merged.Clear();
                return merged[cell] = new WalkColumn { Base = column.Base, Spans = built };
            }
            var all = new List<WalkSpan>(column.Spans);
            all.AddRange(built);
            return new WalkColumn { Base = column.Base, Spans = all };
        }

        WalkColumn StumpColumn(int x, int z) =>
            stumpColumns.Count > 0 && stumpColumns.TryGetValue(new Vector2Int(x, z), out var column) ? column : null;

        // Where an outpost or its road is laid out, over open ground (index.ts columnsFor).
        WalkColumn RaisedColumn(int x, int z)
        {
            if (town == null || !TryHeight(x, z, out var ground)) return null;
            var low = town.Raised(x, z, ground);
            if (low == null) return null;
            return WithTown(Bare(low.Value), x, z);
        }

        void Remake(TownBlocks.Work work, int lot)
        {
            if (waiting.Add((work, lot))) remake.Enqueue((work, lot));
        }

        void LateUpdate()
        {
            for (int n = 0; n < LotsPerFrame && remake.Count > 0; n++) RemakeNext();
            // The ground in the same frame as the floors that now lie in it, or no longer do.
            while (recut.Count > 0) CutNext();
        }

        void RemakeNext()
        {
            var (work, lot) = remake.Dequeue();
            waiting.Remove((work, lot));
            if (town == null || town.Find(work.Key) != work) return;
            long began = Probes.Begin();
            if (!townRoot)
            {
                townRoot = new GameObject("Towns").transform;
                townRoot.SetParent(transform, false);
                ShowTowns();
            }
            if (!drawn.TryGetValue(work, out var lots))
            {
                lots = new Lots { root = new GameObject(work.Key), parts = new (GameObject, Mesh)[(work.Blocks.Length + Lot - 1) / Lot] };
                lots.root.transform.SetParent(townRoot, false);
                drawn.Add(work, lots);
            }
            var cubes = new List<Cube>();
            for (int i = lot * Lot; i < Math.Min(work.Blocks.Length, (lot + 1) * Lot); i++)
            {
                var b = work.Blocks[i];
                var d = definitions[b.Id];
                if (b.Paint > 0) continue; // paint is drawn on the ground, not a cube
                if (Low(work, b)) Lies(beds, b.X, Bedded(b), b.Z, b.Hits > 0);
                if (b.Hits == 0) continue;
                var paint = town.PaintAt(b.X,b.Z);
                bool top = paint.HasValue && Hides(d) && b.Y+d.height == paint.Value.Y;
                cubes.Add(new Cube { d = d, x = b.X, y = b.Y, z = b.Z, turns = b.Turns, tone = .55f + .45f * Math.Min(1f, (float)b.Hits / b.Full),
                    topPaint = top ? paint.Value.Paint : 0, topRgb = top ? definitions[paint.Value.Id].rgb : 0 });
            }
            var (part, old) = lots.parts[lot];
            if (cubes.Count == 0)
            {
                if (part) part.SetActive(false);
                return;
            }
            var mesh = Cubes(cubes, (x, z, lo, hi) =>
            {
                foreach (int i in work.At(x, z))
                {
                    var b = work.Blocks[i];
                    if (b.Paint > 0) continue;
                    if (b.Hits > 0 && !b.Span.Ramp && b.Span.Lo <= lo && b.Span.Hi >= hi && Hides(definitions[b.Id])) return true;
                    if (b.Hits > 0 && b.Y == lo && hi <= lo + Skin && definitions[b.Id].shape == "floor") return true;
                }
                return false;
            });
            if (!part)
            {
                part = new GameObject("Blocks " + lot);
                part.transform.SetParent(lots.root.transform, false);
                part.AddComponent<OwnedMesh>();
                part.AddComponent<MeshFilter>();
                part.AddComponent<MeshCollider>();
                part.AddComponent<MeshRenderer>().sharedMaterial = masonry ? masonry : surface;
            }
            part.SetActive(true);
            part.GetComponent<OwnedMesh>().Swap(mesh);
            part.GetComponent<MeshFilter>().sharedMesh = mesh;
            part.GetComponent<MeshCollider>().sharedMesh = mesh;
            lots.parts[lot] = (part, mesh);
            Probes.End(Probe.WorldTownMesh, began);
        }

        // Blocks over ground that isn't there would hang in the air.
        void ShowTowns()
        {
            if (townRoot) townRoot.gameObject.SetActive(cache.Count > 0);
        }

        // Whether the ground under a block may be drawn otherwise with it than without (TownBlocks.Bed).
        bool Low(TownBlocks.Work work, TownBlocks.Block b)
        {
            var d = definitions[b.Id];
            if (b.Paint > 0) return false;
            if (d.shape != "floor" && d.shape != "ramp" && !Hides(d)) return false;
            foreach (int i in work.At(b.X, b.Z)) if (work.Blocks[i].Y < b.Y - TownBlocks.Pile) return false;
            return true;
        }

        int Bedded(TownBlocks.Block b) => 2 * b.Y + (definitions[b.Id].shape == "floor" ? 0 : 1);
        // One that isn't in its mesh yet leaves the ground as it was.
        bool Drawn(TownBlocks.Block b) => beds.Contains((b.X, Bedded(b), b.Z));

        void Drop(TownBlocks.Work work)
        {
            if (!drawn.TryGetValue(work, out var lots)) return;
            drawn.Remove(work);
            foreach (var b in work.Blocks) if (Low(work, b)) Lies(beds, b.X, Bedded(b), b.Z, false);
            if (Application.isPlaying) Destroy(lots.root); else DestroyImmediate(lots.root);
        }

        void ClearTowns()
        {
            if (town != null) foreach (var w in town.Works) foreach (var b in w.Blocks) if (b.Paint > 0) PaintChanged(b);
            foreach (var w in new List<TownBlocks.Work>(drawn.Keys)) Drop(w);
            town?.Clear();
            stumps.Clear();
            stumpColumns.Clear();
            merged.Clear();
            remake.Clear();
            waiting.Clear();
            seen.Clear();
        }
    }
}
