using System.Collections.Generic;
using StaticVoid.Authoring;
using UnityEngine;

namespace StaticVoid.EditorApp
{
    /// The art of characters and items as the game shows it: a voxel model, a
    /// skeleton with what is on it by itself, a kind of character with all that
    /// it wears and holds, standing as it does in the game, and what an item
    /// looks like. The engine's own CharacterLibrary makes all of it. An item
    /// that the game has no art for has no picture.
    public sealed class LookView : Likeness
    {
        // The game's art as it was read last, and which that is by number, as it is too long to compare twice for each picture.
        string text;
        CharacterLibrary library;
        int read;
        readonly HashSet<Mesh> made = new HashSet<Mesh>();

        public LookView(Transform parent, Material material) : base(parent, material, "Look picture", 29, 150, 12) { }

        protected override string Says => "Drag to turn it.";

        protected override string Of(EditorScreen screen, ResourceRecord r, out string key)
        {
            key = r.Type.Id + " " + r.Key;
            var of = r.Type.Id == "item" ? screen.Data.Find("item-look", r.Key) : r;
            if (of == null || r.Key == "") return null;
            string now = screen.Data.TextOf(of.File);
            if (!ReferenceEquals(now, text) && now != text) { Forget(); read++; }
            text = now;
            return read + " " + of.Type.Id + " " + of.Key;
        }

        protected override Bounds? Build(GameObject world, string what)
        {
            if (library == null) library = CharacterLibrary.Load(new TextAsset(text), Material);
            var words = what.Split(new[] { ' ' }, 3);
            string id = words[2];
            VoxelCharacter who = null;
            if (words[1] == "model")
            {
                var mesh = library.Mesh(id);
                if (mesh == null || mesh.vertexCount == 0) return null;
                world.AddComponent<MeshFilter>().sharedMesh = mesh;
                world.AddComponent<MeshRenderer>().sharedMaterial = Material;
            }
            else if (words[1] == "item-look")
            {
                var item = StaticVoidItemModels.Create(library, id, id, 0, out _);
                if (item == null) return null;
                item.transform.SetParent(world.transform, false);
            }
            else
            {
                var kind = words[1] == "character-kind" ? library.Kind(id) : null;
                who = VoxelCharacter.Create(library, kind != null ? kind.rig : id, world.transform, id);
                if (who == null) return null;
                who.Apply(CharacterLook.FromKind(kind));
            }
            foreach (var one in world.GetComponentsInChildren<MeshFilter>()) if (one.sharedMesh != null) made.Add(one.sharedMesh);
            var all = Around(world);
            Moves = who != null && all != null;
            return all;
        }
        void Forget()
        {
            library = null;
            foreach (var mesh in made) if (mesh != null) Object.Destroy(mesh);
            made.Clear();
        }
        public override void Dispose() { base.Dispose(); Forget(); }
    }
}
