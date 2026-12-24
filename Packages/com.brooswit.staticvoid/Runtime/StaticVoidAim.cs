using System;
using System.Collections.Generic;

namespace StaticVoid
{
    /// Which of the things round somebody a stroke of theirs is for: the same
    /// rule as the world server's (network/world/aim.ts, which says why), line
    /// by line, so that what a client says its player would gather is what they
    /// do. tools/world/AimCheck.cs holds it to the server's cases.
    public static class StaticVoidAim
    {
        /// Something that can be gathered from: the middle of it, how near its
        /// middle one has to be, and how high the ground it stands on is.
        public struct Thing
        {
            public double X, Z, Reach, Ground;
        }

        const double Up = 64;
        /// How high over their feet somebody reaches out.
        public const double Arms = 87.0 / Up;
        const double Arm = 1.5;
        const int Steps = 16;
        const int Fine = 4096;
        const int Front = Fine / 2;

        /// Whether a cell with this in it is shut at a height. col: null for
        /// open ground, which is so high. wall: how high a solid tile stands.
        public static bool Shut(WalkColumn col, double ground, double wall, double h)
        {
            if ((col != null ? col.Base : ground) + wall > h) return true;
            if (col == null || col.Spans == null) return false;
            for (int i = 0; i < col.Spans.Count; i++)
            {
                var s = col.Spans[i];
                if (!s.Ramp && !s.Beam && s.Lo <= h && h < s.Hi) return true;
            }
            return false;
        }

        /// Whether somebody at x, z with their feet so high can get at a thing.
        /// closed: whether something solid is at a height in a cell.
        public static bool Gets(double x, double z, double feet, Thing thing, Func<int, int, double, bool> closed)
        {
            double dx = thing.X - x, dz = thing.Z - z, up = Math.Floor((thing.Ground - feet) * Up + 0.5) / Up;
            if (Math.Max(Math.Abs(dx), Math.Abs(dz)) > thing.Reach || Math.Abs(up) > StaticVoidWalk.Body) return false;
            int ownK = StaticVoidWalk.CellOf(x), ownJ = StaticVoidWalk.CellOf(z);
            for (int i = 1; i < Steps; i++)
            {
                int k = StaticVoidWalk.CellOf(x + dx * i / Steps), j = StaticVoidWalk.CellOf(z + dz * i / Steps);
                if (Math.Max(Math.Abs(k - thing.X), Math.Abs(j - thing.Z)) <= thing.Reach - Arm) return true;
                if ((k != ownK || j != ownJ) && closed(k, j, feet + up * i / Steps + Arms)) return false;
            }
            return true;
        }

        /// The place in the list of the one a stroke that way is for, -1 for none.
        public static int Aimed(IList<Thing> things, double x, double z, double feet, double ax, double az, Func<int, int, double, bool> closed)
        {
            double way = Math.Sqrt(ax * ax + az * az), near = 0;
            int best = -1, most = 0;
            if (!(way > 0)) return best;
            for (int i = 0; i < things.Count; i++)
            {
                var t = things[i];
                double dx = t.X - x, dz = t.Z - z, off = dx * dx + dz * dz;
                int ahead = off < 1e-9 ? Fine : (int)Math.Floor((dx * ax + dz * az) / (Math.Sqrt(off) * way) * Fine + 0.5);
                if (ahead < Front || !Gets(x, z, feet, t, closed)) continue;
                if (best >= 0)
                {
                    var b = things[best];
                    if (ahead != most ? ahead < most : off != near ? off > near : t.X != b.X ? t.X > b.X : t.Z >= b.Z) continue;
                }
                best = i; most = ahead; near = off;
            }
            return best;
        }
    }
}
