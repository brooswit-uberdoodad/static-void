// The session forwards server windows to a StreamedWorld; this test only
// dispatches input, so it stands in for the terrain receiver.
namespace StaticVoid
{
    public class StreamedWorld : UnityEngine.MonoBehaviour
    {
        public void ApplyWindow(string frame) {}
        public void ClearWorld(string reason) {}
        public bool TryHeight(int x, int z, out float height) { height = 0; return false; }
        public event System.Action<int,int> Positioned;
    }
}
