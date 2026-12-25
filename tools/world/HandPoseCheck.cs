// The hands and feet of a character on the wall it runs on or slides down, on
// the ledge or beam it hangs from and on a face it climbs (Runtime/StaticVoidHands.cs), checked without Unity: real ticks of
// StaticVoidWalk.Move drawn at 60 frames a second, a rig with a player's
// measures bent to them, and where every box of it ends up. The stand-ins for
// Unity's own math are at the end. Somebody else's hands go by their rows and
// hit reactions (Runtime/StaticVoidGrasp.cs). Exit code 1 on failure.
using System;
using System.Collections.Generic;
using System.Linq;
using StaticVoid;
using UnityEngine;
using Hands = StaticVoid.StaticVoidHands;
using W = StaticVoid.StaticVoidWalk;

static class HandPoseCheck
{
    static int failures;
    static void Expect(bool ok, string what)
    {
        if (ok) return;
        failures++;
        Console.Error.WriteLine("FAIL " + what);
    }

    const float Frame = 1 / 60f, Off = .09875f;
    const int L = Hands.Left, R = Hands.Right;

    // ---- A player's rig, with the box of each part under its bone ----
    sealed class Rig
    {
        public readonly Transform root = new Transform();
        readonly Dictionary<string, Transform> bones = new Dictionary<string, Transform>();
        readonly Dictionary<string, Vector3> rest = new Dictionary<string, Vector3>();
        public readonly Dictionary<string, Vector3[]> boxes = new Dictionary<string, Vector3[]>();
        public Rig(Transform space)
        {
            root.parent = space;
            Add("hips", null, 0, .875f, 0); Add("spine", "hips", 0, 0, 0); Add("head", "spine", 0, .5625f, 0);
            Box("spine", .28125f, 0, .5625f, -.15625f, .15625f); Box("head", .21875f, 0, .4375f, -.21875f, .21875f);
            foreach (var side in new[] { -1, 1 })
            {
                var s = side < 0 ? ".l" : ".r";
                Add("arm" + s, "spine", side * .375f, .53125f, 0); Add("forearm" + s, "arm" + s, 0, -.3125f, 0); Add("hand" + s, "forearm" + s, 0, -.25f, 0);
                Add("leg" + s, "hips", side * .15625f, 0, 0); Add("shin" + s, "leg" + s, 0, -.375f, 0); Add("foot" + s, "shin" + s, 0, -.375f, 0);
                Box("arm" + s, .09375f, -.3125f, 0, -.09375f, .09375f); Box("forearm" + s, .09375f, -.25f, 0, -.09375f, .09375f);
                Box("hand" + s, .09375f, -.1875f, 0, -.09375f, .09375f);
                Box("leg" + s, .125f, -.375f, 0, -.125f, .125f); Box("shin" + s, .125f, -.375f, 0, -.125f, .125f); Box("foot" + s, .125f, -.125f, 0, -.125f, .25f);
            }
        }
        public void Add(string name, string parent, float x, float y, float z)
        {
            bones[name] = new Transform { parent = parent == null ? root : bones[parent] };
            rest[name] = new Vector3(x, y, z);
        }
        void Box(string bone, float wide, float low, float high, float back, float front)
        {
            var c = new Vector3[8];
            for (int i = 0; i < 8; i++) c[i] = new Vector3((i & 1) != 0 ? wide : -wide, (i & 2) != 0 ? high : low, (i & 4) != 0 ? front : back);
            boxes[bone] = c;
        }
        public Transform Bone(string name) { Transform t; return bones.TryGetValue(name, out t) ? t : null; }
        // What its clips do every frame: a run, arms and legs swinging, or standing still.
        public void Clip(float time, float swing)
        {
            foreach (var b in bones) { b.Value.localPosition = rest[b.Key]; b.Value.localRotation = Quaternion.identity; }
            var a = Mathf.Sin(time * 11) * swing;
            if (!bones.ContainsKey("spine")) return;
            bones["spine"].localRotation = Quaternion.AngleAxis(swing * .15f, new Vector3(1, 0, 0));
            Swing("arm.l", a); Swing("arm.r", -a); Swing("leg.l", -a); Swing("leg.r", a);
            Swing("shin.l", Mathf.Abs(a)); Swing("shin.r", Mathf.Abs(a));
        }
        void Swing(string bone, float degrees) { bones[bone].localRotation = Quaternion.AngleAxis(degrees, new Vector3(1, 0, 0)); }
        public Dictionary<string, Quaternion> Pose() { return bones.ToDictionary(b => b.Key, b => b.Value.rotation); }
        // How far any corner of a part goes into the solid, by deep.
        public float Into(Transform space, Func<Vector3, float> deep, out string which, params string[] but)
        {
            var most = -1e9f; which = "";
            foreach (var b in boxes)
            {
                if (but.Contains(b.Key)) continue;
                foreach (var c in b.Value)
                {
                    var at = bones[b.Key].TransformPoint(c);
                    if (space != null) at = space.InverseTransformPoint(at);
                    var d = deep(at);
                    if (d > most) { most = d; which = b.Key; }
                }
            }
            return most;
        }
    }

    // ---- The ground: open, with solid tiles, or a ledge of blocks ----
    static Func<int, int, double> tiles = (x, z) => 0;
    static Func<int, int, WalkColumn> columns = (x, z) => null;
    static double land;
    static Hands.Ground Ground()
    {
        return new Hands.Ground { Columns = columns, Solid = (x, z) => tiles(x, z) > 0, Wall = (x, z) => tiles(x, z),
            Feet = (double x, double z, double y, out float height) => { height = (float)(y + (columns(W.CellOf(x), W.CellOf(z)) != null ? 0 : ((columns.Target as IWalkTerrain)?.GroundAt(x,z) ?? land))); return true; } };
    }

    // One walker: its state, and drawn between its last two ticks as every character is.
    sealed class Man
    {
        public double x, z, y, vy, px, pz, py;
        public bool crouch, free = true, alive = true;
        public int grip, wallran, kick, ride, feathered, walls;
        public float yaw, time;
        public readonly Hands hands = new Hands();
        public readonly Rig rig;
        public readonly Transform space;
        public Vector3 feet;
        public static WalkWallrun skill = new WalkWallrun { Ticks = 60, Damper = .35, LeapUp = 7, LeapOut = 6, LeapPush = 6, LeapGrace = 2 };
        public Man(Transform space = null) { this.space = space; rig = new Rig(space); }
        public void Put(double x, double z, double y, double vy) { this.x = px = x; this.z = pz = z; this.y = py = y; this.vy = vy; }
        public void Tick(int mx, int mz, int act, double sprint = .4)
        {
            px = x; pz = z; py = y;
            skill.Wall = (a, b) => tiles(a, b);
            W.Move(ref x, ref z, ref y, ref vy, ref crouch, ref grip, ref wallran, ref kick, ref ride, ref feathered, mx, mz, act, (a, b) => tiles(a, b) > 0, columns, free, sprint, null, skill, 0);
            walls = free && W.RideWall(ride) != 0 ? 1 << W.RideWall(ride) : 0;
        }
        public Vector3 Forward { get { return new Vector3(Mathf.Sin(yaw * Mathf.PI / 180), 0, Mathf.Cos(yaw * Mathf.PI / 180)); } }
        // t: how far from the last tick to this one it is drawn.
        public void Draw(float t, float swing = 0)
        {
            time += Frame;
            double dx = px + (x - px) * t, dz = pz + (z - pz) * t, dy = py + (y - py) * t;
            float height;
            Ground().Feet(dx, dz, dy, out height);
            feet = new Vector3((float)dx, height, (float)dz);
            rig.root.localPosition = feet;
            rig.root.localRotation = Quaternion.AngleAxis(yaw, Vector3.up);
            hands.Follow(Ground(), new Hands.Body { x = x, z = z, y = y, vy = vy, crouch = crouch, grip = grip, able = alive && free, walls = walls, slides = W.RideState(ride) == W.Slides, feet = feet, forward = Forward }, Frame);
            rig.Clip(time, swing);
            hands.Pose(rig.Bone, space);
        }
        public Vector3 Foot(int i)
        {
            var at = rig.Bone(i == L ? "foot.l" : "foot.r").position;
            return space != null ? space.InverseTransformPoint(at) : at;
        }
        public Vector3 Hand(int i)
        {
            var at = rig.Bone(i == L ? "hand.l" : "hand.r").position;
            return space != null ? space.InverseTransformPoint(at) : at;
        }
    }

    static bool Same(Vector3 a, Vector3 b, float by) { return (a - b).magnitude <= by; }
    static string S(Vector3 v) { return v.x.ToString("F3") + "," + v.y.ToString("F3") + "," + v.z.ToString("F3"); }

    // ---- A wallrun ----
    // Along +x with the wall beside: side 1 on the right, at -z, or -1 on the
    // left, at +z. Every wrist by frame, z turned so that both sides read alike.
    static List<Vector3> Wallrun(int side, double sprint, Transform space, float rise, string what)
    {
        land = rise;
        tiles = (x, z) => z == -2 * side ? 9 : 0;
        columns = (x, z) => null;
        int near = side == 1 ? R : L, far = 1 - near;
        var man = new Man(space) { yaw = 90 };
        man.Put(0, -side * (1.5 - W.Radius - 1 / 4096.0), 0, 0);
        var path = new List<Vector3>();
        float plane = -side * 1.5f, worst = 0, slip = 0, off = 0, late = 0, furthest = 0;
        string part = "";
        int planted = 0, strides = 0, frames = 0, plants = 0;
        Vector3 last = Vector3.zero;
        bool still = false;
        for (int i = 0; i < 40; i++)
        {
            man.Tick(1000, 0, (i == 0 ? W.Jump : 0) | W.Sprint, sprint);
            for (int f = 1; f <= 3; f++)
            {
                man.Draw(f / 3f, 35);
                if (man.vy == 0) continue;
                frames++;
                Expect(!man.hands.Down(far) && man.hands.Weight(far) == 0, what + ": only the hand at the wall goes there");
                if (!man.hands.Down(near) || man.hands.Weight(near) < 1) { still = false; continue; }
                var wrist = man.hands.Wrist(near);
                path.Add(new Vector3(wrist.x, wrist.y, wrist.z * side));
                Expect(Mathf.Abs(wrist.z - plane) >= Off - .001f && (wrist.z - plane) * side > 0, what + ": the wrist stays off the wall by half a hand, at " + S(wrist));
                if (!man.hands.Striding)
                {
                    if (still) slip = Mathf.Max(slip, (wrist - last).magnitude); else plants++;
                    off = Mathf.Max(off, Mathf.Abs(Mathf.Abs(wrist.z - plane) - Off));
                    planted++;
                }
                else strides++;
                still = !man.hands.Striding; last = wrist;
                late = Mathf.Max(late, (man.Hand(near) - wrist).magnitude);
                furthest = Mathf.Max(furthest, Mathf.Abs(wrist.x - man.feet.x));
                string which;
                var into = man.rig.Into(space, at => (plane - at.z) * side, out which);
                if (into > worst) { worst = into; part = which; }
                if (Verbose) Console.WriteLine("    feet " + S(man.feet) + " wrist " + S(wrist - man.feet) + (man.hands.Striding ? " striding " : " planted ") + which + " in " + into.ToString("F3") + " elbow " + S(man.rig.Bone(near == R ? "forearm.r" : "forearm.l").position - man.feet) + " shoulder " + S(man.rig.Bone(near == R ? "arm.r" : "arm.l").position - man.feet));
            }
        }
        Expect(planted > frames / 3, what + ": the hand is down for much of it: " + planted + " of " + frames + " frames");
        Expect(slip == 0, what + ": a planted hand never slides, by " + slip);
        Expect(off < .001f, what + ": a planted hand lies on the wall, off by " + off);
        Expect(late < .02f, what + ": the arm gets the hand to its place, short by " + late);
        // The corner of a forearm that lies along it, no more: it is turned, not flat.
        Expect(worst < .05f, what + ": nothing goes into the wall: " + part + " by " + worst);
        Console.WriteLine("  {0}: {1} frames, {2} places, planted {3}, striding {4}, arm short by {5:F3}, furthest {6:F2}, {7} into the wall by {8:F3}",
            what, frames, plants, planted, strides, late, furthest, part == "" ? "nothing" : part, Mathf.Max(0, worst));
        return path;
    }

    static void Mirror(List<Vector3> right, List<Vector3> left, string what)
    {
        Expect(right.Count == left.Count && right.Count > 20, what + ": as many frames on either side, " + right.Count + " and " + left.Count);
        for (int i = 0; i < Math.Min(right.Count, left.Count); i++)
            if (!Same(right[i], left[i], .002f)) { Expect(false, what + ": mirrored, frame " + i + " " + S(right[i]) + " and " + S(left[i])); break; }
    }

    // A run cut short: how, with what it leaves.
    static void Cut(string what, Action<Man> end)
    {
        land = 0;
        tiles = (x, z) => z == -2 ? 9 : 0;
        var man = new Man { yaw = 90 };
        man.Put(0, -1.5 + W.Radius + 1 / 4096.0, 0, 0);
        for (int i = 0; i < 10; i++) { man.Tick(1000, 0, (i == 0 ? W.Jump : 0) | W.Sprint); for (int f = 1; f <= 3; f++) man.Draw(f / 3f, 35); }
        Expect(man.hands.Down(R) && man.hands.Weight(R) == 1, what + ": on the wall before");
        end(man);
        var act = man.free && man.alive ? 0 : W.Sprint;
        man.Tick(1000, 0, act);
        if (!man.alive) man.walls = 0;
        man.Draw(1 / 3f, 35);
        Expect(!man.hands.Down(R) && !man.hands.Down(L), what + ": the hand is off the wall in the very next frame");
        for (int f = 0; f < 12; f++) man.Draw(1, 35);
        Expect(man.hands.Idle, what + ": all of it eased out within a fifth of a second");
        var posed = man.rig.Pose();
        man.rig.Clip(man.time, 35);
        var clip = man.rig.Pose();
        Expect(posed.All(p => p.Value.Equals(clip[p.Key])), what + ": then the clips have the whole body again");
    }

    // ---- A ledge ----
    // Blocks high tall from x = 2 on, everything a tower's column.
    // out_: a ledge sticks out of every open side of them, from so far under their top.
    static void Cliff(double high, Func<int, int, bool> there, double out_ = 0)
    {
        land = 0;
        tiles = (x, z) => 0;
        var low = new WalkColumn { Base = 0, Spans = new WalkSpan[0] };
        columns = (x, z) =>
        {
            if (!there(x, z)) return low;
            var span = new WalkSpan { Lo = 0, Hi = high };
            for (int d = 1; d <= 4 && out_ > 0; d++) if (!there(x + W.WayX(d), z + W.WayZ(d))) span.Lip |= 1 << d - 1;
            if (span.Lip != 0) { span.LipLo = high - out_; span.LipHi = high; }
            // A gap under the block that is held, so that nothing there gives a press of jump a push off: it pulls up.
            var under = new WalkSpan { Lo = 0, Hi = high - 1.5 };
            span.Lo = high - 1;
            return new WalkColumn { Base = 0, Spans = new[] { under, span } };
        };
    }

    // How far inside those somewhere is: under their top, and from every side of one that is open.
    static float Deep(Func<int, int, bool> there, float high, float out_, Vector3 p)
    {
        var most = -1f;
        for (int k = W.CellOf(p.x) - 1; k <= W.CellOf(p.x) + 1; k++)
            for (int j = W.CellOf(p.z) - 1; j <= W.CellOf(p.z) + 1; j++)
                for (int ledge = 0; ledge < (out_ > 0 ? 2 : 1); ledge++)
                {
                    if (!there(k, j)) continue;
                    var by = high - p.y;
                    if (ledge == 1) by = Mathf.Min(by, p.y - high + out_);
                    for (int d = 1; d <= 4; d++)
                    {
                        float side = (W.WayX(d) != 0 ? (p.x - k) * W.WayX(d) : (p.z - j) * W.WayZ(d)), open = there(k + W.WayX(d), j + W.WayZ(d)) ? 0 : ledge * (float)W.Lip;
                        if (there(k + W.WayX(d), j + W.WayZ(d))) { if (side > .5f) by = -1; }
                        else by = Mathf.Min(by, .5f + open - side);
                    }
                    most = Mathf.Max(most, by);
                }
        return most;
    }

    static float[] Hang(int d, Transform space, bool crouched, string what, double out_ = 0)
    {
        const double Top = 5;
        int dx = W.WayX(d), dz = W.WayZ(d);
        Cliff(Top, (x, z) => x * dx + z * dz >= 2, out_);
        var man = new Man(space) { yaw = d == 1 ? 90 : d == 2 ? 270 : d == 3 ? 0 : 180 };
        var begins = 1.5f - (out_ > 0 ? (float)W.Lip : 0);
        double near = begins - W.Radius - 1 / 4096.0;
        man.Put(dx * near, dz * near, Top - 1.7, -1);
        if (crouched)
        {
            // Lowered over the edge out of a crouch: hanging from the first tick, feet at the top (walk.ts).
            man.Put(dx * near, dz * near, Top - .25, -5); man.crouch = true; man.grip = W.HangGrip + d;
        }
        var way = new Vector3(dx, 0, dz);
        var right = new Vector3(dz, 0, -dx);
        var at = new Vector3[2];
        bool held = false, up = false;
        float late = 0, worst = 0, slip = 0;
        string part = "";
        int frames = 0, after = 0;
        for (int i = 0; i < 90; i++)
        {
            int act = i > 30 ? W.Hold | (i == 31 ? W.Jump : 0) : 0;
            if (man.crouch && man.grip != 0) { man.px = man.x; man.pz = man.z; man.py = man.y; man.y = Math.Max(Top - 2, man.y - .25); if (man.y == Top - 2) { man.crouch = false; man.vy = 0; } }
            else man.Tick(up ? 0 : dx * 10, up ? 0 : dz * 10, act);
            if (i > 31 && man.grip == 0 && man.vy == 0) up = true;
            for (int f = 1; f <= 3; f++)
            {
                man.Draw(f / 3f);
                var down = man.hands.Down(L) && man.hands.Down(R);
                Expect(man.hands.Down(L) == man.hands.Down(R), what + ": both hands or neither");
                if (!down)
                {
                    if (held && !up) Expect(false, what + ": hands stay down until it is up, let go at feet " + S(man.feet) + " grip " + man.grip);
                    if (held && after++ == 0)
                        Expect(man.feet.y > Top - .03 && Vector3.Dot(man.feet, way) >= begins - .001f, what + ": hands leave only once the body is drawn up there, at " + S(man.feet));
                    continue;
                }
                Vector3 l = man.hands.Wrist(L), r = man.hands.Wrist(R), facing;
                if (!held)
                {
                    held = true; at[0] = l; at[1] = r;
                    foreach (var w in at)
                    {
                        Expect(Mathf.Abs(Vector3.Dot(w, way) - (begins - Off)) < .001f, what + ": a wrist just off the ledge's edge, at " + S(w));
                        Expect(Mathf.Abs(w.y - ((float)Top + Off)) < .001f, what + ": a hand lies on the ledge's top, at " + S(w));
                    }
                    Expect(Vector3.Dot(r - l, right) > .5f, what + ": the right hand to the right of the left");
                    Expect(man.hands.Holding(out facing) && Same(facing, way, .001f), what + ": it faces the ledge");
                }
                slip = Mathf.Max(slip, Mathf.Max((l - at[0]).magnitude, (r - at[1]).magnitude));
                if (man.hands.Weight(L) < 1) continue;
                frames++;
                var miss = Mathf.Max((man.Hand(L) - l).magnitude, (man.Hand(R) - r).magnitude);
                if (miss > late) late = miss;
                string which;
                // Into the block: past its face and under its top, whichever is nearer.
                var into = man.rig.Into(space, p => Mathf.Max(Mathf.Min(Vector3.Dot(p, way) - 1.5f, (float)Top - p.y),
                    out_ > 0 ? Mathf.Min(Vector3.Dot(p, way) - begins, Mathf.Min((float)Top - p.y, p.y - (float)(Top - out_))) : -1), out which);
                if (into > worst) { worst = into; part = which + " at feet " + S(man.feet); }
                if (Verbose) Console.WriteLine("    feet " + S(man.feet) + " grip " + man.grip + " short " + miss.ToString("F3") + " " + which + " in " + into.ToString("F3"));
            }
        }
        Expect(held && frames > 60, what + ": it hangs, " + frames + " frames");
        Expect(up && after > 0, what + ": it gets up and lets go");
        Expect(man.hands.Idle, what + ": nothing is left of it on top");
        Expect(slip == 0, what + ": both hands keep their very places from the catch to the end, moved " + slip);
        Expect(late < .03f, what + ": the arms get the hands there all the way, short by " + late);
        Expect(worst < .06f, what + ": the body stays out of the ledge: " + part + " by " + worst);
        Console.WriteLine("  {0}: {1} frames with both hands down, moved {2}, arms short by {3:F3}, {4} into the ledge by {5:F3}", what, frames, slip, late, part, worst);
        return new[] { late, worst };
    }
    static bool Verbose;

    // Along a ledge, one way (side 1 to the right) and round its corners: hand over
    // hand, one always on it, neither ever in a block. there: the blocks, 5 high.
    static void Along(Func<int, int, bool> there, double x, double z, int d, int side, int ticks, int corners, Transform space, string what, bool inside = false, double out_ = 0)
    {
        const double Top = 5;
        Cliff(Top, there, out_);
        var man = new Man(space) { yaw = d == 1 ? 90 : d == 2 ? 270 : d == 3 ? 0 : 180 };
        man.Put(x, z, Top - 1.7, -1);
        for (int i = 0; i < 8; i++) { man.Tick(0, 0, 0); for (int f = 1; f <= 3; f++) man.Draw(f / 3f); }
        Expect(man.grip == W.HangGrip + d, what + ": it hangs there");
        Func<Vector3, float> deep = p => Deep(there, (float)Top, (float)out_, p);
        Vector3 l = man.hands.Wrist(L), r = man.hands.Wrist(R), from = man.feet;
        float late = 0, worst = 0, both = 0, gone = 0, turn = 0;
        string part = "";
        int turned = 0, places = 0, frames = 0;
        bool wasLeft = false, wasRight = false;
        for (int i = 0; i < ticks + 12; i++)
        {
            var way = Quaternion.AngleAxis(man.yaw + turn, Vector3.up) * new Vector3(i < ticks ? side : 0, 0, 0);
            int held = man.grip;
            man.Tick((int)Math.Round(way.x * 1000), (int)Math.Round(way.z * 1000), 0);
            Expect(W.Hanging(man.grip), what + ": it hangs on all the way, at " + S(man.feet));
            int corner = W.Corner(held, man.grip);
            if (corner != 0) { turned++; turn += 90 * corner; }
            for (int f = 1; f <= 3; f++)
            {
                var step = Mathf.MoveTowards(0, turn, 450 * Frame);
                turn -= step; man.yaw += step;
                var was = man.feet;
                var settled = man.hands.Settled;
                man.Draw(f / 3f);
                gone += (man.feet - was).magnitude;
                Expect(man.hands.Down(L) && man.hands.Down(R), what + ": the hands are on it all the way");
                Vector3 a = man.hands.Wrist(L), b = man.hands.Wrist(R);
                bool left = a != l, right = b != r;
                if (left && !wasLeft) places++;
                if (right && !wasRight) places++;
                wasLeft = left; wasRight = right;
                l = a; r = b; frames++;
                // Round a corner both come along with the body, else one at a time.
                if (settled && left && right && man.hands.Settled) Expect(false, what + ": one hand stays on it, at " + S(man.feet));
                foreach (var w in new[] { a, b }) both = Mathf.Max(both, deep(w));
                var miss = Mathf.Max((man.Hand(L) - a).magnitude, (man.Hand(R) - b).magnitude);
                // While the body turns round a corner under them, the arms may be a little short.
                late = Mathf.Max(late, turn != 0 || !man.hands.Settled ? miss - .15f : miss);
                string which;
                var into = man.rig.Into(space, deep, out which);
                if (into > worst) { worst = into; part = which + " at feet " + S(man.feet) + " yaw " + man.yaw; }
                if (Verbose) Console.WriteLine("    feet " + S(man.feet) + " yaw " + man.yaw.ToString("F0") + " grip " + man.grip + " left " + S(a - man.feet) + " right " + S(b - man.feet) + " short " + miss.ToString("F3") + " " + which + " in " + into.ToString("F3"));
            }
        }
        Expect(turned == corners, what + ": round " + corners + " corners, not " + turned);
        Expect(gone > ticks * .08f, what + ": it gets along, " + gone + " cells");
        Expect(places >= (int)(gone / .7f), what + ": hand over hand, " + places + " places in " + gone + " cells");
        Expect(both <= 0, what + ": no wrist in a block, by " + both);
        Expect(late < .06f, what + ": the arms get the hands there, short by " + late);
        // Shoulders are wider than a walker is: beside a wall one is a little in it, as of anybody who stands there.
        Expect(worst < (inside ? .18f : corners > 0 ? .1f : .05f), what + ": the body stays out of the ledge: " + part + " by " + worst);
        // Still again, both hands are where they belong and stay there.
        Expect((l - r).magnitude > .2f && !wasLeft && !wasRight, what + ": at rest with both hands on it");
        Console.WriteLine("  {0}: {1:F1} cells in {2} frames, {3} corners, {4} places, arms short by {5:F3}, {6} into the ledge by {7:F3}", what, gone, frames, turned, places, late, part, worst);
    }

    static void Shimmies(Transform elsewhere)
    {
        const double Near = 1.5 - W.Radius - 1 / 4096.0;
        foreach (var side in new[] { 1, -1 })
        {
            var to = side == 1 ? " to the right" : " to the left";
            for (int d = 1; d <= 4; d++)
            {
                int dx = W.WayX(d), dz = W.WayZ(d);
                Along((x, z) => x * dx + z * dz >= 2, dx * Near, dz * Near, d, side, 40, 0, null, "along a ledge toward " + dx + "," + dz + to);
            }
            Along((x, z) => x >= 2, Near, 0, 1, side, 40, 0, elsewhere, "along a ledge in a turned world" + to);
            Along((x, z) => x == 2 && z == 0, Near, 0, 1, side, 60, 4, null, "round a pillar" + to);
            Along((x, z) => x >= 2 && x <= 4 && Math.Abs(z) <= 1, Near, 0, 1, side, 130, 4, null, "round a block of nine" + to);
            Along((x, z) => x >= 2 || z == 3 || z == -3, Near, 0, 1, side, 50, 1, null, "into a corner" + to, true);
        }
        // The same along ledges that stick out of a wall.
        const double Out = Near - W.Lip, Thick = .375;
        foreach (var side in new[] { 1, -1 })
        {
            var to = side == 1 ? " to the right" : " to the left";
            for (int d = 1; d <= 4; d++)
            {
                int dx = W.WayX(d), dz = W.WayZ(d);
                Along((x, z) => x * dx + z * dz >= 2, dx * Out, dz * Out, d, side, 40, 0, null, "along a projecting ledge toward " + dx + "," + dz + to, false, Thick);
            }
            Along((x, z) => x == 2 && z == 0, Out, 0, 1, side, 70, 4, null, "round a pillar's projecting ledge" + to, false, Thick);
            Along((x, z) => x >= 2 || z == 3 || z == -3, Out, 0, 1, side, 50, 1, elsewhere, "into a corner of projecting ledges" + to, true, Thick);
        }
        // To the end of one, where a taller wall is: no hand in it.
        Cliff(5, (x, z) => x >= 2);
        var ledge = columns;
        var wall = new WalkColumn { Base = 0, Spans = new[] { new WalkSpan { Lo = 0, Hi = 9 } } };
        columns = (x, z) => z == 2 ? wall : ledge(x, z);
        var man = new Man { yaw = 90 };
        man.Put(Near, 0, 3.3, -1);
        for (int i = 0; i < 40; i++) { man.Tick(0, i > 6 ? 1000 : 0, 0); man.Draw(1); for (int h = 0; h < 2; h++) Expect(man.hands.Wrist(h).z <= 1.5f - .09f, "up to a wall along a ledge: no hand in it, at " + S(man.hands.Wrist(h))); }
        Expect(W.Hanging(man.grip) && man.z > 1.1, "up to a wall along a ledge: it gets there and hangs on, at " + S(man.feet));
    }

    // ---- A beam ----
    // Beams 3 up and .3 thick, one along each way of the map through (0, 0), their
    // ends 6 cells out: hanging under one, along it hand over hand, past the other and
    // back, turned that many degrees from the way it goes.
    static void Beam(int d, float turned, Transform space, string what)
    {
        const double Lo = 3, Hi = 3.3;
        const float Half = (float)W.Beam;
        land = 0;
        tiles = (x, z) => 0;
        var low = new WalkColumn { Base = 0, Spans = new WalkSpan[0] };
        columns = (x, z) =>
        {
            if (x != 0 && z != 0 || Math.Abs(x) > 6 || Math.Abs(z) > 6) return low;
            int ways = 0;
            for (int w = 1; w <= 4; w++) if ((x + W.WayX(w) == 0 || z + W.WayZ(w) == 0) && Math.Abs(x + W.WayX(w)) <= 6 && Math.Abs(z + W.WayZ(w)) <= 6) ways |= 1 << w - 1;
            return new WalkColumn { Base = 0, Spans = new[] { new WalkSpan { Lo = Lo, Hi = Hi, Beam = true, Ways = ways } } };
        };
        Func<Vector3, float> deep = p =>
        {
            float up = Mathf.Min(p.y - (float)Lo, (float)Hi - p.y), one = Mathf.Min(Half - Mathf.Abs(p.z), 6.5f - Mathf.Abs(p.x)), two = Mathf.Min(Half - Mathf.Abs(p.x), 6.5f - Mathf.Abs(p.z));
            return Mathf.Min(up, Mathf.Max(one, two));
        };
        int dx = W.WayX(d), dz = W.WayZ(d);
        var man = new Man(space) { yaw = (d == 1 ? 90 : d == 2 ? 270 : d == 3 ? 0 : 180) + turned };
        man.Put(-3 * dx, -3 * dz, 1.15, -1);
        for (int i = 0; i < 12; i++) { man.Tick(0, 0, 0); for (int f = 1; f <= 3; f++) man.Draw(f / 3f); }
        Expect(W.Slung(man.grip) && man.vy == 0, what + ": it hangs there, grip " + man.grip + " at " + S(man.feet));
        Vector3 l = man.hands.Wrist(L), r = man.hands.Wrist(R), facing;
        Expect(!man.hands.Holding(out facing), what + ": it may face any way");
        float late = 0, worst = -1, both = 0, gone = 0;
        string part = "";
        int places = 0, frames = 0, ticks = 0;
        bool wasLeft = false, wasRight = false;
        for (int i = 0; i < 132; i++)
        {
            // Six cells there, a rest, and back.
            int go = i < 60 ? 1000 : i < 72 ? 0 : i < 120 ? -1000 : 0;
            man.Tick(dx * go, dz * go, 0);
            if (go != 0) ticks++;
            Expect(W.Slung(man.grip), what + ": it hangs on all the way, at " + S(man.feet));
            if (i == 71 || i == 131) Expect(!wasLeft && !wasRight && (l - r).magnitude > .3f, what + ": at rest with both hands on it, " + S(l - man.feet) + " and " + S(r - man.feet));
            for (int f = 1; f <= 3; f++)
            {
                var was = man.feet;
                man.Draw(f / 3f);
                gone += (man.feet - was).magnitude;
                Expect(man.hands.Down(L) && man.hands.Down(R), what + ": the hands are on it all the way");
                Vector3 a = man.hands.Wrist(L), b = man.hands.Wrist(R);
                bool left = a != l, right = b != r;
                if (left && right) Expect(false, what + ": one hand stays on it, at " + S(man.feet));
                foreach (var w in new[] { left ? r : a, right ? l : b })
                    Expect(Mathf.Abs(Mathf.Abs(dx != 0 ? w.z : w.x) - Half - Off) < .001f && Mathf.Abs(w.y - (float)Lo + .04f) < .002f, what + ": a hand lies on the beam's side, at " + S(w));
                if (left && !wasLeft) places++;
                if (right && !wasRight) places++;
                wasLeft = left; wasRight = right;
                l = a; r = b; frames++;
                foreach (var w in new[] { a, b }) both = Mathf.Max(both, deep(w));
                late = Mathf.Max(late, Mathf.Max((man.Hand(L) - a).magnitude, (man.Hand(R) - b).magnitude));
                string which;
                var into = man.rig.Into(space, deep, out which);
                if (into > worst) { worst = into; part = which + " at feet " + S(man.feet); }
                if (Verbose) Console.WriteLine("    feet " + S(man.feet) + " left " + S(a - man.feet) + " right " + S(b - man.feet) + " " + which + " in " + into.ToString("F3") + " short " + (man.Hand(L) - a).magnitude.ToString("F3") + " " + (man.Hand(R) - b).magnitude.ToString("F3"));
            }
        }
        Expect(gone > ticks * .08f, what + ": it gets along, " + gone + " cells");
        Expect(places >= (int)(gone / .7f), what + ": hand over hand, " + places + " places in " + gone + " cells");
        Expect(both <= 0 && worst < .03f, what + ": nothing of it in a beam: " + part + " by " + worst);
        Expect(late < .02f, what + ": the arms get the hands there, short by " + late);
        man.Tick(0, 0, W.Duck);
        man.Draw(1 / 3f);
        Expect(!man.hands.Down(L) && !man.hands.Down(R), what + ": whoever lets go has no hand on it the next frame");
        for (int i = 0; i < 12; i++) man.Draw(1);
        Expect(man.hands.Idle, what + ": and is back to their clips");
        Console.WriteLine("  {0}: {1:F1} cells in {2} frames, {3} places, arms short by {4:F3}, {5} into the beam by {6:F3}", what, gone, frames, places, late, part, Mathf.Max(0, worst));
    }

    static void Edges()
    {
        // The last block of a ledge: no hand past its end.
        Cliff(5, (x, z) => x >= 2 && z == 0);
        foreach (var z in new[] { .19, -.19, 0 })
        {
            var man = new Man { yaw = 90 };
            man.Put(1.2 - 1 / 4096.0, z, 3.3, -1);
            for (int i = 0; i < 12; i++) { man.Tick(0, 0, 0); man.Draw(1); }
            Expect(man.grip == W.HangGrip + 1, "a ledge's end: it hangs there");
            for (int i = 0; i < 2; i++) Expect(Mathf.Abs(man.hands.Wrist(i).z) <= .5f - .09f, "a ledge's end: no hand past it, at " + S(man.hands.Wrist(i)));
            Expect((man.hands.Wrist(L) - man.hands.Wrist(R)).magnitude > .3f, "a ledge's end: nor one on the other");
        }
        // Letting go, and hands suddenly full: off at once.
        foreach (var how in new[] { "ducks", "draws a weapon", "falls dead" })
        {
            Cliff(5, (x, z) => x >= 2);
            var man = new Man { yaw = 90 };
            man.Put(1.2 - 1 / 4096.0, 0, 3.3, -1);
            for (int i = 0; i < 12; i++) { man.Tick(0, 0, 0); man.Draw(1); }
            Expect(man.hands.Down(L) && man.hands.Down(R), "letting go: hanging before");
            if (how == "draws a weapon") man.free = false;
            if (how == "falls dead") man.alive = false;
            man.Tick(0, 0, how == "ducks" ? W.Duck : 0);
            man.Draw(1 / 3f);
            Expect(!man.hands.Down(L) && !man.hands.Down(R), "letting go: whoever " + how + " has no hand on the ledge the next frame");
            for (int i = 0; i < 12; i++) man.Draw(1);
            Expect(man.hands.Idle, "letting go: whoever " + how + " is back to their clips");
        }
        // Hands that never were free never go there.
        var busy = new Man { yaw = 90, free = false };
        busy.Put(1.2 - 1 / 4096.0, 0, 3.3, -1);
        for (int i = 0; i < 12; i++) { busy.Tick(0, 0, 0); busy.Draw(1); Expect(busy.hands.Idle, "a weapon drawn: the hands keep to it at a ledge"); }
        tiles = (x, z) => z == -2 ? 9 : 0; columns = (x, z) => null;
        busy = new Man { yaw = 90, free = false };
        busy.Put(0, -1.2 + 1 / 4096.0, 0, 0);
        for (int i = 0; i < 12; i++) { busy.Tick(1000, 0, (i == 0 ? W.Jump : 0) | W.Sprint); busy.Draw(1); Expect(busy.hands.Idle, "a weapon drawn: the hands keep to it at a wall"); }
    }

    // ---- A climb ----
    // The same blocks with sides to climb, like a ladder or vines.
    static void Ladder(double high, Func<int, int, bool> there)
    {
        land = 0;
        tiles = (x, z) => 0;
        var low = new WalkColumn { Base = 0, Spans = new WalkSpan[0] };
        var tall = new WalkColumn { Base = 0, Spans = new[] { new WalkSpan { Lo = 0, Hi = high, Climb = W.ClimbFaces(new[] { "n", "e", "s", "w" }, 0) } } };
        columns = (x, z) => there(x, z) ? tall : low;
    }
    static float Yaw(int d) { return d == 1 ? 90 : d == 2 ? 270 : d == 3 ? 0 : 180; }

    // Up a face toward d and over its top, all of it: every place by frame, as
    // seen facing it, for one way to be held against another.
    static List<Vector3> Scale(int d, Transform space, string what)
    {
        const double Top = 9;
        int dx = W.WayX(d), dz = W.WayZ(d);
        Ladder(Top, (x, z) => x * dx + z * dz >= 2);
        var man = new Man(space) { yaw = Yaw(d) };
        man.Put(dx * (1.5 - W.Radius - 1 / 4096.0), dz * (1.5 - W.Radius - 1 / 4096.0), 0, 0);
        Vector3 way = new Vector3(dx, 0, dz), right = new Vector3(dz, 0, -dx);
        var path = new List<Vector3>();
        var last = new Vector3[4];
        var lands = new List<KeyValuePair<int, float>>();
        var going = new bool[4];
        float worst = 0, late = 0, short_ = 0, jump = 0, near = 9;
        string part = "";
        int frames = 0, both = 0;
        bool twice = false;
        bool climbed = false, hung = false, any = false;
        for (int i = 0; i < 110; i++)
        {
            man.Tick(man.grip == 0 && climbed ? 0 : dx * 1000, man.grip == 0 && climbed ? 0 : dz * 1000, W.Hold | (W.Hanging(man.grip) && man.vy == 0 ? W.Jump : 0));
            climbed |= W.Climbing(man.grip); hung |= climbed && !W.Climbing(man.grip) && man.grip != 0;
            for (int f = 1; f <= 3; f++)
            {
                man.Draw(f / 3f, 35);
                var at = new[] { man.hands.Wrist(L), man.hands.Wrist(R), man.hands.Ankle(L), man.hands.Ankle(R) };
                var on = man.hands.Down(L) && man.hands.Down(R);
                // Nothing leaps from one place to another, on the way over the top either.
                if (any && on) for (int k = 0; k < 2; k++) jump = Mathf.Max(jump, (at[k] - last[k]).magnitude);
                if (W.Climbing(man.grip) && on && man.hands.Weight(L) >= 1)
                {
                    frames++;
                    Expect(man.hands.Stands(L) && man.hands.Stands(R), what + ": both feet are on it too");
                    var moves = new bool[4];
                    for (int k = 0; k < 4; k++)
                    {
                        var off = 1.5f - Vector3.Dot(at[k], way);
                        near = Mathf.Min(near, off - (k < 2 ? Off : .255f));
                        moves[k] = any && (at[k] - last[k]).magnitude > 1e-6f;
                        if (going[k] && !moves[k]) lands.Add(new KeyValuePair<int, float>(k, at[k].y));
                        // What is still lies on the wall.
                        if (!moves[k] && any) Expect(Mathf.Abs(off - (k < 2 ? Off : .255f)) < .001f, what + ": a planted one lies on the face, off by " + off);
                        path.Add(new Vector3(Vector3.Dot(at[k], right), at[k].y, off));
                    }
                    if (going.Any(g => g) || moves.Any(m => m)) going = moves;
                    // Within a frame one may land and the other set off, never longer.
                    var two = moves[0] && moves[1] || moves[2] && moves[3];
                    if (two) { both++; Expect(!twice, what + ": never both hands or both feet at once"); }
                    twice = two;
                    Expect(moves[0] == moves[3] && moves[1] == moves[2], what + ": a hand and the other side's foot go together");
                    late = Mathf.Max(late, Mathf.Max((man.Hand(L) - at[0]).magnitude, (man.Hand(R) - at[1]).magnitude));
                    short_ = Mathf.Max(short_, Mathf.Max((man.Foot(L) - at[2]).magnitude, (man.Foot(R) - at[3]).magnitude));
                    string which;
                    var into = man.rig.Into(space, p => Vector3.Dot(p, way) - 1.5f, out which);
                    if (into > worst) { worst = into; part = which; }
                    if (Verbose) Console.WriteLine("    feet " + S(man.feet) + " l " + S(at[0] - man.feet) + " r " + S(at[1] - man.feet) + " fl " + S(at[2] - man.feet) + " fr " + S(at[3] - man.feet) + " " + which + " in " + into.ToString("F3"));
                }
                any = on; last = at;
            }
        }
        var hands = lands.Where(l => l.Key < 2).ToList();
        Expect(climbed && hung && frames > 80, what + ": up it and over the top, " + frames + " frames");
        Expect(man.hands.Idle, what + ": nothing left of it on top, feet " + S(man.feet) + " grip " + man.grip);
        Expect(both <= hands.Count, what + ": one hand and one foot hold at any time, not in " + both + " frames");
        Expect(hands.Count >= 9, what + ": as many holds as it takes, " + hands.Count);
        for (int i = 1; i < hands.Count; i++)
        {
            Expect(hands[i].Key != hands[i - 1].Key, what + ": the hands take turns");
            Expect(Mathf.Abs(hands[i].Value - hands[i - 1].Value - Hands.Rung) < .07f || i == hands.Count - 1, what + ": a rung from one hold to the next, " + (hands[i].Value - hands[i - 1].Value));
        }
        Expect(near > -.001f, what + ": hands and feet stay out of the face, by " + near);
        Expect(late < .03f && short_ < .03f, what + ": arms and legs get there, short by " + late + " and " + short_);
        Expect(worst < .05f, what + ": nothing goes into the face: " + part + " by " + worst);
        Expect(jump < .3f, what + ": no hand leaps from place to place, by " + jump);
        Console.WriteLine("  {0}: {1} frames, {2} hand holds, arms short by {3:F3}, legs by {4:F3}, {5} into it by {6:F3}, most in a frame {7:F2}", what, frames, hands.Count, late, short_, part == "" ? "nothing" : part, worst, jump);
        return path;
    }

    // Stopped on the way, and going back down, by nothing but the height it is drawn at.
    static Man Climber(double high = 9, double z = 0, int ticks = 14)
    {
        Ladder(high, (x, w) => x >= 2);
        var man = new Man { yaw = 90 };
        man.Put(1.2 - 1 / 4096.0, z, 0, 0);
        for (int i = 0; i < ticks; i++) { man.Tick(1000, 0, W.Hold); for (int f = 1; f <= 3; f++) man.Draw(f / 3f, 35); }
        return man;
    }
    static Vector3[] Places(Hands h) { return new[] { h.Wrist(L), h.Wrist(R), h.Ankle(L), h.Ankle(R) }; }
    static void Climbs()
    {
        for (int ticks = 8; ticks < 24; ticks++)
        {
            var what = "stopped after " + ticks + " ticks of a climb";
            var man = Climber(9, 0, ticks);
            Expect(W.Climbing(man.grip) && man.hands.Down(L) && man.hands.Down(R), what + ": climbing");
            man.px = man.x; man.pz = man.z; man.py = man.y;
            for (int f = 0; f < 20; f++) man.Draw(1, 0);
            var at = Places(man.hands);
            for (int k = 0; k < 4; k++) Expect(Mathf.Abs(1.5f - at[k].x - (k < 2 ? Off : .255f)) < .001f, what + ": all four on the face, " + k + " at " + S(at[k]));
            var pose = man.rig.Pose();
            for (int f = 0; f < 90; f++)
            {
                man.Draw(1, 0);
                var now = Places(man.hands);
                for (int k = 0; k < 4; k++) if (!(now[k] == at[k])) { Expect(false, what + ": nothing moves while it is still, " + k); f = 90; break; }
            }
            foreach (var p in man.rig.Pose()) Expect(Same(p.Value * Vector3.up, pose[p.Key] * Vector3.up, .001f), what + ": no part of the body either, " + p.Key);
        }
        // Down the same way it came up.
        {
            var man = Climber(9, 0, 8);
            var up = new Dictionary<int, Vector3[]>();
            var y0 = man.y;
            for (int i = 0; i <= 60; i++) { man.y = man.py = y0 + i * .05; man.vy = 3; man.Draw(1); if (i % 3 == 0) up[i] = Places(man.hands); }
            for (int i = 60; i >= 0; i--)
            {
                man.y = man.py = y0 + i * .05; man.vy = -3; man.Draw(1);
                if (i % 3 != 0 || i > 50 || i < 9) continue;
                var now = Places(man.hands);
                for (int k = 0; k < 4; k++) Expect(Same(now[k], up[i][k], .01f), "climbing down: the same holds as up, " + k + " at " + S(now[k]) + " and " + S(up[i][k]));
            }
        }
        // As it leaves: off the very next frame, and back to its clips. Whoever
        // lets go is still on it for a moment first, in the same holds.
        foreach (var how in new[] { "ducks", "draws a weapon", "falls dead", "lets go" })
        {
            var man = Climber();
            Expect(man.hands.Weight(L) == 1 && man.hands.Footing(R) == 1, "leaving a climb: on it before");
            if (how == "draws a weapon") man.free = false;
            if (how == "falls dead") man.alive = false;
            if (how == "lets go")
            {
                man.Draw(1);
                var holds = Places(man.hands);
                for (int i = 0; i < W.Loose; i++) { man.Tick(1000, 0, 0); man.Draw(1); }
                var now = Places(man.hands);
                for (int k = 0; k < 4; k++) Expect(now[k] == holds[k], "about to leave a climb: still on it, " + k);
                Expect(man.hands.Down(L) && man.hands.Down(R), "about to leave a climb: both hands on it");
            }
            man.Tick(1000, 0, how == "lets go" ? 0 : how == "ducks" ? W.Hold | W.Duck : W.Hold);
            man.Draw(1 / 3f);
            Expect(!man.hands.Down(L) && !man.hands.Down(R) && !man.hands.Stands(L) && !man.hands.Stands(R), "leaving a climb: whoever " + how + " has nothing on it the next frame");
            for (int i = 0; i < 12; i++) man.Draw(1);
            Expect(man.hands.Idle, "leaving a climb: whoever " + how + " is back to their clips");
        }
        // A ladder one block wide, climbed at its side.
        foreach (var z in new[] { .19, -.19, .45, -.45, .55, -.7 })
        {
            Ladder(9, (x, w) => x >= 2 && w == 0);
            var man = new Man { yaw = 90 };
            man.Put(1.2 - 1 / 4096.0, z, 0, 0);
            for (int i = 0; i < 20; i++) { man.Tick(1000, 0, W.Hold); man.Draw(1); }
            Expect(W.Climbing(man.grip), "a narrow ladder: climbing at " + z);
            Expect(man.hands.Down(L) && man.hands.Down(R) && man.hands.Stands(L) && man.hands.Stands(R), "a narrow ladder: hands and feet on it, climbing at " + z);
            foreach (var at in Places(man.hands)) Expect(Mathf.Abs(at.z) <= .41f, "a narrow ladder: nothing beside it, at " + S(at) + " climbing at " + z);
        }
    }

    // NPCs go by the same rows, whatever they are called.
    static void Npcs()
    {
        Ladder(9, (x, z) => x >= 2);
        var man = new Man { yaw = 90 };
        man.Put(1.2 - 1 / 4096.0, 0, 0, 0);
        StaticVoidGrasp player = new StaticVoidGrasp(), npc = new StaticVoidGrasp();
        int same = 0;
        for (int i = 0; i < 90; i++)
        {
            var climbing = man.grip != 0 || i < 9;
            man.Tick(climbing ? 1000 : 0, 0, W.Hold);
            var row = new StaticVoidMotionState { identity = "a", x = man.x, z = man.z, y = man.y, vy = man.vy, crouch = man.crouch, grip = man.grip, sequence = (uint)i };
            var its = new StaticVoidNpcState { key = "k", walks = true, health = 9, px = man.x, pz = man.z, y = man.y, vy = man.vy, crouch = man.crouch, grip = man.grip };
            for (int f = 1; f <= 3; f++)
            {
                man.Draw(f / 3f);
                player.Follow(Ground(), row, true, man.feet, man.Forward, Frame);
                npc.Follow(Ground(), its, StaticVoidGrasp.Able(its.health, true, false), man.feet, man.Forward, Frame);
                Vector3[] a = Places(player.Hands), b = Places(npc.Hands), c = Places(man.hands);
                for (int k = 0; k < 4; k++) if (man.hands.Down(k % 2)) { same++; Expect(Same(a[k], b[k], 1e-5f) && Same(a[k], c[k], 1e-5f), "an NPC climbs as a player does, " + S(b[k]) + " and " + S(a[k])); }
            }
        }
        Expect(same > 300, "an NPC climbs: seen, " + same);
        // On a wall, for as long as it gets anywhere there; and off it, knocked down.
        tiles = (x, z) => z == -2 ? 9 : 0; columns = (x, z) => null; land = 0;
        npc = new StaticVoidGrasp();
        man = new Man { yaw = 90 };
        man.Put(0, -1.2 + 1 / 4096.0, 0, 0);
        Func<bool, StaticVoidNpcState> now = able => new StaticVoidNpcState { key = "k", walks = true, health = 9, px = man.x, pz = man.z, y = man.y, vy = man.vy, grip = man.grip, ride = W.RideState(man.ride), rideWall = W.RideWall(man.ride) };
        for (int i = 0; i < 10; i++)
        {
            man.Tick(1000, 0, (i == 0 ? W.Jump : 0) | W.Sprint);
            for (int f = 1; f <= 3; f++) { man.Draw(f / 3f); npc.Follow(Ground(), now(true), true, man.feet, man.Forward, Frame); }
        }
        Expect(npc.Hands.Down(R) && !npc.Hands.Down(L), "an NPC wallruns with the near hand on the wall");
        npc.Follow(Ground(), now(true), false, man.feet, man.Forward, Frame);
        Expect(!npc.Hands.Down(R), "an NPC knocked down on a wall: the hand is off it the next frame");
        for (int f = 0; f < 20; f++) npc.Follow(Ground(), now(true), true, man.feet, man.Forward, Frame);
        Expect(!npc.Hands.Down(R) && npc.Hands.Idle, "an NPC whose rows stop coming: the hand comes off too");
    }

    // ---- A slide ----
    // Down the wall beside (turned 0 along it, else that many degrees to it),
    // on the right or the left: every place by frame, mirrored.
    static List<Vector3> Slide(int side, float turned, string what)
    {
        land = 0;
        tiles = (x, z) => z == -2 * side ? 20 : 0;
        columns = (x, z) => null;
        // Turned right to it, either hand would do: the right.
        int near = side == 1 || turned == 90 ? R : L, far = 1 - near;
        var man = new Man { yaw = 90 + side * turned };
        man.Put(0, -side * (1.2 - 1 / 4096.0), 12, -2);
        man.grip = 0;
        var path = new List<Vector3>();
        float plane = -side * 1.5f, worst = 0, late = 0, off = 0, scrape = 0;
        string part = "";
        int frames = 0, slides = 0;
        var before = Vector3.zero;
        for (int i = 0; i < 40; i++)
        {
            man.Tick(0, -side * 1000, W.Sprint);
            if (W.RideState(man.ride) == W.Slides) slides++;
            for (int f = 1; f <= 3; f++)
            {
                man.Draw(f / 3f, 0);
                if (W.RideState(man.ride) != W.Slides || man.hands.Weight(near) < 1) continue;
                frames++;
                Vector3 wrist = man.hands.Wrist(near), foot = man.hands.Ankle(near);
                Expect(!man.hands.Striding && man.hands.Down(near) && !man.hands.Down(far), what + ": the near hand lies on it, and goes nowhere else");
                Expect(man.hands.Stands(L) && man.hands.Stands(R), what + ": the legs are braced, not running");
                off = Mathf.Max(off, Mathf.Abs(Mathf.Abs(wrist.z - plane) - Off));
                if (frames > 30) scrape = Mathf.Max(scrape, (wrist - man.feet - before).magnitude);
                before = wrist - man.feet;
                late = Mathf.Max(late, Mathf.Max((man.Hand(near) - wrist).magnitude, Mathf.Max((man.Foot(L) - man.hands.Ankle(L)).magnitude, (man.Foot(R) - man.hands.Ankle(R)).magnitude)));
                foreach (var at in new[] { wrist, man.hands.Ankle(near), man.hands.Ankle(far) }) path.Add(new Vector3(at.x, at.y, at.z * side));
                string which;
                var into = man.rig.Into(null, at => (plane - at.z) * side, out which);
                if (into > worst) { worst = into; part = which; }
                if (Verbose) Console.WriteLine("    feet " + S(man.feet) + " wrist " + S(wrist - man.feet) + " near foot " + S(foot - man.feet) + " far " + S(man.hands.Ankle(far) - man.feet) + " " + which + " in " + into.ToString("F3"));
            }
        }
        Expect(frames > 60, what + ": seen, " + frames + " frames of " + slides + " ticks");
        Expect(off < .001f, what + ": the hand scrapes along the wall itself, off by " + off);
        Expect(scrape < .001f, what + ": it comes down with the body, " + scrape);
        Expect(late < .03f, what + ": arm and legs get there, short by " + late);
        Expect(worst < .05f, what + ": nothing goes into the wall: " + part + " by " + worst);
        // The moment it is over, so is the pose.
        man.ride = 0; man.walls = 0; man.Draw(1);
        Expect(!man.hands.Down(near) && !man.hands.Stands(near), what + ": over, the hand and feet are off it the next frame");
        for (int f = 0; f < 14; f++) man.Draw(1);
        Expect(man.hands.Idle, what + ": and the clips have the body again");
        Console.WriteLine("  {0}: {1} frames, limbs short by {2:F3}, {3} into the wall by {4:F3}", what, frames, late, part == "" ? "nothing" : part, worst);
        return path;
    }

    // Somebody else, from their rows, hit while their hands are on something.
    // The server holds a knocked down character still but leaves its row, so
    // the grip and the last row stay as they were, and health above 0.
    sealed class Other
    {
        public readonly StaticVoidGrasp grasp = new StaticVoidGrasp();
        public readonly StaticVoidKnockdowns knockdowns = new StaticVoidKnockdowns();
        public readonly Man man = new Man { yaw = 90 };
        public StaticVoidMotionState row;
        public float now = 100;
        public StaticVoidPlayerState player = new StaticVoidPlayerState { identity = "b", health = 40 };
        uint hits;
        public void Row(int mx, int act)
        {
            man.Tick(mx, 0, act);
            row = new StaticVoidMotionState { identity = "b", x = man.x, z = man.z, y = man.y, vy = man.vy, crouch = man.crouch, grip = man.grip,
                ride = W.RideState(man.ride), rideWall = W.RideWall(man.ride), leaps = W.RideLeaps(man.ride), sequence = row.sequence + 1 };
        }
        public void Draw()
        {
            now += Frame;
            grasp.Follow(Ground(), row, StaticVoidGrasp.Able(player.health, man.free, knockdowns.Down("player", "b", now)),
                new Vector3((float)row.x, (float)row.y, (float)row.z), man.Forward, Frame);
        }
        public void Hit(string state, double seconds = 1, bool initial = false, string target = "player", string who = "b")
        {
            knockdowns.Read(new StaticVoidHitFrame { initial = initial, rows = new[] {
                new StaticVoidHitState { key = target + ":" + who, target = target, who = who, state = state, seq = ++hits, duration = seconds * 1e6 } } }, now);
        }
        // The same rows again, as other rows change.
        public void Again(string state, double seconds)
        {
            knockdowns.Read(new StaticVoidHitFrame { rows = new[] {
                new StaticVoidHitState { key = "player:b", target = "player", who = "b", state = state, seq = hits, duration = seconds * 1e6 } } }, now);
        }
        public bool Any { get { return grasp.Hands.Down(L) || grasp.Hands.Down(R); } }
    }
    static Other Hanger()
    {
        Cliff(5, (x, z) => x >= 2);
        var other = new Other();
        other.man.Put(1.2 - 1 / 4096.0, 0, 3.3, -1);
        for (int i = 0; i < 12; i++) { other.Row(0, 0); for (int f = 0; f < 3; f++) other.Draw(); }
        Expect(other.row.grip == W.HangGrip + 1 && other.grasp.Hands.Down(L) && other.grasp.Hands.Down(R) && other.grasp.Hands.Weight(L) == 1 && other.grasp.Hands.Weight(R) == 1,
            "somebody else hangs from a ledge by both hands");
        return other;
    }
    static void Others()
    {
        // Alive and still gripping in their last row, and knocked down.
        var other = Hanger();
        other.Hit("knockdown", 1);
        other.Draw();
        Expect(other.player.health > 0 && other.row.grip == W.HangGrip + 1 && !other.grasp.Hands.Down(L) && !other.grasp.Hands.Down(R),
            "knocked down at a ledge: both hands off it the next frame, whatever the last row says");
        for (int i = 0; i < 12; i++) other.Draw();
        Expect(other.grasp.Hands.Idle, "knocked down at a ledge: the knockdown has the arms within a fifth of a second");
        // The same hit seen again makes it no longer, and it ends by itself.
        var end = other.now + 1 - 13 * Frame;
        other.Again("knockdown", 1);
        while (other.now + 2 * Frame < end) { other.Draw(); if (other.Any) break; }
        Expect(!other.Any, "knocked down at a ledge: hands off it for as long as it lasts");
        for (int i = 0; i < 4; i++) other.Draw();
        Expect(other.grasp.Hands.Down(L) && other.grasp.Hands.Down(R), "up again and still gripping: both hands back on the ledge");

        // Neither a lighter reaction, nor somebody else's, nor one from before.
        other = Hanger();
        other.Hit("flinch"); other.Draw();
        Expect(other.Any, "a flinch at a ledge: the hands stay");
        other.Hit("stagger"); other.Draw();
        Expect(other.Any, "a stagger at a ledge: the hands stay");
        other.Hit("knockdown", 1, false, "player", "c"); other.Draw();
        Expect(other.Any, "another player knocked down: the hands stay");
        other.Hit("knockdown", 1, false, "npc", "b"); other.Draw();
        Expect(other.Any, "an NPC knocked down: the hands stay");
        other.Hit("knockdown", 1, true); other.Draw();
        Expect(other.Any, "a knockdown from before the room was seen: the hands stay");

        // A later reaction, or the row going, ends one.
        other = Hanger();
        other.Hit("knockdown", 5); other.Draw();
        other.Hit("flinch"); other.Draw();
        Expect(other.Any, "a flinch after a knockdown: up, and back to the ledge");
        other.Hit("knockdown", 5); other.Draw();
        Expect(!other.Any, "and down again");
        other.knockdowns.Read(new StaticVoidHitFrame(), other.now); other.Draw();
        Expect(other.Any, "no reaction left: back to the ledge");

        // The same at a wall, where rows stop coming too.
        tiles = (x, z) => z == -2 ? 9 : 0; columns = (x, z) => null; land = 0;
        other = new Other();
        other.man.Put(0, -1.2 + 1 / 4096.0, 0, 0);
        for (int i = 0; i < 10; i++) { other.Row(1000, (i == 0 ? W.Jump : 0) | W.Sprint); for (int f = 0; f < 3; f++) other.Draw(); }
        Expect(other.grasp.Hands.Down(R) && !other.grasp.Hands.Down(L), "somebody else wallruns with the near hand on the wall");
        other.Hit("knockdown", 1); other.Draw();
        Expect(!other.Any, "knocked down on a wall: the hand is off it the next frame");
        // Dead or armed still counts, knocked down or not.
        Expect(StaticVoidGrasp.Able(1, true, false) && !StaticVoidGrasp.Able(0, true, false) && !StaticVoidGrasp.Able(1, false, false) && !StaticVoidGrasp.Able(1, true, true),
            "only the living, on their feet and with free hands, hold on");
    }

    // The first-person arms: forearms and hands alone, at the same places.
    static void Own()
    {
        foreach (var side in new[] { 1, -1 })
        {
            tiles = (x, z) => z == -2 * side ? 9 : 0; columns = (x, z) => null; land = 0;
            Ownarms(side == 1 ? R : L, side == 1 ? "own arms, wall on the right" : "own arms, wall on the left", man =>
            {
                man.Put(0, -side * (1.2 - 1 / 4096.0), 0, 0);
                return i => man.Tick(1000, 0, (i == 0 ? W.Jump : 0) | W.Sprint);
            });
        }
        Cliff(5, (x, z) => x >= 2);
        Ownarms(-1, "own arms, a ledge", man => { man.Put(1.2 - 1 / 4096.0, 0, 3.3, -1); return i => man.Tick(0, 0, i > 14 ? W.Hold | (i == 15 ? W.Jump : 0) : 0); });
    }
    static void Ownarms(int only, string what, Func<Man, Action<int>> start)
    {
        var man = new Man { yaw = 90 };
        var tick = start(man);
        var arms = new Rig(null);
        int seen = 0;
        for (int i = 0; i < 24; i++)
        {
            tick(i);
            for (int f = 1; f <= 3; f++)
            {
                man.Draw(f / 3f);
                View(arms, man);
                for (int h = 0; h < 2; h++)
                {
                    var hand = arms.Bone(h == L ? "vhand.l" : "vhand.r");
                    if (only >= 0 && h != only) Expect(man.hands.Weight(h) == 0, what + ": the other arm is left alone");
                    if (man.hands.Weight(h) < 1) continue;
                    seen++;
                    Expect(Same(hand.position, man.hands.Wrist(h), .002f), what + ": the hand is where the body's is, " + S(hand.position) + " for " + S(man.hands.Wrist(h)));
                }
            }
        }
        Expect(seen > 20, what + ": seen, " + seen);
    }
    static void View(Rig arms, Man man)
    {
        // As Runtime's viewmodel rig is, on the camera.
        if (arms.Bone("view") == null)
        {
            arms.Add("view", null, 0, 0, 0);
            foreach (var side in new[] { -1, 1 }) { var s = side < 0 ? ".l" : ".r"; arms.Add("vfore" + s, "view", side * .2f, -.3f, .12f); arms.Add("vhand" + s, "vfore" + s, 0, -.25f, 0); }
        }
        arms.root.localPosition = man.feet + new Vector3(0, 1.6f, 0);
        arms.root.localRotation = Quaternion.AngleAxis(man.yaw, Vector3.up);
        arms.Clip(0, 0);
        foreach (var s in new[] { ".l", ".r" }) arms.Bone("vfore" + s).localRotation = Quaternion.AngleAxis(-78, new Vector3(1, 0, 0));
        man.hands.View(n => arms.Bone(n.Replace("forearm", "vfore").Replace("hand", "vhand")), null);
    }

    sealed class TerrainColumns : IWalkTerrain
    {
        public Func<int,int,WalkColumn> Cells;
        public double Slope;
        public WalkColumn Column(int x,int z)=>Cells(x,z);
        public double? GroundAt(double x,double z)=>land + z*Slope;
    }
    static void ContactFrame()
    {
        foreach (string type in new[] {"block","lip","slab"}) foreach (bool natural in new[] {false, true})
        {
            const float top = 15;
            bool lip = type=="lip";
            land = 11;
            tiles = (x, z) => 0;
            var low = new WalkColumn { Base = 10, Spans = new WalkSpan[0] };
            var span = new WalkSpan { Lo = type=="slab"?14.75:10, Hi=top, Lip = lip ? 2 : 0, LipLo=14.8, LipHi=top };
            var frame = new TerrainColumns { Slope=natural ? .25 : 0, Cells = (x,z) => x < 2 ? natural ? null : low : new WalkColumn { Base=10, Spans=new[]{span} } };
            columns = natural ? (Func<int,int,WalkColumn>)frame.Column : frame.Cells;
            var man = new Man { yaw=90 };
            man.Put(1.5-W.Radius-(lip?W.Lip:0),0,natural?3.3:13.3,-1);
            for(int i=0; i<20; i++) { man.Tick(0,0,0); man.Draw(1); }
            var arms = new Rig(null);
            View(arms,man);
            float actual = man.hands.Wrist(L).y;
            Console.WriteLine("{0} {1}: raw feet={2}, drawn feet={3}, grip={4}, wrist={5:F4}, target={6:F4}, error={7:F4}", type,natural?"natural":"region",man.y,man.feet.y,man.grip, actual,top+Off,actual-(top+Off));
            Expect(W.Hanging(man.grip), "must hang");
            Expect(Mathf.Abs(actual-top-Off)<.001f,"contact on physical top");
            Expect(Same(arms.Bone("vhand.l").position,man.hands.Wrist(L),.002f),"own hands agree with world anchor");
            for(int i=0; i<30; i++)
            {
                man.Tick(0,1000,0); man.Draw(1); View(arms,man);
                Expect(W.Hanging(man.grip) && man.vy==0,"shimmy remains a stable hang");
                Expect(Math.Abs(man.feet.y+2-top)<.001,"stable world body while terrain changes beneath");
                Expect(Math.Abs(man.hands.Wrist(L).y-top-Off)<.001 || Math.Abs(man.hands.Wrist(R).y-top-Off)<.001,"one hand planted on real edge while shimmying");
                Console.WriteLine("PARITY {0} {1} shimmy {2} {3:R} {4:R} {5:R} {6:R} {7}",type,natural,i,man.x,man.z,man.y,man.vy,man.grip);
            }
            for(int i=0; i<30; i++) {
                man.Tick(1000,0,(i==0?W.Jump:0)|W.Hold); man.Draw(1);
                Console.WriteLine("PARITY {0} {1} mantle {2} {3:R} {4:R} {5:R} {6:R} {7}",type,natural,i,man.x,man.z,man.y,man.vy,man.grip);
            }
            Expect(man.grip==0 && man.vy==0 && Math.Abs(man.feet.y-(type=="slab"?10:top))<.001,"solid wall mantle finishes on top; slab leap lands underneath");

        }
    }

    static int Main(string[] args)
    {
        if (args.Contains("--contact-frame")) { ContactFrame(); return failures == 0 ? 0 : 1; }
        Verbose = args.Contains("-v");
        // The world may hang anywhere, turned any way.
        var elsewhere = new Transform { localPosition = new Vector3(7, -3, 12), localRotation = Quaternion.AngleAxis(37, Vector3.up) };
        Console.WriteLine("Hands on walls and ledges");
        foreach (var speed in new[] { .15, .4, .6 })
        {
            var at = " at " + speed * 20 + " cells a second";
            Mirror(Wallrun(1, speed, null, 0, "wall on the right" + at), Wallrun(-1, speed, null, 0, "wall on the left" + at), "either side" + at);
        }
        Wallrun(1, .4, elsewhere, 3.5f, "on high ground in a turned world");
        Cut("a weapon drawn mid-run", m => m.free = false);
        Cut("the run key let go mid-run", m => { });
        Cut("dead mid-run", m => m.alive = false);
        for (int d = 1; d <= 4; d++) Hang(d, null, false, "a ledge toward " + W.WayX(d) + "," + W.WayZ(d));
        Hang(1, elsewhere, false, "a ledge in a turned world");
        Hang(3, null, true, "lowered onto a ledge from a crouch");
        for (int d = 1; d <= 4; d++) Hang(d, null, false, "a projecting ledge toward " + W.WayX(d) + "," + W.WayZ(d), .375);
        Hang(1, elsewhere, false, "a projecting ledge in a turned world", .375);
        for (int d = 1; d <= 4; d++)
            foreach (var turned in new[] { 0f, 40, 90, -90, 180 }) Beam(d, turned, d == 4 ? elsewhere : null, "under a beam toward " + W.WayX(d) + "," + W.WayZ(d) + ", turned " + turned);
        Edges();
        Shimmies(elsewhere);
        var one = Scale(1, null, "up a face toward 1,0");
        for (int d = 2; d <= 4; d++)
        {
            var other = Scale(d, null, "up a face toward " + W.WayX(d) + "," + W.WayZ(d));
            Expect(other.Count == one.Count && other.Zip(one, (a, b) => Same(a, b, .002f)).All(s => s), "climbing: the same whichever way it faces");
        }
        Scale(1, elsewhere, "up a face in a turned world");
        Climbs();
        Npcs();
        Slide(1, 90, "sliding, facing the wall");
        Slide(-1, 90, "sliding, facing the other wall");
        foreach (var turned in new[] { 0f, 45 })
            Mirror(Slide(1, turned, "sliding, the wall on the right, turned " + turned), Slide(-1, turned, "sliding, the wall on the left, turned " + turned), "sliding, turned " + turned);
        Others();
        Own();
        if (failures > 0) { Console.Error.WriteLine(failures + " failures"); return 1; }
        Console.WriteLine("PASS hands on walls, ledges and beams: planted places never move, the near hand on either side, gone with free hands, both on a ledge until the body is up, hand over hand along it and round its corners, also on one that sticks out, and along a beam and under those that cross it, hands and feet in turn up a climb and still when it is, braced on a slide");
        return 0;
    }
}

// ---- Unity's math, as far as StaticVoidHands uses it -------------------------
namespace UnityEngine
{
    public struct Vector3
    {
        public float x, y, z;
        public Vector3(float x, float y, float z) { this.x = x; this.y = y; this.z = z; }
        public static Vector3 zero { get { return new Vector3(); } }
        public static Vector3 up { get { return new Vector3(0, 1, 0); } }
        public float magnitude { get { return (float)Math.Sqrt((double)x * x + (double)y * y + (double)z * z); } }
        public Vector3 normalized { get { var m = magnitude; return m > 1e-5f ? this * (1 / m) : zero; } }
        public static Vector3 operator +(Vector3 a, Vector3 b) { return new Vector3(a.x + b.x, a.y + b.y, a.z + b.z); }
        public static Vector3 operator -(Vector3 a, Vector3 b) { return new Vector3(a.x - b.x, a.y - b.y, a.z - b.z); }
        public static Vector3 operator -(Vector3 a) { return a * -1; }
        public static Vector3 operator *(Vector3 a, float b) { return new Vector3(a.x * b, a.y * b, a.z * b); }
        public static Vector3 operator *(float b, Vector3 a) { return a * b; }
        public static Vector3 operator /(Vector3 a, float b) { return a * (1 / b); }
        // Unity's own: nearly equal is equal.
        public static bool operator ==(Vector3 a, Vector3 b) { return (a - b).magnitude < 1e-5f; }
        public static bool operator !=(Vector3 a, Vector3 b) { return !(a == b); }
        public override bool Equals(object o) { return o is Vector3 && x == ((Vector3)o).x && y == ((Vector3)o).y && z == ((Vector3)o).z; }
        public override int GetHashCode() { return x.GetHashCode() ^ y.GetHashCode() ^ z.GetHashCode(); }
        public static float Dot(Vector3 a, Vector3 b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
        public static Vector3 Cross(Vector3 a, Vector3 b) { return new Vector3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x); }
        public static Vector3 Lerp(Vector3 a, Vector3 b, float t) { return a + (b - a) * Mathf.Clamp01(t); }
        public static Vector3 MoveTowards(Vector3 a, Vector3 b, float by) { var m = (b - a).magnitude; return m <= by || m == 0 ? b : a + (b - a) * (by / m); }
    }

    public struct Quaternion
    {
        public float x, y, z, w;
        public Quaternion(double x, double y, double z, double w) { this.x = (float)x; this.y = (float)y; this.z = (float)z; this.w = (float)w; }
        public static Quaternion identity { get { return new Quaternion(0, 0, 0, 1); } }
        public static Quaternion AngleAxis(float degrees, Vector3 axis)
        {
            axis = axis.normalized;
            double h = degrees * Math.PI / 360, s = Math.Sin(h);
            return axis.magnitude == 0 ? identity : new Quaternion(axis.x * s, axis.y * s, axis.z * s, Math.Cos(h));
        }
        public static Quaternion FromToRotation(Vector3 a, Vector3 b)
        {
            a = a.normalized; b = b.normalized;
            var c = Vector3.Cross(a, b);
            var d = Vector3.Dot(a, b);
            if (d < -.999999f)
            {
                var side = Vector3.Cross(a, new Vector3(1, 0, 0));
                return AngleAxis(180, side.magnitude > .01f ? side : Vector3.Cross(a, Vector3.up));
            }
            return Normal(c.x, c.y, c.z, 1 + d);
        }
        public static Quaternion LookRotation(Vector3 forward, Vector3 up)
        {
            Vector3 f = forward.normalized, r = Vector3.Cross(up, f).normalized, u = Vector3.Cross(f, r);
            double m00 = r.x, m01 = u.x, m02 = f.x, m10 = r.y, m11 = u.y, m12 = f.y, m20 = r.z, m21 = u.z, m22 = f.z, t = m00 + m11 + m22;
            if (t > 0) return Normal(m21 - m12, m02 - m20, m10 - m01, 1 + t);
            if (m00 > m11 && m00 > m22) return Normal(1 + m00 - m11 - m22, m01 + m10, m02 + m20, m21 - m12);
            if (m11 > m22) return Normal(m01 + m10, 1 + m11 - m00 - m22, m12 + m21, m02 - m20);
            return Normal(m02 + m20, m12 + m21, 1 + m22 - m00 - m11, m10 - m01);
        }
        static Quaternion Normal(double x, double y, double z, double w) { var m = Math.Sqrt(x * x + y * y + z * z + w * w); return new Quaternion(x / m, y / m, z / m, w / m); }
        public static Quaternion Slerp(Quaternion a, Quaternion b, float t)
        {
            t = Mathf.Clamp01(t);
            double d = (double)a.x * b.x + (double)a.y * b.y + (double)a.z * b.z + (double)a.w * b.w, s = d < 0 ? -1 : 1, i = 1 - t, j = t;
            d = Math.Min(1, Math.Abs(d));
            if (d < .9995) { double h = Math.Acos(d), n = Math.Sin(h); i = Math.Sin((1 - t) * h) / n; j = Math.Sin(t * h) / n; }
            return Normal(a.x * i + b.x * j * s, a.y * i + b.y * j * s, a.z * i + b.z * j * s, a.w * i + b.w * j * s);
        }
        public static Quaternion Inverse(Quaternion q) { return new Quaternion(-q.x, -q.y, -q.z, q.w); }
        public static Quaternion operator *(Quaternion a, Quaternion b)
        {
            return Normal((double)a.w * b.x + (double)a.x * b.w + (double)a.y * b.z - (double)a.z * b.y, (double)a.w * b.y + (double)a.y * b.w + (double)a.z * b.x - (double)a.x * b.z,
                (double)a.w * b.z + (double)a.z * b.w + (double)a.x * b.y - (double)a.y * b.x, (double)a.w * b.w - (double)a.x * b.x - (double)a.y * b.y - (double)a.z * b.z);
        }
        public static Vector3 operator *(Quaternion q, Vector3 v)
        {
            var u = new Vector3(q.x, q.y, q.z);
            var t = Vector3.Cross(u, v) * 2;
            return v + t * q.w + Vector3.Cross(u, t);
        }
    }

    public static class Mathf
    {
        public const float PI = (float)Math.PI;
        public static float Abs(float a) { return Math.Abs(a); }
        public static float Max(float a, float b) { return Math.Max(a, b); }
        public static float Min(float a, float b) { return Math.Min(a, b); }
        public static float Clamp(float a, float low, float high) { return a < low ? low : a > high ? high : a; }
        public static float Clamp01(float a) { return Clamp(a, 0, 1); }
        public static float Sqrt(float a) { return (float)Math.Sqrt(a); }
        public static float Sin(float a) { return (float)Math.Sin(a); }
        public static float Cos(float a) { return (float)Math.Cos(a); }
        public static float Exp(float a) { return (float)Math.Exp(a); }
        public static float MoveTowards(float a, float b, float by) { return Math.Abs(b - a) <= by ? b : a + Math.Sign(b - a) * by; }
        public static float SmoothStep(float a, float b, float t) { t = Clamp01(t); t = t * t * (3 - 2 * t); return b * t + a * (1 - t); }
    }

    public class Transform
    {
        public Transform parent;
        public Vector3 localPosition;
        public Quaternion localRotation = Quaternion.identity;
        public Vector3 position
        {
            get { return parent == null ? localPosition : parent.TransformPoint(localPosition); }
            set { localPosition = parent == null ? value : parent.InverseTransformPoint(value); }
        }
        public Quaternion rotation
        {
            get { return parent == null ? localRotation : parent.rotation * localRotation; }
            set { localRotation = parent == null ? value : Quaternion.Inverse(parent.rotation) * value; }
        }
        public Vector3 TransformPoint(Vector3 at) { return position + rotation * at; }
        public Vector3 InverseTransformPoint(Vector3 at) { return Quaternion.Inverse(rotation) * (at - position); }
        public Vector3 TransformDirection(Vector3 way) { return rotation * way; }
    }
}
