using System;
using System.Collections.Generic;

namespace StaticVoid
{
    /// The part of a cell's column one tower object fills, from Lo up to Hi
    /// (walk.ts Span). A ramp's top runs from Lo at its low edge to Lo + 1 at
    /// the edge it faces (Dx, Dz); (X, Z) is its cell. Climb: the block's
    /// climbable faces (StaticVoidWalk.ClimbFaces), 0 for none.
    public struct WalkSpan
    {
        public double Lo, Hi;
        public bool Ramp;
        public double X, Z, Dx, Dz;
        public int Climb;
    }

    /// A cell inside a tower: the height of its ground and the spans over it
    /// in payload order (walk.ts Column). Open terrain has no column (null).
    public sealed class WalkColumn
    {
        public double Base;
        public IList<WalkSpan> Spans;
    }

    /// The ground at a cell (walk.ts Grade): its height, and whether it is too
    /// steep to stand on. Known is false where its chunk isn't loaded.
    public struct WalkGrade
    {
        public bool Known, Steep;
        public double Y;
    }

    /// Wallrunning for one character (walk.ts Wallrun): the ticks it has in
    /// all, the part of its falling speed a tick takes off (0 to 1), and how
    /// high the solid tile over a cell stands on its ground, 0 for none. Leaps
    /// off a wall (Walljump): the speeds up and out in cells per second, and
    /// the ticks it is carried out and may be let go in. LeapPush 0 for none.
    public sealed class WalkWallrun
    {
        public int Ticks;
        public double Damper;
        public Func<int, int, double> Wall;
        public double LeapUp, LeapOut;
        public int LeapPush, LeapGrace;
    }

    /// How well a character sprints (walk.ts SprintSkills), in a game where
    /// sprints build up, and that game's TurnRate (walk.ts turnLoss).
    public sealed class SprintSkills
    {
        public double Sprint, Acceleration, Juke, TurnRate = 15;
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

        // walk.ts inward: half a step from v toward the middle of its cell.
        static double Inward(double v)
        {
            double c = CellOf(v), s = Step / 2;
            return c > v ? Math.Min(c, v + s) : Math.Max(c, v - s);
        }

        public static double Quantize(double v) { return Math.Floor(v * Grid + .5) / Grid; }

        /// Whether a square of ground is too steep, as survey.ts tooSteep: the heights
        /// of its corner, of those a cell east and north of it and of the far one, as
        /// the two triangles it is drawn as (StreamedWorld.Surface), against how much
        /// the ground may rise over one cell (0: it may rise as it likes).
        public static bool TooSteep(float corner, float east, float north, float far, double steep)
        {
            return steep > 0 && (Rises((double)east - corner, (double)far - east, steep) ||
                Rises((double)far - north, (double)north - corner, steep));
        }

        static bool Rises(double dx, double dz, double steep) { return dx * dx + dz * dz > steep * steep; }

        // walk.ts sheer.
        static bool Sheer(Func<int, int, WalkGrade> slopes, Func<int, int, WalkColumn> columns, int k, int j)
        {
            return slopes(k, j).Steep && (columns == null || columns(k, j) == null);
        }

        /// The way a steep cell slides (walk.ts downhill): toward the lower
        /// neighbours it could go to, the further down the more. False: this cell
        /// holds a walker, being level enough, a slope's foot or the bottom of a pit.
        public static bool Downhill(Func<int, int, WalkGrade> slopes, Func<int, int, WalkColumn> columns,
            Func<int, int, bool> solid, int k, int j, out double dx, out double dz)
        {
            dx = dz = 0;
            if (slopes == null || !Sheer(slopes, columns, k, j)) return false;
            var y = slopes(k, j).Y;
            double e = Drop(slopes, columns, solid, y, k, j, k + 1, j), w = Drop(slopes, columns, solid, y, k, j, k - 1, j),
                n = Drop(slopes, columns, solid, y, k, j, k, j + 1), s = Drop(slopes, columns, solid, y, k, j, k, j - 1);
            double x = e >= w ? e : -w, z = n >= s ? n : -s;
            var length = Math.Sqrt(x * x + z * z);
            if (length == 0) return false;
            dx = x / length;
            dz = z / length;
            return true;
        }

        static double Drop(Func<int, int, WalkGrade> slopes, Func<int, int, WalkColumn> columns, Func<int, int, bool> solid,
            double y, int k, int j, int a, int b)
        {
            var g = slopes(a, b);
            return g.Known && g.Y < y && Open(columns, solid, k, j, a, b) ? y - g.Y : 0;
        }

        static bool Open(Func<int, int, WalkColumn> columns, Func<int, int, bool> solid, int k, int j, int a, int b)
        {
            return !solid(a, b) && (columns == null || Fits(columns, k, j, 0, a, b));
        }

        // Whether a walker on open ground at y in one cell can go on into the next without going up.
        static bool Out(Func<int, int, WalkGrade> slopes, Func<int, int, WalkColumn> columns, Func<int, int, bool> solid,
            double y, int k, int j, int a, int b)
        {
            var g = slopes(a, b);
            return g.Known && g.Y <= y && Open(columns, solid, k, j, a, b);
        }

        // walk.ts bars: whether a slope keeps a walker, feet at f, out of the next cell.
        static bool Bars(Func<int, int, WalkGrade> slopes, Func<int, int, WalkColumn> columns, Func<int, int, bool> solid,
            double f, int k, int j, int k2, int j2)
        {
            if (k == k2 && j == j2) return false;
            WalkGrade a = slopes(k, j), b = slopes(k2, j2);
            if (!a.Known || !b.Known || (!a.Steep && !b.Steep)) return false;
            bool on = columns != null && columns(k, j) != null, from = a.Steep && !on;
            if (!from && !(b.Steep && (columns == null || columns(k2, j2) == null))) return false;
            if (b.Y <= (on ? Math.Max(a.Y, f) : a.Y)) return false;
            return !from || Out(slopes, columns, solid, a.Y, k, j, k + 1, j) || Out(slopes, columns, solid, a.Y, k, j, k - 1, j) ||
                Out(slopes, columns, solid, a.Y, k, j, k, j + 1) || Out(slopes, columns, solid, a.Y, k, j, k, j - 1);
        }

        // walk.ts reach: how far along one axis before a slope bars the centre.
        static double Reach(Func<int, int, WalkGrade> slopes, Func<int, int, WalkColumn> columns, Func<int, int, bool> solid,
            double f, double x, double z, double nx, double nz, bool alongX)
        {
            int k = CellOf(nx), j = CellOf(nz);
            double to = alongX ? nx : nz;
            if (!Bars(slopes, columns, solid, f, CellOf(x), CellOf(z), k, j)) return to;
            double from = alongX ? x : z;
            int c = alongX ? k : j;
            return to > from ? Math.Max(from, c - .5 - Edge) : Math.Min(from, c + .5);
        }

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
            var ground = here != null ? here.Base : 0;
            if (target == null) return f <= ground + StepUp && f >= ground - StepDown;
            double tx = Clamp(px, k - .5, k + .5), tz = Clamp(pz, j - .5, j + .5);
            var reference = target.Base + f;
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
        /// with feet at f to (x, z): 0 on open terrain, where f counts from the
        /// ground (walk.ts settle).
        public static double Settle(Func<int, int, WalkColumn> columns, double fromX, double fromZ, double f, double x, double z, double h = Body)
        {
            var col = columns(CellOf(x), CellOf(z));
            if (col == null) return 0;
            var reference = columns(CellOf(fromX), CellOf(fromZ)) != null ? f : col.Base + f;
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

        /// Where a body at rest at height y really is: there while anything
        /// under its footprint holds it, as after a landing half over a
        /// floor's edge, else reseated (walk.ts stand).
        public static double Stand(Func<int, int, WalkColumn> columns, double x, double z, double y, double h = Body)
        {
            double floor, ceiling;
            bool hit;
            Around(columns, x, z, y, h, out floor, out ceiling, out hit);
            return hit || floor < y - StepDown ? Reseat(columns, x, z, y, h) : y;
        }

        /// One tick of walking that also stands on cubes (walk.ts climb): y
        /// is the walker's feet, 0 on open terrain, and a cell it can't step
        /// onto counts as solid. With no columns it is exactly Slide. With
        /// slopes, ground too steep to stand on is only gone down, and slides
        /// whoever is on it, input or none. act: given by Move alone, for a
        /// walker that may go off an edge (StepOff).
        public static void Climb(ref double x, ref double z, ref double y, int mx, int mz,
            Func<int, int, bool> solid, Func<int, int, WalkColumn> columns, double h = Body, double step = Step,
            Func<int, int, WalkGrade> slopes = null, int? act = null)
        {
            var length = Math.Sqrt((double)mx * mx + (double)mz * mz);
            double downX, downZ;
            var down = Downhill(slopes, columns, solid, CellOf(x), CellOf(z), out downX, out downZ);
            if (length == 0 && !down) return;
            var scale = step / Math.Max(length, InputScale);
            double dx = mx * scale, dz = mz * scale;
            if (down)
            {
                // Always a whole step, so it is never further than a walk.
                scale = Step / 2 / Math.Max(length, InputScale);
                dx = downX * Step + mx * scale;
                dz = downZ * Step + mz * scale;
                var slid = Step / Math.Sqrt(dx * dx + dz * dz);
                dx *= slid;
                dz *= slid;
            }
            double x0 = x, z0 = z, y0 = y;
            Func<int, int, bool> xs = columns == null ? solid : (k, j) => Shut(columns, solid, x0, z0, y0, k, j, h, act);
            var nx = Axis(x0, z0, dx, xs);
            if (slopes != null) nx = Reach(slopes, columns, solid, y0, x0, z0, nx, z0, true);
            // Its feet as the column it is in by now counts them.
            var f = columns != null ? Reframe(columns, x0, z0, nx, z0, y0) : y0;
            Func<int, int, bool> zs = columns == null ? (Func<int, int, bool>)((a, c) => solid(c, a))
                : (a, c) => Shut(columns, solid, nx, z0, f, c, a, h, act);
            var nz = Axis(z0, nx, dz, zs);
            if (slopes != null) nz = Reach(slopes, columns, solid, f, nx, z0, nx, nz, false);
            x = Quantize(nx);
            z = Quantize(nz);
            // Sliding, but caught on the corner of something beside the way down.
            if (down && x == x0 && z == z0) { x = Quantize(Inward(x0)); z = Quantize(Inward(z0)); }
            if (columns == null) return;
            if (act != null && columns(CellOf(x), CellOf(z)) == null)
            {
                y = Reframe(columns, x0, z0, x, z, y0);
                if (y <= StepUp && y >= -StepDown) y = 0;
                return;
            }
            y = Settle(columns, x0, z0, y0, x, z, h);
        }

        static bool Shut(Func<int, int, WalkColumn> columns, Func<int, int, bool> solid, double px, double pz, double f, int k, int j, double h, int? act)
        {
            return solid(k, j) || !(Fits(columns, px, pz, f, k, j, h) || (act != null && Leaves(columns, px, pz, f, k, j, h, act.Value)));
        }

        /// Going off an edge (walk.ts): a walker goes off one with a surface at
        /// most StepOff, a cube, under its feet, and off any with Duck held.
        /// Stepped is the grip it has from there, until it lands, after a drop
        /// no deeper than that. Ducking off a deeper one lowers it into a hang.
        public const double StepOff = 1;
        public const int Stepped = HangGrip + 5;

        /// Jumping and crouching (walk.ts move). Act bits: Jump on the tick
        /// the jump is pressed, Duck while crouch is held. Crouching is for the
        /// ground: in the air Duck only keeps the hands off ledges and walls.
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

        /// Mantling (walk.ts): Hold on every tick jump is held. In the air,
        /// holding jump while pushing into a wall pulls the walker up onto a
        /// ledge at most MantleReach over its feet, if its hands are free (the
        /// whole way: busy hands let go) and
        /// the body fits on the ledge and on the way up: three cubes with a
        /// jump, never four. grip: 0 nothing, 1 to 4 mantling toward +x, -x,
        /// +z, -z, Spent after a mantle that couldn't finish (until it lands),
        /// ClimbGrip + 1 to 4 climbing a tagged face (below).
        public const int Hold = 4;
        public const double MantleReach = 2;
        public const double MantleSpeed = 5;
        public const int Spent = 5;
        static readonly int[] DirX = { 0, 1, -1, 0, 0 }, DirZ = { 0, 0, 0, 1, -1 };

        /// Climbing tagged faces (walk.ts): pushing into a climbable face with
        /// jump held and free hands climbs it at ClimbSpeed, grip ClimbGrip + 1 to
        /// 4 (toward +x, -x, +z, -z), to a cube under the surface's top or a
        /// ceiling, topping out as a mantle where a ledge with room is in
        /// reach. Pushing elsewhere, ducking or busy hands let go (Spent until
        /// it lands); releasing jump does Loose ticks later, still on the face
        /// until then. grip has those left on top of what it holds, Left each.
        public const int ClimbGrip = Spent;
        public const double ClimbSpeed = 3;
        public const int Loose = 4, Left = 16;
        /// What the hands are on, about to let go of it or not (walk.ts handsOn).
        public static int HandsOn(int grip) { return grip % Left; }
        public static bool Climbing(int grip) { return HandsOn(grip) > ClimbGrip && HandsOn(grip) <= ClimbGrip + 4; }

        /// Hanging from a ledge (walk.ts): falling past a ledge the hands can
        /// reach, toward any wall the walker touches, catches it if the hands
        /// are free, the walker isn't ducking, the ledge has HandRoom over it
        /// and the body hangs clear of the floor, feet HangReach under it:
        /// grip HangGrip + 1 to 4 (toward +x, -x, +z, -z). Holding jump pulls up
        /// at MantleSpeed, onto the ledge once the feet reach it if there is
        /// room to stand there (else a cube under it, a peek); releasing
        /// lowers back to the hang. Ducking or busy hands let go (Spent until
        /// it lands), but for the duck it was lowered over the edge with, while
        /// that is held; grip has Left on top once it isn't and there is no room
        /// yet to stand up. A climb reaching a ledge with room to hang hangs from it.
        public const int HangGrip = ClimbGrip + 4;
        public const double HangReach = 2;
        public const double HandRoom = .5;
        public static bool Hanging(int grip) { return HandsOn(grip) > HangGrip && HandsOn(grip) <= HangGrip + 4; }
        /// Letting go of a ledge by ducking (walk.ts DROPPED): grip Dropped, and
        /// Left times the way to that ledge until the hands are past it, and 5 more
        /// while that duck is held. The hands may catch the next ledge meanwhile;
        /// one caught with the duck held has Kept on top.
        public const int Dropped = Stepped + 1, Kept = 2 * Left;
        /// Off a ledge it let go, not past it yet or that duck still held (walk.ts dropping).
        public static bool Dropping(int grip) { return HandsOn(grip) == Dropped; }
        /// Going along a ledge (walk.ts shimmy): cells a second, and how far to
        /// either side of a walker's middle its hands are.
        public const double ShimmySpeed = 2, Hand = .25;
        /// Leaping off what the hands are on (walk.ts AWAY): Jump pressed while
        /// climbing, or while hanging from a ledge over a solid block right under
        /// the one it holds. Climbing it leaps straight out from the face, Spent
        /// until it lands; hanging it goes by where the walker looks, which one of
        /// these says: away from the ledge straight out, toward +x or +z along it
        /// (Plus) or -x or -z (Minus) that way, and none of them, at the ledge, up.
        public const int Away = 64, Plus = 16, Minus = 32;
        /// Which of those it is for somebody looking yawDegrees (clockwise from
        /// +z) who hangs as grip says (walk.ts facing).
        public static int Looks(int grip, double yawDegrees)
        {
            if (!Hanging(grip)) return 0;
            var yaw = yawDegrees * Math.PI / 180;
            var d = HandsOn(grip) - HangGrip;
            double lx = Math.Sin(yaw), lz = Math.Cos(yaw);
            double into = lx * DirX[d] + lz * DirZ[d], side = DirX[d] != 0 ? lz : lx;
            return Math.Abs(side) > Math.Abs(into) ? side > 0 ? Plus : Minus : into < 0 ? Away : 0;
        }
        /// Mantling, climbing or hanging: the feet are where the row says, not reseated.
        public static bool Clinging(int grip) { return (grip >= 1 && grip <= 4) || Climbing(grip) || Hanging(grip); }
        // The face of the next cell a walker moving toward direction d touches.
        static readonly int[] Facing = { 0, 2, 1, 8, 4 };

        /// walk.ts climbFaces: a block's climbable sides ("n" +z, "e" +x,
        /// "s" -z, "w" -x in its own frame) turned by turns, as WalkSpan.Climb
        /// bits (1 +x, 2 -x, 4 +z, 8 -z). A quarter turn takes (dx, dz) to (-dz, dx).
        public static int ClimbFaces(IEnumerable<string> sides, int turns)
        {
            var mask = 0;
            if (sides == null) return 0;
            foreach (var side in sides)
            {
                int dx = side == "e" ? 1 : side == "w" ? -1 : 0, dz = side == "n" ? 1 : side == "s" ? -1 : 0;
                if (dx == 0 && dz == 0) continue;
                for (var i = 0; i < (turns & 3); i++) { var t = dx; dx = -dz; dz = t; }
                mask |= dx > 0 ? 1 : dx < 0 ? 2 : dz > 0 ? 4 : 8;
            }
            return mask;
        }

        /// Set on every tick the run key is held while moving, and in the air
        /// also when it isn't, for wallrunning (walk.ts SPRINT): the
        /// tick goes the game's sprint step instead of Step, on the ground and
        /// in the air. A crouched walker never sprints (none is in the air), and one with its hands
        /// on a wall or a ledge climbs at its usual speed.
        public const int Sprint = 8;
        /// Whether a tick of Move was a sprint (walk.ts sprinted): the grip
        /// either side of it and the crouch after it.
        public static bool Sprinted(int gripBefore, int gripAfter, bool crouchAfter, int mx, int mz, int act)
        {
            return (act & Sprint) != 0 && (mx != 0 || mz != 0) && !crouchAfter && !Clinging(gripBefore) && !Clinging(gripAfter);
        }

        /// Whether a tick was on the run (walk.ts ran): a sprint, or one that
        /// used wallrun time. Whoever does either can't attack for a while.
        public static bool Ran(int gripBefore, int gripAfter, bool crouchAfter, int wallranBefore, int wallranAfter, int mx, int mz, int act)
        {
            return Sprinted(gripBefore, gripAfter, crouchAfter, mx, mz, act) || ((act & Sprint) != 0 && wallranAfter > wallranBefore);
        }

        // Building up speed (walk.ts SPRINT_START to paced): from SprintStart
        // times the walking speed to SprintTop and the sprint skill on top of
        // it, less what turning takes off, never under SprintStart.
        public const double SprintStart = 1.5;
        /// One times the walking speed, as a pace has it.
        public const int Pace = 1000000;
        static double Skill(double n) { return !double.IsNaN(n) && !double.IsInfinity(n) && n > 0 ? n : 0; }
        public static double RampSeconds(double acceleration) { return 4 * ((4 / (1 + Skill(acceleration))) / 4); }
        public static double TurnLoss(double degrees, double juke, double rate) { return degrees / (rate * (1 + Skill(juke)) * TickSeconds); }
        public static double SprintTop(double sprint) { return 2 + Skill(sprint); }
        /// Which way input goes, in thousandths of a degree from +z toward +x.
        public static int Heading(int mx, int mz) { return (int)Math.Floor(Math.Atan2(mx, mz) * 180000 / Math.PI + .5); }
        /// The shortest way round between two headings, in degrees.
        public static double Turn(int a, int b)
        {
            var d = Math.Abs(a - b) % 360000;
            return Math.Min(d, 360000 - d) / 1000.0;
        }
        /// The pace and way of a walker's next sprinting tick.
        public static void Paced(ref int pace, ref int way, int mx, int mz, SprintSkills skills)
        {
            int next = Heading(mx, mz);
            var top = SprintTop(skills.Sprint);
            if (pace == 0) pace = (int)(SprintStart * Pace);
            else
            {
                var gain = Math.Floor((top - SprintStart) * TickSeconds / RampSeconds(skills.Acceleration) * Pace + .5);
                var loss = Math.Floor(TurnLoss(Turn(way, next), skills.Juke, skills.TurnRate) * Pace + .5);
                pace = (int)Math.Max(SprintStart * Pace, Math.Min(Math.Floor(top * Pace + .5), pace + gain - loss));
            }
            way = next;
        }
        /// The most cells a tick may go, walking included: step is the game's
        /// own sprint step, skills what the walker builds up by instead, or null.
        public static double Farthest(double step, SprintSkills skills)
        {
            return Math.Max(Step, skills != null ? Step * SprintTop(skills.Sprint) : step);
        }

        public static bool ValidAct(int act) { return act >= 0 && (act & ~(Jump | Duck | Hold | Sprint | Away)) == 0; }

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

        /// walk.ts headroom: the same columns for somebody taller than Body, as a rider
        /// is with what they are up on, so Move passes only where all of them fits.
        public static Func<int, int, WalkColumn> Headroom(Func<int, int, WalkColumn> columns, double x, double z, double y, double tall)
        {
            var more = tall - Body;
            if (columns == null || !(more > 0)) return columns;
            var seen = new Dictionary<long, WalkColumn>();
            Func<int, int, WalkColumn> lowered = (k, j) =>
            {
                var key = ((long)k << 32) ^ (uint)j;
                if (seen.TryGetValue(key, out var low)) return low;
                var col = columns(k, j);
                if (col == null || col.Spans == null || col.Spans.Count == 0) return col;
                var spans = new List<WalkSpan>(col.Spans.Count);
                foreach (var s in col.Spans)
                {
                    var t = s;
                    if (!t.Ramp) t.Lo -= more;
                    spans.Add(t);
                }
                // A ramp's top goes by its Lo, so its underside is a span of its own.
                foreach (var s in col.Spans) if (s.Ramp) spans.Add(new WalkSpan { Lo = s.Lo - more, Hi = s.Lo });
                return seen[key] = new WalkColumn { Base = col.Base, Spans = spans };
            };
            Around(lowered, x, z, y, Body, out _, out _, out var hit);
            return hit ? columns : lowered;
        }

        // walk.ts overlaps: whether anything reaches into the body there at all.
        static bool Overlaps(Func<int, int, WalkColumn> columns, double x, double z, double f, double h)
        {
            var centre = columns(CellOf(x), CellOf(z));
            for (int k = CellOf(x - Radius + Edge); k <= CellOf(x + Radius - Edge); k++)
                for (int j = CellOf(z - Radius + Edge); j <= CellOf(z + Radius - Edge); j++)
                {
                    var col = columns(k, j);
                    double tx = Clamp(x, k - .5, k + .5), tz = Clamp(z, j - .5, j + .5);
                    var shift = centre != null ? 0 : col != null ? -col.Base : 0;
                    if ((col != null ? col.Base + shift : centre != null ? centre.Base : 0) > f) return true;
                    if (col == null) continue;
                    foreach (var s in col.Spans)
                        if (s.Lo + shift < f + h && Quantize(TopOf(s, tx, tz) + shift) > f) return true;
                }
            return false;
        }

        // walk.ts obstructs: whether anything in cell (k, j) reaches into a body
        // at (px, pz) with feet at f.
        static bool Obstructs(Func<int, int, WalkColumn> columns, double px, double pz, double f, double h, int k, int j)
        {
            WalkColumn centre = columns(CellOf(px), CellOf(pz)), col = columns(k, j);
            double tx = Clamp(px, k - .5, k + .5), tz = Clamp(pz, j - .5, j + .5);
            var shift = centre != null ? 0 : col != null ? -col.Base : 0;
            if ((col != null ? col.Base + shift : centre != null ? centre.Base : 0) > f) return true;
            if (col != null)
                foreach (var s in col.Spans)
                    if (s.Lo + shift < f + h && TopOf(s, tx, tz) + shift > f) return true;
            return false;
        }

        // walk.ts below: what feet at f would come down on in cell (k, j).
        static double Below(Func<int, int, WalkColumn> columns, double px, double pz, double f, int k, int j)
        {
            WalkColumn centre = columns(CellOf(px), CellOf(pz)), col = columns(k, j);
            double tx = Clamp(px, k - .5, k + .5), tz = Clamp(pz, j - .5, j + .5);
            var shift = centre != null ? 0 : col != null ? -col.Base : 0;
            var top = Quantize(col != null ? col.Base + shift : centre != null ? centre.Base : 0);
            if (col != null)
                foreach (var s in col.Spans)
                {
                    var t = Quantize(TopOf(s, tx, tz) + shift);
                    if (t <= f && t > top) top = t;
                }
            return top;
        }

        // walk.ts bearing: the same for a whole footprint.
        static double Bearing(Func<int, int, WalkColumn> columns, double x, double z, double f)
        {
            var top = double.NegativeInfinity;
            for (int k = CellOf(x - Radius + Edge); k <= CellOf(x + Radius - Edge); k++)
                for (int j = CellOf(z - Radius + Edge); j <= CellOf(z + Radius - Edge); j++)
                    top = Math.Max(top, Below(columns, x, z, f, k, j));
            return top;
        }

        // walk.ts leans: the highest surface a body with feet at f is half over,
        // a step above them at most; f itself for none.
        static double Leans(Func<int, int, WalkColumn> columns, double x, double z, double f)
        {
            var top = f;
            for (int k = CellOf(x - Radius + Edge); k <= CellOf(x + Radius - Edge); k++)
                for (int j = CellOf(z - Radius + Edge); j <= CellOf(z + Radius - Edge); j++)
                    top = Math.Max(top, Below(columns, x, z, f + StepUp, k, j));
            return top;
        }

        // walk.ts leaves: whether a walker at (px, pz) standing at f goes off
        // its edge into cell (k, j).
        static bool Leaves(Func<int, int, WalkColumn> columns, double px, double pz, double f, int k, int j, double h, int act)
        {
            return !Obstructs(columns, px, pz, f, h, k, j) &&
                ((act & Duck) != 0 || f - Below(columns, px, pz, f, k, j) <= StepOff);
        }

        // walk.ts airAxis: on is what a walker that stepped off an edge is
        // coming down on.
        static bool AirBlocks(Func<int, int, WalkColumn> columns, Func<int, int, bool> solid,
            int k, int j, double px, double pz, double f, double h, bool stepped, double on)
        {
            return solid(k, j) || Obstructs(columns, px, pz, f, h, k, j) ||
                (stepped && on - Below(columns, px, pz, f, k, j) > StepOff);
        }

        // walk.ts reframe: a height in the frame of the column at (fromX,
        // fromZ), seen from the column at (x, z).
        static double Reframe(Func<int, int, WalkColumn> columns, double fromX, double fromZ, double x, double z, double y)
        {
            WalkColumn a = columns(CellOf(fromX), CellOf(fromZ)), b = columns(CellOf(x), CellOf(z));
            if (a != null && b == null) return Quantize(y - a.Base);
            if (a == null && b != null) return Quantize(y + b.Base);
            return y;
        }

        // walk.ts ledge: where a walker at (x, z) with feet at f stands after
        // mantling in direction d, t in its own frame.
        static bool Ledge(Func<int, int, WalkColumn> columns, double x, double z, double f, int d, double above,
            Func<int, int, bool> solid, out double t)
        {
            t = 0;
            int dx = DirX[d], dz = DirZ[d];
            var k = dx != 0 ? CellOf(x + dx * (Radius + 2 * Edge)) : CellOf(x);
            var j = dz != 0 ? CellOf(z + dz * (Radius + 2 * Edge)) : CellOf(z);
            if (k == CellOf(x) && j == CellOf(z)) return false;
            var lx = dx != 0 ? Quantize(k - dx * (.5 - Radius - Edge)) : x;
            var lz = dz != 0 ? Quantize(j - dz * (.5 - Radius - Edge)) : z;
            for (int a = CellOf(lx - Radius + Edge); a <= CellOf(lx + Radius - Edge); a++)
                for (int b = CellOf(lz - Radius + Edge); b <= CellOf(lz + Radius - Edge); b++)
                    if (solid(a, b)) return false;
            WalkColumn centre = columns(CellOf(x), CellOf(z)), col = columns(k, j);
            var shift = centre != null ? 0 : col != null ? -col.Base : 0;
            var tops = new List<double> { col != null ? col.Base + shift : centre != null ? centre.Base : 0 };
            if (col != null) foreach (var s in col.Spans) tops.Add(Quantize(TopOf(s, lx, lz) + shift));
            tops.Sort();
            double floor, ceiling, wayFloor, wayCeiling, fromFloor, fromCeiling;
            bool hit, wayHit, fromHit;
            foreach (var top in tops)
            {
                if (top <= above || top > f + MantleReach) continue;
                Around(columns, x, z, top, Body, out wayFloor, out wayCeiling, out wayHit);
                if (wayHit || wayCeiling < top + Body) continue;
                Around(columns, x, z, f, Body, out fromFloor, out fromCeiling, out fromHit);
                if (fromCeiling < top + Body) continue;
                var ty = Reframe(columns, x, z, lx, lz, top);
                Around(columns, lx, lz, ty, Body, out floor, out ceiling, out hit);
                if (!hit && floor == ty && ceiling >= ty + Body) { t = top; return true; }
            }
            return false;
        }

        // walk.ts surface: the top of the tagged surface the walker touches
        // toward d, run up through climbable faces stacked on it.
        static bool Surface(Func<int, int, WalkColumn> columns, double x, double z, double f, double h, int d, out double top)
        {
            top = 0;
            int dx = DirX[d], dz = DirZ[d];
            var k = dx != 0 ? CellOf(x + dx * (Radius + 2 * Edge)) : CellOf(x);
            var j = dz != 0 ? CellOf(z + dz * (Radius + 2 * Edge)) : CellOf(z);
            if (k == CellOf(x) && j == CellOf(z)) return false;
            var centre = columns(CellOf(x), CellOf(z));
            var parts = new List<KeyValuePair<double, double>>();
            int from = dx != 0 ? CellOf(z - Radius + Edge) : CellOf(x - Radius + Edge);
            int to = dx != 0 ? CellOf(z + Radius - Edge) : CellOf(x + Radius - Edge);
            for (var c = from; c <= to; c++)
            {
                var col = dx != 0 ? columns(k, c) : columns(c, j);
                if (col == null) continue;
                var shift = centre != null ? 0 : -col.Base;
                foreach (var s in col.Spans)
                    if (s.Climb != 0 && (s.Climb & Facing[d]) != 0) parts.Add(new KeyValuePair<double, double>(s.Lo + shift, s.Hi + shift));
            }
            parts.Sort((a, b) => a.Key != b.Key ? a.Key.CompareTo(b.Key) : a.Value.CompareTo(b.Value));
            var found = false;
            foreach (var p in parts)
            {
                if (!found) { if (p.Key < f + h && p.Value > f) { top = p.Value; found = true; } }
                else if (p.Key <= top) top = Math.Max(top, p.Value);
            }
            return found;
        }

        // walk.ts toward: the direction the input pushes into a touched face.
        static int Toward(Func<int, int, WalkColumn> columns, double x, double z, double f, int mx, int mz)
        {
            double top;
            int dx = mx > 0 ? 1 : mx < 0 ? 2 : 0, dz = mz > 0 ? 3 : mz < 0 ? 4 : 0;
            if (dx != 0 && Surface(columns, x, z, f, Body, dx, out top)) return dx;
            if (dz != 0 && Surface(columns, x, z, f, Body, dz, out top)) return dz;
            return 0;
        }

        // walk.ts holds: the tops a hand can hold in the cell just past the
        // walker's edge toward d, lowest first.
        // over: so many cells along from there.
        static List<double> Holds(Func<int, int, WalkColumn> columns, double x, double z, int d, int over = 0)
        {
            var found = new List<double>();
            int dx = DirX[d], dz = DirZ[d];
            var k = dx != 0 ? CellOf(x + dx * (Radius + 2 * Edge)) : CellOf(x);
            var j = dz != 0 ? CellOf(z + dz * (Radius + 2 * Edge)) : CellOf(z);
            if (k == CellOf(x) && j == CellOf(z)) return found;
            if (dx != 0) j += over; else k += over;
            double lx = dx != 0 ? k - dx * .5 : x, lz = dz != 0 ? j - dz * .5 : z;
            WalkColumn centre = columns(CellOf(x), CellOf(z)), col = columns(k, j);
            var shift = centre != null ? 0 : col != null ? -col.Base : 0;
            var los = new List<double>();
            var tops = new List<double>();
            if (col != null)
                foreach (var s in col.Spans) { los.Add(s.Lo + shift); tops.Add(Quantize(TopOf(s, lx, lz) + shift)); }
            var all = new List<double> { col != null ? col.Base + shift : centre != null ? centre.Base : 0 };
            all.AddRange(tops);
            foreach (var t in all)
            {
                var room = true;
                for (var i = 0; i < tops.Count; i++) if (!(tops[i] <= t || los[i] >= t + HandRoom)) room = false;
                if (room) found.Add(t);
            }
            found.Sort();
            return found;
        }

        // walk.ts hangs: the body, HangReach tall under a hold at t, overlaps
        // nothing, has no ceiling under t, and no floor holds it up.
        static bool Hangs(Func<int, int, WalkColumn> columns, double x, double z, double t)
        {
            double floor, ceiling;
            bool hit;
            var f = Quantize(t - HangReach);
            Around(columns, x, z, f, HangReach, out floor, out ceiling, out hit);
            return !Overlaps(columns, x, z, f, HangReach) && ceiling >= t && floor < f - StepUp;
        }

        // walk.ts holding: the hold a walker hanging toward d with feet at y has.
        static bool Holding(Func<int, int, WalkColumn> columns, double x, double z, double y, int d, out double t)
        {
            foreach (var hold in Holds(columns, x, z, d))
                if (hold > y && hold <= y + HangReach && Hangs(columns, x, z, hold)) { t = hold; return true; }
            t = 0;
            return false;
        }

        // walk.ts gripped: the same for one that already hangs, and may be on its
        // way round the end of the ledge; over: how many cells along it holds.
        static bool Gripped(Func<int, int, WalkColumn> columns, double x, double z, double y, int d, Func<int, int, bool> solid, out double t, out int over)
        {
            var at = DirX[d] != 0 ? z : x;
            var here = CellOf(at);
            for (var i = 0; i < 3; i++)
            {
                over = i == 0 ? 0 : CellOf(i == 1 ? at - Radius - 2 * Edge : at + Radius + 2 * Edge) - here;
                var near = new List<double>();
                foreach (var hold in Holds(columns, x, z, d, over))
                    if (hold > y && hold <= y + HangReach && Hangs(columns, x, z, hold)) near.Add(hold);
                if (near.Count == 0) continue;
                t = near[near.Count - 1];
                double stand;
                if (near.Count > 1 && t - HangReach - y < -Edge && Ledge(columns, x, z, y, d, y, solid, out stand) && near.Contains(stand)) t = stand;
                return true;
            }
            t = 0; over = 0;
            return false;
        }

        // walk.ts caught: a hold the hands pass falling from `from` to `to`,
        // toward the input first, then any way the walker touches. gone: the way
        // to the ledge it let go, which it hasn't cleared: only one lower than that then.
        static readonly int[] Any = { 1, 2, 3, 4 };
        static bool Caught(Func<int, int, WalkColumn> columns, double x, double z, double from, double to, int mx, int mz, int gone,
            out int d, out double t)
        {
            var order = new List<int> { mx > 0 ? 1 : mx < 0 ? 2 : 0, mz > 0 ? 3 : mz < 0 ? 4 : 0 };
            order.AddRange(Any);
            var under = double.PositiveInfinity;
            if (gone != 0)
            {
                under = double.NegativeInfinity;
                foreach (var hold in Holds(columns, x, z, gone)) if (hold <= from + HangReach) under = Math.Max(under, hold);
            }
            foreach (var cd in order)
            {
                if (cd == 0) continue;
                var holds = Holds(columns, x, z, cd);
                for (var i = holds.Count - 1; i >= 0; i--)
                {
                    if (!(holds[i] <= from + HangReach && holds[i] >= to + HangReach && holds[i] < under)) continue;
                    if (Hangs(columns, x, z, holds[i])) { d = cd; t = holds[i]; return true; }
                }
            }
            d = 0; t = 0;
            return false;
        }

        // walk.ts cleared: whether the ledge toward d that the hands let go is
        // behind a walker that fell from feet at from to feet at to.
        static bool Cleared(Func<int, int, WalkColumn> columns, double x, double z, double from, double to, int d)
        {
            var under = false;
            foreach (var t in Holds(columns, x, z, d))
            {
                if (t <= from + HangReach && t > to + HangReach) return true;
                if (t > to && t <= to + HangReach) under = true;
            }
            return !under;
        }

        // walk.ts lower: a walker that ducked off an edge, back against it and
        // down into a hang from it; false if it falls.
        static bool Lower(Func<int, int, WalkColumn> columns, double fromX, double fromZ, ref double x, ref double z, ref double y,
            ref double vy, ref bool crouch, ref int grip, int mx, int mz)
        {
            int dx = mx > 0 ? 2 : mx < 0 ? 1 : 0, dz = mz > 0 ? 4 : mz < 0 ? 3 : 0;
            var first = Math.Abs(mx) >= Math.Abs(mz);
            for (var i = 0; i < 2; i++)
            {
                var d = (i == 0) == first ? dx : dz;
                if (d == 0) continue;
                int ax = DirX[d], az = DirZ[d];
                var hx = ax != 0 ? Quantize(CellOf(fromX + ax * (Radius - Edge)) - ax * (.5 + Radius)) : x;
                var hz = az != 0 ? Quantize(CellOf(fromZ + az * (Radius - Edge)) - az * (.5 + Radius)) : z;
                if ((hx - x) * ax + (hz - z) * az < -2 * Edge) continue;
                var at = Reframe(columns, x, z, hx, hz, y);
                foreach (var t in Holds(columns, hx, hz, d))
                {
                    if (!(Math.Abs(t - at) <= StepDown && Hangs(columns, hx, hz, t))) continue;
                    var f = Quantize(Math.Min(at, t) - MantleSpeed * TickSeconds);
                    if (Overlaps(columns, hx, hz, f, Crouch)) break;
                    x = hx; z = hz; y = f; vy = -MantleSpeed; crouch = true; grip = HangGrip + d;
                    return true;
                }
            }
            return false;
        }

        // walk.ts tread: one step on the ground, and off an edge.
        static void Tread(ref double x, ref double z, ref double y, ref double vy, ref bool crouch, ref int grip, int mx, int mz, int act,
            Func<int, int, bool> solid, Func<int, int, WalkColumn> columns, bool hands, double h, double step, Func<int, int, WalkGrade> slopes)
        {
            double x0 = x, z0 = z, y0 = y;
            Climb(ref x, ref z, ref y, mx, mz, solid, columns, h, step, slopes, act);
            var on = Bearing(columns, x, z, y);
            if ((x == x0 && z == z0) || on >= y - StepDown) { vy = 0; grip = 0; return; }
            // Something beside it still holds it, a little higher.
            var up = Leans(columns, x, z, y);
            if (up > y)
            {
                if (Overlaps(columns, x, z, up, h)) { x = x0; z = z0; y = y0; } else y = up;
                vy = 0; grip = 0;
                return;
            }
            if ((act & Duck) != 0 && hands && Lower(columns, x0, z0, ref x, ref z, ref y, ref vy, ref crouch, ref grip, mx, mz)) return;
            vy = -1 / Grid;
            grip = y - on <= StepOff ? Stepped : 0;
        }

        // walk.ts hang: one tick hanging toward d. began: the duck it began with has
        // been held since, and doesn't let go.
        static void Hang(Func<int, int, WalkColumn> columns, ref double x, ref double z, ref double y, ref double vy, ref bool crouch, ref int grip,
            int d, int mx, int mz, int act, Func<int, int, bool> solid, bool hands, bool began)
        {
            double t;
            int along;
            if (crouch && (act & Duck) == 0)
            {
                double low, high;
                bool over;
                Around(columns, x, z, y, Body, out low, out high, out over);
                if (!over) crouch = false;
            }
            if (!hands || !Gripped(columns, x, z, y, d, solid, out t, out along)) { vy = -1 / Grid; grip = Spent; return; }
            if ((act & Duck) != 0 && !began) { vy = -1 / Grid; grip = Dropped + Left * (5 + d); return; }
            // Let go of where it can't stand up yet, it stays crouched, and says so.
            var extra = began && (act & Duck) != 0 ? crouch ? 0 : Kept : crouch ? Left : 0;
            var held = HangGrip + d + extra;
            if ((act & Hold) != 0)
            {
                double lt, floor, ceiling;
                bool hit;
                var clear = Ledge(columns, x, z, y, d, t - 1 / Grid, solid, out lt) && lt == t;
                var cap = clear ? t : Quantize(t - 1);
                Around(columns, x, z, y, Body, out floor, out ceiling, out hit);
                if (cap + Body > ceiling) cap = Math.Floor((ceiling - Body) * Grid) / Grid;
                var f = Math.Max(y, Math.Min(cap, Quantize(y + MantleSpeed * TickSeconds)));
                if (clear && f == t) { y = f; vy = 0; grip = d; return; }
                vy = f > y ? MantleSpeed : 0;
                y = f;
                grip = held;
                return;
            }
            var rest = Quantize(t - HangReach);
            var g = y <= rest ? y : Math.Max(rest, Quantize(y - MantleSpeed * TickSeconds));
            if (g == y && Shimmy(columns, ref x, ref z, ref y, ref d, mx, mz, solid)) { vy = 0; grip = HangGrip + d + extra; return; }
            vy = g < y ? -MantleSpeed : 0;
            y = g;
            grip = held;
        }

        // walk.ts hangable: whether a walker could hang at (x, z), feet at y, by the
        // ledge toward d, so many cells along, that is as high as its hands.
        static bool Hangable(Func<int, int, WalkColumn> columns, double x, double z, double y, int d, int over, Func<int, int, bool> solid)
        {
            for (int k = CellOf(x - Radius + Edge); k <= CellOf(x + Radius - Edge); k++)
                for (int j = CellOf(z - Radius + Edge); j <= CellOf(z + Radius - Edge); j++)
                    if (solid(k, j)) return false;
            foreach (var t in Holds(columns, x, z, d, over))
                if (Math.Abs(t - HangReach - y) <= Edge) return Hangs(columns, x, z, t);
            return false;
        }

        // walk.ts shimmy: one tick along the ledge toward d, and round its corners.
        // False: it stays.
        static bool Shimmy(Func<int, int, WalkColumn> columns, ref double x, ref double z, ref double y, ref int d, int mx, int mz, Func<int, int, bool> solid)
        {
            int dx = DirX[d], dz = DirZ[d];
            double into = Math.Abs((double)mx * dx + (double)mz * dz);
            int side = dx != 0 ? mz : mx;
            if (Math.Abs((double)side) * 2 <= into) return false;
            double t;
            int held;
            if (!Gripped(columns, x, z, y, d, solid, out t, out held)) return false;
            double x0 = x, z0 = z, y0 = y, at = dx != 0 ? z : x;
            int s = side > 0 ? 1 : -1, here = CellOf(at);
            var far = Math.Abs((double)side) * ShimmySpeed * TickSeconds / Math.Max(Math.Sqrt((double)mx * mx + (double)mz * mz), InputScale);
            Func<int, int, bool> shut = (k, j) => solid(k, j) || Obstructs(columns, x0, z0, y0, HangReach, k, j);
            var to = Axis(at, dx != 0 ? x : z, s * far, dx != 0 ? (a, c) => shut(c, a) : shut);
            // The ways along: ahead and back, 1 to 4.
            int ahead = dx != 0 ? s > 0 ? 3 : 4 : s > 0 ? 1 : 2, back = ahead % 2 != 0 ? ahead + 1 : ahead - 1, next = d;
            Func<double, double, int, int, bool> could = (v, on, way, over) =>
            {
                double px = dx != 0 ? Quantize(x0 + dx * on) : Quantize(v), pz = dz != 0 ? Quantize(z0 + dz * on) : Quantize(v);
                return Hangable(columns, px, pz, Reframe(columns, x0, z0, px, pz, y0), way, over, solid);
            };
            var lead = CellOf(to + s * Hand);
            if (s * (here + held - lead) <= 0 && !Hangable(columns, x, z, y, d, lead - here, solid))
            {
                // The ledge ends here. Round its corner, if the hands can go on along the next side of what they hold.
                double end = here + held + s * .5, corner = end + s * Radius;
                if (could(corner, 0, back, dx + dz) && could(corner, Radius + Hand, back, 0))
                {
                    if (s * (to - corner) >= -Edge) { to = corner; next = back; }
                }
                else to = s > 0 ? Math.Max(at, Math.Min(to, end - Hand)) : Math.Min(at, Math.Max(to, end + Hand));
            }
            else if (Math.Abs((double)side) > into && s * (to - at) < far - 2 * Edge && could(to, 0, ahead, 0)) next = ahead;
            double nx = dx != 0 ? Quantize(x) : Quantize(to), nz = dz != 0 ? Quantize(z) : Quantize(to), f = Reframe(columns, x, z, nx, nz, y);
            if ((next == d && nx == x && nz == z) || !Gripped(columns, nx, nz, f, next, solid, out t, out held)) return false;
            x = nx; z = nz; y = f; d = next;
            return true;
        }

        // walk.ts springs: the kick of a leap out from the face toward d, or 0.
        static int Springs(Func<int, int, WalkColumn> columns, double x, double z, double y, bool crouch, int d, int act,
            Func<int, int, bool> solid, Func<int, int, WalkGrade> slopes, WalkWallrun wallrun)
        {
            double floor, ceiling;
            var hit = false;
            if (crouch) Around(columns, x, z, y, Body, out floor, out ceiling, out hit);
            return (act & Stay) != 0 ? 0 : PushOff(columns, x, z, y, hit ? Crouch : Body, d, solid, slopes,
                wallrun != null && wallrun.LeapPush > 0 ? wallrun : null);
        }

        // walk.ts handhold: what a walker hanging toward d, feet at y, has its hands
        // on: whether it stands on something (footed), and whether there is nothing
        // over or under it (open), with its underside at under.
        static bool Handhold(Func<int, int, WalkColumn> columns, double x, double z, double y, int d, Func<int, int, bool> solid,
            out bool footed, out bool open, out double under)
        {
            double t;
            int over;
            footed = open = false;
            under = double.NegativeInfinity;
            if (!Gripped(columns, x, z, y, d, solid, out t, out over)) return false;
            int dx = DirX[d], dz = DirZ[d];
            int k = dx != 0 ? CellOf(x + dx * (Radius + 2 * Edge)) : CellOf(x) + over, j = dz != 0 ? CellOf(z + dz * (Radius + 2 * Edge)) : CellOf(z) + over;
            double lx = dx != 0 ? k - dx * .5 : Clamp(x, k - .5, k + .5), lz = dz != 0 ? j - dz * .5 : Clamp(z, j - .5, j + .5);
            WalkColumn centre = columns(CellOf(x), CellOf(z)), col = columns(k, j);
            if (col == null) return true;
            var shift = centre != null ? 0 : -col.Base;
            var foot = t - 1;
            foreach (var s in col.Spans)
                if (Quantize(TopOf(s, lx, lz) + shift) == t) { foot = Math.Max(foot, s.Lo + shift); under = Math.Max(under, s.Lo + shift); }
            footed = col.Base + shift >= foot;
            foreach (var s in col.Spans) if (s.Lo + shift < foot && TopOf(s, lx, lz) + shift >= foot) footed = true;
            if (footed) return true;
            open = col.Base + shift < under - 1;
            foreach (var s in col.Spans)
            {
                var top = TopOf(s, lx, lz) + shift;
                if (s.Lo + shift < t + 1 && top > under - 1 && Quantize(top) != t) open = false;
            }
            return true;
        }

        // walk.ts hangLeap: what a press of jump does for a walker hanging toward d,
        // looking as act says: the speed up and the kick it leaves with, and the
        // feet it leaves from. False: no jump from there.
        static bool HangLeap(Func<int, int, WalkColumn> columns, double x, double z, ref double y, ref double vy, bool crouch, int d, int act,
            Func<int, int, bool> solid, Func<int, int, WalkGrade> slopes, WalkWallrun wallrun, out int kick)
        {
            bool footed, open, hit = false;
            double under, floor, ceiling;
            kick = 0;
            if (!Handhold(columns, x, z, y, d, solid, out footed, out open, out under)) return false;
            // Under the ledge at once, so that it isn't what the hands catch first.
            var low = y - 1 / Grid;
            if (!footed)
            {
                if ((act & (Away | Plus | Minus | Stay)) != 0 || !open) return false;
                // Forward under a thin floor: down as far as that takes, at most a step.
                var f = Math.Min(low, Math.Floor((under - Body) * Grid) / Grid);
                if (y - f <= StepUp && !Overlaps(columns, x, z, f, Body))
                    kick = PushOff(columns, x, z, f, Body, d % 2 != 0 ? d + 1 : d - 1, solid, slopes, wallrun != null && wallrun.LeapPush > 0 ? wallrun : null);
                if (kick == 0) return false;
                y = f; vy = -1 / Grid;
                return true;
            }
            if ((act & Away) != 0)
            {
                kick = Springs(columns, x, z, y, crouch, d, act, solid, slopes, wallrun);
                if (kick == 0) return false;
                y = low; vy = -1 / Grid;
                return true;
            }
            // Up, or up and along: only with room over the head to start with.
            if (crouch) Around(columns, x, z, y, Body, out floor, out ceiling, out hit);
            var h = hit ? Crouch : Body;
            var side = (act & (Plus | Minus)) != 0;
            var up = side ? (wallrun != null && wallrun.LeapPush > 0 ? wallrun : Bare).LeapUp : JumpSpeed;
            Around(columns, x, z, y, h, out floor, out ceiling, out hit);
            if (Quantize(y + (up - Gravity * TickSeconds) * TickSeconds) + h > ceiling) return false;
            if (side)
            {
                kick = Springs(columns, x, z, y, crouch, (DirX[d] != 0 ? 3 : 1) + ((act & Plus) != 0 ? 1 : 0), act, solid, slopes, wallrun);
                if (kick == 0) return false;
            }
            vy = up;
            return true;
        }

        // walk.ts clamber: one tick on a tagged face toward d.
        static void Clamber(Func<int, int, WalkColumn> columns, ref double x, ref double z, ref double y, ref double vy, ref bool crouch, ref int grip,
            int d, Func<int, int, bool> solid)
        {
            double top, t, floor, ceiling;
            bool hit;
            if (!Surface(columns, x, z, y, Body, d, out top)) { vy = -1 / Grid; grip = Spent; return; }
            if (Holding(columns, x, z, y, d, out t)) { Hang(columns, ref x, ref z, ref y, ref vy, ref crouch, ref grip, d, 0, 0, Hold, solid, true, false); return; }
            if (Ledge(columns, x, z, y, d, y, solid, out t))
            {
                var rise = Math.Min(t, Quantize(y + MantleSpeed * TickSeconds));
                vy = rise == t ? 0 : MantleSpeed;
                y = rise;
                grip = d;
                return;
            }
            var f = Math.Min(Quantize(y + ClimbSpeed * TickSeconds), Quantize(top - 1));
            Around(columns, x, z, y, Body, out floor, out ceiling, out hit);
            if (f + Body > ceiling) f = Math.Floor((ceiling - Body) * Grid) / Grid;
            if (f < y) f = y;
            vy = f > y ? ClimbSpeed : 0;
            y = f;
            grip = ClimbGrip + d;
        }

        /// Wallrunning (walk.ts): in the air with the run key held (Sprint)
        /// beside a wall, whichever way it is asked to go or none, a
        /// character with free hands and time left rises under half gravity and
        /// falls with the damper on. Busy hands end it, and the chance to leap. Each such tick uses one of its ticks; standing on ground
        /// that holds it gives them all back.
        public const double WallrunReach = 1.0 / 16;
        public static int WallrunTicks(double seconds) { return (int)Math.Floor(seconds / TickSeconds + .5); }
        /// Feathering (walk.ts): in the air with jump held (Hold), half the
        /// gravity for as many ticks as a character has, on a wall or off it,
        /// given back as those are.
        public static int FeatherTicks(double seconds) { return WallrunTicks(seconds); }

        /// What a wallrunning character does (walk.ts RUN and SLIDE): it runs
        /// while it rises or goes along the wall fast, and slides while it falls
        /// with little or no way along it. RunStart cells a second make a run of
        /// a slide, which stays one down to RunKeep.
        public const int Run = 1, Slides = 2;
        public const double RunStart = 3.5, RunKeep = 2.5;
        const int Leaps = 32;

        /// A walker's ride as one number: Run, Slides or 0, the way to the wall,
        /// 1 to 4 as WayX and WayZ have them or 0, and the leaps off walls since
        /// it last stood on stable ground.
        public static int Ride(int state, int wall, int leaps) { return state + 4 * wall + Leaps * leaps; }
        /// What a ride says, each on its own.
        public static int RideState(int ride) { return ride % 4; }
        public static int RideWall(int ride) { return ride % Leaps / 4; }
        public static int RideLeaps(int ride) { return ride / Leaps; }
        /// The same, off the wall: only its leaps are left.
        public static int Unridden(int ride) { return ride - ride % Leaps; }

        /// The tick from (x0, z0), ride0 and kick0 to where a walker is now, with
        /// what it did on its wall by how far it went (walk.ts rated).
        public static void Rate(double x0, double z0, int ride0, int kick0, double x, double z, double vy, ref int kick, ref int ride)
        {
            var wall = RideWall(ride);
            if (wall == 0) return;
            var along = Math.Abs(DirX[wall] != 0 ? z - z0 : x - x0) / TickSeconds;
            int graceState, graceWall;
            GraceOf(kick0, out graceState, out graceWall);
            var ran = RideState(ride0) == Run || graceState == Run;
            var state = vy > 0 || along >= (ran ? RunKeep : RunStart) ? Run : Slides;
            ride = Ride(state, wall, RideLeaps(ride));
            if (kick != 0) kick = kick - kick % Kick + 4 * state + wall;
        }

        /// Walljumping (walk.ts): what a leap off a wall costs in wallrun
        /// ticks, how kick is made up, and the act bit StaticVoidBodies gives a
        /// leap with somebody in its way.
        public const int WalljumpTicks = 20, Kick = 16, Stay = 256;
        // A leap by a character with no wallrun of its own (walk.ts LEAP).
        static readonly WalkWallrun Bare = new WalkWallrun { LeapUp = JumpSpeed, LeapOut = 6, LeapPush = WallrunTicks(.3), LeapGrace = WallrunTicks(.15) };
        /// The way a kick carries its walker out from a wall, 1 to 4; 0 for none.
        public static int Leaping(int kick) { return kick % Kick <= 4 ? kick % Kick : 0; }
        // The wall a kick may still leap off, and what was done on it.
        static void GraceOf(int kick, out int state, out int wall)
        {
            var code = kick % Kick;
            state = code > 4 && code <= 12 ? code <= 8 ? Run : Slides : 0;
            wall = state != 0 ? (code - 1) % 4 + 1 : 0;
        }

        /// The kick that sends a body straight out from the wall or face toward d
        /// beside it, or 0 with no room for a tick of it (walk.ts pushOff). leap:
        /// what it leaps by, or null for a game's defaults.
        public static int PushOff(Func<int, int, WalkColumn> columns, double x, double z, double y, double h, int d,
            Func<int, int, bool> solid, Func<int, int, WalkGrade> slopes = null, WalkWallrun leap = null)
        {
            if (leap == null) leap = Bare;
            var way = d % 2 != 0 ? d + 1 : d - 1;
            var far = leap.LeapOut * TickSeconds;
            double tx = x + DirX[way] * far, tz = z + DirZ[way] * far, nx = x, nz = z;
            Over(ref nx, ref nz, y, h, DirX[way] * far, DirZ[way] * far, solid, columns, slopes, false);
            if (Math.Abs(nx - tx) > 2 * Edge || Math.Abs(nz - tz) > 2 * Edge) return 0;
            return Kick * leap.LeapPush + way;
        }

        /// A walljump off the wall toward d by a body that ran (Run) or slid
        /// (Slides) on it (walk.ts leapOff): its new vy and kick, and the wallrun
        /// ticks used and leaps made after it. False, with nothing changed, when it
        /// can't. stay: somebody stands where it would go.
        public static bool LeapOff(Func<int, int, WalkColumn> columns, double x, double z, double y, double h, int d, int state, WalkWallrun wallrun,
            Func<int, int, bool> solid, Func<int, int, WalkGrade> slopes, bool stay, ref double vy, ref int kick, ref int used, ref int leaps)
        {
            if (wallrun.LeapPush <= 0 || wallrun.Ticks - used <= WalljumpTicks) return false;
            if (!Flank(columns, x, z, y, h, wallrun.Wall, d, CellOf(DirX[d] != 0 ? x : z) + DirX[d] + DirZ[d])) return false;
            var to = 0;
            if (state == Slides)
            {
                if (!stay) to = PushOff(columns, x, z, y, h, d, solid, slopes, wallrun);
                if (to == 0) return false;
            }
            else
            {
                if (state != Run || vy >= wallrun.LeapUp) return false;
                double floor, ceiling;
                bool hit;
                Around(columns, x, z, y, h, out floor, out ceiling, out hit);
                if (y + wallrun.LeapUp * TickSeconds + h > ceiling) return false;
                vy = wallrun.LeapUp;
            }
            kick = to;
            used += WalljumpTicks;
            leaps++;
            return true;
        }

        /// The fastest one step of walking goes, and the act bit
        /// StaticVoidBodies.Run gives the steps after a tick's first (walk.ts
        /// GLIDE).
        public const double SprintMax = 6.5;
        public const int Glide = 512;
        /// The one of StaticVoidBodies.Among (walk.ts LOW): somebody else's
        /// body holds this one up or down, so it isn't free in the air, and may
        /// be crouched there as on the ground.
        public const int Low = 1024;

        // walk.ts glide: one more step across within a tick.
        static void Onward(ref double x, ref double z, ref double y, ref double vy, ref bool crouch, ref int grip, int mx, int mz, int act,
            Func<int, int, bool> solid, Func<int, int, WalkColumn> columns, bool hands, double step, Func<int, int, WalkGrade> slopes)
        {
            var h = crouch ? Crouch : Body;
            if (vy == 0)
            {
                double downX, downZ;
                if (!Downhill(slopes, columns, solid, CellOf(x), CellOf(z), out downX, out downZ))
                    Tread(ref x, ref z, ref y, ref vy, ref crouch, ref grip, mx, mz, act, solid, columns, hands, h, step, slopes);
                return;
            }
            double nx = x, nz = z;
            Across(ref nx, ref nz, y, h, mx, mz, step, solid, columns, slopes, grip == Stepped);
            var f = Reframe(columns, x, z, nx, nz, y);
            if (Overlaps(columns, nx, nz, f, h)) return;
            x = nx; z = nz; y = f;
        }

        // The highest top a footprint reaches in the row of cells it is about to
        // enter: at column k along X, at row k along Z.
        static double Row(Func<int, int, WalkColumn> columns, double x, double z, double f, int k, bool alongX)
        {
            var top = double.NegativeInfinity;
            var across = alongX ? z : x;
            for (int c = CellOf(across - Radius + Edge); c <= CellOf(across + Radius - Edge); c++)
                top = Math.Max(top, alongX ? Below(columns, x, z, f, k, c) : Below(columns, x, z, f, c, k));
            return top;
        }

        // walk.ts airAxis: X first, then Z, at the height a body in the air is at.
        static void Across(ref double x, ref double z, double y, double h, int mx, int mz, double step,
            Func<int, int, bool> solid, Func<int, int, WalkColumn> columns, Func<int, int, WalkGrade> slopes, bool stepped)
        {
            var scale = step / Math.Max(Math.Sqrt((double)mx * mx + (double)mz * mz), InputScale);
            Over(ref x, ref z, y, h, mx * scale, mz * scale, solid, columns, slopes, stepped);
        }

        static void Over(ref double x, ref double z, double y, double h, double dx, double dz,
            Func<int, int, bool> solid, Func<int, int, WalkColumn> columns, Func<int, int, WalkGrade> slopes, bool stepped)
        {
            double x0 = x, z0 = z;
            var on = stepped ? Bearing(columns, x0, z0, y) : 0;
            var ax = Axis(x0, z0, dx, (k, j) =>
                AirBlocks(columns, solid, k, j, x0, z0, y, h, stepped, stepped ? Math.Max(on, Row(columns, x0, z0, y, k, true)) : 0));
            if (slopes != null) ax = Reach(slopes, columns, solid, y, x0, z0, ax, z0, true);
            // Its feet as the column it is in by now counts them.
            var f = Reframe(columns, x0, z0, ax, z0, y);
            var next = stepped ? Bearing(columns, ax, z0, f) : 0;
            var az = Axis(z0, ax, dz, (a, c) =>
                AirBlocks(columns, solid, c, a, ax, z0, f, h, stepped, stepped ? Math.Max(next, Row(columns, ax, z0, f, a, false)) : 0));
            if (slopes != null) az = Reach(slopes, columns, solid, f, ax, z0, ax, az, false);
            z = Quantize(az);
            x = Quantize(ax);
        }

        // walk.ts flank: whether a wall stands in the row of cells next, beside a body that doesn't reach into it.
        static bool Flank(Func<int, int, WalkColumn> columns, double x, double z, double f, double h, Func<int, int, double> wall, int d, int next)
        {
            double along = DirX[d] != 0 ? x : z, across = DirX[d] != 0 ? z : x;
            if (next == CellOf(along + (DirX[d] + DirZ[d]) * (Radius - Edge))) return false;
            for (int c = CellOf(across - Radius + Edge); c <= CellOf(across + Radius - Edge); c++)
                if (DirX[d] != 0 ? Stands(columns, x, z, f, h, wall, next, c) : Stands(columns, x, z, f, h, wall, c, next)) return true;
            return false;
        }

        // walk.ts flanked: the wall within reach of that body's side, 1 to 4, or 0:
        // the one toward was if it is there, else the one it pushes toward most.
        static int Flanked(Func<int, int, WalkColumn> columns, double x, double z, double f, double h, int mx, int mz, Func<int, int, double> wall, int was)
        {
            int found = 0;
            double most = 0;
            for (int d = 1; d <= 4; d++)
            {
                var into = (double)mx * DirX[d] + (double)mz * DirZ[d];
                if (!Flank(columns, x, z, f, h, wall, d, CellOf((DirX[d] != 0 ? x : z) + (DirX[d] + DirZ[d]) * (Radius + WallrunReach)))) continue;
                if (d == was) return d;
                if (found == 0 || into > most) { found = d; most = into; }
            }
            return found;
        }

        /// For the view alone, which leans away from it (StaticVoidWallLean): the
        /// wall a walker with the run key held runs on, as Move goes by it. False
        /// for none: standing, stepping down, climbing, mantling, hanging, out of ticks, or
        /// beside no wall. wallX and wallZ add up the ways to all it touches, so 0
        /// both between two walls.
        public static bool Ridden(Func<int, int, WalkColumn> columns, double x, double z, double y, double vy, bool crouch, int grip,
            int wallran, int ticks, Func<int, int, double> wall, out int wallX, out int wallZ)
        {
            wallX = wallZ = 0;
            var walls = Walls(columns, x, z, y, vy, crouch, grip, wallran, ticks, wall);
            for (int d = 1; d <= 4; d++)
                if ((walls & 1 << d) != 0) { wallX += DirX[d]; wallZ += DirZ[d]; }
            return walls != 0;
        }

        // The same walls one by one, the bit 1 << d for each way d.
        static int Walls(Func<int, int, WalkColumn> columns, double x, double z, double y, double vy, bool crouch, int grip,
            int wallran, int ticks, Func<int, int, double> wall)
        {
            if (vy == 0 || Clinging(grip) || grip == Stepped || wallran >= ticks) return 0;
            var walls = 0;
            for (int d = 1; d <= 4; d++)
                if (Flank(columns, x, z, y, crouch ? Crouch : Body, wall, d, CellOf((DirX[d] != 0 ? x : z) + (DirX[d] + DirZ[d]) * (Radius + WallrunReach))))
                    walls |= 1 << d;
            return walls;
        }

        /// The ways 1 to 4 that grip and ride speak of: +x, -x, +z, -z.
        public static int WayX(int d) { return DirX[d]; }
        public static int WayZ(int d) { return DirZ[d]; }

        /// For the view alone: the ledge a walker's hands are on while it hangs
        /// or mantles, from its row as it stands: the way to it and how high its
        /// top is, in the walker's own heights. over: how many cells along it from
        /// the walker's own the held one is, at the end of a ledge. False for none,
        /// and on a ladder.
        public static bool Edged(Func<int, int, WalkColumn> columns, Func<int, int, bool> solid, double x, double z, double y, double vy, int grip,
            out int d, out double top, out int over)
        {
            top = y; over = 0;
            d = Hanging(grip) ? HandsOn(grip) - HangGrip : grip >= 1 && grip <= 4 ? grip : 0;
            if (d == 0) return false;
            if (Hanging(grip)) return Gripped(columns, x, z, y, d, solid, out top, out over);
            // Once up, it goes onto the ledge level with it.
            return vy <= 0 || Ledge(columns, x, z, y, d, y - 1 / Grid, solid, out top);
        }

        /// For the view alone: how far a view turns with a walker that goes round a
        /// corner of the ledge it hangs from, in quarter turns to the right: 1, -1
        /// or, for anything else, 0.
        public static int Corner(int before, int after)
        {
            if (!Hanging(before) || !Hanging(after)) return 0;
            int a = HandsOn(before) - HangGrip, b = HandsOn(after) - HangGrip;
            // To the right of +z is +x.
            return DirZ[a] * DirX[b] - DirX[a] * DirZ[b];
        }

        /// For the view alone: whether that ledge goes on at across, along it, with
        /// nothing in front of it there that a wrist would be in.
        public static bool EdgeAt(Func<int, int, WalkColumn> columns, Func<int, int, bool> solid, double x, double z, int d, double across, double top)
        {
            int k = DirX[d] != 0 ? CellOf(x) : CellOf(across), j = DirX[d] != 0 ? CellOf(across) : CellOf(z);
            if (solid(k, j)) return false;
            WalkColumn centre = columns(CellOf(x), CellOf(z)), front = columns(k, j);
            if (front != null)
            {
                var shift = centre != null ? 0 : -front.Base;
                if (front.Base + shift > top) return false;
                foreach (var s in front.Spans)
                    if (s.Lo + shift < top + HandRoom && TopOf(s, k, j) + shift > top) return false;
            }
            foreach (var hold in DirX[d] != 0 ? Holds(columns, x, across, d) : Holds(columns, across, z, d))
                if (Math.Abs(hold - top) < 1.0 / 64) return true;
            return false;
        }

        /// For the view alone: the highest place from high down to low where a
        /// hand's width of the wall toward d stands at across, along it, for a
        /// walker with feet at y. All in the walker's own heights.
        public static bool Palm(Func<int, int, WalkColumn> columns, Func<int, int, double> wall, double x, double z, int d, double across,
            double high, double low, out double at)
        {
            const double Half = .1;
            var next = CellOf((DirX[d] != 0 ? x : z) + (DirX[d] + DirZ[d]) * (Radius + WallrunReach));
            for (at = high; at >= low; at -= 1.0 / 16)
            {
                var all = true;
                for (int i = 0; i < 4 && all; i++)
                {
                    int c = CellOf(across + (i % 2 == 0 ? -Half : Half));
                    var h = at + (i < 2 ? -Half : Half);
                    all = DirX[d] != 0 ? Stands(columns, x, z, h, Edge, wall, next, c) : Stands(columns, x, z, h, Edge, wall, c, next);
                }
                if (all) return true;
            }
            return false;
        }

        static bool Stands(Func<int, int, WalkColumn> columns, double x, double z, double f, double h, Func<int, int, double> wall, int k, int j)
        {
            WalkColumn centre = columns(CellOf(x), CellOf(z)), col = columns(k, j);
            var shift = centre != null ? 0 : col != null ? -col.Base : 0;
            var ground = col != null ? col.Base + shift : centre != null ? centre.Base : 0;
            if (ground <= f && ground + Quantize(wall(k, j)) > f) return true;
            if (col == null) return false;
            double tx = Clamp(x, k - .5, k + .5), tz = Clamp(z, j - .5, j + .5);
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
            var grip = 0;
            Move(ref x, ref z, ref y, ref vy, ref crouch, ref grip, mx, mz, act, solid, columns, true);
        }

        /// Move with mantling: grip as the server's motion row has it, and
        /// whether the walker's hands are free (no drawn weapon). sprint: how far
        /// a Sprint tick goes, in cells; 0 for a game without one. slopes: the
        /// ground's, in a world with ground too steep to stand on.
        public static void Move(ref double x, ref double z, ref double y, ref double vy, ref bool crouch, ref int grip,
            int mx, int mz, int act, Func<int, int, bool> solid, Func<int, int, WalkColumn> columns, bool hands, double sprint = 0,
            Func<int, int, WalkGrade> slopes = null)
        {
            int wallran = 0, kick = 0, ride = 0, feathered = 0;
            Move(ref x, ref z, ref y, ref vy, ref crouch, ref grip, ref wallran, ref kick, ref ride, ref feathered, mx, mz, act, solid, columns, hands, sprint, slopes, null, 0);
        }

        /// Move with wallrunning: wallran is the ticks of it used since the
        /// walker last stood on stable ground, kick where it is with leaping
        /// off a wall, ride what it does on one (Ride), wallrun what it has, or
        /// null. feathered is the ticks of feathering used as wallran is,
        /// feather the ones it has.
        public static void Move(ref double x, ref double z, ref double y, ref double vy, ref bool crouch, ref int grip, ref int wallran, ref int kick, ref int ride, ref int feathered,
            int mx, int mz, int act, Func<int, int, bool> solid, Func<int, int, WalkColumn> columns, bool hands, double sprint,
            Func<int, int, WalkGrade> slopes, WalkWallrun wallrun, int feather)
        {
            if ((act & Glide) != 0) { Onward(ref x, ref z, ref y, ref vy, ref crouch, ref grip, mx, mz, act, solid, columns, hands, sprint, slopes); return; }
            double x0 = x, z0 = z;
            int ride0 = ride, kick0 = kick, leaps = RideLeaps(ride), wall = 0;
            Ticked(ref x, ref z, ref y, ref vy, ref crouch, ref grip, ref wallran, ref kick, ref leaps, ref feathered, ref wall, RideWall(ride), mx, mz, act, solid, columns, hands, sprint, slopes, wallrun, feather);
            crouch = StaysLow(x, z, y, vy, crouch, grip, act, columns);
            // Hanging gives back what the ground does.
            if (Hanging(grip)) wallran = leaps = feathered = 0;
            ride = Ride(0, wall, leaps);
            Rate(x0, z0, ride0, kick0, x, z, vy, ref kick, ref ride);
        }

        /// Whether a walker is still crouched at the end of a tick (walk.ts
        /// upright): nobody is in the open air, with room to stand up where it
        /// is. Hands on a ledge or a face hold it as they did.
        public static bool StaysLow(double x, double z, double y, double vy, bool crouch, int grip, int act, Func<int, int, WalkColumn> columns)
        {
            if (!crouch || vy == 0 || (act & Low) != 0 || Clinging(grip)) return crouch;
            double floor, ceiling;
            bool hit;
            Around(columns, x, z, y, Body, out floor, out ceiling, out hit);
            return hit;
        }

        // Move itself. leaps: made since stable ground, which this may add to or
        // clear; wall: the one it runs on now; was: the one it was on.
        static void Ticked(ref double x, ref double z, ref double y, ref double vy, ref bool crouch, ref int grip, ref int wallran, ref int kick, ref int leaps, ref int feathered, ref int wall, int was,
            int mx, int mz, int act, Func<int, int, bool> solid, Func<int, int, WalkColumn> columns, bool hands, double sprint,
            Func<int, int, WalkGrade> slopes, WalkWallrun wallrun, int feather)
        {
            double floor, ceiling;
            bool hit;
            double t;
            var falling = vy != 0;
            // Only a tick that ends in the air leaves any.
            // Set here too when a leap lets go of a face or a ledge.
            var kicked = kick;
            kick = 0;
            var held = Hanging(grip) || Climbing(grip);
            if (held)
            {
                var hung = Hanging(grip);
                var d = HandsOn(grip) - (hung ? HangGrip : ClimbGrip);
                double face;
                // Ducking lets go, but for the duck a hang began with; so does a face that is gone.
                var began = hung && ((crouch && grip < Left) || grip >= Kept);
                var holds = hands && ((act & Duck) == 0 || began) && (hung || Surface(columns, x, z, y, Body, d, out face));
                kicked = holds && (act & Jump) != 0 && !hung ? Springs(columns, x, z, y, crouch, d, act, solid, slopes, wallrun) : 0;
                var gone = holds && (act & Jump) != 0 && hung && HangLeap(columns, x, z, ref y, ref vy, crouch, d, act, solid, slopes, wallrun, out kicked);
                if (!gone && kicked == 0)
                {
                    if (hung) { Hang(columns, ref x, ref z, ref y, ref vy, ref crouch, ref grip, d, mx, mz, act, solid, hands, began); return; }
                    // Still climbing: jump held, pushing toward the face.
                    if (holds && (act & Hold) != 0 && (double)mx * DirX[d] + (double)mz * DirZ[d] > 0)
                    {
                        Clamber(columns, ref x, ref z, ref y, ref vy, ref crouch, ref grip, d, solid);
                        return;
                    }
                    var left = !holds || (act & Hold) != 0 ? 0 : grip < Left ? Loose : grip / Left - 1;
                    if (left > 0) { vy = 0; grip = ClimbGrip + d + Left * left; }
                    else { vy = -1 / Grid; grip = Spent; }
                    return;
                }
                if (gone) grip = 0; else { vy = -1 / Grid; grip = Spent; }
                if (kicked != 0) leaps++;
            }
            // Letting go of the duck it dropped from a ledge with, or landed since.
            var dropped = Dropping(grip);
            if (dropped && (act & Duck) == 0 && grip >= Dropped + 5 * Left) grip -= 5 * Left;
            var below = dropped ? grip / Left % 5 : 0;
            if (grip >= 1 && grip <= 4)
            {
                int gx = DirX[grip], gz = DirZ[grip];
                // Busy hands let go of the ledge, whenever they become busy.
                if (!hands) { vy = -1 / Grid; grip = Spent; return; }
                if (vy > 0)
                {
                    // Rising to the ledge.
                    if (!Ledge(columns, x, z, y, grip, y - 1 / Grid, solid, out t)) { vy = -1 / Grid; grip = Spent; return; }
                    var rise = Math.Min(t, Quantize(y + MantleSpeed * TickSeconds));
                    vy = rise == t ? 0 : MantleSpeed;
                    y = rise;
                    return;
                }
                // Onto it, at walking speed, to just past the edge.
                var ck = gx != 0 ? CellOf(x + gx * (Radius + 2 * Edge)) : 0;
                var cj = gz != 0 ? CellOf(z + gz * (Radius + 2 * Edge)) : 0;
                var lx = gx != 0 ? Quantize(ck - gx * (.5 - Radius - Edge)) : x;
                var lz = gz != 0 ? Quantize(cj - gz * (.5 - Radius - Edge)) : z;
                var nx = gx > 0 ? Math.Min(lx, Quantize(x + Step)) : gx < 0 ? Math.Max(lx, Quantize(x - Step)) : x;
                var nz = gz > 0 ? Math.Min(lz, Quantize(z + Step)) : gz < 0 ? Math.Max(lz, Quantize(z - Step)) : z;
                y = Reframe(columns, x, z, nx, nz, y);
                x = nx; z = nz; vy = 0;
                if (nx == lx && nz == lz) { grip = 0; wallran = 0; leaps = 0; feathered = 0; }
                return;
            }
            // On the ground, crouch while Duck is held. Stand up again where there
            // is room, and in the air whether it is held or not.
            if ((act & Duck) != 0 && (vy == 0 || (act & Low) != 0)) crouch = true;
            else if (crouch)
            {
                Around(columns, x, z, y, Body, out floor, out ceiling, out hit);
                if (!hit) crouch = false;
            }
            var h = crouch ? Crouch : Body;
            var step = crouch ? CrouchStep : (act & Sprint) != 0 && sprint > 0 ? sprint : Step;
            var air = vy != 0;
            if (!air) y = Stand(columns, x, z, y, h);
            // Sliding down a slope, the feet have nothing to push off from.
            double downX, downZ;
            var slips = !air && Downhill(slopes, columns, solid, CellOf(x), CellOf(z), out downX, out downZ);
            if (!air && !slips) { wallran = 0; leaps = 0; feathered = 0; }
            // Pushing into a tagged face with jump held: climb it.
            if (!air && !slips && grip == 0 && (act & Hold) != 0 && !crouch && hands)
            {
                var td = Toward(columns, x, z, y, mx, mz);
                if (td != 0) { Clamber(columns, ref x, ref z, ref y, ref vy, ref crouch, ref grip, td, solid); return; }
            }
            if (!air && !slips && (act & Jump) != 0 && !crouch) { air = true; vy = JumpSpeed; }
            if (!air)
            {
                Tread(ref x, ref z, ref y, ref vy, ref crouch, ref grip, mx, mz, act, solid, columns, hands, h, step, slopes);
                return;
            }
            var stepped = grip == Stepped;
            // The run key let go after a wallrun: a leap off the wall, or one that goes on.
            var leap = wallrun != null && wallrun.LeapPush > 0 ? wallrun : null;
            int way = Leaping(kicked), graceState, graceWall;
            GraceOf(kicked, out graceState, out graceWall);
            if (way == 0 && (leap == null || !hands)) kicked = 0;
            if (kicked != 0 && way == 0 && (act & Sprint) == 0 && graceWall != 0 &&
                LeapOff(columns, x, z, y, h, graceWall, graceState, leap, solid, slopes, (act & Stay) != 0, ref vy, ref kicked, ref wallran, ref leaps)) way = Leaping(kicked);
            if (way != 0)
            {
                var full = (act & Stay) != 0 ? 0 : InputScale;
                mx = DirX[way] * full; mz = DirZ[way] * full; step = (leap ?? Bare).LeapOut * TickSeconds;
            }
            var length = Math.Sqrt((double)mx * mx + (double)mz * mz);
            if (length > 0)
            {
                var scale = step / Math.Max(length, InputScale);
                double x0 = x, z0 = z, nx = x, nz = z;
                Across(ref nx, ref nz, y, h, mx, mz, step, solid, columns, slopes, stepped);
                // Pushing into a wall with jump held: mantle, once per time in the
                // air, and not while ducking.
                var d = mx != 0 && Math.Abs(nx - (x0 + mx * scale)) > 2 * Edge ? (mx > 0 ? 1 : 2)
                    : mz != 0 && Math.Abs(nz - (z0 + mz * scale)) > 2 * Edge ? (mz > 0 ? 3 : 4) : 0;
                if (d != 0 && !held && (grip == 0 || stepped || (dropped && below == 0)) && (act & Hold) != 0 && (act & Duck) == 0 && !crouch && hands)
                {
                    var from = Reframe(columns, x0, z0, nx, nz, y);
                    double top;
                    if (Surface(columns, nx, nz, from, Body, d, out top))
                    {
                        x = nx; z = nz; y = from;
                        Clamber(columns, ref x, ref z, ref y, ref vy, ref crouch, ref grip, d, solid);
                        return;
                    }
                    if (Ledge(columns, nx, nz, from, d, from + StepUp, solid, out t))
                    {
                        var rise = Math.Min(t, Quantize(from + MantleSpeed * TickSeconds));
                        x = nx; z = nz; y = rise;
                        vy = rise == t ? 0 : MantleSpeed;
                        grip = d;
                        return;
                    }
                }
                y = Reframe(columns, x0, z0, nx, nz, y);
                x = nx;
                z = nz;
                if (d != 0) way = 0;
            }
            else way = 0;
            // What is left of the leap, or of the time to let go in.
            kicked = way != 0 || ((act & Sprint) != 0 && Leaping(kicked) == 0) ? Math.Max(0, kicked - Kick) : 0;
            if (kicked < Kick) kicked = 0;
            // What gravity takes off this tick: half while it feathers, on a wall or not.
            var pull = Gravity * TickSeconds;
            if (falling && !held && (act & Hold) != 0 && feathered < feather) { feathered++; pull /= 2; }
            var beside = wallrun != null && hands && !stepped && falling && (act & Sprint) != 0 && wallran < wallrun.Ticks
                ? Flanked(columns, x, z, y, h, mx, mz, wallrun.Wall, was != 0 ? was : graceWall) : 0;
            if (beside != 0)
            {
                wallran++;
                if (leap != null) kicked = Kick * (1 + wallrun.LeapGrace);
                vy = vy > 0 ? vy - pull / 2 : Math.Max(FallSpeed, Quantize((vy - pull) * (1 - wallrun.Damper)));
            }
            else vy = Math.Max(FallSpeed, vy - pull);
            // In the air: 0 would say it stands.
            if (vy == 0) vy = -1.0 / 4096;
            Around(columns, x, z, y, h, out floor, out ceiling, out hit);
            var next = Quantize(y + vy * TickSeconds);
            if (vy > 0 && next + h > ceiling) { next = Math.Max(y, Math.Floor((ceiling - h) * Grid) / Grid); vy = -1.0 / 4096; }
            else if (vy <= 0)
            {
                // Falling past a ledge in reach: catch it and hang.
                int cd;
                double ct;
                if ((dropped || (grip == 0 && (act & Duck) == 0)) && hands && !crouch && Caught(columns, x, z, y, next, mx, mz, below, out cd, out ct))
                { y = Quantize(ct - HangReach); vy = 0; grip = HangGrip + cd + ((act & Duck) != 0 ? Kept : 0); return; }
                if (next <= floor)
                {
                    next = floor; vy = 0; grip = 0;
                    if (!Downhill(slopes, columns, solid, CellOf(x), CellOf(z), out downX, out downZ)) { wallran = 0; leaps = 0; feathered = 0; }
                }
            }
            if (vy != 0) { kick = kicked; wall = beside; }
            if (dropped && vy != 0)
            {
                // The ledge it let go is behind it once its hands are under it, or it is out of reach.
                if (below != 0 && Cleared(columns, x, z, y, next, below)) grip -= below * Left;
                if (grip == Dropped) grip = 0;
            }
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
