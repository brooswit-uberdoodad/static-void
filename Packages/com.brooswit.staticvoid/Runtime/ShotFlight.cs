using System;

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

        /// Whether a newly seen shot is a release worth animating: one still
        /// flying in a room the view was already showing, not one that was
        /// there when the view joined.
        public static bool Released(bool primed, double stoppedMicros) => primed && stoppedMicros <= 0;
    }
}
