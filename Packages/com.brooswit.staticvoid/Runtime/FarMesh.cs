using System;
using System.Collections.Generic;

namespace StaticVoid
{
    // The shape of distant land: how one coarse tile from the world server
    // (network/world/horizon.ts) is drawn so no gap or jump shows where it
    // meets a neighbour, a coarser level or the detailed chunks. Plain numbers
    // and no Unity types, so tools/world/FarMeshCheck.cs runs it offline.
    //
    // Three things keep it whole:
    // - Every corner of a tile is a corner of the next level's grid, or halfway
    //   between two of them. Each carries the height, light and colour the next
    //   level would draw there, and the shader (StaticVoidLand.cginc) bends the
    //   tile into them with distance. A tile has become its coarser self before
    //   the server ever swaps it, so nothing jumps.
    // - An edge shared with a finer neighbour doesn't bend: the finer one has
    //   already bent to meet it.
    // - Detailed chunks replace whole squares, and Riser closes the sliver
    //   between their one-cell edge and the straight coarse one.
    public static class FarMesh
    {
        public const int Quads = 32, Corners = Quads + 1, Border = 2, Row = Corners + 2 * Border;
        /// Where a level bends into the next, in cells from the viewer (the
        /// larger of x and z). Starts past the detailed chunks, which reach 64
        /// at most; ends before the server's split distances less the 33 cells
        /// a player can be off the middle of their view (horizon.ts farSlack).
        public static readonly float[] BendFrom = { 68, 240, 1e6f }, BendTo = { 88, 344, 2e6f };

        public const int West = 1, East = 2, South = 4, North = 8;

        /// One tile: its place in tiles of its own level, heights in whole
        /// millimetres row by row with Border extra corners on every side, and
        /// a biome digit for each corner of its own.
        public sealed class Tile
        {
            public int Level, X, Z;
            public int[] Heights;
            public string Land;
            public int Step => 4 << Level;
            public int Size => Quads * Step;
            public int Left => X * Size;
            public int Bottom => Z * Size;
            public float Height(int i, int j) => Heights[(j + Border) * Row + i + Border] / 1000f;
            public int Biome(int i, int j) => Land[j * Corners + i] - '0';
        }

        public static bool Valid(Tile t)
        {
            if (t == null || t.Level < 0 || t.Level >= BendFrom.Length || t.Heights == null || t.Heights.Length != Row * Row ||
                t.Land == null || t.Land.Length != Corners * Corners) return false;
            foreach (char c in t.Land) if (c < '0' || c > '9') return false;
            return true;
        }

        /// What one corner is drawn as: on its own level, and on the next.
        public struct Corner
        {
            public float X, Y, Z, SlopeX, SlopeZ;
            public float CoarseY, CoarseSlopeX, CoarseSlopeZ;
            /// Biomes whose colours mix, half and half, into the coarse colour.
            public int Biome, CoarseA, CoarseB;
        }

        /// The corner (i, j) of a tile, in cells from the tile's own corner.
        /// finer: the edges (West | East ...) whose neighbour is a finer tile.
        public static Corner At(Tile t, int i, int j, int finer)
        {
            float s = t.Step;
            var c = new Corner { X = i * s, Y = t.Height(i, j), Z = j * s, Biome = t.Biome(i, j) };
            c.SlopeX = (t.Height(i + 1, j) - t.Height(i - 1, j)) / (2 * s);
            c.SlopeZ = (t.Height(i, j + 1) - t.Height(i, j - 1)) / (2 * s);
            bool still = t.Level == BendFrom.Length - 1 ||
                (i == 0 && (finer & West) != 0) || (i == Quads && (finer & East) != 0) ||
                (j == 0 && (finer & South) != 0) || (j == Quads && (finer & North) != 0);
            if (still)
            {
                c.CoarseY = c.Y; c.CoarseSlopeX = c.SlopeX; c.CoarseSlopeZ = c.SlopeZ;
                c.CoarseA = c.CoarseB = c.Biome;
                return c;
            }
            // The next level's corners either side of this one; both are this
            // corner where it is one itself. In the middle of a coarse square
            // they are the ends of the diagonal it is split along.
            int di = i & 1, dj = j & 1;
            c.CoarseY = (t.Height(i - di, j - dj) + t.Height(i + di, j + dj)) * .5f;
            c.CoarseSlopeX = (WideX(t, i - di, j - dj) + WideX(t, i + di, j + dj)) * .5f;
            c.CoarseSlopeZ = (WideZ(t, i - di, j - dj) + WideZ(t, i + di, j + dj)) * .5f;
            c.CoarseA = t.Biome(i - di, j - dj);
            c.CoarseB = t.Biome(i + di, j + dj);
            return c;
        }
        static float WideX(Tile t, int i, int j) => (t.Height(i + 2, j) - t.Height(i - 2, j)) / (4f * t.Step);
        static float WideZ(Tile t, int i, int j) => (t.Height(i, j + 2) - t.Height(i, j - 2)) / (4f * t.Step);

        /// How far a tile of this level has bent into the next, seen from so
        /// many cells away (the shader's StaticVoidBend).
        public static float Bend(int level, float away) =>
            Math.Max(0, Math.Min(1, (away - BendFrom[level]) / (BendTo[level] - BendFrom[level])));

        /// The tile's triangles, without the squares under detailed chunks.
        /// covered(chunkX, chunkZ) says which those are; null keeps them all.
        /// Each square is split from its near corner to its far one, as the
        /// chunks are.
        public static void Triangles(Tile t, int chunkSize, Func<int, int, bool> covered, List<int> into)
        {
            into.Clear();
            for (int j = 0; j < Quads; j++)
                for (int i = 0; i < Quads; i++)
                {
                    if (covered != null && covered(Floor(t.Left + i * t.Step, chunkSize), Floor(t.Bottom + j * t.Step, chunkSize))) continue;
                    int a = j * Corners + i, b = a + Corners;
                    into.Add(a); into.Add(b); into.Add(b + 1);
                    into.Add(a); into.Add(b + 1); into.Add(a + 1);
                }
        }

        /// The edges of a tile whose neighbour is a finer tile. has(level, x, z)
        /// says which tiles are drawn.
        public static int Finer(Tile t, Func<int, int, int, bool> has)
        {
            if (t.Level == 0) return 0;
            int l = t.Level - 1, x = t.X * 2, z = t.Z * 2, edges = 0;
            if (has(l, x - 1, z) || has(l, x - 1, z + 1)) edges |= West;
            if (has(l, x + 2, z) || has(l, x + 2, z + 1)) edges |= East;
            if (has(l, x, z - 1) || has(l, x + 1, z - 1)) edges |= South;
            if (has(l, x, z + 2) || has(l, x + 1, z + 2)) edges |= North;
            return edges;
        }

        /// One post of a riser: a point on a chunk's edge, the height of the
        /// chunk there and of the distant land beside it.
        public struct Post
        {
            public float X, Z, Near, Far, SlopeX, SlopeZ;
            public int Biome;
        }

        /// The riser along one side of a chunk: size + 1 posts, or false where
        /// no tile lies beyond it. side is the edge of the chunk (West ...),
        /// heights the chunk's own, tileAt finds the tile over a cell's corner.
        public static bool Riser(int cx, int cz, int size, float[] heights, string land, int side,
            Func<float, float, Tile> tileAt, List<Post> into)
        {
            into.Clear();
            int left = cx * size, bottom = cz * size;
            bool alongX = side == South || side == North;
            float outX = left + (side == West ? -.5f : side == East ? size + .5f : size * .5f);
            float outZ = bottom + (side == South ? -.5f : side == North ? size + .5f : size * .5f);
            var t = tileAt(outX, outZ);
            if (t == null) return false;
            for (int k = 0; k <= size; k++)
            {
                int x = alongX ? k : side == West ? 0 : size, z = alongX ? (side == South ? 0 : size) : k;
                float along = alongX ? (left + x - t.Left) / (float)t.Step : (bottom + z - t.Bottom) / (float)t.Step;
                int at = Math.Min(Quads - 1, (int)Math.Floor(along));
                float f = along - at;
                int i = alongX ? at : (left + x - t.Left) / t.Step, j = alongX ? (bottom + z - t.Bottom) / t.Step : at;
                var a = At(t, i, j, 0);
                var b = At(t, alongX ? i + 1 : i, alongX ? j : j + 1, 0);
                into.Add(new Post
                {
                    X = left + x, Z = bottom + z, Near = heights[z * (size + 1) + x], Far = a.Y + (b.Y - a.Y) * f,
                    SlopeX = a.SlopeX + (b.SlopeX - a.SlopeX) * f, SlopeZ = a.SlopeZ + (b.SlopeZ - a.SlopeZ) * f,
                    Biome = land[z * (size + 1) + x] - '0',
                });
            }
            return true;
        }

        /// Ground this far under the sea holds a walker back (land.ts WADE).
        public const float Wade = .9005f;
        public static bool TooDeep(float height, float sea) => height < sea - Wade;

        public static int Floor(int cell, int size) => cell >= 0 ? cell / size : -((size - 1 - cell) / size);
    }
}
