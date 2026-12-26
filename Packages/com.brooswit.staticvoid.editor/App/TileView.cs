using System;
using System.Globalization;
using System.Text;
using StaticVoid.Authoring;
using UnityEngine;
using Object = UnityEngine.Object;

namespace StaticVoid.EditorApp
{
    /// A tile as the game shows it. The engine's own StreamedWorld gets a world
    /// of nothing but this one, as it is in the form now, and a camera looks at
    /// it. It can be turned by dragging. A flat tile has no picture here: the
    /// engine leaves drawing those to the game.
    public sealed class TileView : IView, IDisposable
    {
        const float Lens = 30;
        readonly Material material;
        readonly GameObject stage;
        readonly Camera eye;
        GameObject world;
        RenderTexture picture;
        Renderer drawn;
        string shown, wanted, problem;
        int id, across, down;
        float turn, lean, fromTurn, fromLean, fromX, fromY;
        bool stale;

        public TileView(Transform parent, Material material)
        {
            this.material = material;
            stage = new GameObject("Tile picture");
            stage.transform.SetParent(parent, false);
            var at = new GameObject("Eye");
            at.transform.SetParent(stage.transform, false);
            eye = at.AddComponent<Camera>();
            // It draws when it is told to, into its picture only.
            eye.enabled = false;
            eye.clearFlags = CameraClearFlags.SolidColor;
            eye.backgroundColor = new Color(.42f, .5f, .58f);
            eye.fieldOfView = Lens;
            eye.nearClipPlane = .05f;
            eye.farClipPlane = 200;
            Straight();
        }
        void Straight() { turn = -30; lean = 25; }

        // ---- in the window

        static string Shape(ResourceRecord r) => r.Node.Kind == JsonKind.Object && r.Node["shape"] != null && r.Node["shape"].Kind == JsonKind.String ? r.Node["shape"].Text : "";
        public float Tall(EditorScreen screen, ResourceRecord r, string[] path, float width) => Shape(r) == "" ? 0 : 22 + High(width) + 22;
        static float High(float width) => Mathf.Min(300, width * .75f);

        public void Draw(EditorScreen screen, Box box, ResourceRecord r, string[] path)
        {
            var c = screen.C;
            if (!(c.S is ImguiSurface s)) return;
            c.Line(box.Top(22, out var rest), "In the game", Look.Small, Look.Off);
            var pane = rest.Top(High(box.W), out rest);
            string raw = screen.Data.TextOf(r.File).Substring(r.Node.Start, r.Node.End - r.Node.Start);
            if (raw != wanted)
            {
                bool other = !(r.Node["id"] != null && r.Node["id"].TryNumber(out double n) && n == id);
                wanted = raw;
                id = r.Node["id"] != null && r.Node["id"].TryNumber(out n) ? (int)n : 0;
                if (other) Straight();
                stale = true;
            }
            int w = Mathf.Max(1, Mathf.RoundToInt(pane.W * s.Scale)), h = Mathf.Max(1, Mathf.RoundToInt(pane.H * s.Scale));
            if (w != across || h != down) { across = w; down = h; stale = true; }

            if (c.Down("tile picture", pane)) { fromTurn = turn; fromLean = lean; fromX = c.Pointer.X; fromY = c.Pointer.Y; }
            if (c.Drags("tile picture"))
            {
                float t = fromTurn + (c.Pointer.X - fromX) * .5f, l = Mathf.Clamp(fromLean + (c.Pointer.Y - fromY) * .5f, 2, 89);
                if (t != turn || l != lean) { turn = t; lean = l; stale = true; }
            }
            // The last one, until the next frame has another.
            if (problem == null && picture != null) s.Picture(pane, picture); else s.Fill(pane, Look.Back);
            c.Frame(pane, Look.Line);
            if (problem != null) c.Words(pane.X + 12, pane.Y + 12, pane.W - 24, problem, Look.Text, Look.Dim);
            c.Line(rest.Top(22, out _), "Drag to turn it. The game's own materials aren't here.", Look.Small, Look.Dim);
        }

        // ---- between passes

        /// Draws it if anything about it is new. For Update, as a camera can't draw while the window does.
        public void Render()
        {
            if (!stale || wanted == null || across == 0) return;
            stale = false;
            if (wanted != shown) { shown = wanted; Build(); }
            if (drawn == null) return;
            if (picture == null || picture.width != across || picture.height != down)
            {
                Drop(picture);
                picture = new RenderTexture(across, down, 24) { antiAliasing = 4, name = "Tile picture" };
                eye.targetTexture = picture;
            }
            var all = drawn.bounds;
            var way = Quaternion.Euler(lean, turn, 0);
            // All of it, whichever way it is turned, also where the picture is narrower than it is high.
            float half = Lens / 2 * Mathf.Deg2Rad, narrow = Mathf.Atan(Mathf.Tan(half) * Mathf.Min(1, (float)across / down));
            eye.aspect = (float)across / down;
            eye.transform.rotation = way;
            eye.transform.position = all.center - way * Vector3.forward * (Mathf.Max(.3f, all.extents.magnitude) / Mathf.Sin(narrow) * 1.05f);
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
            drawn = null;
            problem = null;
            world = new GameObject("World");
            world.transform.SetParent(stage.transform, false);
            var streamed = world.AddComponent<StreamedWorld>();
            streamed.surface = material;
            try
            {
                var catalog = new TextAsset(Catalog(shown));
                streamed.Configure(catalog);
                streamed.ApplyWindow(Frame(Hash(catalog.bytes), id, shape: new JsonText(shown).Root["shape"].Text));
                foreach (var r in world.GetComponentsInChildren<MeshRenderer>()) if (r.gameObject.name == "Cubes") drawn = r;
            }
            // Half of an edit can be anything, and the form says what is wrong with it.
            catch (Exception e) { Debug.LogWarning("Tile picture: " + e); }
            if (drawn == null) { problem = "The engine can't draw it as it is now."; world.SetActive(false); }
        }
        static void Drop(RenderTexture t) { if (t != null) { t.Release(); Object.Destroy(t); } }
        public void Dispose() { Drop(picture); picture = null; Object.Destroy(stage); }

        // ---- the world it stands in, as the world server would send it

        const int Middle = StreamedWorld.Size / 2;
        public static string Catalog(string tile) => "{\"format\":2,\"definitions\":[" + tile + "]}";
        public static string Hash(byte[] catalog)
        {
            using (var sha = System.Security.Cryptography.SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(catalog)).Replace("-", "").ToLowerInvariant();
        }
        /// Level ground with one of it in the middle. A floor lies in the ground, so it goes a block higher to be seen.
        public static string Frame(string catalog, int id, string shape)
        {
            string heights = string.Join(",", System.Linq.Enumerable.Repeat("0", (StreamedWorld.Size + 1) * (StreamedWorld.Size + 1)));
            var s = new StringBuilder("{\"roomId\":\"tile\",\"x\":").Append(Middle).Append(",\"z\":").Append(Middle).Append(",\"chunks\":[");
            for (int cz = -1; cz <= 1; cz++)
                for (int cx = -1; cx <= 1; cx++)
                {
                    if (cx != -1 || cz != -1) s.Append(',');
                    s.Append("{\"format\":2,\"roomId\":\"tile\",\"catalog\":\"").Append(catalog).Append("\",\"seed\":0,\"cx\":").Append(cx).Append(",\"cz\":").Append(cz)
                        .Append(",\"heights\":[").Append(heights).Append("],\"tiles\":[],\"cubes\":[");
                    if (cx == 0 && cz == 0)
                        s.Append("{\"id\":").Append(id.ToString(CultureInfo.InvariantCulture)).Append(",\"x\":").Append(Middle).Append(",\"y\":").Append(shape == "floor" ? 1 : 0).Append(",\"z\":").Append(Middle).Append(",\"turns\":0}");
                    s.Append("]}");
                }
            return s.Append("]}").ToString();
        }
    }
}
