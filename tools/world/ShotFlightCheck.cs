// Where a shot is drawn (Runtime/ShotFlight.cs), checked without Unity against
// the server's flight (network/world/arrow.ts at). Exit code 1 on failure.
using System;
using StaticVoid;

static class ShotFlightCheck
{
    static int failures;

    static void Expect(bool ok, string what)
    {
        if (ok) return;
        failures++;
        Console.Error.WriteLine("FAIL " + what);
    }

    static bool Near(double a, double b) => Math.Abs(a - b) < 1e-9;

    static int Main()
    {
        // Launched at (1, 2, 3) east at 20 cells/s with gravity 10: after 0.5 s
        // it is 10 cells on and 1.25 lower, falling at 5 cells/s.
        var p = ShotFlight.Pose(1, 2, 3, 20, 0, 0, 10, 0, false, .5);
        Expect(p.shown && Near(p.x, 11) && Near(p.y, .75) && Near(p.z, 3), "flies the server's path");
        Expect(Near(p.dx, 20) && Near(p.dy, -5) && Near(p.dz, 0), "points along its velocity");
        Expect(Near(ShotFlight.Pose(1, 2, 3, 20, 0, 0, 10, 0, false, -1).x, 1), "never drawn before launch");

        // Stopped after 0.25 s of flight.
        var stopped = ShotFlight.Pose(0, 0, 0, 0, 0, 8, 0, 250000, false, .2);
        Expect(stopped.shown && Near(stopped.z, 1.6), "flies until it stops");
        stopped = ShotFlight.Pose(0, 0, 0, 0, 0, 8, 0, 250000, false, .3);
        Expect(!stopped.shown, "a shot that hit its last target or ran out of range goes");
        var stuck = ShotFlight.Pose(0, 0, 0, 0, 0, 8, 0, 250000, true, 2);
        Expect(stuck.shown && Near(stuck.z, 2), "a shot in a wall stays where it stopped");

        // A crescent bounded at 0.1 s: held there, still shown, until its stop
        // arrives; once it stopped earlier, held where it stopped.
        var held = ShotFlight.Pose(0, 0, 0, 0, 0, 15, 0, 0, false, .4, 100000);
        Expect(held.shown && Near(held.z, 1.5), "a bounded shot holds at its bound until it stops");
        Expect(Near(ShotFlight.Pose(0, 0, 0, 0, 0, 15, 0, 40000, false, .03, 100000).z, .45), "and flies normally before it");
        Expect(!ShotFlight.Pose(0, 0, 0, 0, 0, 15, 0, 40000, false, .05, 100000).shown, "and goes at its own stop");

        // First seen after it stopped: drawn where it stopped at once.
        var origin = ShotFlight.Origin(10, 250000);
        Expect(Near(origin, 9.75), "a stopped shot counts from its launch");
        Expect(Near(ShotFlight.Origin(10, 0), 10), "a flying shot counts from when it is seen");
        Expect(Near(ShotFlight.Pose(0, 0, 0, 0, 0, 8, 0, 250000, true, 10 - origin).z, 2), "late joiners see it stuck");

        Expect(ShotFlight.Released(true, 0), "a new flying shot is a release");
        Expect(!ShotFlight.Released(false, 0), "shots already there on joining are not");
        Expect(!ShotFlight.Released(true, 1), "nor is one first seen already stopped");
        Expect(double.IsPositiveInfinity(ShotFlight.StopSeconds(0)), "a flying shot has no stop");

        Console.WriteLine(failures == 0 ? "PASS shot flight: server path, facing, stop, stuck, bound, late join, release" : "FAIL shot flight");
        return failures == 0 ? 0 : 1;
    }
}
