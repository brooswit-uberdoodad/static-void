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
        Expect(Same(reach, f.radius + .4), what + ": as far as a body's middle can be and be reached");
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

    static int Main()
    {
        Outline(new StaticVoidField { kind = "spot", radius = 3 }, "a ring");
        Outline(new StaticVoidField { kind = "aura", radius = 6 }, "a wide one");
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

        var ring = new StaticVoidField { kind = "spot", at = 10e6 };
        Expect(FieldShape.Near(ring, 8e6, 8e6, true) == 0 && Same(FieldShape.Near(ring, 8e6, 9e6, true), .5) && FieldShape.Near(ring, 8e6, 11e6, true) == 1, "a ring fills as its time comes");
        Expect(FieldShape.Near(ring, 8e6, 9e6, false) == 0 && FieldShape.Near(ring, 10e6, 10e6, true) == 1, "not without the server's time, and at once when it is late");
        Expect(FieldShape.Near(new StaticVoidField { kind = "aura" }, 0, 9e6, true) == 0, "nothing else fills");

        if (failures == 0) Console.WriteLine("PASS areas: outlines where the server stops reaching, on the floor, filling as their time comes");
        return failures == 0 ? 0 : 1;
    }
}
