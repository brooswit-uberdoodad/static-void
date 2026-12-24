using System;
using System.Collections.Generic;

namespace StaticVoid
{
    /// How the game draws one kind of area (StaticVoidField.kind). color is
    /// #rrggbb, the item's own colour when empty; edge is how wide its outline
    /// is, in cells; line and fill are how solid the outline and the inside are,
    /// from 0 to 1.
    [Serializable]
    public sealed class FieldLook
    {
        public string kind = "", color = "";
        public float edge = .12f, line = .9f, fill = .12f;
    }

    /// The shape of an area on the floor: the numbers the server goes by, as
    /// points to draw. A round one is a strip of no length. Free of
    /// UnityEngine, so it is checked without the editor
    /// (tools/world/FieldShapeCheck.cs).
    public static class FieldShape
    {
        /// Half as wide as a body is to what bursts (index.ts targetOf). The
        /// server reaches whoever has any of it within the radius, so outside of
        /// the outline is where somebody's middle is safe.
        public const double Body = .4;
        /// How far apart the points are, and how much higher or lower the floor may
        /// be from one to the next: a ramp or a hillside, never another storey.
        public const double Apart = .75, Step = 1.1;
        /// How tall a standing body is to it (walk.ts BODY), and how far over or
        /// under a strip somebody's feet may be and still cross it (uses.ts
        /// fieldTurn).
        public const double Tall = 1.8, Band = 1.2;
        const int Around = 48;
        // How finely the end of its reach is looked for on a stair.
        const double Fine = .125;

        /// From a point of its middle, straight out to the outline.
        public struct Spoke { public double X, Z, Nx, Nz; }

        public static double Reach(StaticVoidField field) => Math.Max(0, field.radius) + (Hangs(field) ? 0 : Body);

        /// A cloud, a light, or the light round somebody: it goes by where their
        /// middle is, however high (uses.ts fogged), and does nothing to them.
        public static bool Hangs(StaticVoidField field) => field.kind == "fog" || field.kind == "lamp" || field.kind == "glow";

        /// How far from the middle of an area at height y somebody whose feet are at
        /// that height is reached, by the server's rules (arrow.ts inBurst; uses.ts
        /// for a strip); less than 0 for not at all. An aura is around the middle of
        /// a body, a ring goes off a little over the floor.
        public static double Far(StaticVoidField field, double y, double feet)
        {
            if (Hangs(field)) return Reach(field);
            if (field.kind == "line") return Math.Abs(feet - y) < Band ? Reach(field) : -1;
            double from = y + (field.kind == "aura" ? Tall / 2 : field.kind == "spot" ? .5 : 0), radius = Math.Max(0, field.radius);
            var up = Math.Max(0, Math.Max(feet - from, from - feet - Tall));
            return up > radius ? -1 : Body + Math.Sqrt(radius * radius - up * up);
        }

        /// The floor at a point, near a height: false where there is none.
        public delegate bool FloorAt(double x, double z, double from, out double y);

        /// A point of the shape: where, and whether somebody there is reached.
        public struct Laid { public double X, Y, Z; public bool On; }

        enum Ground { None, On, Beyond }

        /// One spoke of an area at x, y, z, a point for each loop, on the floors the
        /// server reaches from there. Up or down a stair it ends sooner, its outline
        /// with it; a floor too high or low for it has no mark at all.
        public static void Lay(StaticVoidField field, double x, double y, double z, Spoke spoke, double[] loops, FloorAt floor, Laid[] into)
        {
            // Along a strip first, to the floor its middle is on there.
            double height = y;
            int steps = (int)Math.Ceiling(Math.Sqrt(spoke.X * spoke.X + spoke.Z * spoke.Z) / Apart);
            for (int i = 1; i <= steps; i++) Follow(field, y, x + spoke.X * i / steps, z + spoke.Z * i / steps, 0, floor, ref height);
            var reach = loops[loops.Length - 1];
            if (Along(field, x, y, z, spoke, loops, reach, height, floor, into) != Ground.Beyond) return;
            double end = 0, at = height;
            for (int i = 0; i * Fine <= reach; i++)
                if (Follow(field, y, x + spoke.X + spoke.Nx * i * Fine, z + spoke.Z + spoke.Nz * i * Fine, i * Fine, floor, ref at) == Ground.On) end = i * Fine;
            Along(field, x, y, z, spoke, loops, end, height, floor, into);
        }

        // Out along a spoke as far as end, and what is there.
        static Ground Along(StaticVoidField field, double x, double y, double z, Spoke spoke, double[] loops, double end, double height, FloorAt floor, Laid[] into)
        {
            int last = loops.Length - 1;
            double inside = Math.Max(0, end - (loops[last] - loops[last - 1]));
            var ground = Ground.None;
            for (int j = 0; j <= last; j++)
            {
                var off = j == last ? end : Math.Min(loops[j], inside);
                double px = x + spoke.X + spoke.Nx * off, pz = z + spoke.Z + spoke.Nz * off;
                ground = Follow(field, y, px, pz, off, floor, ref height);
                into[j] = new Laid { X = px, Y = height, Z = pz, On = ground == Ground.On };
            }
            return ground;
        }

        // Onto the floor at a point so far off the middle, from the height it was a
        // step before; else the one by the area's own height, which may go on under
        // a stair or past a hill.
        static Ground Follow(StaticVoidField field, double y, double x, double z, double off, FloorAt floor, ref double height)
        {
            double next, own;
            var there = floor(x, z, height, out next);
            if (there && off <= Far(field, y, next) + 1e-3) { height = next; return Ground.On; }
            if (floor(x, z, y, out own) && off <= Far(field, y, own) + 1e-3) { height = own; return Ground.On; }
            if (!there) return Ground.None;
            height = next;
            return Ground.Beyond;
        }

        /// All the way round, in order, from the middle of the area.
        public static Spoke[] Spokes(StaticVoidField field)
        {
            var all = new List<Spoke>();
            double half = Math.Max(0, field.length) / 2, size = Math.Sqrt(field.dx * field.dx + field.dz * field.dz);
            double dx = size > 0 ? field.dx / size : 1, dz = size > 0 ? field.dz / size : 0;
            int along = (int)Math.Ceiling(half * 2 / Apart);
            for (int end = 1; end >= -1; end -= 2)
            {
                for (int i = 0; i <= Around / 2; i++)
                {
                    // Round all the way, the last of one half is the first of the other.
                    if (along == 0 && i == Around / 2) break;
                    double a = Math.PI * (2.0 * i / Around - .5), c = Math.Cos(a) * end, s = Math.Sin(a) * end;
                    all.Add(new Spoke { X = dx * half * end, Z = dz * half * end, Nx = dx * c - dz * s, Nz = dz * c + dx * s });
                }
                for (int i = 1; i < along; i++)
                {
                    var at = half * end * (1 - 2.0 * i / along);
                    all.Add(new Spoke { X = dx * at, Z = dz * at, Nx = -dz * end, Nz = dx * end });
                }
            }
            return all.ToArray();
        }

        /// How far out along each spoke there is a point: evenly to the inside of
        /// the outline, that once more, and its outside.
        public static double[] Loops(double reach, double edge)
        {
            double inside = Math.Max(0, reach - Math.Max(.01, edge));
            int n = Math.Max(1, (int)Math.Ceiling(inside / Apart));
            var all = new double[n + 3];
            for (int i = 0; i <= n; i++) all[i] = inside * i / n;
            all[n + 1] = inside;
            all[n + 2] = reach;
            return all;
        }

        /// The floor at a point of a cell, near the height it was a step before.
        /// column is what stands in the cell, or null for open ground, ground
        /// its height where it is loaded.
        public static bool Floor(WalkColumn column, bool loaded, double ground, double x, double z, double from, out double y)
        {
            y = from;
            if (column == null)
            {
                if (!loaded || Math.Abs(ground - from) > Step) return false;
                y = ground;
                return true;
            }
            double nearest = Step;
            bool found = Open(column, column.Base, x, z, from, ref nearest, ref y);
            foreach (var s in column.Spans) found |= !s.Beam && Open(column, StaticVoidWalk.TopOf(s, x, z), x, z, from, ref nearest, ref y);
            return found;
        }

        // Whether a floor so high is the nearest yet, with nothing standing on it there.
        static bool Open(WalkColumn column, double top, double x, double z, double from, ref double nearest, ref double y)
        {
            var off = Math.Abs(top - from);
            if (off > nearest) return false;
            foreach (var s in column.Spans) if (s.Lo <= top + .02 && StaticVoidWalk.TopOf(s, x, z) > top + .08) return false;
            nearest = off;
            y = top;
            return true;
        }

        /// How near one that goes off is to it, from 0 when it was first seen to 1;
        /// 0 for any other and while the server's time isn't known.
        public static double Near(StaticVoidField field, double seen, double now, bool known) =>
            !known || field.at <= 0 ? 0 : field.at <= seen ? 1 : Math.Max(0, Math.Min(1, (now - seen) / (field.at - seen)));
    }
}
