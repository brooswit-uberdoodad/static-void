using System;
using System.Collections.Generic;

namespace StaticVoid
{
    /// Characters are solid to each other: the same steps as the world
    /// server's network/world/bodies.ts, which says what they are for. The
    /// client runs them round its own prediction (StaticVoidWalk) with the
    /// others where the server last had them. Keep the two identical, as
    /// StaticVoidWalk is with walk.ts; tools/world/WalkParity.cs checks it.
    public static class StaticVoidBodies
    {
        /// How near two bodies may stand, centre to centre.
        public const double Clear = 2 * StaticVoidWalk.Radius;
        const double Gap = 1.0 / 512;
        const double Touch = 1.0 / 1024;
        const double Falling = -1.0 / 4096;
        // How fast somebody must come down on a head to land on it (bodies.ts LANDS).
        const double Lands = 1.5;

        /// A walker: what StaticVoidWalk.Move takes, kept together.
        public struct Walker
        {
            public double x, z, y, vy;
            public bool crouch;
            public int grip;
            /// Ticks of wallrunning used (walk.ts wallran).
            public int wallran;
            /// Where it is with leaping off a wall (walk.ts kick).
            public int kick;
            /// What it does on a wall, which, and its leaps (StaticVoidWalk.Ride).
            public int ride;
            /// Ticks of feathering used (walk.ts feathered).
            public int feathered;
            /// How fast it sprints and where to, while it builds up speed, or
            /// slides along the ground crouched (walk.ts pace and way).
            public int pace, way;
            /// How fast and where to its last tick took it on its feet (walk.ts
            /// speed and course).
            public int speed, course;
        }

        /// Somebody else's body (bodies.ts Other): y is its feet, in the
        /// heights of the tower column it is in when built, else 0-based.
        public struct Other
        {
            public double x, z, y, height, ground;
            public bool built;
        }

        /// One tick of walking from a walker, with the input it is given.
        public delegate Walker Tick(int mx, int mz, int act);

        /// One step of a tick: Move, on its own or Among others, from w with
        /// these act bits and this input, a Sprint one step cells far.
        public delegate Walker Leg(Walker w, int act, double step, int mx, int mz);

        /// One tick for a character that may sprint, slide along the ground, or be
        /// carried by a leap (walk.ts run): step is the
        /// game's own sprint step, skills what it builds up speed by instead,
        /// or null. One that goes further than a step of walking may is
        /// several.
        public static Walker Run(Walker w, int mx, int mz, int act, double step, SprintSkills skills, Leg leg)
        {
            const double Most = StaticVoidWalk.SprintMax * StaticVoidWalk.TickSeconds;
            var icy = StaticVoidWalk.OnSlick(w.vy, w.grip, w.crouch, act);
            act &= ~StaticVoidWalk.Slick;
            if (StaticVoidWalk.Soars(w.vy, w.grip, w.pace, w.ride)) return Soar(w, act, leg);
            var low = w.crouch && w.speed == 0;
            int pace = low ? w.pace : w.speed, way = low ? w.way : w.course;
            if (StaticVoidWalk.Skids(w.vy, w.grip, pace, act)) return Skid(w, act, pace, way, (act & StaticVoidWalk.Sprint) != 0 && skills != null && (mx != 0 || mz != 0), leg);
            pace = w.pace; way = w.way;
            var asked = (act & StaticVoidWalk.Sprint) != 0 && (mx != 0 || mz != 0);
            var going = asked && skills != null;
            if (going) StaticVoidWalk.Paced(ref pace, ref way, mx, mz, skills);
            var far = going ? StaticVoidWalk.Step * pace / StaticVoidWalk.Pace : step;
            // No sprint is slower than its walk.
            if ((act & StaticVoidWalk.Brisk) != 0 && far > 0) far = Math.Max(far, StaticVoidWalk.Step * StaticVoidWalk.BriskPace);
            // With no grip it goes on as it went, and only somewhat as asked.
            int bits = act, gx = mx, gz = mz, drift = 0, course;
            if (icy) StaticVoidWalk.Drift(w.speed, w.course, mx, mz, asked && far > 0 ? far : StaticVoidWalk.StepOf(act & ~StaticVoidWalk.Sprint, false, 0), out drift, out course);
            else course = 0;
            if (drift > 0)
            {
                StaticVoidWalk.Headed(course, out gx, out gz);
                far = StaticVoidWalk.Step * drift / StaticVoidWalk.Pace;
                bits = (asked ? act : act & ~StaticVoidWalk.Sprint) | StaticVoidWalk.Slick;
            }
            var legs = (asked || drift > 0) && far > Most ? (int)Math.Ceiling(far / Most) : 1;
            var held = w.grip;
            var fell = w.vy != 0;
            w.pace = w.way = w.speed = w.course = 0;
            var next = leg(w, bits, far / legs, gx, gz);
            // Down with Duck held: crouched at once, so that it doesn't count as pressed there.
            if ((act & StaticVoidWalk.Duck) != 0 && fell && next.vy == 0 && next.grip == 0) next.crouch = true;
            var running = StaticVoidWalk.Sprinted(held, next.grip, next.crouch, mx, mz, act);
            if (!running && drift == 0) return Moved(w, next, act);
            // A sprint never ducks: with Duck held it began in the air, and what it
            // lands on within the tick it doesn't duck off.
            for (int i = 1; i < legs && StaticVoidWalk.Leaping(next.kick) == 0; i++) next = leg(next, (bits & ~StaticVoidWalk.Duck) | StaticVoidWalk.Glide, far / legs, gx, gz);
            // How fast it went along a wall is the whole tick's.
            if (legs > 1) StaticVoidWalk.Rate(w.x, w.z, w.ride, w.kick, next.x, next.z, next.vy, ref next.kick, ref next.ride);
            next = Moved(w, next, act);
            if (going && running) { next.pace = pace; next.way = way; }
            return next;
        }

        // walk.ts moved: how fast and where to a tick really took a walker who is on
        // their feet on the ground now, or slight.
        static Walker Moved(Walker from, Walker to, int act)
        {
            double dx = to.x - from.x, dz = to.z - from.z;
            if (to.vy != 0 || (to.crouch && (act & StaticVoidWalk.Lithe) == 0) || to.grip != 0 || from.grip != 0 || dx == 0 && dz == 0) return to;
            to.speed = (int)Math.Floor(Math.Sqrt(dx * dx + dz * dz) / StaticVoidWalk.Step * StaticVoidWalk.Pace + .5);
            to.course = StaticVoidWalk.Heading(dx, dz);
            return to;
        }

        // walk.ts skid: one tick of sliding along the ground, as fast as pace says.
        static Walker Skid(Walker w, int act, int pace, int way, bool runs, Leg leg)
        {
            const double Most = StaticVoidWalk.SprintMax * StaticVoidWalk.TickSeconds;
            int mx, mz;
            StaticVoidWalk.Headed(way, out mx, out mz);
            var far = StaticVoidWalk.Step * pace / StaticVoidWalk.Pace;
            var legs = Math.Max(1, (int)Math.Ceiling(far / Most));
            var bits = (act & ~StaticVoidWalk.Sprint) | StaticVoidWalk.Skid;
            var from = w;
            from.pace = from.way = from.speed = from.course = 0;
            var next = leg(from, bits, far / legs, mx, mz);
            for (int i = 1; i < legs && Grounded(next); i++) next = leg(next, (bits & ~StaticVoidWalk.Jump) | StaticVoidWalk.Glide, far / legs, mx, mz);
            if (!Grounded(next))
            {
                if (runs && next.grip == 0) { next.pace = pace; next.way = way; }
                return next;
            }
            var went = ((next.x - w.x) * mx + (next.z - w.z) * mz) / StaticVoidWalk.InputScale;
            var left = Math.Min(pace - StaticVoidWalk.SlideLoss, went < far - 1.0 / 64 ? (int)Math.Floor(went / StaticVoidWalk.Step * StaticVoidWalk.Pace + .5) : pace);
            if (left <= 0) return next;
            next.pace = left; next.way = way;
            next.ride = StaticVoidWalk.Ride(StaticVoidWalk.Slid, 0, StaticVoidWalk.RideLeaps(next.ride));
            return next;
        }

        // walk.ts soar: one tick of a leap, as fast as pace says. What is in the way
        // takes the speed that is lost on it.
        static Walker Soar(Walker w, int act, Leg leg)
        {
            const double Most = StaticVoidWalk.SprintMax * StaticVoidWalk.TickSeconds;
            int mx, mz;
            StaticVoidWalk.Headed(w.way, out mx, out mz);
            var far = StaticVoidWalk.Step * w.pace / StaticVoidWalk.Pace;
            var legs = Math.Max(1, (int)Math.Ceiling(far / Most));
            var bits = (act & ~(StaticVoidWalk.Sprint | StaticVoidWalk.Jump)) | StaticVoidWalk.Soar;
            var from = w;
            from.pace = from.way = from.speed = from.course = 0;
            var next = leg(from, bits, far / legs, mx, mz);
            for (int i = 1; i < legs && Aloft(next); i++) next = leg(next, bits | StaticVoidWalk.Glide, far / legs, mx, mz);
            if (!Aloft(next))
            {
                // Down with Duck held: crouched at once, as after any fall.
                if ((act & StaticVoidWalk.Duck) != 0 && next.vy == 0 && next.grip == 0) next.crouch = true;
                return next;
            }
            var went = ((next.x - w.x) * mx + (next.z - w.z) * mz) / StaticVoidWalk.InputScale;
            var left = went < far - 1.0 / 64 ? (int)Math.Floor(went / StaticVoidWalk.Step * StaticVoidWalk.Pace + .5) : w.pace;
            if (left <= 0) return next;
            next.pace = left; next.way = w.way;
            next.ride = StaticVoidWalk.Ride(StaticVoidWalk.Slid, 0, StaticVoidWalk.RideLeaps(next.ride));
            return next;
        }
        static bool Aloft(Walker n) { return n.vy != 0 && !StaticVoidWalk.Clinging(n.grip); }

        static bool Grounded(Walker n) { return n.crouch && n.vy == 0 && n.grip == 0; }

        static double Tall(bool crouch) { return crouch ? StaticVoidWalk.Crouch : StaticVoidWalk.Body; }

        /// A body as others meet it (bodies.ts other). One that is falling or
        /// holding on is where it says; anybody else stands on what is there.
        public static Other At(Func<int, int, WalkColumn> columns, Walker w, double tall = 0)
        {
            var col = columns(StaticVoidWalk.CellOf(w.x), StaticVoidWalk.CellOf(w.z));
            var h = Tall(w.crouch);
            var y = col == null || w.vy != 0 || StaticVoidWalk.Clinging(w.grip) ? w.y
                : StaticVoidWalk.Stand(columns, w.x, w.z, w.y, h);
            return new Other { x = w.x, z = w.z, y = y, height = Math.Max(tall, h), built = col != null, ground = col != null ? col.Base : 0 };
        }

        // The ground of the column a place is in, or nothing on open terrain.
        struct Floor { public bool built; public double ground; }
        static Floor FloorAt(Func<int, int, WalkColumn> columns, double x, double z)
        {
            var col = columns(StaticVoidWalk.CellOf(x), StaticVoidWalk.CellOf(z));
            return col == null ? new Floor() : new Floor { built = true, ground = col.Base };
        }

        static double FeetIn(Other o, Floor f)
        {
            return o.built && !f.built ? o.y - o.ground : !o.built && f.built ? o.y + f.ground : o.y;
        }

        static bool Beside(Other o, Floor at, double y, double h)
        {
            var f = FeetIn(o, at);
            return f < y + h - Touch && y < f + o.height - Touch;
        }

        // Whether w's feet, in heights whose column's floor is at, are on o's head.
        static bool On(Other o, Walker w, Floor at)
        {
            return (w.x - o.x) * (w.x - o.x) + (w.z - o.z) * (w.z - o.z) < Clear * Clear && Math.Abs(w.y - FeetIn(o, at) - o.height) <= Touch;
        }

        // Input that would run into o, turned to what goes up to it and then round it.
        static void Round(Other o, Walker w, ref double dx, ref double dz)
        {
            double rx = w.x - o.x, rz = w.z - o.z, far = Clear + Gap;
            var c = rx * rx + rz * rz - far * far;
            if (c <= 0)
            {
                var r = Math.Sqrt(rx * rx + rz * rz);
                if (r == 0) return;
                double ux = rx / r, uz = rz / r, toward = dx * ux + dz * uz;
                if (toward >= 0) return;
                var back = Math.Min(Gap, far - r) - toward;
                dx = dx + ux * back;
                dz = dz + uz * back;
                return;
            }
            double a = dx * dx + dz * dz, b = rx * dx + rz * dz, under = b * b - a * c;
            if (a == 0 || b >= 0 || under <= 0) return;
            var t = (-b - Math.Sqrt(under)) / a;
            if (t >= 1) return;
            double nx = (rx + dx * t) / far, nz = (rz + dz * t) / far, left = 1 - t, into = (dx * nx + dz * nz) * left;
            double ox = dx, oz = dz;
            dx = ox * t + ox * left - nx * into;
            dz = oz * t + oz * left - nz * into;
        }

        struct Near { public Other o; public double d, limit; public int place; }

        static int Compare(Near a, Near b)
        {
            var by = a.d.CompareTo(b.d);
            if (by == 0) by = a.o.x.CompareTo(b.o.x);
            if (by == 0) by = a.o.z.CompareTo(b.o.z);
            if (by == 0) by = a.o.y.CompareTo(b.o.y);
            if (by == 0) by = a.o.height.CompareTo(b.o.height);
            return by != 0 ? by : a.place.CompareTo(b.place);
        }

        // One tick's question, so its helpers share what it is asked about.
        sealed class Asked
        {
            public Walker w;
            public List<Near> near;
            public Func<int, int, WalkColumn> columns;
            public Floor here;
            public double tall;
            public bool low;

            public double High(Walker n) { return Math.Max(tall, Tall(n.crouch)); }

            public int Meets(Walker n)
            {
                var at = FloorAt(columns, n.x, n.z);
                var h = High(n);
                for (int i = 0; i < near.Count; i++)
                {
                    double dx = n.x - near[i].o.x, dz = n.z - near[i].o.z;
                    if (dx * dx + dz * dz < near[i].limit && Beside(near[i].o, at, n.y, h)) return i;
                }
                return -1;
            }

            public double Was(Walker n)
            {
                var at = FloorAt(columns, n.x, n.z);
                return here.built && !at.built ? w.y - here.ground : !here.built && at.built ? w.y + at.ground : w.y;
            }

            public bool Settled(Walker n, out Walker ended)
            {
                ended = n;
                if (Meets(n) < 0)
                {
                    // Off the head it was on, it is free in the air.
                    if (!low) return true;
                    n.crouch = StaticVoidWalk.StaysLow(n.x, n.z, n.y, n.vy, n.crouch, n.grip, 0, columns);
                    if (Meets(n) < 0) ended = n;
                    return true;
                }
                var from = Was(n);
                var at = FloorAt(columns, n.x, n.z);
                if ((w.vy >= 0 && n.vy >= 0) || n.y >= from || StaticVoidWalk.Clinging(n.grip)) return false;
                var top = n.y;
                foreach (var other in near)
                {
                    double dx = n.x - other.o.x, dz = n.z - other.o.z, head = FeetIn(other.o, at) + other.o.height;
                    if (dx * dx + dz * dz < other.limit && head <= from + Touch && head > top) top = head;
                }
                ended.y = Math.Min(from, StaticVoidWalk.Quantize(top + 1.0 / 8192));
                ended.vy = Falling;
                // It never got to the ground under them.
                ended.wallran = Math.Max(n.wallran, w.wallran);
                ended.ride = Math.Max(n.ride, StaticVoidWalk.Unridden(w.ride));
                ended.feathered = Math.Max(n.feathered, w.feathered);
                return ended.y > n.y && Meets(ended) < 0;
            }
        }

        /// One tick of walking among others (bodies.ts among). step is the
        /// tick itself, StaticVoidWalk.Climb or Move from w with the input it
        /// is given; sprint how far a Sprint one goes (Move's own); tall the
        /// walker's height when it is a rider's.
        public static Walker Among(Walker w, int mx, int mz, int act, Tick step, IList<Other> others,
            Func<int, int, WalkColumn> columns, double sprint = 0, double tall = 0)
        {
            // Held up by a head it isn't free in the air (StaticVoidWalk.Low): it
            // may crouch there.
            var here = FloorAt(columns, w.x, w.z);
            var low = false;
            if (w.vy == Falling && !StaticVoidWalk.Clinging(w.grip))
                for (int i = 0; i < others.Count && !low; i++) low = On(others[i], w, here);
            if (low) act |= StaticVoidWalk.Low;
            var speed = StaticVoidWalk.StepOf(act, w.crouch || ((act & StaticVoidWalk.Duck) != 0 && (w.vy == 0 || low)) || (act & StaticVoidWalk.Skid) != 0, sprint);
            var first = step(mx, mz, act);
            // On a leap off a wall (StaticVoidWalk.LeapOff), which goes its own way.
            var flung = StaticVoidWalk.Leaping(first.kick) > 0 || StaticVoidWalk.Leaping(w.kick) > 0;
            var reach = Clear + Math.Max(speed, flung ? StaticVoidWalk.SprintMax * StaticVoidWalk.TickSeconds : StaticVoidWalk.Step) + 4 * Gap;
            List<Near> near = null;
            for (int i = 0; i < others.Count; i++)
            {
                var o = others[i];
                var d = (w.x - o.x) * (w.x - o.x) + (w.z - o.z) * (w.z - o.z);
                if (d >= reach * reach) continue;
                if (near == null) near = new List<Near>();
                near.Add(new Near { o = o, d = d, place = i });
            }
            if (near == null) return first;
            near.Sort(Compare);
            var asked = new Asked { w = w, near = near, columns = columns, here = here, tall = tall, low = low };
            for (int i = 0; i < near.Count; i++)
            {
                var n = near[i];
                n.limit = n.d < Clear * Clear && Beside(n.o, asked.here, w.y, asked.High(w)) ? n.d : Clear * Clear;
                near[i] = n;
            }
            Walker ended, other;
            var ends = asked.Settled(first, out ended);
            if (ends && (flung || ended.y == first.y || mx != 0 || mz != 0 || w.vy <= -Lands)) return ended;
            double dx = 0, dz = 0;
            if (ends)
            {
                foreach (var n in near)
                    if (!Beside(n.o, asked.here, w.y, asked.High(w))) { dx += w.x - n.o.x; dz += w.z - n.o.z; }
                var r = Math.Sqrt(dx * dx + dz * dz);
                if (r == 0) dx = speed; else { dx *= speed / r; dz *= speed / r; }
                return asked.Settled(Take(step, dx, dz, speed, act), out other) ? other : ended;
            }
            var scale = speed / Math.Max(Math.Sqrt((double)mx * mx + (double)mz * mz), StaticVoidWalk.InputScale);
            dx = mx * scale;
            dz = mz * scale;
            var hit = near[asked.Meets(first)].o;
            for (int turn = flung ? 2 : 0; turn < 2; turn++)
            {
                Round(hit, w, ref dx, ref dz);
                var next = Take(step, dx, dz, speed, act);
                if (asked.Settled(next, out other)) return other;
                hit = near[asked.Meets(next)].o;
            }
            Func<int, Walker> stay = bits => flung ? step(mx, mz, bits | StaticVoidWalk.Stay) : step(0, 0, bits);
            var still = stay(act);
            if (asked.Settled(still, out other)) return other;
            if (!still.crouch && w.crouch && asked.Settled(stay(act | StaticVoidWalk.Duck | StaticVoidWalk.Low), out other)) return other;
            var held = w;
            held.kick = 0;
            held.ride = StaticVoidWalk.Unridden(w.ride);
            if (StaticVoidWalk.Clinging(w.grip))
            {
                if ((act & StaticVoidWalk.Hold) == 0) { held.vy = Falling; held.grip = StaticVoidWalk.Spent; }
                // The press that pulls up counts from here on: jump held goes on with it once they are gone.
                else if (StaticVoidWalk.Hanging(w.grip) && StaticVoidWalk.Hanging(still.grip) && w.vy == 0 && still.vy > 0) held.vy = still.vy;
            }
            else if (still.y > asked.Was(still) && w.vy != 0) held.vy = Falling;
            return held;
        }

        static Walker Take(Tick step, double dx, double dz, double speed, int act)
        {
            return step((int)Math.Floor(dx / speed * StaticVoidWalk.InputScale + .5),
                (int)Math.Floor(dz / speed * StaticVoidWalk.InputScale + .5), act);
        }
    }
}
