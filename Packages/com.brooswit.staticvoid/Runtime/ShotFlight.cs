using System;
using System.Collections.Generic;

namespace StaticVoid
{
    /// Where a shot from the server (StaticVoidShotState) is drawn and which
    /// way it points, t seconds into its flight. Nothing here depends on
    /// UnityEngine, so it is checked without the editor
    /// (tools/world/ShotFlightCheck.cs).
    public struct ShotPose
    {
        public double x, y, z;
        /// The direction of travel (the velocity at that time).
        public double dx, dy, dz;
        public bool shown;
    }

    public static class ShotFlight
    {
        /// When a shot stopped, in seconds of flight; infinity while it flies.
        public static double StopSeconds(double stoppedMicros) =>
            stoppedMicros > 0 ? stoppedMicros / 1e6 : double.PositiveInfinity;

        /// The same path the server flies (network/world/arrow.ts at): launch
        /// + v t, with gravity pulling y down, held where it stopped. A shot
        /// that stopped on a target or ran out of range is hidden from then
        /// on; one stuck in a wall or the ground stays. untilMicros, when
        /// above 0, is the longest it can fly: it is held there, still shown,
        /// until its stop arrives.
        public static ShotPose Pose(double x, double y, double z, double vx, double vy, double vz,
            double gravity, double stoppedMicros, bool stuck, double seconds, double untilMicros = 0)
        {
            var stop = StopSeconds(stoppedMicros);
            var t = Math.Max(0, Math.Min(seconds, Math.Min(stop, StopSeconds(untilMicros))));
            return new ShotPose {
                x = x + vx * t, y = y + vy * t - gravity * t * t / 2, z = z + vz * t,
                dx = vx, dy = vy - gravity * t, dz = vz,
                shown = stuck || seconds < stop };
        }

        /// The local time a shot first seen at now counts its flight from:
        /// now for one still flying, or far enough back that one which
        /// already stopped is drawn where it stopped.
        public static double Origin(double now, double stoppedMicros) =>
            stoppedMicros > 0 ? now - stoppedMicros / 1e6 : now;

        /// Whether a newly seen shot that launches (a melee crescent) is drawn
        /// at all: always when the view was already showing the room, even if
        /// it stopped before its first row arrived (a point-blank hit, a short
        /// cut); never when it was there, already stopped, when the view
        /// joined, so old swings don't replay.
        public static bool Launches(bool primed, double stoppedMicros) => primed || stoppedMicros <= 0;

        /// The local time a launching shot counts its flight from: now, even
        /// when it already stopped, so the view sees it leave and travel.
        public static double LaunchOrigin(double now) => now;

        /// The flight time to draw a launching shot at, seconds after it was
        /// first seen: its own flight, slowed when its whole flight (its
        /// bound, else its stop) is shorter than minimumSeconds, so even a
        /// flight of one server tick visibly leaves and travels before it
        /// stops. The pace is fixed by the bound, known from the first row, so
        /// a stop that arrives later never moves it backwards; Pose still
        /// holds it at the bound and hides it at its stop.
        public static double LaunchTime(double seconds, double stoppedMicros, double untilMicros, double minimumSeconds)
        {
            var whole = untilMicros > 0 ? untilMicros / 1e6 : StopSeconds(stoppedMicros);
            if (double.IsPositiveInfinity(whole) || minimumSeconds <= 0 || whole >= minimumSeconds) return seconds;
            return Math.Max(0, seconds) * whole / minimumSeconds;
        }

        /// Whether a newly seen shot is a release worth animating: one still
        /// flying in a room the view was already showing, not one that was
        /// there when the view joined, nor what another shot left where it
        /// stopped, which goes nowhere (moves false).
        public static bool Released(bool primed, double stoppedMicros, bool moves = true) => primed && moves && stoppedMicros <= 0;

        /// Whether a release is one of its own, not one more of a shot that
        /// scatters: those leave together, so they are first seen in the same
        /// frame, from the same point and by the same owner. let holds the
        /// releases of this frame so far.
        public static bool First(HashSet<(string, string, double, double, double)> let, string owner, string kind,
            double x, double y, double z) => let.Add((owner, kind, x, y, z));
    }
}
