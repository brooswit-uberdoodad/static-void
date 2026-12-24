using System;
using System.Collections.Generic;

namespace StaticVoid
{
    /// The blocks of a world's towns near this player, as the server says they
    /// stand (network/world/masonry.ts Fabric): each work's blueprint, and for
    /// every block of it the blows it can still take, 0 when it isn't there.
    /// Only blocks that are there hold anybody up or stand in anybody's way.
    /// Plain data, without Unity; StreamedWorld draws it and walks on it.
    public sealed class TownBlocks
    {
        /// Blocks in one section of the server's rows (masonry.ts SECTION).
        public const int Section = 128;
        /// Works from this number on stand outside their town: its outposts and
        /// the roads to them (country.ts OUT).
        public const int Outside = 1000;

        public struct Block
        {
            public int Id, X, Y, Z, Turns, Paint;
            /// Blows it can still take, and when whole.
            public int Hits, Full;
            public WalkSpan Span;
        }

        public sealed class Work
        {
            public string Key, Town, Name;
            public int Index;
            public Block[] Blocks;
            public int MinX, MinZ, MaxX, MaxZ;
            internal readonly Dictionary<long, List<int>> Cells = new Dictionary<long, List<int>>();
            /// The blocks over a cell, in building order.
            public IReadOnlyList<int> At(int x, int z) => Cells.TryGetValue(Cell(x, z), out var list) ? list : None;
        }

        /// One block that was placed, mended, damaged or knocked out.
        public struct Change
        {
            public Work Work;
            public int Block, Was, Now;
        }

        static readonly List<int> None = new List<int>();
        static readonly WalkSpan[] NoSpans = Array.Empty<WalkSpan>();
        readonly Dictionary<string, Work> works = new Dictionary<string, Work>();
        readonly List<Work> order = new List<Work>();
        readonly Dictionary<long, IList<WalkSpan>> spans = new Dictionary<long, IList<WalkSpan>>();
        readonly Dictionary<long,Block?> paintCache = new Dictionary<long,Block?>();
        readonly Func<int, int, int, int, int, WalkSpan?> spanOf;
        readonly Func<int, bool> floorCap;

        /// spanOf: what an object (id, x, y, z, turns) fills, or null for one
        /// this client's catalog has no cube for.
        public TownBlocks(Func<int, int, int, int, int, WalkSpan?> spanOf, Func<int, bool> floorCap = null, Func<int,int> paintOf = null) { this.spanOf = spanOf; this.floorCap = floorCap; this.paintOf = paintOf ?? (_ => 0); }
        readonly Func<int,int> paintOf;

        static long Cell(int x, int z) => ((long)x << 32) | (uint)z;
        static int Digit(char c) => c >= '0' && c <= '9' ? c - '0' : c >= 'a' && c <= 'z' ? c - 'a' + 10 : 0;

        /// Every work here, in the order the server stacks them.
        public IReadOnlyList<Work> Works => order;
        public Work Find(string key) => key != null && works.TryGetValue(key, out var w) ? w : null;

        /// Take in one frame: the works no longer near, the new ones, and what
        /// changed in the rest. changes lists the blocks that changed in works
        /// already known; a new work's blocks stood before anybody saw them.
        public void Apply(StaticVoidTownsFrame frame, List<Work> added, List<Work> removed, List<Change> changes)
        {
            var keep = new HashSet<string>(frame.keys ?? Array.Empty<string>());
            foreach (var w in new List<Work>(order)) if (!keep.Contains(w.Key)) Remove(w, removed);
            foreach (var row in frame.add ?? Array.Empty<StaticVoidWork>())
            {
                if (row == null || string.IsNullOrEmpty(row.key)) continue;
                if (works.TryGetValue(row.key, out var old)) Remove(old, removed);
                var made = Read(row);
                if (made == null) continue;
                works.Add(made.Key, made);
                order.Add(made);
                added.Add(made);
            }
            if (added.Count > 0)
            {
                order.Sort((a, b) => a.Index != b.Index ? a.Index.CompareTo(b.Index) : string.CompareOrdinal(a.Key, b.Key));
                spans.Clear();
                paintCache.Clear();
            }
            foreach (var m in frame.masonry ?? Array.Empty<StaticVoidMasonry>())
            {
                var w = m == null ? null : Find(m.work);
                if (w == null || m.section < 0 || m.section > w.Blocks.Length / Section) continue;
                int from = m.section * Section, to = Math.Min(w.Blocks.Length, from + Section);
                var state = m.state ?? "";
                bool fresh = added.Contains(w);
                for (int i = from; i < to; i++)
                {
                    int now = i - from < state.Length ? Digit(state[i - from]) : 0, was = w.Blocks[i].Hits;
                    if (now == was) continue;
                    w.Blocks[i].Hits = now;
                    if ((now == 0) != (was == 0)) { var p = Cell(w.Blocks[i].X,w.Blocks[i].Z); spans.Remove(p); paintCache.Remove(p); }
                    if (!fresh) changes.Add(new Change { Work = w, Block = i, Was = was, Now = now });
                }
            }
        }

        void Remove(Work w, List<Work> removed)
        {
            works.Remove(w.Key);
            order.Remove(w);
            removed.Add(w);
            spans.Clear();
            paintCache.Clear();
        }

        Work Read(StaticVoidWork row)
        {
            var n = row.blocks;
            if (n == null || n.Length == 0 || n.Length % 5 != 0) return null;
            var w = new Work { Key = row.key, Town = row.town, Name = row.name, Index = row.index, Blocks = new Block[n.Length / 5],
                MinX = int.MaxValue, MinZ = int.MaxValue, MaxX = int.MinValue, MaxZ = int.MinValue };
            for (int i = 0; i < w.Blocks.Length; i++)
            {
                int id = n[5 * i], x = n[5 * i + 1], y = n[5 * i + 2], z = n[5 * i + 3], turns = n[5 * i + 4];
                var span = spanOf(id, x, y, z, turns);
                if (span == null) return null;
                w.Blocks[i] = new Block { Id = id, X = x, Y = y, Z = z, Turns = turns, Span = span.Value, Paint = paintOf(id),
                    Full = Math.Max(1, row.full != null && i < row.full.Length ? Digit(row.full[i]) : 1) };
                w.MinX = Math.Min(w.MinX, x); w.MaxX = Math.Max(w.MaxX, x);
                w.MinZ = Math.Min(w.MinZ, z); w.MaxZ = Math.Max(w.MaxZ, z);
                long cell = Cell(x, z);
                if (!w.Cells.TryGetValue(cell, out var list)) w.Cells.Add(cell, list = new List<int>());
                list.Add(i);
            }
            return w;
        }

        /// What stands over a cell, in the server's order (townsfolk.ts overlayOf).
        public IList<WalkSpan> Spans(int x, int z)
        {
            long cell = Cell(x, z);
            if (spans.TryGetValue(cell, out var known)) return known;
            List<WalkSpan> all = null;
            foreach (var w in order)
            {
                if (x < w.MinX || x > w.MaxX || z < w.MinZ || z > w.MaxZ) continue;
                foreach (int i in w.At(x, z)) if (w.Blocks[i].Hits > 0 && w.Blocks[i].Paint == 0) (all ?? (all = new List<WalkSpan>())).Add(w.Blocks[i].Span);
            }
            IList<WalkSpan> now = all == null ? (IList<WalkSpan>)NoSpans : all;
            if (spans.Count > 20_000) spans.Clear();
            spans.Add(cell, now);
            return now;
        }

        /// How high the ground of a cell is that an outpost or its road is laid
        /// out over: its lowest block there, standing or not, or where its footing
        /// goes further down than the ground in the middle of the cell, the one
        /// that somebody comes onto level with that (grades.ts treadOf). Null for
        /// a cell with none (survey.ts raised).
        public int? Raised(int x, int z, float ground)
        {
            int? low = null;
            foreach (var w in order)
            {
                if (w.Index < Outside || x < w.MinX || x > w.MaxX || z < w.MinZ || z > w.MaxZ) continue;
                foreach (int i in w.At(x, z))
                {
                    var b = w.Blocks[i];
                    if (b.Paint > 0) continue;
                    if (low == null || b.Y < low) low = b.Y;
                }
            }
            while (low + 1 <= ground + Tread && Laid(x, z, low.Value + 1)) low++;
            return low;
        }
        // A step, less a hair (grades.ts LEVEL).
        const double Tread = .35 - .02;
        bool Laid(int x, int z, int y)
        {
            foreach (var w in order)
            {
                if (w.Index < Outside || x < w.MinX || x > w.MaxX || z < w.MinZ || z > w.MaxZ) continue;
                foreach (int i in w.At(x, z))
                {
                    var b = w.Blocks[i];
                    // The top surface is a logical plan coordinate, not a second block.
                    if (b.Paint == 0 && (b.Y == y || b.Y + 1 == y && floorCap?.Invoke(b.Id) == true)) return true;
                }
            }
            return false;
        }

        // How far over the ground what lies in it may begin, under what it must reach, and how much of a cell's pile counts.
        const double Over = .5, Buried = 1, Level = .01;
        internal const int Pile = 8;

        /// What stands in the ground of a cell that is this high there, from the
        /// lowest up as far as nothing is open between: a floor or stairs, on
        /// their footing or without, or the footing alone. shut: whether a block is
        /// one that nobody sees the ground through. Null where the ground stays whole: under
        /// nothing, under a storey, and under blocks that stand on it as it is.
        public GroundCut.Bed? Bed(int x, int z, double ground, Func<Block, bool> shut)
        {
            List<Block> here = null;
            foreach (var w in order)
            {
                if (x < w.MinX || x > w.MaxX || z < w.MinZ || z > w.MaxZ) continue;
                foreach (int i in w.At(x, z))
                    if (w.Blocks[i].Hits > 0 && w.Blocks[i].Paint == 0 && shut(w.Blocks[i])) (here ?? (here = new List<Block>())).Add(w.Blocks[i]);
            }
            var excavation = Excavated(x, z, ground);
            // The plan is excavated before a worker lays its first block, and
            // it stays that way after any floor is destroyed. Show bare earth
            // at the same base the movement simulation uses.
            GroundCut.Bed? earth = excavation.HasValue ? new GroundCut.Bed(excavation.Value, excavation.Value) { Earth = true } : (GroundCut.Bed?)null;
            if (here == null) return earth;
            here.Sort((a, b) => a.Span.Lo.CompareTo(b.Span.Lo));
            double lo = here[0].Span.Lo, hi = here[0].Span.Hi;
            if (excavation.HasValue && lo > excavation.Value + Level) return earth;
            if (lo > ground + Over || !Flat(here[0]) && !here[0].Span.Ramp && Math.Abs(lo - ground) < Level) return null;
            var top = here[0];
            for (int i = 1; i < here.Count && !top.Span.Ramp && here[i].Span.Lo <= hi + Level; i++)
                if (here[i].Span.Hi >= hi) { top = here[i]; hi = top.Span.Hi; }
            // A cellar's planned low floor is separated from the upper storey by
            // usable air. Cut the ground there even if its lowest visible surface
            // is far below the original terrain. Ordinary unfinished foundations
            // remain covered until their continuous planned pile reaches ground.
            if (hi < ground - Buried && !excavation.HasValue) return null;
            var bed = new GroundCut.Bed(lo, hi);
            if (!top.Span.Ramp) return bed;
            double middle = hi - .5, east = top.Span.Dx * .5, north = top.Span.Dz * .5;
            bed.WS = middle - east - north; bed.ES = middle + east - north;
            bed.WN = middle - east + north; bed.EN = middle + east + north;
            return bed;
        }
        int? Excavated(int x, int z, double ground)
        {
            foreach (var w in order)
            {
                if (w.Index < Outside || x < w.MinX || x > w.MaxX || z < w.MinZ || z > w.MaxZ) continue;
                var ys = new HashSet<int>();
                int lowest = int.MaxValue;
                foreach (int i in w.At(x, z))
                {
                    var b = w.Blocks[i];
                    if (b.Paint > 0) continue;
                    int y = b.Y; ys.Add(y); lowest = Math.Min(lowest, y);
                    // Match underPlan and Laid: a fused floor cap covers its
                    // upper coordinate too; it isn't a hole in the cellar.
                    if (floorCap?.Invoke(b.Id) == true) ys.Add(y + 1);
                }
                if (ys.Count < 2) continue;
                int top = lowest;
                while (ys.Contains(top + 1)) top++;
                if (ys.Count > top - lowest + 1 && top < ground - Buried) return top;
            }
            return null;
        }
        static bool Flat(Block b) => b.Span.Hi == b.Y;

        /// The placed logical paint at this cell. The state of an unbuilt mark is zero.
        public Block? PaintAt(int x, int z)
        {
            long cell = Cell(x,z);
            if (paintCache.TryGetValue(cell,out var old)) return old;
            if (paintCache.Count > 20000) paintCache.Clear();
            foreach (var w in order)
            {
                if (x < w.MinX || x > w.MaxX || z < w.MinZ || z > w.MaxZ) continue;
                foreach (int i in w.At(x,z))
                {
                    var b = w.Blocks[i];
                    if (b.Paint > 0 && b.Hits > 0) return paintCache[cell] = b;
                }
            }
            return paintCache[cell] = null;
        }

        public void Clear()
        {
            works.Clear();
            order.Clear();
            spans.Clear();
            paintCache.Clear();
        }
    }
}
