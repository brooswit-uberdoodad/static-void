using System;
using UnityEngine;

namespace StaticVoid
{
    /// Where a character puts its hands and feet, for the picture alone: the
    /// hand nearest the wall of a wallrun on that wall, both on the ledge it
    /// hangs from, until it has pulled itself up, one on either side of the beam
    /// it hangs under, and hands and feet in turn on a face it climbs. What is put down stays on that very spot of the world,
    /// and only lifts off to go to another one. On a wall it slides down, a hand
    /// and its feet scrape along instead. One per character drawn: Follow works
    /// out the places from its row and the same world the walking goes by, Pose
    /// bends a rig to them, View the first-person arms. Nothing here moves a
    /// character or asks the server for anything.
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
        /// those it wallruns on, the bit 1 << d for each way d, 0 for none, and
        /// slides whether it slides down them. feet and forward are where it is
        /// drawn and faces, in the world's own space. able: alive and on its feet,
        /// with nothing in its hands.
        public struct Body
        {
            public double x, z, y, vy;
            public bool crouch, able, slides;
            public int grip, walls;
            public Vector3 feet, forward;
        }

        // A hand is a block HandLong from the wrist on and HandThick through,
        // in cells: this far from what it lies on, it touches it.
        const float HandLong = .1875f, HandThick = .1875f, Skin = .005f, Off = HandThick / 2 + Skin;
        // How far apart the hands are on a ledge, from the middle, and how close
        // to the end of a ledge one may lie.
        const float Apart = .32f, Margin = .1f;
        // Along a ledge: how far from where it is due a hand gets before it goes on, how
        // far once the body is still, the seconds it takes, and how close one may be to the other.
        const float Shift = .2f, Rested = .06f, Hop = .1f, Between = .22f;
        // Under a beam: how far apart along it hands on one side of it are, from the
        // middle, how far apart those on either side, and how far from where one is
        // due it still takes hold, past what is in the way there; how much lower than the
        // beam its wrist is, and the seconds it takes to go on past that, or to the other side.
        const float Abreast = .25f, Stagger = .12f, Past = .55f, Under = .04f, Duck = .15f, Lead = .16f;
        // How far apart the shoulders are, how much further both arms get between them, and
        // how close the hands may be on the same side of it.
        const float Shoulders = .4f, Reaches = .58f, Close = .2f;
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
        /// Cells climbed from one hold to the next, a hand and the other side's
        /// foot at a time: as often as a climb is heard (MovementEvents.rung).
        public const float Rung = .6f;
        // Climbing: how high over the feet a hand and an ankle take a new hold,
        // how far each is from the middle, how much lower a hold may be where
        // the face ends, how far from its sides, and how far the body leans back and looks up.
        const float Grasp = 1.8f, Step = .78f, HandOut = .28f, FootOut = .2f, Lower = .5f, Rim = .11f, Back = .1f, Look = 15;
        // A foot is a block this far from the ankle to the toes, to the heel and
        // to its sides.
        const float Toes = .25f, Heel = .125f;
        // Sliding down a wall: how high the hand trails and how far it and the
        // feet get along the wall in a second, how much further the body leans off.
        const float Trail = 1.65f, Settle = 4, Out = 1.5f;
        // Where the arms a first-person view leaves out begin, over the feet and to
        // each side, and how long their upper part is.
        const float Joint = 1.4f, Broad = .3f, Upper = .3125f;

        readonly Vector3[] wrist = new Vector3[2], fingers = new Vector3[2], normal = new Vector3[2], apart = new Vector3[2];
        readonly bool[] down = new bool[2];
        readonly float[] weight = new float[2];

        // The ledge held, if any: the way to it, where it begins that way, its top.
        int ledge;
        float edge, top, waited, pull, sling;
        Vector3 toLedge;
        // The beam held, if any: the way it runs, 1 or 3, its middle line, and which side each hand is on.
        int beam, line;
        readonly int[] aside = new int[2];
        readonly bool[] ducks = new bool[2];
        int first;
        // Each hand's way along it to its next place, 0 to 1.
        readonly float[] hop = { 1, 1 };
        readonly Vector3[] hopFrom = new Vector3[2], hopTo = new Vector3[2];
        // The wall and the hand on it, if any, and the hand's way to its next place, off the body.
        int wall, near;
        Vector3 from, to, tilt, tiltTo;
        float stride = 1;
        // The face climbed, if any: the way to it, the height the climb began at,
        // and for hands (0, 1) and feet (2, 3) the last two holds and which they are.
        int face;
        double began;
        readonly int[,] taken = new int[4, 2];
        readonly Vector3[,] holds = new Vector3[4, 2];
        readonly bool[,] there = new bool[4, 2];
        float still;
        // Where a hand or foot goes by what holds it now, and its way there from
        // what held it before, off the body: glide 0 to 1.
        readonly Vector3[] held = new Vector3[2], fingersTo = new Vector3[2], normalTo = new Vector3[2],
            wristOff = new Vector3[2], fingersOff = new Vector3[2], normalOff = new Vector3[2], ankleOff = new Vector3[2];
        float glide = 1;
        // The feet: where each ankle is, the way its toes point, how far it has
        // gone there from where the animation has it, and off the body.
        readonly Vector3[] ankle = new Vector3[2], toes = new Vector3[2], footApart = new Vector3[2];
        readonly bool[] stands = new bool[2];
        readonly float[] footing = new float[2];
        // How much of the body's part a climb and a slide have.
        float climbs, slide;
        Vector3 back;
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
        /// Whether the hands are done going from one thing held to another.
        public bool Settled { get { return glide >= 1; } }
        /// Whether a foot is on something now, how far it has gone there from
        /// where the animation has it, and where its ankle is, as for a hand.
        public bool Stands(int foot) { return stands[foot]; }
        public float Footing(int foot) { return footing[foot]; }
        public Vector3 Ankle(int foot) { return ankle[foot]; }
        /// The way to the ledge held or the face climbed, for the body to face. False without one.
        public bool Holding(out Vector3 way) { way = ledge != 0 ? toLedge : Way(face); return ledge != 0 || face != 0; }
        /// Whether there is anything to draw.
        public bool Idle { get { return weight[0] <= 0 && weight[1] <= 0 && footing[0] <= 0 && footing[1] <= 0 && pull <= 0 && sling <= 0 && climbs <= 0 && slide <= 0 &&
            tilt == Vector3.zero && !down[0] && !down[1] && !stands[0] && !stands[1]; } }

        /// Lets go at once, with nothing left to ease back: gone, or put elsewhere.
        public void Reset()
        {
            ledge = wall = face = beam = 0;
            pull = sling = climbs = slide = still = weight[0] = weight[1] = footing[0] = footing[1] = 0;
            glide = hop[0] = hop[1] = 1;
            stands[0] = stands[1] = false;
            tilt = tiltTo = pace = Vector3.zero;
            down[0] = down[1] = known = false;
        }

        /// Once a frame, after the character has been moved to where it is drawn.
        public void Follow(Ground ground, Body body, float delta)
        {
            int d;
            double at, begins, least, most;
            if (known && delta > 0)
            {
                var gone = (body.feet - seen.feet) / delta;
                // Put somewhere else, it wasn't running.
                pace = (body.feet - seen.feet).magnitude > 2 ? Vector3.zero : Vector3.Lerp(pace, gone, 1 - Mathf.Exp(-delta * 20));
            }
            seen = body;
            known = true;
            // Counted ticks of holding on without a key are over the grip itself (walk.ts).
            var grip = body.grip % 16;
            int wasLedge = ledge, wasFace = face, wasBeam = beam;
            var slung = body.able && StaticVoidWalk.Slung(body.grip);
            if (!slung || !Sling(ground, body, grip - StaticVoidWalk.HangGrip, delta)) beam = 0;
            if (slung) { ledge = 0; grip = 0; }
            if (body.able && !slung && StaticVoidWalk.Edged(ground.Columns, ground.Solid, body.x, body.z, body.y, body.vy, grip, out d, out at, out begins, out least, out most))
                Grab(ground, body, d, at, begins, least, most, !StaticVoidWalk.Hanging(grip), delta);
            else if (ledge != 0)
            {
                // Pulled up and on its feet: the hands stay until it is drawn
                // up there too. Let go or fallen off: they leave at once.
                float feet;
                waited += delta;
                if (!body.able || grip != 0 || !ground.Feet(body.x, body.z, body.y, out feet) || feet < top - .1f ||
                    waited >= Linger || (body.feet.y >= top - .02f && Vector3.Dot(body.feet - Face(), toLedge) >= 0))
                    ledge = 0;
            }
            if (ledge != 0 || !body.able || !StaticVoidWalk.Climbing(grip) || !Scale(ground, body, grip - StaticVoidWalk.ClimbGrip, delta)) face = 0;
            if (ledge != 0 || face != 0 || beam != 0) wall = 0;
            else if (!body.able || body.walls == 0 || !Run(ground, body, delta)) wall = 0;
            var slides = ledge == 0 && face == 0 && beam == 0 && body.able && body.slides && body.walls != 0 && Brace(ground, body, delta);
            if (wall == 0) tiltTo = Vector3.zero;
            tilt = Vector3.MoveTowards(tilt, tiltTo, delta / .15f);
            pull = Mathf.MoveTowards(pull, ledge != 0 ? 1 : 0, delta / Ease);
            sling = Mathf.MoveTowards(sling, beam != 0 ? 1 : 0, delta / Ease);
            climbs = Mathf.MoveTowards(climbs, face != 0 ? 1 : 0, delta / Ease);
            slide = Mathf.MoveTowards(slide, slides ? 1 : 0, delta / Ease);
            // From one thing held to another, what is on its way there comes with the body.
            if (((ledge != 0 || beam != 0) && (ledge != wasLedge || beam != wasBeam || moved)) || (face != 0 && face != wasFace)) Set(body);
            moved = false;
            glide = Mathf.Min(1, glide + delta / Ease);
            for (int i = 0; i < 2; i++)
            {
                stands[i] = slides || (face != 0 && reached[2 + i]);
                if (stands[i] && face != 0) ankle[i] = glide < 1 ? Vector3.Lerp(body.feet + ankleOff[i], ankle[i], Mathf.SmoothStep(0, 1, glide)) : ankle[i];
                if (stands[i]) footApart[i] = ankle[i] - body.feet; else ankle[i] = body.feet + footApart[i];
                footing[i] = Mathf.MoveTowards(footing[i], stands[i] ? 1 : 0, delta / Ease);
            }
            for (int i = 0; i < 2; i++)
            {
                var holding = ledge != 0 || beam != 0 || (face != 0 && reached[i]);
                if (holding)
                {
                    var g = Mathf.SmoothStep(0, 1, glide);
                    wrist[i] = glide < 1 ? Vector3.Lerp(body.feet + wristOff[i], held[i], g) : held[i];
                    fingers[i] = glide < 1 ? Vector3.Lerp(fingersOff[i], fingersTo[i], g).normalized : fingersTo[i];
                    normal[i] = glide < 1 ? Vector3.Lerp(normalOff[i], normalTo[i], g).normalized : normalTo[i];
                }
                var on = holding || (wall != 0 && near == i);
                // Off it, a hand goes back with the body, not from where it was in the world.
                if (on) apart[i] = wrist[i] - body.feet;
                else wrist[i] = body.feet + apart[i];
                down[i] = on;
                weight[i] = Mathf.MoveTowards(weight[i], on ? 1 : 0, delta / Ease);
            }
        }

        bool moved;
        readonly bool[] reached = new bool[4];

        // Hands and feet that are on something go on from there; the rest begin where they are due.
        void Set(Body body)
        {
            glide = 0;
            for (int i = 0; i < 2; i++)
            {
                wristOff[i] = (weight[i] > 0 ? wrist[i] : held[i]) - body.feet;
                fingersOff[i] = weight[i] > 0 ? fingers[i] : fingersTo[i];
                normalOff[i] = weight[i] > 0 ? normal[i] : normalTo[i];
                ankleOff[i] = footing[i] > 0 ? footApart[i] : ankle[i] - body.feet;
            }
            if (weight[0] <= 0 && weight[1] <= 0 && footing[0] <= 0 && footing[1] <= 0) glide = 1;
        }

        // Hands and feet on the face toward d. Where each is goes by how high the
        // body has climbed alone: a hand and the other side's foot go up to their
        // next hold while it rises a rung, then the other two. False with none.
        bool Scale(Ground ground, Body body, int d, float delta)
        {
            float feet;
            if (!ground.Feet(body.x, body.z, body.y, out feet)) return false;
            if (face != d)
            {
                face = d; began = body.y; still = 0;
                for (int i = 0; i < 4; i++) for (int k = 0; k < 2; k++) taken[i, k] = int.MinValue;
            }
            // What is on its way when the body stops goes to the wall right there, and off again when it goes on.
            still = Mathf.MoveTowards(still, Mathf.Abs(pace.y) < .3f ? 1 : 0, delta / Ease);
            var over = feet - (float)body.y;
            var rungs = (float)((body.feet.y - over - began) / Rung) + .5f;
            var n = (int)Math.Floor(rungs);
            var part = rungs - n;
            var way = Way(d);
            for (int i = 0; i < 4; i++)
            {
                // The left hand and the right foot, then the other two.
                var goes = (n & 1) == (i == Left || i == 2 + Right ? 0 : 1);
                int last = goes ? n - 2 : n - 1;
                bool ok, next = false;
                var at = Hold(ground, body, d, i, last, over, out ok);
                if (goes)
                {
                    var to = Hold(ground, body, d, i, n, over, out next);
                    if (!ok) at = to;
                    else if (next) at = Vector3.Lerp(at, to, Mathf.SmoothStep(0, 1, part));
                    at -= way * (Lift * Mathf.Sin(part * Mathf.PI) * (1 - Mathf.SmoothStep(0, 1, still)));
                }
                reached[i] = ok || next;
                if (i >= 2) { ankle[i - 2] = at; toes[i - 2] = way; continue; }
                held[i] = at; fingersTo[i] = Vector3.up; normalTo[i] = way * -1f;
            }
            back = way * -1f;
            return true;
        }

        // The hold taken after so many rungs: always the same place. Lower, or
        // further in, where the face isn't as high or wide. ok: there is one.
        Vector3 Hold(Ground ground, Body body, int d, int which, int rung, float over, out bool ok)
        {
            int k = (rung >> 1) & 1;
            if (taken[which, k] == rung) { ok = there[which, k]; return holds[which, k]; }
            var hand = which < 2;
            bool wide = StaticVoidWalk.WayX(d) != 0;
            // Facing it, the right side is on its right.
            double middle = wide ? body.z : body.x, right = wide ? -StaticVoidWalk.WayX(d) : StaticVoidWalk.WayZ(d);
            var high = began + (rung + .5) * Rung + (hand ? Grasp : Step);
            double at = high, across = middle;
            ok = false;
            var aside = middle + right * ((which & 1) == Right ? 1 : -1) * (hand ? HandOut : FootOut);
            for (int i = 0; i < 4 && !ok; i++)
            {
                // Where it is due, else as near to it as a block in front of the body goes.
                var cell = StaticVoidWalk.CellOf(middle + (i < 2 ? 0 : i == 2 ? -1 : 1) * StaticVoidWalk.Radius);
                across = i == 0 ? aside : Math.Max(cell - .5 + Rim, Math.Min(cell + .5 - Rim, aside));
                ok = StaticVoidWalk.Palm(ground.Columns, ground.Wall, body.x, body.z, d, across, high, high - Lower, out at);
            }
            var plane = Plane(body, d);
            var off = Way(d) * -(hand ? Off : Toes + Skin);
            var place = (wide ? new Vector3(plane, 0, (float)across) : new Vector3((float)across, 0, plane)) + off + new Vector3(0, (float)(ok ? at : high) + over, 0);
            taken[which, k] = rung; there[which, k] = ok; holds[which, k] = place;
            return place;
        }

        // The feet of somebody sliding down a wall: against it, one leg drawn up
        // and the other under the body. They go down with the body. False with no wall.
        bool Brace(Ground ground, Body body, float delta)
        {
            int d = wall;
            for (int k = 1; k <= 4 && d == 0; k++) if ((body.walls & 1 << k) != 0) d = k;
            if (d == 0) return false;
            var way = Way(d);
            var right = new Vector3(body.forward.z, 0, -body.forward.x);
            float ahead = Vector3.Dot(way, body.forward), side = Vector3.Dot(way, right);
            // As close as a foot turned the way the body faces gets.
            var close = Mathf.Abs(side) * Heel + Mathf.Abs(ahead) * (ahead > 0 ? Toes : Heel) + Skin;
            var up = side < 0 ? Left : Right;
            for (int i = 0; i < 2; i++)
            {
                var rel = right * ((i == Right ? 1 : -1) * FootOut * Mathf.Max(.8f, Mathf.Abs(ahead))) + body.forward * ((i == up ? .12f : -.12f) * Mathf.Abs(side)) + Vector3.up * (i == up ? .45f : .2f);
                // One turned to the wall has both feet on it, else the far one is only kept off it.
                var gap = Distance(body, d) - Vector3.Dot(rel, way);
                var on = i == up || Mathf.Abs(side) < .5f;
                rel += way * (on ? gap - close : Mathf.Min(0, gap - close));
                if (footing[i] > 0) rel = Vector3.MoveTowards(footApart[i], rel, Settle * delta);
                ankle[i] = body.feet + rel;
                toes[i] = body.forward;
            }
            if (slide <= 0 || Vector3.Dot(back, way) >= 0) back = way * -1f;
            return true;
        }

        Vector3 Face() { return toLedge.x != 0 ? new Vector3(edge, top, 0) : new Vector3(0, top, edge); }

        // The hands under a beam that runs along way: one on either side of it for
        // somebody who faces along it, both on the side ahead for whoever faces
        // across, and hand over hand along it. False while it isn't drawn yet.
        bool Sling(Ground ground, Body body, int way, float delta)
        {
            float feet;
            if (!ground.Feet(body.x, body.z, body.y, out feet)) return false;
            var wide = StaticVoidWalk.WayX(way) != 0;
            var middle = StaticVoidWalk.CellOf(wide ? body.z : body.x);
            var under = feet + (float)StaticVoidWalk.BeamHang;
            var same = beam == way && line == middle && Mathf.Abs(under - top) < .05f;
            if (!same) { moved = true; hop[0] = hop[1] = 1; }
            Vector3 along = wide ? new Vector3(1, 0, 0) : new Vector3(0, 0, 1), off = wide ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0);
            var right = new Vector3(body.forward.z, 0, -body.forward.x);
            float goes = Vector3.Dot(right, along), out_ = Vector3.Dot(right, off);
            // Which of the two it is doing changes only once it has turned well past halfway.
            var split = Mathf.Abs(out_) > (same ? aside[0] != aside[1] ? .5f : .85f : .7f);
            beam = way; line = middle; top = under;
            double here = wide ? body.feet.x : body.feet.z;
            float going = Vector3.Dot(pace, along), far = 0;
            var still = Mathf.Abs(going) < .3f;
            int next = -1, nextSide = 0;
            var to = Vector3.zero;
            for (int i = 0; i < 2; i++)
            {
                var sign = i == Right ? 1 : -1;
                var side = split ? sign * (out_ > 0 ? 1 : -1) : Vector3.Dot(body.forward, off) > 0 ? 1 : -1;
                // On either side, one hand is a little ahead of the other.
                if (Mathf.Abs(goes) > .15f || first == 0) first = goes > 0 ? 1 : -1;
                var due = here + sign * first * (split ? Stagger : Abreast) + (still || !same ? 0 : going * Lead);
                double least = double.NegativeInfinity, most = double.PositiveInfinity;
                if (same || i == Right)
                {
                    // No further from the other than both arms get, nor past it on the same side.
                    double other = Vector3.Dot(held[1 - i], along);
                    var one = side == aside[1 - i];
                    var turned = Shoulders * Mathf.Abs(out_);
                    var across_ = one ? turned : 2 * ((float)StaticVoidWalk.Beam + Off) - turned;
                    var span = Mathf.Sqrt(Mathf.Max(0, Reaches * Reaches - across_ * across_));
                    var from = other + sign * Shoulders * goes;
                    least = from - span; most = from + span;
                    if (one && sign * first > 0) least = Math.Max(least, other + Close);
                    else if (one) most = Math.Min(most, other - Close);
                }
                Vector3 place;
                if (!Take(ground, body, way, side, due, least, most, out place) && same) continue;
                if (!same) { held[i] = place; aside[i] = side; continue; }
                var gone = (place - held[i]).magnitude;
                if (hop[0] >= 1 && hop[1] >= 1 && (side != aside[i] || gone > (still || due < least || due > most ? Rested : Shift)) && gone > far) { far = gone; next = i; nextSide = side; to = place; }
            }
            if (next >= 0)
            {
                hop[next] = 0; hopFrom[next] = held[next]; hopTo[next] = to;
                // Off it and back on; to the other side of it, or past another, under it.
                ducks[next] = aside[next] != nextSide;
                double a = Vector3.Dot(held[next], along), b = Vector3.Dot(to, along);
                for (int k = 1; k < 8 && !ducks[next]; k++) ducks[next] = !StaticVoidWalk.Rail(ground.Columns, body.x, body.z, body.y, way, nextSide, a + (b - a) * k / 8, HandLong);
                aside[next] = nextSide;
            }
            for (int i = 0; i < 2; i++)
            {
                if (hop[i] < 1)
                {
                    hop[i] = Mathf.Min(1, hop[i] + delta / (ducks[i] ? Duck : Hop));
                    // Under it: down first, then across, then up again.
                    var h = hop[i];
                    held[i] = h >= 1 ? hopTo[i] : ducks[i] ? Vector3.Lerp(hopFrom[i], hopTo[i], Mathf.Clamp01(h * 3 - 1)) + Vector3.up * -(HandLong * Mathf.Clamp01(Mathf.Min(h, 1 - h) * 3.01f))
                        : Vector3.Lerp(hopFrom[i], hopTo[i], h) + off * (aside[i] * Lift * Mathf.Sin(h * Mathf.PI));
                }
                fingersTo[i] = Vector3.up;
                normalTo[i] = off * aside[i];
            }
            return true;
        }

        // Where a hand takes hold of that side of a beam: the nearest place to where it
        // is due, from least to most, with the beam behind it and no other in the way. False
        // where there is none, and then it is right there.
        bool Take(Ground ground, Body body, int way, int side, double due, double least, double most, out Vector3 place)
        {
            var at = due = Math.Max(least, Math.Min(most, due));
            var found = false;
            for (int k = 0; k <= 2 * Past / .05f && !found; k++)
            {
                at = due + (k % 2 == 0 ? k / 2 : -(k + 1) / 2) * .05;
                found = at >= least - .001 && at <= most + .001 && StaticVoidWalk.Rail(ground.Columns, body.x, body.z, body.y, way, side, at, HandLong);
            }
            if (!found) at = due;
            var out_ = line + side * ((float)StaticVoidWalk.Beam + Off);
            place = StaticVoidWalk.WayX(way) != 0 ? new Vector3((float)at, top - Under, out_) : new Vector3(out_, top - Under, (float)at);
            return found;
        }

        // Takes hold of the ledge toward d, or goes on along the one it holds, a hand at a time.
        void Grab(Ground ground, Body body, int d, double at, double begins, double least, double most, bool rises, float delta)
        {
            waited = 0;
            int dx = StaticVoidWalk.WayX(d), dz = StaticVoidWalk.WayZ(d);
            float feet;
            if (!ground.Feet(body.x, body.z, body.y, out feet)) return;
            var high = feet + (float)(at - body.y);
            var same = ledge == d && Mathf.Abs((float)begins - edge) < .01f;
            if (same && body.vy > 0) return;
            // Up there, it goes in over the ledge its hands are still on.
            if (rises && body.vy <= 0 && ledge == d && Mathf.Abs(high - top) < .05f) return;
            same &= Mathf.Abs(high - top) < .05f;
            if (!same) { moved = true; hop[0] = hop[1] = 1; }
            ledge = d; edge = (float)begins; top = high;
            toLedge = new Vector3(dx, 0, dz);
            var face = Face();
            // Facing it, the right hand is on its right.
            float right = dx != 0 ? -dx : dz;
            double middle = same ? (dx != 0 ? body.feet.z : body.feet.x) : dx != 0 ? body.z : body.x;
            if (same && hop[0] >= 1 && hop[1] >= 1)
            {
                // The hand furthest from where it is due goes there, ahead of a body on its way, over the top of the ledge.
                float going = dx != 0 ? pace.z : pace.x, far = 0;
                var still = Mathf.Abs(going) < .3f;
                int next = -1;
                double to = 0;
                for (int i = 0; i < 2; i++)
                {
                    var due = Due(ground, body, d, at, least, most, middle + (still ? 0 : going * Hop), i, right);
                    var gone = Mathf.Abs((float)due - (dx != 0 ? held[i].z : held[i].x));
                    if (gone > (still ? Rested : Shift) && gone > far) { far = gone; next = i; to = due; }
                }
                if (next >= 0) { hop[next] = 0; hopFrom[next] = held[next]; hopTo[next] = On(face, dx != 0, to); }
            }
            for (int i = 0; i < 2; i++)
            {
                if (!same) held[i] = On(face, dx != 0, Due(ground, body, d, at, least, most, middle, i, right));
                else if (hop[i] < 1)
                {
                    hop[i] = Mathf.Min(1, hop[i] + delta / Hop);
                    held[i] = hop[i] < 1 ? Vector3.Lerp(hopFrom[i], hopTo[i], hop[i]) + Vector3.up * (Lift * Mathf.Sin(hop[i] * Mathf.PI)) : hopTo[i];
                }
                fingersTo[i] = toLedge;
                normalTo[i] = Vector3.up;
            }
        }

        // The hand lies on top with its wrist just outside the edge.
        Vector3 On(Vector3 face, bool wide, double across)
        {
            return (wide ? new Vector3(face.x, 0, (float)across) : new Vector3((float)across, 0, face.z)) - toLedge * Off + new Vector3(0, top + Off, 0);
        }

        // Where along the ledge a hand is due, for a body with its middle there: never
        // past the end of it or in a wall, nor on the other hand.
        static double Due(Ground ground, Body body, int d, double at, double least, double most, double middle, int hand, float right)
        {
            double side = hand == Right ? right : -right;
            var across = Reach(ground, body, d, at, least, most, middle + side * Apart);
            var other = Reach(ground, body, d, at, least, most, middle - side * Apart);
            // The one with less way to go to that end is the one that is in it.
            return (across - other) * side < Between && Math.Abs(across - middle - side * Apart) < Math.Abs(other - middle + side * Apart) ? other + side * Between : across;
        }

        static double Reach(Ground ground, Body body, int d, double at, double least, double most, double across)
        {
            return (across < least || across > most) && !StaticVoidWalk.EdgeAt(ground.Columns, ground.Solid, body.x, body.z, d, across, at)
                ? Math.Max(least + Margin, Math.Min(most - Margin, across)) : across;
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
            tiltTo = out_ * (Mathf.Abs(side) * (body.slides ? Out : 1));
            float feet;
            if (!ground.Feet(body.x, body.z, body.y, out feet)) return false;
            // Where it is drawn, in the walker's own heights.
            var under = body.feet.y - (feet - (float)body.y);
            var again = wall != best || near != hand || !down[hand];
            var scale = body.crouch ? .5f : 1;
            var along = forward + out_ * Vector3.Dot(forward, Way(best));
            if (body.slides) return Drag(ground, body, best, hand, along, right, under, scale, delta);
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

        // The hand of somebody sliding down it: flat on the wall over the
        // shoulder, coming down with the body. False with no wall there.
        bool Drag(Ground ground, Body body, int d, int hand, Vector3 along, Vector3 right, float under, float scale, float delta)
        {
            var out_ = -1f * Way(d);
            var spot = body.feet + along * .1f + right * ((hand == Right ? .25f : -.25f) * Mathf.Max(0, Vector3.Dot(Way(d), body.forward)));
            var wide = StaticVoidWalk.WayX(d) != 0;
            double at, across = wide ? spot.z : spot.x;
            if (!StaticVoidWalk.Palm(ground.Columns, ground.Wall, body.x, body.z, d, across, under + Trail * scale, under + Low * scale, out at)) return false;
            var plane = Plane(body, d);
            var rel = (wide ? new Vector3(plane, 0, (float)across) : new Vector3((float)across, 0, plane)) + out_ * Off + new Vector3(0, body.feet.y + (float)(at - under), 0) - body.feet;
            if (weight[hand] > 0)
            {
                // Along the wall to there, and never into it.
                var gone = Vector3.MoveTowards(wrist[hand] - body.feet, rel, Settle * delta);
                rel = gone + out_ * Mathf.Max(0, Vector3.Dot(rel - gone, out_));
            }
            wall = d; near = hand; stride = 1;
            to = wrist[hand] = body.feet + rel;
            fingers[hand] = Vector3.up;
            normal[hand] = out_;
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
            if (climbs > 0 || slide > 0)
            {
                // Back off a face climbed, looking up it; one turned to a wall it slides down, the same.
                var off = Turn(space, back);
                var square = climbs > 0 ? 1 : Mathf.Max(0, Vector3.Dot(seen.forward, back * -1f));
                hips.position += off * (Back * square * Mathf.SmoothStep(0, 1, Mathf.Max(climbs, slide)));
                var head = bone("head");
                if (head != null && climbs > 0) head.rotation = Quaternion.AngleAxis(Look * Mathf.SmoothStep(0, 1, climbs), Vector3.Cross(up, off)) * head.rotation;
            }
            if (pull > 0) Haul(bone, space, hips, up);
            if (sling > 0) Sway(bone, space, hips, up);
            for (int i = 0; i < 2; i++) Leg(bone, space, i, up);
            var forward = Turn(space, toLedge);
            for (int i = 0; i < 2; i++)
            {
                if (weight[i] <= 0) continue;
                Transform arm = bone("arm" + Side[i]), forearm = bone("forearm" + Side[i]), hand = bone("hand" + Side[i]);
                if (arm == null || forearm == null || hand == null) continue;
                Quaternion a = arm.localRotation, b = forearm.localRotation, c = hand.localRotation;
                // Elbows go out and back from a ledge, down and off a wall.
                var pole = Turn(space, normal[i]) * .3f - up;
                if (pull > 0) pole = Vector3.Lerp(pole, Vector3.Cross(up, forward) * (i == Right ? 1 : -1) - forward * .6f - up * .2f, pull);
                Limb(arm, forearm, hand, Point(space, wrist[i]), pole, pull > 0 || beam != 0 ? Vector3.zero : Turn(space, normal[i]));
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

        // The body under a beam: it swings after whichever hand is far, so that both arms get there.
        void Sway(Func<string, Transform> bone, Transform space, Transform hips, Vector3 up)
        {
            var shift = Vector3.zero;
            for (int k = 0; k < 16; k++)
            {
                var i = k % 2;
                Transform arm = bone("arm" + Side[i]), forearm = bone("forearm" + Side[i]), hand = bone("hand" + Side[i]);
                if (arm == null || forearm == null || hand == null) return;
                var reach = .98f * ((forearm.position - arm.position).magnitude + (hand.position - forearm.position).magnitude);
                var gap = Point(space, wrist[i]) - arm.position;
                var high = Vector3.Dot(gap, up);
                var flat = gap - up * high - shift;
                var room = Mathf.Sqrt(Mathf.Max(0, reach * reach - high * high));
                if (flat.magnitude > room) shift += flat * (1 - room / flat.magnitude);
            }
            hips.position += shift * Mathf.SmoothStep(0, 1, sling);
        }

        // The body on a ledge: close enough for its arms, bent over the top once
        // its shoulders are past it, and its legs folded up onto it at the end.
        void Haul(Func<string, Transform> bone, Transform space, Transform hips, Vector3 up)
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
            float rise = 0, least = -9, most = 9;
            for (int i = 0; i < 2; i++)
            {
                Transform forearm = bone("forearm" + Side[i]), hand = bone("hand" + Side[i]);
                if (forearm == null || hand == null) return;
                var reach = .97f * ((forearm.position - arm[i].position).magnitude + (hand.position - forearm.position).magnitude);
                var gap = Point(space, wrist[i]) - arm[i].position;
                var high = Vector3.Dot(gap, up);
                var flat = gap - up * high;
                var over = Mathf.Max(0, flat.magnitude - .8f * reach);
                if (over > 0) shift += forward * (Vector3.Dot(flat.normalized, forward) * over * .5f);
                // Where the body can be along the ledge for this arm: between the least and the most of both.
                float along = Vector3.Dot(flat, across), deep = Vector3.Dot(flat, forward);
                var give = Mathf.Sqrt(Mathf.Max(0, .64f * reach * reach - deep * deep));
                least = Mathf.Max(least, along - give);
                most = Mathf.Min(most, along + give);
                var level = flat.magnitude - over;
                var room = Mathf.Sqrt(Mathf.Max(0, reach * reach - level * level));
                var need = high > room ? high - room : high < -room ? high + room : 0;
                if (Mathf.Abs(need) > Mathf.Abs(rise)) rise = need;
            }
            shift += across * (least > most ? (least + most) * .5f : Mathf.Clamp(0, least, most));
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

        // A leg to its foothold, the knee out to its side and off the wall.
        void Leg(Func<string, Transform> bone, Transform space, int i, Vector3 up)
        {
            if (footing[i] <= 0) return;
            Transform leg = bone("leg" + Side[i]), shin = bone("shin" + Side[i]), foot = bone("foot" + Side[i]);
            if (leg == null || shin == null || foot == null) return;
            Quaternion a = leg.localRotation, b = shin.localRotation, c = foot.localRotation;
            var ahead = Turn(space, toes[i]);
            // Climbing, both knees point outward; sliding along a wall, ahead.
            var off = Turn(space, back);
            var square = Mathf.Abs(Vector3.Dot(ahead, off));
            var aside = Vector3.Cross(up, ahead) * (i == Right ? 1 : -1);
            Limb(leg, shin, foot, Point(space, ankle[i]), aside * square + ahead * (1 - square) + off * .5f, off);
            foot.rotation = Quaternion.LookRotation(ahead, up);
            var w = Mathf.SmoothStep(0, 1, footing[i]);
            leg.localRotation = Quaternion.Slerp(a, leg.localRotation, w);
            shin.localRotation = Quaternion.Slerp(b, shin.localRotation, w);
            foot.localRotation = Quaternion.Slerp(c, foot.localRotation, w);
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
                var elbow = gap.magnitude < Upper + lower ? Joints(shoulder, wrist[i], Upper, lower, pole, pull > 0 || beam != 0 ? Vector3.zero : normal[i]) : wrist[i] - gap.normalized * lower;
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
