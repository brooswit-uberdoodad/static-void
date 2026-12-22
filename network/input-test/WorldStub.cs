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
        // Open terrain, unless a test puts up a tower. No slopes.
        public System.Func<int, int, WalkColumn> tower;
        public WalkColumn Column(int x, int z) => tower == null ? null : tower(x, z);
        public bool HasSlopes => false;
        public WalkGrade Slope(int x, int z) => default(WalkGrade);
        public bool TryFeet(double x, double z, double y, out float height) => TryGround(x, z, out height);
        // One wall, the column of cells at x = -3, unless a test puts up others.
        public System.Func<int, int, bool> walls;
        public bool IsSolid(int x, int z) => walls == null ? x == -3 : walls(x, z);
        public double high = 8;
        public double WallHeight(int x, int z) => IsSolid(x, z) ? high : 0;
    }
}
