// The areas items make as they are drawn (Runtime/FieldShape.cs), checked
// without Unity: the outline is where the server stops reaching, and it lies on
// the floor. Exit code 1 on failure.
using System;
using System.Linq;
using StaticVoid;

namespace UnityEngine { }

static class FieldShapeCheck
{
    static int failures;

    static void Expect(bool ok, string what)
    {
        if (ok) return;
        failures++;
        Console.Error.WriteLine("FAIL " + what);
    }

    static bool Same(double a, double b) => Math.Abs(a - b) < 1e-9;

    // How far a point is from the nearest one in the middle of the area, as the server measures a line (uses.ts nearest).
    static double From(StaticVoidField f, double x, double z)
    {
        var along = Math.Max(-f.length / 2, Math.Min(f.length / 2, x * f.dx + z * f.dz));
        return Math.Sqrt(Math.Pow(x - f.dx * along, 2) + Math.Pow(z - f.dz * along, 2));
    }

    static void Outline(StaticVoidField f, string what)
    {
        var reach = FieldShape.Reach(f);
        Expect(Same(reach, f.radius + (FieldShape.Hangs(f) ? 0 : .4)), what + ": as far as a body's middle can be and be reached");
        var at = FieldShape.Spokes(f).Select(s => new { x = s.X + s.Nx * reach, z = s.Z + s.Nz * reach }).ToArray();
        Expect(at.All(p => Same(From(f, p.x, p.z), reach)), what + ": every point is just that far");
        double area = 0, step = 0;
        for (int i = 0; i < at.Length; i++)
        {
            var next = at[(i + 1) % at.Length];
            area += (at[i].x * next.z - at[i].z * next.x) / 2;
            step = Math.Max(step, Math.Sqrt(Math.Pow(next.x - at[i].x, 2) + Math.Pow(next.z - at[i].z, 2)));
        }
        // Once round, no part of it twice or left out.
        var whole = Math.PI * reach * reach + 2 * reach * f.length;
        Expect(area > whole * .99 && area <= whole, what + ": once round, " + area + " of " + whole);
        Expect(step <= Math.Max(FieldShape.Apart, reach * .14) + 1e-9, what + ": no long way between two points: " + step);
    }

    static void Floors()
    {
        double y;
        Expect(FieldShape.Floor(null, true, .6, .5, .5, 0, out y) && Same(y, .6), "open ground a little higher");
        Expect(!FieldShape.Floor(null, true, 3, .5, .5, 0, out y) && Same(y, 0), "not up a cliff");
        Expect(!FieldShape.Floor(null, false, 0, .5, .5, 0, out y), "nothing is there before it is loaded");

        // A storey over the ground: whichever one it is on.
        var two = new WalkColumn { Base = 0, Spans = new[] { new WalkSpan { Lo = 3, Hi = 4 } } };
        Expect(FieldShape.Floor(two, false, 0, .5, .5, .2, out y) && Same(y, 0), "under the storey");
        Expect(FieldShape.Floor(two, false, 0, .5, .5, 4.3, out y) && Same(y, 4), "on the storey");
        Expect(!FieldShape.Floor(two, false, 0, .5, .5, 2, out y), "neither from between them");

        // A wall: not under it, nor on top.
        var wall = new WalkColumn { Base = 0, Spans = new[] { new WalkSpan { Lo = 0, Hi = 3 } } };
        Expect(!FieldShape.Floor(wall, false, 0, .5, .5, 0, out y) && Same(y, 0), "not inside a wall");

        // A step of one, and a ramp up to it, in the cell at 2.
        var step = new WalkColumn { Base = 0, Spans = new[] { new WalkSpan { Lo = 0, Hi = 1 } } };
        Expect(FieldShape.Floor(step, false, 0, .5, .5, 0, out y) && Same(y, 1), "up a step");
        var ramp = new WalkColumn { Base = 0, Spans = new[] { new WalkSpan { Lo = 0, Hi = 1, Ramp = true, X = 2, Z = 0, Dx = 1, Dz = 0 } } };
        Expect(FieldShape.Floor(ramp, false, 0, 2.25, 0, .5, out y) && Same(y, .75), "along a ramp: " + y);

        // A beam overhead or underfoot is no floor to lie on.
        var beam = new WalkColumn { Base = 0, Spans = new[] { new WalkSpan { Lo = 0, Hi = 1, Beam = true } } };
        Expect(!FieldShape.Floor(beam, false, 0, .5, .5, 1, out y), "not on a beam");
    }

    // Whether the server reaches somebody whose feet are there (uses.ts fieldTurn, arrow.ts inBurst), but for walls.
    static bool Reached(StaticVoidField f, double x, double z, double feet)
    {
        if (f.kind == "line") return From(f, x, z) <= f.radius + .4 && Math.Abs(feet) < 1.2;
        double from = f.kind == "spot" ? .5 : f.kind == "aura" ? .9 : 0;
        double flat = Math.Max(0, Math.Sqrt(x * x + z * z) - .4), up = Math.Max(0, Math.Max(feet - from, from - feet - 1.8));
        return flat * flat + up * up <= f.radius * f.radius;
    }

    // Laid at 0, 0, 0 where each cell along x has these floors: every mark is on
    // one where somebody is reached, and wherever one is, there is a mark, to
    // within a little of the outline.
    static void Laid(StaticVoidField f, Func<int, WalkColumn> cells, string what, Func<double, bool> marked = null)
    {
        FieldShape.FloorAt floor = (double x, double z, double from, out double y) => FieldShape.Floor(cells(StaticVoidWalk.CellOf(x)), false, 0, x, z, from, out y);
        var loops = FieldShape.Loops(FieldShape.Reach(f), .12);
        var laid = new FieldShape.Laid[loops.Length];
        bool safe = true, close = true, as_ = true;
        int on = 0;
        foreach (var spoke in FieldShape.Spokes(f))
        {
            FieldShape.Lay(f, 0, 0, 0, spoke, loops, floor, laid);
            foreach (var p in laid)
            {
                // The edge itself is a matter of rounding: a hair further in.
                if (p.On) { on++; safe &= Reached(f, p.X - spoke.Nx * .002, p.Z - spoke.Nz * .002, p.Y); }
                if (marked != null) as_ &= p.On == marked(p.X);
            }
            // Where its outline is, but where the spoke starts out of reach.
            var end = laid[laid.Length - 1];
            if (!laid[0].On) continue;
            double x = end.X + spoke.Nx * .15, z = end.Z + spoke.Nz * .15, y;
            if (end.On && floor(x, z, end.Y, out y)) close &= !Reached(f, x, z, y);
        }
        Expect(on > 0 && safe, what + ": no mark where nobody is reached");
        Expect(close, what + ": its outline is where the reach ends");
        Expect(as_, what + ": marked just there");
    }

    static WalkColumn To(double top) => new WalkColumn { Base = 0, Spans = top > 0 ? new[] { new WalkSpan { Lo = 0, Hi = top } } : new WalkSpan[0] };

    static void Stairs()
    {
        var strip = new StaticVoidField { kind = "line", radius = .4, length = 9, dx = 1, dz = 0 };
        var ring = new StaticVoidField { kind = "spot", radius = 3 };
        // Three steps of .75 and more: a strip is crossed from the first alone, though each is a legal step from the last.
        Func<int, WalkColumn> up = i => To(Math.Max(0, i) * .75);
        Laid(strip, up, "a strip up a stair", x => x < 1.5);
        Laid(ring, up, "a ring by a stair");
        Laid(new StaticVoidField { kind = "aura", radius = 3 }, up, "an aura by a stair");
        Laid(new StaticVoidField { kind = "zone", radius = 2 }, up, "a zone by a stair");
        // Down the other side it goes on.
        Laid(strip, i => To(i < 1 ? 0 : i < 3 ? i * .75 : i < 5 ? (4 - i) * .75 : 0), "a strip over a hump", x => x < 1.5 || x >= 2.5);
        // Down a stair.
        Func<int, WalkColumn> down = i => new WalkColumn { Base = Math.Max(0, i) * -.75, Spans = new WalkSpan[0] };
        Laid(strip, down, "a strip down a stair", x => x < 1.5);
        Laid(ring, down, "a ring at the top of a stair");
        // Under a stair that is open below, somebody crosses it all the same.
        Laid(strip, i => i < 1 ? To(0) : new WalkColumn { Base = 0, Spans = new[] { new WalkSpan { Lo = i * .75 - .2, Hi = i * .75 } } }, "a strip under an open stair", x => x < 9);
        // All on one floor.
        Laid(strip, i => To(0), "a strip on the flat", x => true);
        Laid(ring, i => To(0), "a ring on the flat", x => true);
        Laid(ring, i => To(i > 0 ? .75 : 0), "a ring over one step", x => true);
    }

    static int Main()
    {
        Outline(new StaticVoidField { kind = "spot", radius = 3 }, "a ring");
        Outline(new StaticVoidField { kind = "aura", radius = 6 }, "a wide one");
        foreach (var kind in new[] { "fog", "lamp", "glow" }) Outline(new StaticVoidField { kind = kind, radius = 3 }, "a " + kind);
        Outline(new StaticVoidField { kind = "line", radius = .4, length = 5, dx = 0, dz = 1 }, "a strip");
        Outline(new StaticVoidField { kind = "line", radius = .4, length = 7, dx = .6, dz = -.8 }, "a strip aslant");

        foreach (var reach in new[] { .3, .8, 3.4, 6.4 })
        {
            var loops = FieldShape.Loops(reach, .12);
            int n = loops.Length;
            Expect(loops[0] == 0 && loops[n - 1] == reach && Same(loops[n - 2], loops[n - 3]) && Same(loops[n - 1] - loops[n - 2], .12), "the outline is as wide as it should be at " + reach);
            Expect(Enumerable.Range(1, n - 1).All(i => loops[i] >= loops[i - 1] - 1e-9 && loops[i] - loops[i - 1] <= FieldShape.Apart + 1e-9), "evenly out to it at " + reach);
        }
        Expect(FieldShape.Loops(.1, .5).All(l => l >= 0 && l <= .1), "an outline wider than the area fills it");

        Floors();
        Stairs();

        var ring = new StaticVoidField { kind = "spot", at = 10e6 };
        Expect(FieldShape.Near(ring, 8e6, 8e6, true) == 0 && Same(FieldShape.Near(ring, 8e6, 9e6, true), .5) && FieldShape.Near(ring, 8e6, 11e6, true) == 1, "a ring fills as its time comes");
        Expect(FieldShape.Near(ring, 8e6, 9e6, false) == 0 && FieldShape.Near(ring, 10e6, 10e6, true) == 1, "not without the server's time, and at once when it is late");
        Expect(FieldShape.Near(new StaticVoidField { kind = "aura" }, 0, 9e6, true) == 0, "nothing else fills");

        if (failures == 0) Console.WriteLine("PASS areas: outlines where the server stops reaching, on the floor, filling as their time comes");
        return failures == 0 ? 0 : 1;
    }
}
