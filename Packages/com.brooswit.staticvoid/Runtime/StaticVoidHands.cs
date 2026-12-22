using System;
using UnityEngine;

namespace StaticVoid
{
    /// Where a character puts its hands, for the picture alone: the one nearest
    /// the wall of a wallrun on that wall, and both on the ledge it hangs from,
    /// until it has pulled itself up. A hand put down stays on that very spot of
    /// the world, and only lifts off to go to another one. One per character
    /// drawn: Follow works out the places from its row and the same world the
    /// walking goes by, Pose bends a rig to them, View the first-person arms.
    /// Nothing here moves a character or asks the server for anything.
    public sealed class StaticVoidHands
    {
        public const int Left = 0, Right = 1;

        public delegate bool FeetHeight(double x, double z, double y, out float height);

        /// The world as StaticVoidWalk asks for it, and where feet are drawn.
        public sealed class Ground
        {
            public Func<int, int, WalkColumn> Columns;
            public Func<int, int, bool> Solid;
            public Func<int, int, double> Wall;
            public FeetHeight Feet;
        }

        /// A character now. x to grip are its row's, or the prediction's; walls
        /// those it wallruns on, the bit 1 << d for each way d, 0 for none. feet and
        /// forward are where it is drawn and faces, in the world's own space.
        /// able: alive and on its feet, with nothing in its hands.
        public struct Body
        {
            public double x, z, y, vy;
            public bool crouch, able;
            public int grip, walls;
            public Vector3 feet, forward;
        }

        // A hand is a block HandLong from the wrist on and HandThick through,
        // in cells: this far from what it lies on, it touches it.
        const float HandLong = .1875f, HandThick = .1875f, Skin = .005f, Off = HandThick / 2 + Skin;
        // How far apart the hands are on a ledge, from the middle, and how close
        // to the end of a ledge one may lie.
        const float Apart = .32f, Margin = .1f;
        // The hand on a wall: put down this far ahead at this height, and
        // again once it is this far behind or has got this far too high or low.
        const float Ahead = .4f, Behind = .15f, Shoulder = 1.45f, Low = .7f, Drift = .35f, Beyond = .6f;
        // Seconds to reach out or let go, to go on to the next place, and the
        // longest that hands wait on a ledge for a body drawn a little late.
        const float Ease = .12f, Stride = .08f, Linger = .25f;
        // How high a hand comes off a wall on its way, and how much further off one than the wrist an elbow stays.
        const float Lift = .1f, Clear = .07f;
        // The body's part: degrees it leans off the wall it runs on, and bends
        // over the ledge it pulls itself up by, how much of that the head makes
        // up for, and how far under the top its legs start to fold.
        const float Lean = 12, Bend = 65, Nod = .7f, Fold = .3f;
        // Where the arms a first-person view leaves out begin, over the feet and to
        // each side, and how long their upper part is.
        const float Joint = 1.4f, Broad = .3f, Upper = .3125f;

        readonly Vector3[] wrist = new Vector3[2], fingers = new Vector3[2], normal = new Vector3[2], apart = new Vector3[2];
        readonly bool[] down = new bool[2];
        readonly float[] weight = new float[2];

        // The ledge held, if any: the way to it, its cell, its top and face.
        int ledge, cellX, cellZ;
        float top, waited, pull;
        Vector3 toLedge;
        // The wall and the hand on it, if any, and the hand's way to its next place, off the body.
        int wall, near;
        Vector3 from, to, tilt, tiltTo;
        float stride = 1;
        // The character as last followed, and how fast it is drawn going.
        Body seen;
        Vector3 pace;
        bool known;

        /// Whether a hand is down on something now, not on its way back.
        public bool Down(int hand) { return down[hand]; }
        /// How far a hand has gone from where the animation has it to its place, 0 to 1.
        public float Weight(int hand) { return weight[hand]; }
        /// Where a hand's wrist is, in the world's own space.
        public Vector3 Wrist(int hand) { return wrist[hand]; }
        /// Whether the hand on a wall is on its way to the next place.
        public bool Striding { get { return wall != 0 && stride < 1; } }
        /// The way to the ledge held, for the body to face. False without one.
        public bool Holding(out Vector3 way) { way = toLedge; return ledge != 0; }
        /// Whether there is anything to draw.
        public bool Idle { get { return weight[0] <= 0 && weight[1] <= 0 && pull <= 0 && tilt == Vector3.zero && !down[0] && !down[1]; } }

        /// Lets go at once, with nothing left to ease back: gone, or put elsewhere.
        public void Reset()
        {
            ledge = wall = 0;
            pull = weight[0] = weight[1] = 0;
            tilt = tiltTo = pace = Vector3.zero;
            down[0] = down[1] = known = false;
        }

        /// Once a frame, after the character has been moved to where it is drawn.
        public void Follow(Ground ground, Body body, float delta)
        {
            int d;
            double at;
            if (known && delta > 0)
            {
                var gone = (body.feet - seen.feet) / delta;
                // Put somewhere else, it wasn't running.
                pace = (body.feet - seen.feet).magnitude > 2 ? Vector3.zero : Vector3.Lerp(pace, gone, 1 - Mathf.Exp(-delta * 20));
            }
            seen = body;
            known = true;
            if (body.able && StaticVoidWalk.Edged(ground.Columns, ground.Solid, body.x, body.z, body.y, body.vy, body.grip, out d, out at))
                Grab(ground, body, d, at);
            else if (ledge != 0)
            {
                // Pulled up and on its feet: the hands stay until it is drawn
                // up there too. Let go or fallen off: they leave at once.
                float feet;
                waited += delta;
                if (!body.able || body.grip != 0 || !ground.Feet(body.x, body.z, body.y, out feet) || feet < top - .1f ||
                    waited >= Linger || (body.feet.y >= top - .02f && Vector3.Dot(body.feet - Face(), toLedge) >= 0))
                    ledge = 0;
            }
            if (ledge != 0) wall = 0;
            else if (!body.able || body.walls == 0 || !Run(ground, body, delta)) wall = 0;
            if (wall == 0) tiltTo = Vector3.zero;
            tilt = Vector3.MoveTowards(tilt, tiltTo, delta / .15f);
            pull = Mathf.MoveTowards(pull, ledge != 0 ? 1 : 0, delta / Ease);
            for (int i = 0; i < 2; i++)
            {
                var on = ledge != 0 || (wall != 0 && near == i);
                // Off it, a hand goes back with the body, not from where it was in the world.
                if (on) apart[i] = wrist[i] - body.feet;
                else wrist[i] = body.feet + apart[i];
                down[i] = on;
                weight[i] = Mathf.MoveTowards(weight[i], on ? 1 : 0, delta / Ease);
            }
        }

        Vector3 Face() { return new Vector3(cellX - .5f * toLedge.x, top, cellZ - .5f * toLedge.z); }

        void Grab(Ground ground, Body body, int d, double at)
        {
            waited = 0;
            int dx = StaticVoidWalk.WayX(d), dz = StaticVoidWalk.WayZ(d);
            // The cell the ledge is in, as StaticVoidWalk's own holds have it.
            const double Touch = StaticVoidWalk.Radius + 2.0 / 1024;
            int k = StaticVoidWalk.CellOf(body.x + dx * Touch), j = StaticVoidWalk.CellOf(body.z + dz * Touch);
            float feet;
            if (!ground.Feet(body.x, body.z, body.y, out feet)) return;
            var high = feet + (float)(at - body.y);
            var same = ledge == d && k == cellX && j == cellZ;
            if (same && (body.vy <= 0 || Mathf.Abs(high - top) < .05f)) return;
            ledge = d; cellX = k; cellZ = j; top = high;
            toLedge = new Vector3(dx, 0, dz);
            // Facing it, the right hand is on its right.
            double middle = dx != 0 ? body.z : body.x, right = dx != 0 ? -dx : dz;
            int cell = StaticVoidWalk.CellOf(middle);
            for (int i = 0; i < 2; i++)
            {
                var across = middle + right * (i == Right ? Apart : -Apart);
                // Never past the end of a ledge.
                if (StaticVoidWalk.CellOf(across) != cell && !StaticVoidWalk.EdgeAt(ground.Columns, body.x, body.z, d, across, at))
                    across = Math.Max(cell - .5 + Margin, Math.Min(cell + .5 - Margin, across));
                var face = Face();
                // The hand lies on top with its wrist just outside the edge.
                wrist[i] = (dx != 0 ? new Vector3(face.x, 0, (float)across) : new Vector3((float)across, 0, face.z))
                    - toLedge * Off + new Vector3(0, top + Off, 0);
                fingers[i] = toLedge;
                normal[i] = Vector3.up;
            }
        }

        // The hand on the wall of a wallrun. False with no wall a hand gets to.
        bool Run(Ground ground, Body body, float delta)
        {
            var forward = body.forward;
            var right = new Vector3(forward.z, 0, -forward.x);
            // The wall most to one side, and of two alike the closer one; the one already on it wins a tie.
            int best = 0;
            float most = 0;
            for (int d = 1; d <= 4; d++)
            {
                if ((body.walls & 1 << d) == 0) continue;
                var way = Way(d);
                // Nobody reaches behind their back.
                if (Vector3.Dot(way, forward) < -.7f) continue;
                var near = 1 + Mathf.Abs(Vector3.Dot(way, right)) - .5f * Distance(body, d) + (d == wall ? .1f : 0);
                if (near > most) { most = near; best = d; }
            }
            if (best == 0) return false;
            var out_ = -1f * Way(best);
            var side = Vector3.Dot(Way(best), right);
            // Facing it, either hand would do: the one that is on it, else the right.
            var hand = side > .25f ? Right : side < -.25f ? Left : wall == best ? near : Right;
            tiltTo = out_ * Mathf.Abs(side);
            float feet;
            if (!ground.Feet(body.x, body.z, body.y, out feet)) return false;
            // Where it is drawn, in the walker's own heights.
            var under = body.feet.y - (feet - (float)body.y);
            var again = wall != best || near != hand || !down[hand];
            var scale = body.crouch ? .5f : 1;
            var along = forward + out_ * Vector3.Dot(forward, Way(best));
            if (!again && stride >= 1)
            {
                var gone = wrist[hand] - body.feet;
                var ahead = Vector3.Dot(gone, along);
                again = ahead < -Behind * along.magnitude || gone.magnitude > Beyond + Shoulder * scale || Mathf.Abs(gone.y - Shoulder * scale) > Drift ||
                    Mathf.Abs(Vector3.Dot(gone, along)) > Beyond;
            }
            if (again)
            {
                Vector3 place;
                // Its next place is ahead of where the body will be by the time it gets there.
                var going = pace - Way(best) * Vector3.Dot(pace, Way(best));
                if (!Place(ground, body, best, hand, weight[hand] > 0 ? going * Stride : Vector3.zero, along, right, under, scale, out place)) return false;
                var fresh = weight[hand] <= 0;
                from = wrist[hand] - body.feet;
                to = place;
                stride = fresh ? 1 : 0;
                fingers[hand] = (along * .6f + Vector3.up).normalized;
                normal[hand] = out_;
            }
            wall = best; near = hand;
            if (stride < 1)
            {
                stride = Mathf.Min(1, stride + delta / Stride);
                // Off the wall, over and back on: it never slides along it.
                wrist[hand] = Vector3.Lerp(body.feet + from, to, stride) + out_ * (Lift * Mathf.Sin(stride * Mathf.PI));
            }
            if (stride >= 1) wrist[hand] = to;
            return true;
        }

        static Vector3 Way(int d) { return new Vector3(StaticVoidWalk.WayX(d), 0, StaticVoidWalk.WayZ(d)); }

        static float Plane(Body body, int d)
        {
            var s = StaticVoidWalk.WayX(d) + StaticVoidWalk.WayZ(d);
            return StaticVoidWalk.CellOf((StaticVoidWalk.WayX(d) != 0 ? body.x : body.z) + s * (StaticVoidWalk.Radius + StaticVoidWalk.WallrunReach)) - s * .5f;
        }

        static float Distance(Body body, int d)
        {
            return Mathf.Abs(Plane(body, d) - (StaticVoidWalk.WayX(d) != 0 ? body.feet.x : body.feet.z));
        }

        // Where to put a hand down: ahead on the wall, else beside, and lower where the wall is.
        static bool Place(Ground ground, Body body, int d, int hand, Vector3 lead, Vector3 along, Vector3 right, float under, float scale, out Vector3 place)
        {
            var facing = Mathf.Max(0, Vector3.Dot(Way(d), body.forward));
            var aside = right * ((hand == Right ? .25f : -.25f) * facing);
            double feet = under + lead.y, at;
            place = Vector3.zero;
            for (int i = 0; i < 3; i++)
            {
                var spot = body.feet + aside + (i == 0 ? lead + along * Ahead : i == 1 ? lead : Vector3.zero);
                var across = StaticVoidWalk.WayX(d) != 0 ? spot.z : spot.x;
                if (!StaticVoidWalk.Palm(ground.Columns, ground.Wall, body.x, body.z, d, across, feet + Shoulder * scale, feet + Low * scale, out at)) continue;
                var plane = Plane(body, d);
                place = StaticVoidWalk.WayX(d) != 0 ? new Vector3(plane, 0, across) : new Vector3(across, 0, plane);
                place += Way(d) * -Off + new Vector3(0, body.feet.y + (float)(at - under), 0);
                return true;
            }
            return false;
        }

        // ---- The picture -------------------------------------------------

        static Vector3 Point(Transform space, Vector3 at) { return space != null ? space.TransformPoint(at) : at; }
        static Vector3 Turn(Transform space, Vector3 way) { return space != null ? space.TransformDirection(way) : way; }
        static readonly string[] Side = { ".l", ".r" };

        /// Bends a character's rig to its hands, over whatever its clips have it
        /// do this frame: after they have posed it. bone finds the rig's bones;
        /// one without the arms or the spine is left alone. space is what the
        /// world's own space hangs from, null for none.
        public void Pose(Func<string, Transform> bone, Transform space)
        {
            if (Idle) return;
            var hips = bone("hips");
            if (hips == null) return;
            var up = Turn(space, Vector3.up);
            if (tilt != Vector3.zero)
            {
                // The whole body, about its feet.
                var feet = Point(space, seen.feet);
                var turn = Quaternion.AngleAxis(Lean * tilt.magnitude, Vector3.Cross(up, Turn(space, tilt.normalized)));
                hips.position = feet + turn * (hips.position - feet);
                hips.rotation = turn * hips.rotation;
            }
            if (pull > 0) Climb(bone, space, hips, up);
            var forward = Turn(space, toLedge);
            for (int i = 0; i < 2; i++)
            {
                if (weight[i] <= 0) continue;
                Transform arm = bone("arm" + Side[i]), forearm = bone("forearm" + Side[i]), hand = bone("hand" + Side[i]);
                if (arm == null || forearm == null || hand == null) continue;
                Quaternion a = arm.localRotation, b = forearm.localRotation, c = hand.localRotation;
                // Elbows go out and back from a ledge, down and off a wall.
                var pole = pull > 0 ? Vector3.Cross(up, forward) * (i == Right ? 1 : -1) - forward * .6f - up * .2f : Turn(space, normal[i]) * .3f - up;
                Limb(arm, forearm, hand, Point(space, wrist[i]), pole, pull > 0 ? Vector3.zero : Turn(space, normal[i]));
                Flatten(forearm, hand, pull > 0 ? forward * -1f : Turn(space, normal[i]));
                hand.rotation = Lay(space, i);
                var w = Mathf.SmoothStep(0, 1, weight[i]);
                arm.localRotation = Quaternion.Slerp(a, arm.localRotation, w);
                forearm.localRotation = Quaternion.Slerp(b, forearm.localRotation, w);
                hand.localRotation = Quaternion.Slerp(c, hand.localRotation, w);
            }
        }

        // A hand's fingers point down its bone, and its flat side is along z.
        Quaternion Lay(Transform space, int i) { return Quaternion.LookRotation(Turn(space, normal[i]), Turn(space, fingers[i]) * -1f); }

        // The body on a ledge: close enough for its arms, bent over the top once
        // its shoulders are past it, and its legs folded up onto it at the end.
        void Climb(Func<string, Transform> bone, Transform space, Transform hips, Vector3 up)
        {
            Transform spine = bone("spine"), head = bone("head");
            Transform[] arm = { bone("arm.l"), bone("arm.r") };
            if (spine == null || arm[0] == null || arm[1] == null) return;
            var p = Mathf.SmoothStep(0, 1, pull);
            var forward = Turn(space, toLedge);
            var middle = (Point(space, wrist[0]) + Point(space, wrist[1])) * .5f;
            var above = Vector3.Dot((arm[0].position + arm[1].position) * .5f - middle, up);
            var bend = Bend * p * Mathf.Clamp01(above / .9f);
            var across = Vector3.Cross(up, forward);
            spine.rotation = Quaternion.AngleAxis(bend, across) * spine.rotation;
            if (head != null) head.rotation = Quaternion.AngleAxis(-bend * Nod, across) * head.rotation;
            // How far to shift for each arm to get there: sideways no more than it must, then up or down.
            var shift = Vector3.zero;
            float rise = 0;
            for (int i = 0; i < 2; i++)
            {
                Transform forearm = bone("forearm" + Side[i]), hand = bone("hand" + Side[i]);
                if (forearm == null || hand == null) return;
                var reach = .97f * ((forearm.position - arm[i].position).magnitude + (hand.position - forearm.position).magnitude);
                var gap = Point(space, wrist[i]) - arm[i].position;
                var high = Vector3.Dot(gap, up);
                var flat = gap - up * high;
                var over = Mathf.Max(0, flat.magnitude - .8f * reach);
                if (over > 0) shift += flat.normalized * (over * .5f);
                var level = flat.magnitude - over;
                var room = Mathf.Sqrt(Mathf.Max(0, reach * reach - level * level));
                var need = high > room ? high - room : high < -room ? high + room : 0;
                if (Mathf.Abs(need) > Mathf.Abs(rise)) rise = need;
            }
            shift = (shift + up * rise) * p;
            Transform[] leg = { bone("leg.l"), bone("leg.r") }, shin = { bone("shin.l"), bone("shin.r") }, foot = { bone("foot.l"), bone("foot.r") };
            var ankle = new Vector3[2];
            var sole = new Quaternion[2];
            for (int i = 0; i < 2; i++) if (foot[i] != null) { ankle[i] = foot[i].position; sole[i] = foot[i].rotation; }
            hips.position += shift;
            // Squatting, its feet stay where they were once they are up there; until then they hang.
            var fold = p * Mathf.SmoothStep(0, 1, Mathf.Clamp01((seen.feet.y - top + Fold) / Fold));
            if (rise >= 0 || fold <= 0) return;
            for (int i = 0; i < 2; i++)
            {
                if (leg[i] == null || shin[i] == null || foot[i] == null) continue;
                var knee = forward * .5f + across * (i == Right ? .85f : -.85f);
                Limb(leg[i], shin[i], foot[i], Vector3.Lerp(foot[i].position, ankle[i], fold), knee, Vector3.zero);
                foot[i].rotation = sole[i];
            }
        }

        // Bends a limb of two bones so that its end gets to at, or as near as it
        // can, with its joint towards pole, and off what at lies on by off.
        static void Limb(Transform root, Transform joint, Transform end, Vector3 at, Vector3 pole, Vector3 off)
        {
            float a = (joint.position - root.position).magnitude, b = (end.position - joint.position).magnitude;
            if (a <= 0 || b <= 0) return;
            var elbow = Joints(root.position, at, a, b, pole, off);
            root.rotation = Quaternion.FromToRotation(joint.position - root.position, elbow - root.position) * root.rotation;
            joint.rotation = Quaternion.FromToRotation(end.position - joint.position, at - joint.position) * joint.rotation;
        }

        // Turns a bone about its own length so that a flat side of it, not an edge, is to a wall that off is the way off.
        static void Flatten(Transform bone, Transform end, Vector3 off)
        {
            var way = (end.position - bone.position).normalized;
            off = off - way * Vector3.Dot(off, way);
            if (off.magnitude < .01f) return;
            bone.rotation = Quaternion.Slerp(bone.rotation, Quaternion.LookRotation(off, way * -1f), Mathf.Clamp01(off.magnitude * 2));
        }

        // The joint of such a limb. off: the way off a wall that at is on, which it stays clear of; none for zero.
        static Vector3 Joints(Vector3 from, Vector3 at, float a, float b, Vector3 pole, Vector3 off)
        {
            var way = at - from;
            var far = Mathf.Clamp(way.magnitude, Mathf.Abs(a - b) + .001f, a + b - .0001f);
            way = way.normalized;
            var side = (pole - way * Vector3.Dot(pole, way)).normalized;
            var along = (a * a + far * far - b * b) / (2 * far);
            var round = Mathf.Sqrt(Mathf.Max(0, a * a - along * along));
            // It may be anywhere on a circle about the way there: as near to pole as it gets without going into the wall.
            var clear = off - way * Vector3.Dot(off, way);
            var most = clear.magnitude * round;
            if (most > .001f)
            {
                clear = clear.normalized;
                var need = Mathf.Min(1, (Clear - Vector3.Dot(from + way * along - at, off)) / most);
                if (Vector3.Dot(side, clear) < need)
                {
                    var rest = side - clear * Vector3.Dot(side, clear);
                    side = clear * need + rest.normalized * Mathf.Sqrt(Mathf.Max(0, 1 - need * need));
                }
            }
            return from + way * along + side * round;
        }

        /// Puts a first-person view's arms (forearm.l and .r with hand.l and .r
        /// under them) to the same places, over their own clips. They begin at
        /// the elbow, so the hand always gets there.
        public void View(Func<string, Transform> bone, Transform space)
        {
            if (Idle) return;
            var up = Vector3.up;
            var right = new Vector3(seen.forward.z, 0, -seen.forward.x);
            for (int i = 0; i < 2; i++)
            {
                if (weight[i] <= 0) continue;
                Transform forearm = bone("forearm" + Side[i]), hand = bone("hand" + Side[i]);
                if (forearm == null || hand == null) continue;
                var lower = (hand.position - forearm.position).magnitude;
                var shoulder = seen.feet + up * (Joint * (seen.crouch ? .5f : 1)) + right * (i == Right ? Broad : -Broad);
                var gap = wrist[i] - shoulder;
                var pole = pull > 0 ? right * (i == Right ? 1 : -1) - toLedge * .6f - up * .2f : normal[i] * .3f - up;
                var elbow = gap.magnitude < Upper + lower ? Joints(shoulder, wrist[i], Upper, lower, pole, pull > 0 ? Vector3.zero : normal[i]) : wrist[i] - gap.normalized * lower;
                var w = Mathf.SmoothStep(0, 1, weight[i]);
                Vector3 from = Point(space, elbow), at = Point(space, wrist[i]);
                Quaternion a = forearm.rotation, c = hand.localRotation;
                forearm.position = Vector3.Lerp(forearm.position, from, w);
                forearm.rotation = Quaternion.FromToRotation(hand.position - forearm.position, at - from) * a;
                hand.rotation = Lay(space, i);
                forearm.rotation = Quaternion.Slerp(a, forearm.rotation, w);
                hand.localRotation = Quaternion.Slerp(c, hand.localRotation, w);
            }
        }
    }
}
