using System;

namespace StaticVoid
{
    /// Continuous walking over the cell grid, the same steps as the world
    /// server's network/world/walk.ts. The client runs them to predict its own
    /// player; the server runs them to decide where that player is. Keep the two
    /// identical: same constants, same order of operations, doubles, and
    /// positions rounded to 1/4096 of a cell after each tick, so a prediction
    /// from the same start and inputs lands exactly where the server puts it.
    /// tools/world/WalkParity.cs checks this file against walk.ts.
    public static class StaticVoidWalk
    {
        /// One input moves the walker for one tick.
        public const double TickSeconds = .05;
        /// Cells per second at full input.
        public const double Speed = 4;
        public const double Step = Speed * TickSeconds;
        /// Half the walker's footprint in cells.
        public const double Radius = .3;
        /// Input is a world-frame direction (x east, z north) scaled to this.
        public const int InputScale = 1000;
        const double Grid = 4096;
        const double Edge = 1.0 / 1024;

        /// The cell a position stands in: cells are centred on whole numbers.
        public static int CellOf(double v) { return (int)Math.Floor(v + .5); }

        public static double Quantize(double v) { return Math.Floor(v * Grid + .5) / Grid; }

        /// Not both zero, each within the scale.
        public static bool ValidInput(int mx, int mz)
        {
            return (mx != 0 || mz != 0) && Math.Abs(mx) <= InputScale && Math.Abs(mz) <= InputScale;
        }

        /// View-relative keys to a world-frame input. yawDegrees turns
        /// clockwise from north (+z); right and forward are in [-1, 1].
        /// Diagonals are normalized, so they are no faster than one key.
        public static bool Input(double yawDegrees, double right, double forward, out int mx, out int mz)
        {
            var yaw = yawDegrees * Math.PI / 180;
            double sin = Math.Sin(yaw), cos = Math.Cos(yaw);
            double x = sin * forward + cos * right, z = cos * forward - sin * right;
            var length = Math.Sqrt(x * x + z * z);
            if (length > 1) { x /= length; z /= length; }
            mx = Math.Max(-InputScale, Math.Min(InputScale, (int)Math.Round(x * InputScale)));
            mz = Math.Max(-InputScale, Math.Min(InputScale, (int)Math.Round(z * InputScale)));
            return mx != 0 || mz != 0;
        }

        // Move along one axis. `along` is the moving coordinate, `across` the
        // other; solid(a, c) is asked with the moving axis first.
        static double Axis(double along, double across, double d, Func<int, int, bool> solid)
        {
            if (d == 0) return along;
            int lo = CellOf(across - Radius + Edge), hi = CellOf(across + Radius - Edge);
            if (d > 0)
            {
                int from = CellOf(along + Radius - Edge), to = CellOf(along + d + Radius - Edge);
                for (int k = from + 1; k <= to; k++)
                    for (int j = lo; j <= hi; j++)
                        if (solid(k, j)) return Math.Max(along, k - .5 - Radius);
            }
            else
            {
                int from = CellOf(along - Radius + Edge), to = CellOf(along + d - Radius + Edge);
                for (int k = from - 1; k >= to; k--)
                    for (int j = lo; j <= hi; j++)
                        if (solid(k, j)) return Math.Min(along, k + .5 + Radius);
            }
            return along + d;
        }

        /// Hold until loaded, as walk.ts held(): a solid footprint reaches at
        /// most `reach` cells from its tile, so only the chunks overlapping the
        /// square of that half-width around a cell can make it solid. The cell
        /// is open only when every one of those chunks is loaded and none marks
        /// it; a chunk not loaded yet holds the walker at its edge.
        /// loaded(cx, cz) says whether a chunk is held; marks(cx, cz, x, z)
        /// whether that chunk's solid tiles cover cell (x, z).
        public static bool Held(int x, int z, int reach, int size,
            Func<int, int, bool> loaded, Func<int, int, int, int, bool> marks)
        {
            int cx0 = (int)Math.Floor((double)(x - reach) / size), cx1 = (int)Math.Floor((double)(x + reach) / size);
            int cz0 = (int)Math.Floor((double)(z - reach) / size), cz1 = (int)Math.Floor((double)(z + reach) / size);
            for (int cx = cx0; cx <= cx1; cx++)
                for (int cz = cz0; cz <= cz1; cz++)
                    if (!loaded(cx, cz) || marks(cx, cz, x, z)) return true;
            return false;
        }

        /// One tick of walking from (x,z) with input (mx,mz): X first, then Z.
        /// solid(x, z) answers for a world cell.
        public static void Slide(ref double x, ref double z, int mx, int mz, Func<int, int, bool> solid)
        {
            var length = Math.Sqrt((double)mx * mx + (double)mz * mz);
            if (length == 0) return;
            var scale = Step / Math.Max(length, InputScale);
            var nx = Axis(x, z, mx * scale, solid);
            var nz = Axis(z, nx, mz * scale, (a, c) => solid(c, a));
            x = Quantize(nx);
            z = Quantize(nz);
        }
    }
}
