using System;
using System.Collections.Generic;

namespace StaticVoid
{
    // The shape of distant buildings: the plain boxes the world server sends
    // (network/world/silhouette.ts) as faces to draw. The server chose every one
    // of them; this makes nothing up. Plain numbers and no Unity types, so
    // tools/world/FarBuiltCheck.cs runs it offline.
    //
    // A box is seven whole numbers: its low corner and its high one, in eighths
    // of a cell (x and z from the corner of what it came with, y from height 0),
    // then its colour's place in the list. It has a top and four sides; its
    // bottom is under the ground or over everybody's head.
    public static class FarBuilt
    {
        public const int Unit = 8, Numbers = 7, Corners = 20;
        const int Faces = 5;
        /// Most boxes one mesh holds, so its corners count in 16 bits.
        public const int Most = 65535 / Corners;
        /// How much of its colour each face keeps: the top, the two sides across
        /// x and the two across z, as the detailed blocks have it (StreamedWorld).
        public static readonly float[] Shade = { 1, .85f, .75f, .85f, .75f };

        // Each face's corners, clockwise from outside: which end of the box on x, y and z.
        static readonly int[] Ends =
        {
            0,1,0, 0,1,1, 1,1,1, 1,1,0, // top
            0,1,0, 0,0,0, 0,0,1, 0,1,1, // west
            0,1,1, 0,0,1, 1,0,1, 1,1,1, // north
            1,1,1, 1,0,1, 1,0,0, 1,1,0, // east
            1,1,0, 1,0,0, 0,0,0, 0,1,0, // south
        };

        public static int Count(int[] boxes) => boxes == null ? 0 : boxes.Length / Numbers;

        public static bool Valid(int[] colors, int[] boxes)
        {
            if (colors == null || boxes == null || boxes.Length % Numbers != 0 || Count(boxes) > Most) return false;
            for (int b = 0; b < boxes.Length; b += Numbers)
                if (boxes[b] >= boxes[b + 3] || boxes[b + 1] >= boxes[b + 4] || boxes[b + 2] >= boxes[b + 5] ||
                    boxes[b + 6] < 0 || boxes[b + 6] >= colors.Length) return false;
            return true;
        }

        /// Corner n (0 to 19) of a box, in cells, and the face it is on.
        public static void Corner(int[] boxes, int box, int n, out float x, out float y, out float z, out int face)
        {
            int b = box * Numbers, e = n * 3;
            face = n / 4;
            x = boxes[b + 3 * Ends[e]] / (float)Unit;
            y = boxes[b + 1 + 3 * Ends[e + 1]] / (float)Unit;
            z = boxes[b + 2 + 3 * Ends[e + 2]] / (float)Unit;
        }

        /// The chunk a box counts as part of, on one axis, from the corner its
        /// numbers start at (silhouette.ts chunkOf). A cell's middle is its whole
        /// number, so a chunk starts half a cell before its first.
        public static int Chunk(int low, int high, int corner, int chunkSize) =>
            FarMesh.Floor(FarMesh.Floor(low + high + Unit, 2 * Unit) + corner, chunkSize);

        /// The triangles of every box, without those over the chunks covered
        /// (chunkX, chunkZ) says are drawn in full; null keeps them all.
        public static void Triangles(int[] boxes, int left, int bottom, int chunkSize, Func<int, int, bool> covered, List<int> into)
        {
            into.Clear();
            for (int i = 0; i < Count(boxes); i++)
            {
                int b = i * Numbers;
                if (covered != null && covered(Chunk(boxes[b], boxes[b + 3], left, chunkSize), Chunk(boxes[b + 2], boxes[b + 5], bottom, chunkSize))) continue;
                for (int f = 0; f < Faces; f++)
                {
                    int a = i * Corners + f * 4;
                    into.Add(a); into.Add(a + 1); into.Add(a + 2);
                    into.Add(a); into.Add(a + 2); into.Add(a + 3);
                }
            }
        }
    }
}
