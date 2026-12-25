using System.Collections.Generic;
using UnityEngine;

namespace StaticVoid
{
    // Draws the towns past the detailed ones from the boxes the world server
    // sends of what stands in them now (network/world/index.ts drawWorks), so a
    // half-built wall is half a wall from afar too. A work this player has block
    // by block (StreamedWorld.Works) is left out until it goes again. Display
    // only: no colliders, and nothing here is made up by the client.
    public sealed class DistantWorks : MonoBehaviour
    {
        const int BuildsPerFrame = 2;

        sealed class Drawn
        {
            public GameObject Object;
            public Mesh Mesh;
            public long Seed;
            // Its real blocks are on screen, from when they are whole till they go.
            public bool Near;
        }

        StaticVoidRoomSession session;
        StreamedWorld world;
        Material material;
        readonly Dictionary<string, Drawn> works = new Dictionary<string, Drawn>();
        readonly Dictionary<string, StaticVoidFarWork> waiting = new Dictionary<string, StaticVoidFarWork>();
        readonly List<string> some = new List<string>();
        static readonly List<int> triangles = new List<int>();

        internal void Bind(StaticVoidRoomSession source, StreamedWorld target, Material built)
        {
            session = source;
            world = target;
            material = built;
            session.DistantWorksChanged += Changed;
        }

        void OnDestroy()
        {
            if (session != null) session.DistantWorksChanged -= Changed;
            foreach (var w in works.Values) Drop(w);
            works.Clear();
        }

        void Changed(StaticVoidFarWorksFrame frame)
        {
            if (material == null) return;
            var keep = new HashSet<string>(frame.keys);
            some.Clear();
            foreach (var key in works.Keys) if (!keep.Contains(key)) some.Add(key);
            foreach (var key in some) { Drop(works[key]); works.Remove(key); }
            some.Clear();
            foreach (var key in waiting.Keys) if (!keep.Contains(key)) some.Add(key);
            foreach (var key in some) waiting.Remove(key);
            foreach (var row in frame.add)
            {
                if (row == null || row.work == null || string.IsNullOrEmpty(row.key)) continue;
                if (row.work.format != 1 || !FarBuilt.Valid(row.work.colors, row.work.boxes))
                {
                    Debug.LogWarning("Distant work refused: " + row.key);
                    continue;
                }
                waiting[row.key] = row.work;
            }
        }

        void Update()
        {
            if (world == null) return;
            for (int n = 0; n < BuildsPerFrame && waiting.Count > 0; n++)
            {
                string next = null;
                foreach (var key in waiting.Keys) { next = key; break; }
                Build(next, waiting[next]);
                waiting.Remove(next);
            }
            foreach (var pair in works)
            {
                var w = pair.Value;
                w.Near = w.Near ? world.Near(pair.Key) : world.Whole(pair.Key);
                bool on = !w.Near && w.Seed == world.Seed;
                if (w.Object.activeSelf != on) w.Object.SetActive(on);
            }
        }

        // The new picture takes the old one's place in the same frame.
        void Build(string key, StaticVoidFarWork work)
        {
            long began = Probes.Begin();
            if (!works.TryGetValue(key, out var drawn))
            {
                drawn = new Drawn { Object = new GameObject("Distant work " + key) };
                drawn.Object.SetActive(false);
                drawn.Object.transform.SetParent(transform, false);
                works.Add(key, drawn);
            }
            var mesh = DistantLand.BuiltMesh(work.colors, work.boxes);
            FarBuilt.Triangles(work.boxes, work.x, work.z, StreamedWorld.Size, null, triangles);
            mesh.SetTriangles(triangles, 0);
            mesh.RecalculateBounds();
            if (drawn.Mesh == null) DistantLand.Renderer(drawn.Object, mesh, material);
            else
            {
                drawn.Object.GetComponent<MeshFilter>().sharedMesh = mesh;
                Destroy(drawn.Mesh);
            }
            drawn.Mesh = mesh;
            drawn.Seed = work.seed;
            drawn.Object.transform.localPosition = new Vector3(work.x, 0, work.z);
            Probes.End(Probe.WorldFarMesh, began);
        }

        static void Drop(Drawn drawn)
        {
            if (drawn.Mesh != null) Destroy(drawn.Mesh);
            if (drawn.Object != null) Destroy(drawn.Object);
        }
    }
}
