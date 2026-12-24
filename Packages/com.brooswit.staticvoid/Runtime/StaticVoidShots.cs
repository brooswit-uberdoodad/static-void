using System;
using System.Collections.Generic;
using UnityEngine;

namespace StaticVoid
{
    /// A drawn shot that poses itself, in place of being moved along its
    /// path and hidden when it stops: put a component that implements it on
    /// what CreateShotFor or CreateShot returns. Each frame it gets its row,
    /// where the shot left and where it is now (world space), its direction
    /// of travel, whether it still flies (false once it stopped, unless it
    /// stuck) and how long since it left, in seconds, so it can fade where it
    /// stopped. It is never deactivated for it; it is destroyed when its row
    /// goes.
    public interface IStaticVoidShotView
    {
        void Fly(StaticVoidShotState row, Vector3 from, Vector3 at, Vector3 along, bool flying, double seconds);
    }

    /// Draws the room's shots (arrows and melee crescents) from the server's
    /// rows: each one flies its launch path from when it was first seen
    /// (ShotFlight), so the server sends a row only when a shot starts, stops
    /// or hits. One world cell is one Unity unit. A shot uses what the game's
    /// CreateShotFor or CreateShot draws, else the character set's model
    /// "shot_" + kind when Install was given one, pointing along +z, else a
    /// thin box; a melee crescent (kind "crescent") falls back to
    /// StaticVoidCrescentView. What a shot leaves where it stopped is a row
    /// too, of its own kind and with no velocity, there until it is spent.
    /// The menus add one per session.
    public sealed class StaticVoidShots : MonoBehaviour
    {
        public StaticVoidRoomSession session;
        public StreamedWorld world;
        /// Optional: draws a shot of a kind (say "arrow"), pointing along +z,
        /// in place of the default; null falls back to it.
        public static Func<string, GameObject> CreateShot;
        /// Optional, asked before CreateShot: draws a shot from its whole row
        /// (its owner, where it left and its velocity), say a melee crescent
        /// that takes its arc from its owner's swing row. Null, or a null
        /// result, falls back to CreateShot.
        public static Func<StaticVoidShotState, GameObject> CreateShotFor;
        /// The owner identity and kind of a shot that has just been released
        /// in the room (StaticVoidCharacterDriver plays the release from it).
        public static event Action<string, string> Released;
        /// The shortest time a melee crescent takes to draw from leaving the
        /// hand to its stop, in seconds: a cut whose crescent covers its reach
        /// in one server tick, or stops point-blank, still visibly launches
        /// and travels instead of flashing at its end. Display only; hits stay
        /// the server's.
        public static float MinimumLaunchSeconds = .09f;

        sealed class Drawn { public StaticVoidShotState row; public double origin; public GameObject shape; public IStaticVoidShotView view; public bool launches; }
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
            var let = new HashSet<(string, string, double, double, double)>();
            foreach (var row in rows)
            {
                if (string.IsNullOrEmpty(row.id)) continue;
                present.Add(row.id);
                if (drawn.TryGetValue(row.id, out var d)) { d.row = row; continue; }
                // A melee crescent always launches from the hand when the room
                // was already showing, even if its first row already says it
                // stopped; one that was over before the view joined isn't drawn.
                bool launches = row.kind == StaticVoidCrescentView.Kind;
                var shape = !launches || ShotFlight.Launches(primed, row.stopped) ? Shape(row) : null;
                drawn.Add(row.id, new Drawn { row = row, shape = shape, launches = launches,
                    origin = launches ? ShotFlight.LaunchOrigin(now) : ShotFlight.Origin(now, row.stopped),
                    view = shape != null ? shape.GetComponent<IStaticVoidShotView>() : null });
                if (ShotFlight.Released(primed, row.stopped, row.vx != 0 || row.vy != 0 || row.vz != 0) &&
                    ShotFlight.First(let, row.owner, row.kind, row.x, row.y, row.z)) Released?.Invoke(row.owner, row.kind);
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
                var flown = d.launches ? ShotFlight.LaunchTime(now - d.origin, r.stopped, r.until, MinimumLaunchSeconds) : now - d.origin;
                var pose = ShotFlight.Pose(r.x, r.y, r.z, r.vx, r.vy, r.vz, r.gravity, r.stopped, r.stuck, flown, r.until);
                var at = new Vector3((float)pose.x, (float)pose.y, (float)pose.z);
                var along = new Vector3((float)pose.dx, (float)pose.dy, (float)pose.dz);
                if (space != null) { at = space.TransformPoint(at); along = space.TransformDirection(along); }
                if (d.view != null)
                {
                    // It poses, shows and hides itself, from where it left.
                    var from = new Vector3((float)r.x, (float)r.y, (float)r.z);
                    if (space != null) from = space.TransformPoint(from);
                    d.view.Fly(r, from, at, along, pose.shown, now - d.origin);
                    continue;
                }
                if (d.shape.activeSelf != pose.shown) d.shape.SetActive(pose.shown);
                if (!pose.shown) continue;
                d.shape.transform.position = at;
                if (along.sqrMagnitude > 1e-8f) d.shape.transform.rotation = Quaternion.LookRotation(along);
            }
        }

        GameObject Shape(StaticVoidShotState row)
        {
            var kind = row.kind;
            var made = CreateShotFor?.Invoke(row);
            if (made == null) made = CreateShot?.Invoke(kind);
            if (made == null && kind == StaticVoidCrescentView.Kind)
                made = StaticVoidCrescentView.Create(session, row);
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
            // A view that poses itself shows itself too.
            if (made.GetComponent<IStaticVoidShotView>() == null) made.SetActive(false);
            return made;
        }
    }
}
