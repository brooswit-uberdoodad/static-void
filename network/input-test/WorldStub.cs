// The session forwards server windows to a StreamedWorld; this test only
// dispatches input, so it stands in for the terrain receiver.
namespace StaticVoid
{
    public class StreamedWorld : UnityEngine.MonoBehaviour
    {
        public void ApplyWindow(string frame) {}
        public void ApplyTowns(StaticVoidTownsFrame frame) {}
        public void ClearWorld(string reason) {}
        public bool TryHeight(int x, int z, out float height) { height = 0; return false; }
        public bool TryGround(double x, double z, out float height) { height = 0; return false; }
        // Open terrain only: no towers.
        public WalkColumn Column(int x, int z) => null;
        public bool TryFeet(double x, double z, double y, out float height) => TryGround(x, z, out height);
        // One wall: the column of cells at x = -3.
        public bool IsSolid(int x, int z) => x == -3;
    }
}
