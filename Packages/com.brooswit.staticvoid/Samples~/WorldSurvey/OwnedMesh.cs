using UnityEngine;

namespace StaticVoid.Samples
{
    public sealed class OwnedMesh : MonoBehaviour
    {
        public Mesh owned;
        void OnDestroy() { if (owned) Destroy(owned); }
    }
}
