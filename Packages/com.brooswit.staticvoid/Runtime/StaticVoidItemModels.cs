using System.Collections.Generic;
using UnityEngine;

namespace StaticVoid
{
    /// Items drawn from a game's own voxel art (the character set installed
    /// with StaticVoidCharacters): the model an item is held as, or the models
    /// it puts on the body, as one object for the ground, and a picture of it
    /// for inventory slots. Display only: which items exist, where they lie
    /// and who has them stay the server's. Without a character set, or for an
    /// item the set has no art for, every call here returns null and the
    /// inventory keeps its block and colour swatch.
    public static class StaticVoidItemModels
    {
        /// Thumbnails render on this layer, with their own camera, out of view.
        public const int ThumbnailLayer = 30;
        public const int ThumbnailSize = 128;
        /// Space between the models of one item (two boots), in voxels.
        const float GapVoxels = 1f;

        /// A new object showing an item, centred on the middle of its art, with
        /// the art's size in local units; null when there is no art for it.
        public static GameObject Create(CharacterLibrary library, string def, string name, int layer, out Vector3 size)
        {
            size = Vector3.zero;
            if (library == null || string.IsNullOrEmpty(def) || library.items == null ||
                !library.items.TryGetValue(def, out var look)) return null;
            var root = new GameObject(name) { layer = layer };
            var art = new GameObject("Art") { layer = layer };
            art.transform.SetParent(root.transform, false);
            var gap = GapVoxels * library.Voxel;
            var cursor = 0f;
            var total = new Bounds();
            var any = false;
            foreach (var id in ItemDisplay.Models(look))
            {
                var mesh = library.Mesh(id);
                if (mesh == null || mesh.vertexCount == 0) continue;
                var piece = new GameObject(id) { layer = layer };
                piece.transform.SetParent(art.transform, false);
                // Side by side along x, so a pair of boots shows both.
                var b = mesh.bounds;
                piece.transform.localPosition = new Vector3(cursor - b.min.x, 0, 0);
                piece.AddComponent<MeshFilter>().sharedMesh = mesh;
                piece.AddComponent<MeshRenderer>().sharedMaterial = library.material;
                var placed = new Bounds(b.center + piece.transform.localPosition, b.size);
                if (any) total.Encapsulate(placed); else total = placed;
                any = true;
                cursor += b.size.x + gap;
            }
            if (!any) { Object.Destroy(root); return null; }
            art.transform.localPosition = -total.center;
            size = total.size;
            return root;
        }

        /// The turn that lays art of this size with its long side along
        /// `along` and its flat side facing `up` (ItemDisplay.Axes), for
        /// along and up at right angles.
        public static Quaternion Lay(Vector3 size, Vector3 along, Vector3 up)
        {
            ItemDisplay.Axes(size.x, size.y, size.z, out var a, out var u);
            return Quaternion.LookRotation(along, up) * Quaternion.Inverse(Quaternion.LookRotation(Axis(a), Axis(u)));
        }

        static Vector3 Axis(int i) => i == 0 ? Vector3.right : i == 1 ? Vector3.up : Vector3.forward;

        /// How far a centred box of this size, turned by rotation and scaled,
        /// reaches along a unit direction from its centre.
        public static float Reach(Vector3 size, Quaternion rotation, float scale, Vector3 direction)
        {
            var h = size * (.5f * scale);
            return Mathf.Abs(Vector3.Dot(rotation * Vector3.right, direction)) * h.x +
                   Mathf.Abs(Vector3.Dot(rotation * Vector3.up, direction)) * h.y +
                   Mathf.Abs(Vector3.Dot(rotation * Vector3.forward, direction)) * h.z;
        }

        // ---- Thumbnails ----

        static CharacterLibrary thumbnailsFor;
        static readonly Dictionary<string, RenderTexture> thumbnails = new Dictionary<string, RenderTexture>();
        static readonly HashSet<string> noArt = new HashSet<string>();
        static Camera camera;

        /// A picture of an item's art, drawn once and kept, or null when the
        /// set has no art for it. Renders immediately, so call it from Update
        /// or LateUpdate, not OnGUI; Cached reads what is already drawn.
        public static Texture Thumbnail(CharacterLibrary library, string def)
        {
            if (library == null || string.IsNullOrEmpty(def)) return null;
            if (library != thumbnailsFor) Forget(library);
            if (noArt.Contains(def)) return null;
            if (thumbnails.TryGetValue(def, out var kept) && kept != null && kept.IsCreated()) return kept;
            var model = Create(library, def, "Static Void Thumbnail " + def, ThumbnailLayer, out var size);
            if (model == null) { noArt.Add(def); return null; }
            if (kept == null) kept = new RenderTexture(ThumbnailSize, ThumbnailSize, 16, RenderTextureFormat.ARGB32) { name = "Thumbnail " + def };
            if (!kept.IsCreated()) kept.Create();
            thumbnails[def] = kept;
            // Long side across the picture, bottom left to top right, flat side
            // to the viewer, then turned a little so its sides show.
            var diagonal = new Vector3(1, 1, 0).normalized;
            var rotation = Quaternion.Euler(-12, 24, 0) * Lay(size, diagonal, Vector3.back);
            var at = new Vector3(0, -10000, 0);
            model.transform.SetPositionAndRotation(at, rotation);
            var halfWidth = Reach(size, rotation, 1, Vector3.right);
            var halfHeight = Reach(size, rotation, 1, Vector3.up);
            var halfDepth = Reach(size, rotation, 1, Vector3.forward);
            var cam = ThumbnailCamera();
            cam.orthographicSize = Mathf.Max(halfWidth, halfHeight, .05f) * 1.12f;
            cam.transform.SetPositionAndRotation(at - Vector3.forward * (halfDepth + 1), Quaternion.identity);
            cam.nearClipPlane = .01f;
            cam.farClipPlane = 2 * halfDepth + 2;
            cam.targetTexture = kept;
            cam.Render();
            cam.targetTexture = null;
            model.SetActive(false);
            Object.Destroy(model);
            return kept;
        }

        /// A picture already drawn by Thumbnail, else null (draw the swatch).
        public static Texture Cached(CharacterLibrary library, string def) =>
            library != null && library == thumbnailsFor && def != null && thumbnails.TryGetValue(def, out var t) && t != null && t.IsCreated() ? t : null;

        static void Forget(CharacterLibrary library)
        {
            foreach (var t in thumbnails.Values) if (t != null) t.Release();
            thumbnails.Clear();
            noArt.Clear();
            thumbnailsFor = library;
        }

        static Camera ThumbnailCamera()
        {
            if (camera != null) return camera;
            var go = new GameObject("Static Void Thumbnail Camera") { hideFlags = HideFlags.HideAndDontSave };
            camera = go.AddComponent<Camera>();
            camera.enabled = false;
            camera.orthographic = true;
            camera.clearFlags = CameraClearFlags.SolidColor;
            camera.backgroundColor = new Color(0, 0, 0, 0);
            camera.cullingMask = 1 << ThumbnailLayer;
            camera.allowHDR = false;
            camera.allowMSAA = false;
            return camera;
        }
    }
}
