// A shimmy round the corners of a ledge as this player sees it: the real
// StaticVoidFirstPerson.Update with a key held, against a stand-in server that
// runs the same tick for every input sent and whose rows come late. The view
// goes as fast as the hands and no faster, never back round a corner, and the
// client is where the server has it, input for input. Over ground in the open,
// over a building's own, and where the ledge goes from the one to the other,
// where a height counts from somewhere else (StaticVoidWalk.Reframe).
using System;
using System.Collections;
using System.Collections.Generic;
using System.Reflection;
using StaticVoid;
using UnityEngine;

partial class Dispatch
{
    const int Land = 5;
    static readonly double Out = .5 + StaticVoidWalk.Radius, Hung = 3 - StaticVoidWalk.HangReach;

    // Somebody at the keys, and the server that has them.
    sealed class Shimmier
    {
        readonly StaticVoidFirstPerson player = new StaticVoidFirstPerson();
        readonly StaticVoidRoomSession session;
        readonly Func<int, int, WalkColumn> tower;
        readonly Queue<KeyValuePair<double, StaticVoidMotionFrame>> rows = new Queue<KeyValuePair<double, StaticVoidMotionFrame>>();
        readonly int lag, miss;
        double now;
        uint sent;
        Vector3 last;
        bool seen;
        public StaticVoidBodies.Walker server;
        /// The fastest the feet went on screen, in cells a second, and where.
        public double fastest;
        public string where = "";
        /// Most the client was off from the server at the same input.
        public double off;
        public int right, left, frames;

        object Of(string f) => typeof(StaticVoidFirstPerson).GetField(f, BindingFlags.NonPublic | BindingFlags.Instance).GetValue(player);
        void Run(string m) => typeof(StaticVoidFirstPerson).GetMethod(m, BindingFlags.NonPublic | BindingFlags.Instance).Invoke(player, null);
        public float Yaw => player.transform.localEulerAngles.y;
        public int Grip => (int)Of("grip");
        /// Where the feet are drawn, over the ground's own height there.
        public Vector3 Feet => (Vector3)Of("drawn");

        // miss: every so many inputs the server has no time for one, and takes it without a step.
        public Shimmier(Func<int, int, WalkColumn> tower, double x, double z, double y, int grip, float yaw, int lag, int miss = 0)
        {
            this.tower = tower;
            this.lag = lag;
            this.miss = miss;
            session = player.session = new StaticVoidRoomSession { databaseUri = "ws://corners.invalid" };
            Run("Awake");
            session.StaticVoidSession_OnConnected("{\"identity\":\"me\"}");
            session.world = new StreamedWorld { tower = tower, walls = (p, r) => false, land = (p, r) => Land };
            server = new StaticVoidBodies.Walker { x = StaticVoidWalk.Quantize(x), z = StaticVoidWalk.Quantize(z), y = StaticVoidWalk.Quantize(y), grip = grip };
            session.ApplyMotion(Now());
            player.transform.localEulerAngles = new Vector3(0, yaw, 0);
        }

        StaticVoidMotionFrame Now() => new StaticVoidMotionFrame { roomId = session.roomId, rows = new[] { new StaticVoidMotionState {
            identity = session.Identity, roomId = session.roomId, x = server.x, z = server.z, y = server.y, vy = server.vy, crouch = server.crouch,
            grip = server.grip, wallran = server.wallran, kick = server.kick, sequence = sent } } };

        public void Go(double seconds, float right, float forward, float fps, bool duck = false)
        {
            Input.held.Clear();
            Input.mouseX = Input.mouseY = 0;
            Input.horizontal = right;
            Input.vertical = forward;
            if (duck) Input.held.Add(KeyCode.LeftControl);
            float dt = 1 / fps;
            for (int i = 0; i < seconds * fps; i++, frames++)
            {
                now += dt;
                Time.time += dt;
                Time.deltaTime = dt;
                while (rows.Count > 0 && rows.Peek().Key <= now) session.ApplyMotion(rows.Dequeue().Value);
                Run("Update");
                foreach (var input in (IEnumerable)Of("pending"))
                {
                    Func<string, object> of = f => input.GetType().GetField(f).GetValue(input);
                    if ((uint)of("sequence") <= sent) continue;
                    sent = (uint)of("sequence");
                    var held = server.grip;
                    if (miss == 0 || sent % miss != 0)
                        StaticVoidWalk.Move(ref server.x, ref server.z, ref server.y, ref server.vy, ref server.crouch, ref server.grip, ref server.wallran, ref server.kick,
                            ref server.ride, ref server.feathered, (int)of("mx"), (int)of("mz"), (int)of("act"), (p, r) => false, tower, true, 0, null, null, 0);
                    var turn = StaticVoidWalk.Corner(held, server.grip);
                    if (turn > 0) this.right++; else if (turn < 0) left++;
                    rows.Enqueue(new KeyValuePair<double, StaticVoidMotionFrame>(now + lag * StaticVoidWalk.TickSeconds + .001, Now()));
                }
                // More than one input this frame: only the last is where the client is now.
                double dx = (double)Of("x") - server.x, dz = (double)Of("z") - server.z, dy = (double)Of("y") - server.y;
                off = Math.Max(off, Grip != server.grip ? 9 : Math.Sqrt(dx * dx + dz * dz + dy * dy));
                var at = Feet;
                if (seen)
                {
                    var speed = Math.Sqrt((at.x - last.x) * (at.x - last.x) + (at.y - last.y) * (at.y - last.y) + (at.z - last.z) * (at.z - last.z)) / dt;
                    if (speed > fastest) { fastest = speed; where = "(" + last.x + "," + last.y + "," + last.z + ") to (" + at.x + "," + at.y + "," + at.z + ") on " + server.grip; }
                }
                last = at;
                seen = true;
            }
        }
    }

    // An L of blocks three high, with an inside corner and five outside, on ground a
    // building's or the open land's own by which says where, all of it at one height.
    static Func<int, int, WalkColumn> Ell(Func<int, int, bool> open)
    {
        var wall = new WalkColumn { Base = Land, Spans = new[] { new WalkSpan { Lo = Land, Hi = Land + 3 } } };
        var bare = new WalkColumn { Base = Land, Spans = new WalkSpan[0] };
        return (x, z) => z == 2 && x >= -2 && x <= 2 || x == 2 && z >= -2 && z <= 2 ? wall : open(x, z) ? null : bare;
    }

    static void Corners()
    {
        const double pace = 2.6;
        var grounds = new Dictionary<string, Func<int, int, WalkColumn>> {
            { "a building's ground", Ell((x, z) => false) },
            { "open ground", Ell((x, z) => true) },
            { "ground built on to one side", Ell((x, z) => x < 0) },
            { "ground built on in steps", Ell((x, z) => x + z > 3 || x + z < 0) } };
        foreach (var ground in grounds)
        {
            var tower = ground.Value;
            Func<double, double, double> hung = (x, z) => Hung + (tower(StaticVoidWalk.CellOf(x), StaticVoidWalk.CellOf(z)) == null ? 0 : Land);
            // From inside the L, hanging on its long side at z = 2: with the key to the
            // right it comes to the inside corner first, to the left to an outside one.
            foreach (var dir in new[] { 1, -1 })
            foreach (var lag in new[] { 0, 3, 8 })
            foreach (var miss in new[] { 0, 37 })
            {
                double fastest = 0, off = 0, least = 99, turned = 0;
                string where = "", back = "";
                foreach (var fps in new[] { 25f, 60f, 144f })
                foreach (var yaw in new[] { 0f, 25f, -25f, 60f, -60f })
                {
                    // The fastest screen once is enough.
                    if (fps > 100 && lag != 3) continue;
                    var one = new Shimmier(tower, 0, 2 - Out, hung(0, 2 - Out), StaticVoidWalk.HangGrip + 3, yaw, lag, miss);
                    one.Go(9, dir, 0, fps);
                    one.Go(1, 0, 0, fps);
                    if (one.fastest > fastest) { fastest = one.fastest; where = fps + " a second, turned " + yaw + ": " + one.where; }
                    off = Math.Max(off, one.off);
                    // Round the L one way: the inside corner turns the one way and five outside ones the other.
                    int with = dir > 0 ? one.right : one.left, against = dir > 0 ? one.left : one.right;
                    // More across it than along it goes on round the ones outside, not the one inside.
                    bool across = Math.Abs(yaw) > 45, stays = across && dir > 0;
                    if (!stays) least = Math.Min(least, with + against);
                    if (with != (dir > 0 && !stays ? 1 : 0) || against < (stays ? 0 : across ? 1 : 2)) back += " " + yaw + " at " + fps + ": " + one.right + " to the right, " + one.left + " to the left;";
                    double end = (one.Yaw - yaw - 90 * (one.right - one.left)) % 360;
                    turned = Math.Max(turned, Math.Min(Math.Abs(end), 360 - Math.Abs(end)));
                }
                var label = "shimmy round corners on " + ground.Key + ", " + (dir > 0 ? "right" : "left") + ", rows " + lag + " ticks late" + (miss > 0 ? ", some inputs refused" : "");
                Check(label + ": on round every corner", least >= 1 && back == "", back + " fewest " + least);
                Check(label + ": the view turns as often as the hands", turned < .1, "off by " + turned);
                // What the server refused is made up for as it fades, not in one leap.
                Check(label + ": the view goes no faster than the hands", fastest <= (miss == 0 ? pace : lag > 3 ? pace * 4 : pace * 1.5), fastest + " a second at " + where);
                if (miss == 0) Check(label + ": where the server has it", off < 1e-9, "off by " + off);
            }
        }
        // The same ground with no corner in it, as a control: along the ledge, and let go of it.
        foreach (var open in new[] { false, true })
        {
            var wall = new WalkColumn { Base = Land, Spans = new[] { new WalkSpan { Lo = Land, Hi = Land + 3 } } };
            var bare = new WalkColumn { Base = Land, Spans = new WalkSpan[0] };
            // Open to the right of the middle or nowhere.
            Func<int, int, WalkColumn> tower = (x, z) => z == 0 ? wall : open && x > 0 ? null : bare;
            foreach (var dir in new[] { 1, -1 })
            foreach (var lag in new[] { 0, 3, 8 })
            {
                var label = (open ? "off a building's ground" : "a straight ledge") + ", " + (dir > 0 ? "right" : "left") + ", rows " + lag + " ticks late";
                var one = new Shimmier(tower, -2 * dir, -Out, Hung + (open && dir < 0 ? 0 : Land), StaticVoidWalk.HangGrip + 3, 0, lag);
                one.Go(3, dir, 0, 60);
                Check(label + ": along it", one.fastest <= pace && one.off < 1e-9 && one.right + one.left == 0 && Math.Abs(one.server.x - 3.5 * dir) < 1 && StaticVoidWalk.Hanging(one.Grip),
                    one.fastest + " a second at " + one.where + " off " + one.off + " x " + one.server.x);
                one.fastest = 0;
                one.Go(1.5, 0, 0, 60, duck: true);
                Check(label + ": let go of it, down on the ground", !StaticVoidWalk.Hanging(one.Grip) && one.off < 1e-9 && one.server.vy == 0 && Math.Abs(one.Feet.y - Land) < 1e-3 && one.fastest < 9,
                    one.fastest + " a second at " + one.where + " off " + one.off + " feet " + one.Feet.y);
            }
        }
        // Walking on to a building's ground and off it is the same line on screen.
        foreach (var dir in new[] { 1, -1 })
        {
            var bare = new WalkColumn { Base = Land, Spans = new WalkSpan[0] };
            var one = new Shimmier((x, z) => x > 0 ? bare : null, -2 * dir, 0, dir > 0 ? 0 : Land, 0, 0, 3);
            one.Go(2, dir, 0, 60);
            Check("walking " + (dir > 0 ? "on to" : "off") + " a building's ground stays level", one.fastest < 7 && one.off < 1e-9 && one.Feet.x * dir > 1 && Math.Abs(one.Feet.y - Land) < 1e-3,
                one.fastest + " a second at " + one.where + " off " + one.off);
        }
        Others();
        Input.horizontal = 0;
        Input.held.Clear();
    }

    // Somebody else round the same corner, drawn between two of their rows.
    static void Others()
    {
        var bare = new WalkColumn { Base = Land, Spans = new WalkSpan[0] };
        var world = new StreamedWorld { tower = (x, z) => x > 0 ? bare : null, land = (x, z) => Land + x / 10 };
        double worst = 0;
        for (var t = 0d; t <= 1; t += .05)
        {
            double x = .4 + .2 * t;
            float height;
            var y = StaticVoidReplicatedMovement.Between(world, .4, 0, 1, .6, 0, 1 + Land, t, x, 0);
            world.TryFeet(x, 0, y, out height);
            worst = Math.Max(worst, Math.Abs(height - (Land + 1.04 - .04 * t)));
        }
        Check("others go evenly from open ground on to a building's", worst < 1e-4, "off by " + worst);
    }
}
