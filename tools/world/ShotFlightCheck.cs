// Where a shot is drawn (Runtime/ShotFlight.cs), checked without Unity against
// the server's flight (network/world/arrow.ts at). Exit code 1 on failure.
using System;
using System.Collections.Generic;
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

        // A crescent across 1.5 cells in 20 ms (75 cells/s), first seen
        // already stopped point-blank at 8 ms: drawn from the hand over the
        // minimum 0.09 s, at the bound's pace, then hidden at its stop.
        Expect(ShotFlight.Launches(true, 8000), "a point-blank crescent first seen stopped still launches in a live room");
        Expect(!ShotFlight.Launches(false, 8000), "but not one already over when the view joined");
        Expect(ShotFlight.Launches(false, 0), "one still flying on joining is drawn");
        Func<double, double, double> Launch = (s, end) => ShotFlight.LaunchTime(s, end, 20000, .09);
        var leaving = ShotFlight.Pose(0, 0, 0, 0, 0, 75, 0, 8000, false, Launch(0, 8000), 20000);
        Expect(leaving.shown && Near(leaving.z, 0), "it leaves from the hand");
        var travelling = ShotFlight.Pose(0, 0, 0, 0, 0, 75, 0, 8000, false, Launch(.018, 8000), 20000);
        Expect(travelling.shown && Near(travelling.z, .3), "it travels, slowed to the minimum: " + travelling.z);
        Expect(!ShotFlight.Pose(0, 0, 0, 0, 0, 75, 0, 8000, false, Launch(.037, 8000), 20000).shown, "and goes at its stop");
        var whole = ShotFlight.Pose(0, 0, 0, 0, 0, 75, 0, 0, false, Launch(.089, 0), 20000);
        Expect(whole.shown && whole.z < 1.5 && whole.z > 1.45, "an unstopped one reaches its bound over the minimum");
        Expect(Near(ShotFlight.Pose(0, 0, 0, 0, 0, 75, 0, 0, false, Launch(.5, 0), 20000).z, 1.5), "and holds there");
        Expect(Near(ShotFlight.LaunchTime(.05, 0, 200000, .09), .05), "a flight longer than the minimum is drawn at its own pace");
        Expect(Near(ShotFlight.LaunchTime(.05, 0, 0, .09), .05), "and one with no bound or stop too");

        Expect(ShotFlight.Released(true, 0), "a new flying shot is a release");
        Expect(!ShotFlight.Released(false, 0), "shots already there on joining are not");
        Expect(!ShotFlight.Released(true, 1), "nor is one first seen already stopped");
        Expect(!ShotFlight.Released(true, 0, false), "nor what another shot left, which goes nowhere");
        var let = new HashSet<(string, string, double, double, double)>();
        Expect(ShotFlight.First(let, "a", "pellet", 1, 2, 3), "one that scatters is released once");
        Expect(!ShotFlight.First(let, "a", "pellet", 1, 2, 3), "not again for each that left with it");
        Expect(ShotFlight.First(let, "a", "pellet", 1, 2, 4) && ShotFlight.First(let, "b", "pellet", 1, 2, 3)
            && ShotFlight.First(let, "a", "arrow", 1, 2, 3), "somebody else's, or from elsewhere, is another");
        Expect(double.IsPositiveInfinity(ShotFlight.StopSeconds(0)), "a flying shot has no stop");

        Console.WriteLine(failures == 0 ? "PASS shot flight: server path, facing, stop, stuck, bound, late join, crescent launch, release" : "FAIL shot flight");
        return failures == 0 ? 0 : 1;
    }
}
