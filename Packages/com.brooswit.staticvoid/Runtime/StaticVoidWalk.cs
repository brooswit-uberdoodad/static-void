using System;
using System.Collections.Generic;

namespace StaticVoid
{
    /// The part of a cell's column one tower object fills, from Lo up to Hi
    /// (walk.ts Span). A ramp's top runs from Lo at its low edge to Lo + 1 at
    /// the edge it faces (Dx, Dz); (X, Z) is its cell.
    public struct WalkSpan
    {
        public double Lo, Hi;
        public bool Ramp;
        public double X, Z, Dx, Dz;
    }

    /// A cell inside a tower: the height of its ground and the spans over it
    /// in payload order (walk.ts Column). Open terrain has no column (null).
    public sealed class WalkColumn
    {
        public double Base;
        public IList<WalkSpan> Spans;
    }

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
        /// Standing on cubes (walk.ts): the walker's height in cells, and how
        /// far it steps up or down between cells.
        public const double Body = 1.8;
        public const double StepUp = .35;
        public const double StepDown = .35;
        /// A floor object is a slab this thick just under its cube's bottom.
        public const double Slab = .25;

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

        static double Clamp(double v, double lo, double hi) { return v < lo ? lo : v > hi ? hi : v; }

        /// The top of a span at a point of its cell.
        public static double TopOf(WalkSpan s, double px, double pz)
        {
            if (!s.Ramp) return s.Hi;
            var u = (px - s.X) * s.Dx + (pz - s.Z) * s.Dz;
            return s.Lo + Clamp(u + .5, 0, 1);
        }

        // walk.ts footing: -2 nowhere, -1 the ground, else the span's index.
        static int Footing(WalkColumn col, double f, double px, double pz, out double top, double h = Body)
        {
            int at = -2;
            top = 0;
            if (col.Base <= f + StepUp && col.Base >= f - StepDown) { at = -1; top = col.Base; }
            for (int i = 0; i < col.Spans.Count; i++)
            {
                var t = TopOf(col.Spans[i], px, pz);
                if (t <= f + StepUp && t >= f - StepDown && (at == -2 || t > top)) { at = i; top = t; }
            }
            if (at == -2) return at;
            for (int i = 0; i < col.Spans.Count; i++)
            {
                var s = col.Spans[i];
                if (i != at && s.Lo < top + h && TopOf(s, px, pz) > top) { top = 0; return -2; }
            }
            return at;
        }

        // walk.ts fits.
        static bool Fits(Func<int, int, WalkColumn> columns, double px, double pz, double f, int k, int j, double h = Body)
        {
            var target = columns(k, j);
            int ck = CellOf(px), cj = CellOf(pz);
            var here = columns(ck, cj);
            if (target == null) return here == null || (f <= here.Base + StepUp && f >= here.Base - StepDown);
            double tx = Clamp(px, k - .5, k + .5), tz = Clamp(pz, j - .5, j + .5);
            var reference = target.Base;
            if (here != null)
            {
                reference = f;
                double ignored;
                var on = Footing(here, f, px, pz, out ignored, h);
                if (on >= 0 && here.Spans[on].Ramp)
                    reference = TopOf(here.Spans[on], Clamp(tx, ck - .5, ck + .5), Clamp(tz, cj - .5, cj + .5));
            }
            double top;
            return Footing(target, reference, tx, tz, out top, h) != -2;
        }

        /// The height a walker stands at after moving from (fromX, fromZ)
        /// with feet at f to (x, z): 0 on open terrain (walk.ts settle).
        public static double Settle(Func<int, int, WalkColumn> columns, double fromX, double fromZ, double f, double x, double z, double h = Body)
        {
            var col = columns(CellOf(x), CellOf(z));
            if (col == null) return 0;
            var reference = columns(CellOf(fromX), CellOf(fromZ)) != null ? f : col.Base;
            double top;
            var on = Footing(col, reference, x, z, out top, h);
            return Quantize(on == -2 ? reference : top);
        }

        /// Where a walker at (x, z) really stands: y if it fits, else the
        /// column's lowest footing; 0 on open terrain (walk.ts reseat).
        public static double Reseat(Func<int, int, WalkColumn> columns, double x, double z, double y, double h = Body)
        {
            var col = columns(CellOf(x), CellOf(z));
            if (col == null) return 0;
            double top;
            if (Footing(col, y, x, z, out top, h) != -2) return y;
            return Footing(col, col.Base, x, z, out top, h) == -2 ? y : Quantize(top);
        }

        /// One tick of walking that also stands on cubes (walk.ts climb): y
        /// is the walker's feet, 0 on open terrain, and a cell it can't step
        /// onto counts as solid. With no columns it is exactly Slide.
        public static void Climb(ref double x, ref double z, ref double y, int mx, int mz,
            Func<int, int, bool> solid, Func<int, int, WalkColumn> columns, double h = Body, double step = Step)
        {
            var length = Math.Sqrt((double)mx * mx + (double)mz * mz);
            if (length == 0) return;
            var scale = step / Math.Max(length, InputScale);
            double x0 = x, z0 = z, y0 = y;
            Func<int, int, bool> xs = columns == null ? solid : (k, j) => solid(k, j) || !Fits(columns, x0, z0, y0, k, j, h);
            var nx = Axis(x0, z0, mx * scale, xs);
            Func<int, int, bool> zs = columns == null ? (Func<int, int, bool>)((a, c) => solid(c, a))
                : (a, c) => solid(c, a) || !Fits(columns, nx, z0, y0, c, a, h);
            var nz = Axis(z0, nx, mz * scale, zs);
            x = Quantize(nx);
            z = Quantize(nz);
            if (columns != null) y = Settle(columns, x0, z0, y0, x, z, h);
        }

        /// Jumping and crouching (walk.ts move). Act bits: Jump on the tick
        /// the jump is pressed, Duck while crouch is held.
        public const int Jump = 1;
        public const int Duck = 2;
        /// vy is 0 exactly while standing on a surface; a tick in the air
        /// takes Gravity * TickSeconds off it, then moves the feet by it.
        public const double Gravity = 20;
        public const double JumpSpeed = 7.5;
        public const double FallSpeed = -20;
        /// A crouched walker's height and speed.
        public const double Crouch = .9;
        public const double CrouchStep = Step / 2;

        public static bool ValidAct(int act) { return act >= 0 && act <= (Jump | Duck); }

        // walk.ts around: floor, ceiling and hit over a footprint, in the
        // frame of the centre's column.
        static void Around(Func<int, int, WalkColumn> columns, double x, double z, double f, double h,
            out double floor, out double ceiling, out bool hit)
        {
            var centre = columns(CellOf(x), CellOf(z));
            floor = double.NegativeInfinity; ceiling = double.PositiveInfinity; hit = false;
            for (int k = CellOf(x - Radius + Edge); k <= CellOf(x + Radius - Edge); k++)
                for (int j = CellOf(z - Radius + Edge); j <= CellOf(z + Radius - Edge); j++)
                {
                    var col = columns(k, j);
                    double tx = Clamp(x, k - .5, k + .5), tz = Clamp(z, j - .5, j + .5);
                    var shift = centre != null ? 0 : col != null ? -col.Base : 0;
                    var ground = col != null ? col.Base + shift : centre != null ? centre.Base : 0;
                    if (ground <= f) floor = Math.Max(floor, ground);
                    else if (ground > f + StepUp) hit = true;
                    if (col == null) continue;
                    foreach (var s in col.Spans)
                    {
                        double lo = s.Lo + shift, top = Quantize(TopOf(s, tx, tz) + shift);
                        if (top <= f) floor = Math.Max(floor, top);
                        if (lo >= f + h) ceiling = Math.Min(ceiling, lo);
                        else if (top > f + StepUp) hit = true;
                    }
                }
        }

        // walk.ts airAxis.
        static bool AirBlocks(Func<int, int, WalkColumn> columns, Func<int, int, bool> solid,
            int k, int j, double px, double pz, double f, double h)
        {
            if (solid(k, j)) return true;
            WalkColumn centre = columns(CellOf(px), CellOf(pz)), col = columns(k, j);
            double tx = Clamp(px, k - .5, k + .5), tz = Clamp(pz, j - .5, j + .5);
            var shift = centre != null ? 0 : col != null ? -col.Base : 0;
            if ((col != null ? col.Base + shift : centre != null ? centre.Base : 0) > f) return true;
            if (col != null)
                foreach (var s in col.Spans)
                    if (s.Lo + shift < f + h && TopOf(s, tx, tz) + shift > f) return true;
            return false;
        }

        /// One tick of walking, jumping and crouching, as the server's
        /// stepIntent (walk.ts move). On a surface it walks as Climb with the
        /// body's height and speed; a jump, or a walker with nothing under it,
        /// moves under gravity until it lands.
        public static void Move(ref double x, ref double z, ref double y, ref double vy, ref bool crouch,
            int mx, int mz, int act, Func<int, int, bool> solid, Func<int, int, WalkColumn> columns)
        {
            double floor, ceiling;
            bool hit;
            if ((act & Duck) != 0) crouch = true;
            else if (crouch)
            {
                Around(columns, x, z, y, Body, out floor, out ceiling, out hit);
                if (!hit) crouch = false;
            }
            var h = crouch ? Crouch : Body;
            var step = crouch ? CrouchStep : Step;
            var air = vy != 0;
            if (!air)
            {
                Around(columns, x, z, y, h, out floor, out ceiling, out hit);
                if (hit || floor < y - StepDown) y = Reseat(columns, x, z, y, h);
            }
            if (!air && (act & Jump) != 0 && !crouch) { air = true; vy = JumpSpeed; }
            if (!air)
            {
                Climb(ref x, ref z, ref y, mx, mz, solid, columns, h, step);
                vy = 0;
                return;
            }
            var length = Math.Sqrt((double)mx * mx + (double)mz * mz);
            if (length > 0)
            {
                var centre = columns(CellOf(x), CellOf(z));
                var scale = step / Math.Max(length, InputScale);
                double x0 = x, z0 = z, f0 = y, hh = h;
                var nx = Axis(x0, z0, mx * scale, (k, j) => AirBlocks(columns, solid, k, j, x0, z0, f0, hh));
                var nz = Axis(z0, nx, mz * scale, (a, c) => AirBlocks(columns, solid, c, a, nx, z0, f0, hh));
                x = Quantize(nx);
                z = Quantize(nz);
                var after = columns(CellOf(x), CellOf(z));
                if (centre != null && after == null) y = Quantize(y - centre.Base);
                else if (centre == null && after != null) y = Quantize(y + after.Base);
            }
            vy = Math.Max(FallSpeed, vy - Gravity * TickSeconds);
            Around(columns, x, z, y, h, out floor, out ceiling, out hit);
            var next = Quantize(y + vy * TickSeconds);
            if (vy > 0 && next + h > ceiling) { next = Math.Floor((ceiling - h) * Grid) / Grid; vy = -1.0 / 4096; }
            else if (vy <= 0 && next <= floor) { next = floor; vy = 0; }
            y = next;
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
