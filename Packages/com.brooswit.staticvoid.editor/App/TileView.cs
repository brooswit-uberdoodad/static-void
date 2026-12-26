using System;
using System.Globalization;
using System.Text;
using StaticVoid.Authoring;
using UnityEngine;

namespace StaticVoid.EditorApp
{
    /// A tile as the game shows it. The engine's own StreamedWorld gets a world
    /// of nothing but this one, as it is in the form now. A flat tile has no
    /// picture here: the engine leaves drawing those to the game.
    public sealed class TileView : Likeness
    {
        public TileView(Transform parent, Material material) : base(parent, material, "Tile picture", 28, -30, 25) { }

        protected override string Says => "Drag to turn it. The game's own materials aren't here.";

        protected override string Of(EditorScreen screen, ResourceRecord r, out string key)
        {
            key = r.Key;
            var shape = r.Node.Kind == JsonKind.Object ? r.Node["shape"] : null;
            return shape == null || shape.Kind != JsonKind.String || shape.Text == "" ? null : screen.Data.TextOf(r.File).Substring(r.Node.Start, r.Node.End - r.Node.Start);
        }

        protected override Bounds? Build(GameObject world, string what)
        {
            var tile = new JsonText(what).Root;
            var streamed = world.AddComponent<StreamedWorld>();
            streamed.surface = Material;
            var catalog = new TextAsset(Catalog(what));
            streamed.Configure(catalog);
            streamed.ApplyWindow(Frame(Hash(catalog.bytes), tile["id"] != null && tile["id"].TryNumber(out double n) ? (int)n : 0, tile["shape"].Text));
            foreach (var r in world.GetComponentsInChildren<MeshRenderer>()) if (r.gameObject.name == "Cubes") return r.bounds;
            return null;
        }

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
