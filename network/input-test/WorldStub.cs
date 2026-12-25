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
        // Nothing loaded, unless a test lays some land.
        public System.Func<double, double, double> land;
        public bool TryGround(double x, double z, out float height) { height = land == null ? 0 : (float)land(x, z); return land != null; }
        // Open terrain, unless a test puts up a tower. No slopes.
        public System.Func<int, int, WalkColumn> tower;
        public WalkColumn Column(int x, int z) => tower == null ? null : tower(x, z);
        public bool HasSlopes => false;
        public WalkGrade Slope(int x, int z) => default(WalkGrade);
        // As StreamedWorld has it.
        public bool TryFeet(double x, double z, double y, out float height)
        {
            if (Column(StaticVoidWalk.CellOf(x), StaticVoidWalk.CellOf(z)) != null) { height = (float)y; return true; }
            if (!TryGround(x, z, out height)) return false;
            height += (float)y;
            return true;
        }
        // One wall, the column of cells at x = -3, unless a test puts up others.
        public System.Func<int, int, bool> walls;
        public bool IsSolid(int x, int z) => walls == null ? x == -3 : walls(x, z);
        public double high = 8;
        public double WallHeight(int x, int z) => IsSolid(x, z) ? high : 0;
    }
}
