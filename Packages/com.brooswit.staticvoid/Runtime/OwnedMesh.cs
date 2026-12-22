using UnityEngine;

namespace StaticVoid
{
    // A mesh made at run time, which nothing but its object uses: it goes with it.
    sealed class OwnedMesh : MonoBehaviour
    {
        internal Mesh mesh;
        internal void Swap(Mesh next)
        {
            Discard();
            mesh = next;
        }
        void Discard()
        {
            if (!mesh) return;
            if (Application.isPlaying) Destroy(mesh); else DestroyImmediate(mesh);
            mesh = null;
        }
        void OnDestroy() { Discard(); }
    }
}
