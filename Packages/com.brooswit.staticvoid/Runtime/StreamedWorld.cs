using System;
using System.Collections.Generic;
using UnityEngine;

namespace StaticVoid
{
    [Serializable] public sealed class WorldTile { public int id, x, z, turns; }
    [Serializable] public sealed class TileBox
    {
        public float width, depth, height, @base;
        public int rgb;
    }
    [Serializable] public sealed class TileDefinition
    {
        public int id, halfX, halfZ;
        public float solidHeight;
        public TileBox[] boxes;
    }
    [Serializable] public sealed class WorldCatalog
    {
        public int format;
        public TileDefinition[] definitions;
    }
    [Serializable] public sealed class ChunkData
    {
        public int format, cx, cz;
        public string roomId;
        public float[] heights;
        public string catalog;
        public WorldTile[] tiles;
    }

    // Receive only complete SDK frames; the server chooses all vertices,
    // placements, rotations and occupied dungeon tiles. No seed on this client.
    public sealed class StreamedWorld : MonoBehaviour
    {
        [Serializable] sealed class Frame
        {
            public string roomId;
            public int x, z;
            public ChunkData[] chunks;
        }

        public const int Size = 32;
        public Material surface;
        public event Action<ChunkData,Transform,IReadOnlyDictionary<int,TileDefinition>> Placed;
        private readonly Dictionary<int,TileDefinition> definitions = new Dictionary<int,TileDefinition>();
        private string catalogHash;

        public void Configure(TextAsset source)
        {
            if (catalogHash != null) throw new InvalidOperationException("Catalog already bound.");
            var data = JsonUtility.FromJson<WorldCatalog>(source.text);
            if (data.format != 2) throw new ArgumentException("Unknown world catalog version.");
            foreach (var item in data.definitions) definitions.Add(item.id,item);
            using (var sha = System.Security.Cryptography.SHA256.Create())
                catalogHash = BitConverter.ToString(sha.ComputeHash(source.bytes)).Replace("-", "").ToLowerInvariant();
        }
        public event Action<int,int> Positioned;
        // Keep ownership of the generated mesh, not a potentially reassigned sharedMesh.
        readonly Dictionary<Vector2Int,(GameObject tile, Mesh mesh)> cache =
            new Dictionary<Vector2Int,(GameObject, Mesh)>();
        // Heights of the resident chunks, so players and creatures stand on the ground.
        readonly Dictionary<Vector2Int,float[]> heights = new Dictionary<Vector2Int,float[]>();
        string room;

        // Match the module's half-open cells, including negative coordinates.
        static int ChunkAt(int cell) => (int)Math.Floor((double)cell / Size);

        string Rejection(Frame frame, Dictionary<Vector2Int,ChunkData> window)
        {
            const int limit = 9_999_800; // network/world/index.ts: confirmed position, not halo
            const int stride = Size + 1;
            if (string.IsNullOrEmpty(frame.roomId) || frame.chunks?.Length != 9 ||
                (room != null && room != frame.roomId) || catalogHash == null ||
                frame.x < -limit || frame.x > limit || frame.z < -limit || frame.z > limit)
                return "frame header";

            int cx = ChunkAt(frame.x), cz = ChunkAt(frame.z);
            var occupied = new HashSet<Vector2Int>();
            foreach (var chunk in frame.chunks)
            {
                if (chunk == null || chunk.format != 2 || chunk.roomId != frame.roomId ||
                    chunk.catalog != catalogHash || chunk.heights?.Length != stride*stride ||
                    chunk.tiles == null || chunk.tiles.Length > Size*Size ||
                    chunk.cx < cx-1 || chunk.cx > cx+1 || chunk.cz < cz-1 || chunk.cz > cz+1)
                    return "chunk " + chunk?.cx + "," + chunk?.cz + (chunk != null && chunk.catalog != catalogHash ? " catalog" : "");
                var key = new Vector2Int(chunk.cx,chunk.cz);
                if (window.ContainsKey(key)) return "duplicate chunk";
                window.Add(key,chunk);
                foreach (float h in chunk.heights)
                    if (float.IsNaN(h) || float.IsInfinity(h)) return "height";
                foreach (var p in chunk.tiles)
                    if (p == null || !definitions.ContainsKey(p.id) || p.turns < 0 || p.turns > 3 ||
                        ChunkAt(p.x) != chunk.cx || ChunkAt(p.z) != chunk.cz ||
                        !occupied.Add(new Vector2Int(p.x,p.z))) return "tile " + p?.id + " at " + p?.x + "," + p?.z;
            }

            // Nine unique in-range addresses cover the square. Check each seam once.
            foreach (var chunk in frame.chunks)
            {
                if (window.TryGetValue(new Vector2Int(chunk.cx+1,chunk.cz), out var east))
                    for (int z=0; z<=Size; z++)
                        if (chunk.heights[z*stride+Size] != east.heights[z*stride]) return "east seam";
                if (window.TryGetValue(new Vector2Int(chunk.cx,chunk.cz+1), out var north))
                    for (int x=0; x<=Size; x++)
                        if (chunk.heights[Size*stride+x] != north.heights[x]) return "north seam";
            }
            return null;
        }

        // One console line per change of outcome, so a browser log shows whether
        // the streamed world was drawn without a line for every frame.
        string reported;
        bool probed;
        void Report(string line)
        {
            if (line == reported) return;
            reported = line;
            Debug.Log(line);
        }

        public void ApplyWindow(string json)
        {
            // Missing position fields must not silently select the origin.
            var frame = new Frame { x = int.MinValue, z = int.MinValue };
            try { JsonUtility.FromJsonOverwrite(json,frame); }
            catch (ArgumentException) { Report("Static Void world window unreadable"); ClearWorld(""); return; }
            var window = new Dictionary<Vector2Int,ChunkData>(9);
            var rejection = Rejection(frame,window);
            if (rejection != null) { Report("Static Void world window rejected: " + rejection); ClearWorld(""); return; }
            room = frame.roomId;
            foreach (var key in new List<Vector2Int>(cache.Keys))
                if (!window.ContainsKey(key)) Retire(key);
            foreach (var chunk in frame.chunks)
            {
                var key = new Vector2Int(chunk.cx,chunk.cz);
                if (cache.ContainsKey(key)) continue;
                var tile = new GameObject("World " + key);
                tile.transform.SetParent(transform,false);
                tile.transform.localPosition = new Vector3(chunk.cx*Size,0,chunk.cz*Size);
                var mesh = Surface(chunk.heights);
                tile.AddComponent<MeshFilter>().sharedMesh = mesh;
                tile.AddComponent<MeshCollider>().sharedMesh = mesh;
                tile.AddComponent<MeshRenderer>().sharedMaterial = surface;
                foreach (var p in chunk.tiles)
                {
                    var d = definitions[p.id];
                    if (d.solidHeight <= 0) continue;
                    int x = p.x - chunk.cx*Size, z = p.z - chunk.cz*Size;
                    var y = chunk.heights[z*(Size+1)+x];
                    var box = tile.AddComponent<BoxCollider>();
                    box.center = new Vector3(x, y+(d.solidHeight-1)*.5f, z);
                    bool turn = (p.turns & 1) != 0;
                    box.size = new Vector3(2*(turn?d.halfZ:d.halfX)+1, d.solidHeight+1, 2*(turn?d.halfX:d.halfZ)+1);
                }
                cache.Add(key,(tile,mesh));
                heights.Add(key,chunk.heights);
                Placed?.Invoke(chunk,tile.transform,definitions);
            }
            Report("Static Void world drawn: " + cache.Count + " chunk meshes in room " + room);
            // Diagnostic: once, log what the cameras draw of this world.
            if (!probed) { probed = true; gameObject.AddComponent<StaticVoidRenderProbe>(); }
            Positioned?.Invoke(frame.x,frame.z);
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

        static Mesh Surface(float[] heights)
        {
            var points = new Vector3[heights.Length];
            var colors = new Color[points.Length];
            var triangles = new int[Size*Size*6];
            int n=0;
            for (int z=0; z<=Size; z++)
            for (int x=0; x<=Size; x++)
            {
                int i=z*(Size+1)+x;
                points[i] = new Vector3(x,heights[i],z);
                colors[i] = Color.Lerp(new Color(.11f,.32f,.41f),new Color(.53f,.72f,.49f),.48f+heights[i]*.15f);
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
            heights.Remove(key);
            if (owned.tile) owned.tile.SetActive(false);
            if (!Application.isPlaying)
            {
                if (owned.mesh) DestroyImmediate(owned.mesh);
                if (owned.tile) DestroyImmediate(owned.tile);
                return;
            }
            if (owned.mesh) Destroy(owned.mesh);
            if (owned.tile) Destroy(owned.tile);
        }

        public void ClearWorld(string unused)
        {
            foreach (var key in new List<Vector2Int>(cache.Keys)) Retire(key);
            room = null;
        }

        void OnDisable() { ClearWorld(""); }
    }
}
