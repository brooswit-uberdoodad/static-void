using System.Collections.Generic;
using UnityEngine;

namespace StaticVoid.Samples
{
    // One mesh per loaded owner. No GameObjects per tile or per leaf.
    public sealed class SurveyMesh
    {
        private readonly List<Vector3> points = new List<Vector3>();
        private readonly List<Color> tints = new List<Color>();
        private readonly List<int> indices = new List<int>();

        public static Mesh Build(ChunkData chunk, IReadOnlyDictionary<int,TileDefinition> definitions)
        {
            var b = new SurveyMesh();
            const int size = StreamedWorld.Size;
            foreach (var p in chunk.tiles)
            {
                int x = p.x - chunk.cx*size, z = p.z - chunk.cz*size;
                float y = chunk.heights[z*(size+1)+x];
                bool turn = (p.turns & 1) != 0;
                foreach (var box in definitions[p.id].boxes)
                {
                    var color = new Color32((byte)(box.rgb>>16),(byte)(box.rgb>>8),(byte)box.rgb,255);
                    b.Box(new Vector3(x,y+box.@base,z), turn?box.depth:box.width,
                          turn?box.width:box.depth, box.height, color);
                }
            }
            if (b.points.Count == 0) return null;
            var mesh = new Mesh { name = "Landmarks" };
            mesh.SetVertices(b.points);
            mesh.SetColors(b.tints);
            mesh.SetTriangles(b.indices, 0);
            return mesh;
        }

        void Box(Vector3 at, float width, float depth, float height, Color color)
        {
            var dx = Vector3.right * (width / 2);
            var dz = Vector3.forward * (depth / 2);
            var top = at + Vector3.up * height;
            var down = Vector3.down * height;
            var a = top - dx - dz;
            var b = top - dx + dz;
            var c = top + dx + dz;
            var d = top + dx - dz;
            Quad(a,b,c,d,color);
            Quad(a,a+down,b+down,b,color*.7f);
            Quad(b,b+down,c+down,c,color*.8f);
            Quad(c,c+down,d+down,d,color*.6f);
            Quad(d,d+down,a+down,a,color*.55f);
        }

        void Quad(Vector3 a, Vector3 b, Vector3 c, Vector3 d, Color color)
        {
            int i = points.Count;
            points.Add(a); points.Add(b); points.Add(c); points.Add(d);
            for (int v = 0; v < 4; v++) tints.Add(color);
            indices.Add(i); indices.Add(i+1); indices.Add(i+2);
            indices.Add(i); indices.Add(i+2); indices.Add(i+3);
        }
    }
}
