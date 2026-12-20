using System;
using System.Collections.Generic;
using UnityEngine;

namespace StaticVoid
{
    /// Draws the room's shots (arrows) from the server's rows: each one flies
    /// its launch path from when it was first seen (ShotFlight), so the
    /// server sends a row only when a shot starts, stops or hits. One world
    /// cell is one Unity unit. A shot uses the character set's model
    /// "shot_" + kind when Install was given one, pointing along +z, else a
    /// thin box. The menus add one per session.
    public sealed class StaticVoidShots : MonoBehaviour
    {
        public StaticVoidRoomSession session;
        public StreamedWorld world;
        /// Optional: draws a shot of a kind (say "arrow"), pointing along +z,
        /// in place of the default; null falls back to it.
        public static Func<string, GameObject> CreateShot;
        /// The owner identity and kind of a shot that has just been released
        /// in the room (StaticVoidCharacterDriver plays the release from it).
        public static event Action<string, string> Released;

        sealed class Drawn { public StaticVoidShotState row; public double origin; public GameObject shape; }
        readonly Dictionary<string, Drawn> drawn = new Dictionary<string, Drawn>();
        string primedRoom;

        void Start()
        {
            if (session == null) { enabled = false; return; }
            session.ShotsChanged += Apply;
            Apply(new StaticVoidShotFrame { roomId = session.RoomId, rows = session.Shots });
        }

        void OnDestroy()
        {
            if (session != null) session.ShotsChanged -= Apply;
            foreach (var d in drawn.Values) if (d.shape != null) Destroy(d.shape);
            drawn.Clear();
        }

        void Apply(StaticVoidShotFrame frame)
        {
            var now = (double)Time.time;
            var rows = frame?.rows ?? Array.Empty<StaticVoidShotState>();
            bool primed = frame != null && !string.IsNullOrEmpty(frame.roomId) && frame.roomId == primedRoom && session.IsConnected;
            var present = new HashSet<string>();
            foreach (var row in rows)
            {
                if (string.IsNullOrEmpty(row.id)) continue;
                present.Add(row.id);
                if (drawn.TryGetValue(row.id, out var d)) { d.row = row; continue; }
                drawn.Add(row.id, new Drawn { row = row, origin = ShotFlight.Origin(now, row.stopped), shape = Shape(row.kind) });
                if (ShotFlight.Released(primed, row.stopped)) Released?.Invoke(row.owner, row.kind);
            }
            var gone = new List<string>();
            foreach (var pair in drawn) if (!present.Contains(pair.Key)) gone.Add(pair.Key);
            foreach (var key in gone) { if (drawn[key].shape != null) Destroy(drawn[key].shape); drawn.Remove(key); }
            primedRoom = session.IsConnected ? frame?.roomId : null;
        }

        void Update()
        {
            if (drawn.Count == 0) return;
            var now = (double)Time.time;
            var space = world != null ? world.transform : null;
            foreach (var d in drawn.Values)
            {
                if (d.shape == null) continue;
                var r = d.row;
                var pose = ShotFlight.Pose(r.x, r.y, r.z, r.vx, r.vy, r.vz, r.gravity, r.stopped, r.stuck, now - d.origin);
                if (d.shape.activeSelf != pose.shown) d.shape.SetActive(pose.shown);
                if (!pose.shown) continue;
                var at = new Vector3((float)pose.x, (float)pose.y, (float)pose.z);
                var along = new Vector3((float)pose.dx, (float)pose.dy, (float)pose.dz);
                if (space != null) { at = space.TransformPoint(at); along = space.TransformDirection(along); }
                d.shape.transform.position = at;
                if (along.sqrMagnitude > 1e-8f) d.shape.transform.rotation = Quaternion.LookRotation(along);
            }
        }

        GameObject Shape(string kind)
        {
            var made = CreateShot?.Invoke(kind);
            if (made == null)
            {
                var library = StaticVoidCharacters.Library;
                var mesh = library?.Mesh("shot_" + kind);
                if (mesh != null)
                {
                    made = new GameObject();
                    made.AddComponent<MeshFilter>().sharedMesh = mesh;
                    made.AddComponent<MeshRenderer>().sharedMaterial = library.material;
                }
            }
            if (made == null)
            {
                made = GameObject.CreatePrimitive(PrimitiveType.Cube);
                Destroy(made.GetComponent<Collider>());
                made.transform.localScale = new Vector3(.04f, .04f, .6f);
                var flat = Resources.Load<Material>("StaticVoidFloor");
                if (flat != null)
                {
                    var renderer = made.GetComponent<MeshRenderer>();
                    renderer.sharedMaterial = flat;
                    var tint = new MaterialPropertyBlock();
                    tint.SetColor("_Color", new Color(.55f, .4f, .25f, 1f));
                    renderer.SetPropertyBlock(tint);
                }
            }
            made.name = "Static Void Shot " + kind;
            made.transform.SetParent(transform, true);
            made.SetActive(false);
            return made;
        }
    }
}
