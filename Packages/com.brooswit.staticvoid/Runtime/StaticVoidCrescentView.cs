using System;
using UnityEngine;

namespace StaticVoid
{
    /// The default look of a melee crescent (kind "crescent", network/world
    /// sweep.ts): a thin upright ribbon on its swing's arc (its owner's swing
    /// row, else 60 degrees around its travel) at the distance it has
    /// travelled, so what is drawn is the projectile the server flies. Once
    /// it stops it fades where it stopped. A game draws its own through
    /// StaticVoidShots.CreateShotFor or CreateShot.
    public sealed class StaticVoidCrescentView : MonoBehaviour, IStaticVoidShotView
    {
        public const string Kind = "crescent";
        const int Segments = 16;
        const float Height = .18f, FadeSeconds = .15f, DefaultArc = 60;

        public float arc = DefaultArc;
        Mesh mesh;
        MeshRenderer shown;
        double stoppedAt = -1;

        public static GameObject Create(StaticVoidRoomSession session, StaticVoidShotState row)
        {
            var made = new GameObject();
            var view = made.AddComponent<StaticVoidCrescentView>();
            view.arc = ArcOf(session, row.owner);
            view.mesh = new Mesh { name = "crescent" };
            view.mesh.MarkDynamic();
            made.AddComponent<MeshFilter>().sharedMesh = view.mesh;
            view.shown = made.AddComponent<MeshRenderer>();
            view.shown.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            view.shown.receiveShadows = false;
            var flat = Resources.Load<Material>("StaticVoidFloor");
            if (flat != null) view.shown.sharedMaterial = flat;
            return made;
        }

        // The owner's latest swing row is the crescent's swing: the server
        // writes it as the crescent leaves.
        static float ArcOf(StaticVoidRoomSession session, string owner)
        {
            if (session?.Swings == null || string.IsNullOrEmpty(owner)) return DefaultArc;
            foreach (var w in session.Swings)
                if (w.identity == owner && w.arc > 0) return (float)w.arc;
            return DefaultArc;
        }

        void OnDestroy() { if (mesh != null) Destroy(mesh); }

        public void Fly(StaticVoidShotState row, Vector3 from, Vector3 at, Vector3 along, bool flying, double seconds)
        {
            if (!flying && stoppedAt < 0) stoppedAt = seconds;
            float fade = flying ? 1 : 1 - (float)((seconds - stoppedAt) / FadeSeconds);
            if (fade <= 0) { if (shown.enabled) shown.enabled = false; return; }
            shown.enabled = true;
            var forward = new Vector3(along.x, 0, along.z);
            if (forward.sqrMagnitude < 1e-8f) forward = Vector3.forward;
            forward.Normalize();
            var right = new Vector3(forward.z, 0, -forward.x);
            var offset = at - from;
            float radius = Mathf.Max(.05f, new Vector2(offset.x, offset.z).magnitude);
            transform.SetPositionAndRotation(from, Quaternion.identity);
            var vertices = new Vector3[(Segments + 1) * 2];
            var colors = new Color[vertices.Length];
            var triangles = new int[Segments * 6];
            var tint = new Color(1f, .95f, .8f, fade);
            for (int i = 0; i <= Segments; i++)
            {
                float a = (-arc / 2 + arc * i / Segments) * Mathf.Deg2Rad;
                var dir = forward * Mathf.Cos(a) + right * Mathf.Sin(a);
                float taper = Mathf.Sin(Mathf.PI * i / Segments);
                var y = Vector3.up * offset.y;
                vertices[i * 2] = dir * radius + y - Vector3.up * (Height * .5f * taper);
                vertices[i * 2 + 1] = dir * radius + y + Vector3.up * (Height * .5f * taper);
                colors[i * 2] = colors[i * 2 + 1] = tint;
                if (i == 0) continue;
                int v = (i - 1) * 2, k = (i - 1) * 6;
                triangles[k] = v; triangles[k + 1] = v + 2; triangles[k + 2] = v + 1;
                triangles[k + 3] = v + 1; triangles[k + 4] = v + 2; triangles[k + 5] = v + 3;
            }
            mesh.Clear();
            mesh.vertices = vertices;
            mesh.colors = colors;
            mesh.triangles = triangles;
            mesh.RecalculateBounds();
        }
    }
}
