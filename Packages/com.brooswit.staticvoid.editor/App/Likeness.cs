using System;
using StaticVoid.Authoring;
using UnityEngine;
using Object = UnityEngine.Object;

namespace StaticVoid.EditorApp
{
    /// A record as the game shows it: what the engine makes of it stands on a
    /// stage of its own, and a camera looks at that. It can be turned by
    /// dragging. A kind of picture says what stands there (TileView, LookView).
    public abstract class Likeness : IView, IDisposable
    {
        const float Lens = 30;
        readonly string name;
        readonly int layer;
        readonly float front, above;
        readonly GameObject stage;
        readonly Camera eye;
        GameObject world;
        RenderTexture picture;
        string shown, wanted, which, problem;
        Bounds all;
        int across, down;
        float turn, lean, fromTurn, fromLean, fromX, fromY;
        bool stale, there;
        protected readonly Material Material;
        /// Whether what stands there moves by itself, so that each picture is another.
        protected bool Moves;

        /// layer: each kind has one, as they stand in the same place. front, above: from where it is seen at first.
        protected Likeness(Transform parent, Material material, string name, int layer, float front, float above)
        {
            Material = material;
            this.name = name;
            this.layer = layer;
            this.front = front;
            this.above = above;
            stage = new GameObject(name);
            stage.transform.SetParent(parent, false);
            var at = new GameObject("Eye");
            at.transform.SetParent(stage.transform, false);
            eye = at.AddComponent<Camera>();
            // It draws when it is told to, into its picture only.
            eye.enabled = false;
            eye.clearFlags = CameraClearFlags.SolidColor;
            eye.backgroundColor = new Color(.42f, .5f, .58f);
            eye.cullingMask = 1 << layer;
            eye.fieldOfView = Lens;
            eye.nearClipPlane = .05f;
            eye.farClipPlane = 200;
        }

        /// Everything that the picture of a record comes from, as one text, or null for one that has none. key: which it is.
        protected abstract string Of(EditorScreen screen, ResourceRecord r, out string key);
        /// Puts it into the world, which is empty, by that text. Gives where it is, or null for what the engine can't draw.
        protected abstract Bounds? Build(GameObject world, string what);
        /// What is below the picture.
        protected abstract string Says { get; }

        // ---- in the window

        public float Tall(EditorScreen screen, ResourceRecord r, string[] path, float width) => Of(screen, r, out _) == null ? 0 : 22 + High(width) + 22;
        static float High(float width) => Mathf.Min(300, width * .75f);

        public void Draw(EditorScreen screen, Box box, ResourceRecord r, string[] path)
        {
            var c = screen.C;
            if (!(c.S is ImguiSurface s)) return;
            c.Line(box.Top(22, out var rest), "In the game", Look.Small, Look.Off);
            var pane = rest.Top(High(box.W), out rest);
            string now = Of(screen, r, out string key);
            there = true;
            if (now != wanted)
            {
                if (key != which) { turn = front; lean = above; }
                wanted = now;
                which = key;
                stale = true;
            }
            int w = Mathf.Max(1, Mathf.RoundToInt(pane.W * s.Scale)), h = Mathf.Max(1, Mathf.RoundToInt(pane.H * s.Scale));
            if (w != across || h != down) { across = w; down = h; stale = true; }

            if (c.Down(name, pane)) { fromTurn = turn; fromLean = lean; fromX = c.Pointer.X; fromY = c.Pointer.Y; }
            if (c.Drags(name))
            {
                float t = fromTurn + (c.Pointer.X - fromX) * .5f, l = Mathf.Clamp(fromLean + (c.Pointer.Y - fromY) * .5f, 2, 89);
                if (t != turn || l != lean) { turn = t; lean = l; stale = true; }
            }
            // The last one, until the next frame has another.
            if (problem == null && picture != null) s.Picture(pane, picture); else s.Fill(pane, Look.Back);
            c.Frame(pane, Look.Line);
            if (problem != null) c.Words(pane.X + 12, pane.Y + 12, pane.W - 24, problem, Look.Text, Look.Dim);
            c.Line(rest.Top(22, out _), Says, Look.Small, Look.Dim);
        }

        // ---- between passes

        /// Draws it if anything about it is new. For Update, as a camera can't draw while the window does.
        public void Render()
        {
            // What moves does so only for whoever looks at it. Else all of it rests, and goes on from there when it is
            // seen again. What doesn't move does nothing anyway, and the engine's world would forget its ground.
            bool seen = there;
            there = false;
            if (Moves && world.activeSelf != seen) world.SetActive(seen);
            if (!stale && !(Moves && seen) || wanted == null || across == 0) return;
            stale = false;
            if (wanted != shown) { shown = wanted; Build(); }
            if (problem != null) return;
            if (picture == null || picture.width != across || picture.height != down)
            {
                Drop(picture);
                picture = new RenderTexture(across, down, 24) { antiAliasing = 4, name = name };
                eye.targetTexture = picture;
            }
            var way = Quaternion.Euler(lean, turn, 0);
            // All of it, whichever way it is turned, also where the picture is narrower than it is high.
            float half = Lens / 2 * Mathf.Deg2Rad, narrow = Mathf.Atan(Mathf.Tan(half) * Mathf.Min(1, (float)across / down));
            eye.aspect = (float)across / down;
            eye.transform.rotation = way;
            eye.transform.position = all.center - way * Vector3.forward * (Mathf.Max(.1f, all.extents.magnitude) / Mathf.Sin(narrow) * 1.05f);
            eye.Render();
        }

        void Build()
        {
            if (world != null)
            {
                // Now, and not after this frame, when it is destroyed.
                world.SetActive(false);
                Object.Destroy(world);
            }
            problem = null;
            Moves = false;
            world = new GameObject("World");
            world.transform.SetParent(stage.transform, false);
            Bounds? where = null;
            try { where = Build(world, shown); }
            // Half of an edit can be anything, and the form says what is wrong with it.
            catch (Exception e) { Debug.LogWarning(name + ": " + e); }
            if (where == null) { problem = "The engine can't draw it as it is now."; world.SetActive(false); return; }
            all = where.Value;
            foreach (var r in world.GetComponentsInChildren<MeshRenderer>()) r.gameObject.layer = layer;
        }
        /// What several drawn things take up together, or null for none.
        protected static Bounds? Around(GameObject world)
        {
            Bounds? all = null;
            foreach (var r in world.GetComponentsInChildren<MeshRenderer>())
            {
                if (!r.enabled) continue;
                var b = r.bounds;
                if (all != null) b.Encapsulate(all.Value);
                all = b;
            }
            return all;
        }
        static void Drop(RenderTexture t) { if (t != null) { t.Release(); Object.Destroy(t); } }
        public virtual void Dispose() { Drop(picture); picture = null; Object.Destroy(stage); }
    }
}
