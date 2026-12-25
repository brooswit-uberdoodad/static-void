using System;
using System.Collections.Generic;
using UnityEngine;

namespace StaticVoid
{
    public sealed class StaticVoidFirstPerson : MonoBehaviour
    {
        public float moveSpeed = 4f;
        public float lookSpeed = 2f;
        public float pitchLimit = 80f;
        /// Mouse look. A screen that needs the mouse, such as the equipment
        /// screen, turns it off while open.
        [NonSerialized] public bool look = true;
        public float gravity = 20f;
        public StaticVoidRoomSession session;
        public float networkIntentInterval = .1f;
        /// Camera height over the ground while walking online.
        public float eyeHeight = 1.6f;
        /// How far the view leans away from the wall of a wallrun, in degrees (0
        /// for not at all), and about how many seconds it takes to lean or come back.
        public float wallLean = 11f;
        public float wallLeanSeconds = .3f;
        private readonly StaticVoidWallLean lean = new StaticVoidWallLean();
        /// Jump on the press, crouch while held, on the ground (StaticVoidWalk.Move). Pressed
        /// on the move, crouch slides on that way until it is let go or the slide has come to
        /// rest (StaticVoidWalk.Skids). Holding jump in the air while pushing into a wall
        /// mantles up to two cubes.
        public KeyCode jumpKey = KeyCode.Space;
        public KeyCode crouchKey = KeyCode.LeftControl;
        public KeyCode crouchKeyAlt = KeyCode.C;
        /// Sprint while held and moving, where the server has a sprint
        /// (StaticVoidRoomSession.CanSprint). Crouching wins over it, on the ground. In the air
        /// beside a wall, holding it wallruns, moving or not, and jump
        /// leaps off, up from a run and out from a slide (StaticVoidWalk.Move).
        public KeyCode sprintKey = KeyCode.LeftShift;
        public KeyCode sprintKeyAlt = KeyCode.RightShift;
        // A server without continuous walking accepts one step per 100 ms.
        private const float MinStepInterval = .12f;
        private const float Tick = (float)StaticVoidWalk.TickSeconds;
        // Inputs the server hasn't applied yet; past this, stop walking until
        // it catches up (its own budget refuses more anyway).
        private const int MaxPending = 40;
        // A correction bigger than this is a jump, not a misprediction.
        private const double SnapDistance = 2;
        // How fast a small correction fades out on screen, per second.
        private const float Settle = 12f;
        private float pitch;
        // Degrees the view still has to come round a ledge's corner, and how fast it does.
        private float cornering;
        private const float CornerTurn = 450;
        // Degrees up from level from where a jump off a ledge goes up, whichever way they look.
        private const float LookUp = 55;
        private float verticalSpeed;
        private float nextNetworkIntent;
        private CharacterController controller;

        // Continuous walking: the server's motion row for this player is the
        // truth; between rows the client predicts with the same steps.
        // walked: sent as walkIntent (upright, on a surface, no act), else as
        // stepIntent. The server runs the same tick for both.
        private struct Sent { public uint sequence; public int mx, mz, act; public bool walked, asked; public long at; }
        private readonly List<Sent> pending = new List<Sent>();
        // Everybody else near enough to be in the way, where the server last
        // had them (Gather).
        private readonly List<StaticVoidBodies.Other> others = new List<StaticVoidBodies.Other>();
        private bool walking;
        private int seenMotion = -1;
        private uint acked, jump, nextSequence = 1;
        private double x, z, y, previousX, previousZ, previousY, offsetX, offsetZ, offsetY;
        private double vy;
        private int grip, wallran, kick, ride, feathered, pace, way, speed, course;
        private bool crouch, jumpPressed;
        private float clock, eyeScale = 1;
        private int seenKnockdown;
        private Vector3 drawn;

        // Explicit leave only. Automatic reconnect keeps the player's view.
        internal void ResetNetworkInput()
        {
            nextNetworkIntent = 0f;
            pitch = cornering = 0f;
            lean.Reset(transform);
            walking = false;
            seenMotion = -1;
            acked = 0;
            nextSequence = 1;
            pending.Clear();
            seenKnockdown = session != null ? session.KnockdownVersion : 0;
        }

        private void Awake()
        {
            controller = GetComponent<CharacterController>();
            if (controller == null) controller = gameObject.AddComponent<CharacterController>();
            controller.height = 1.8f;
            controller.radius = .29f;
            controller.center = new Vector3(0, -.7f, 0);
            controller.stepOffset = .24f;
        }

        // Everything but the picture works from the view without its lean.
        private void Update()
        {
            lean.Level(transform);
            Frame();
            lean.Tilt(transform, wallLeanSeconds, Time.deltaTime);
        }

        private void Frame()
        {
            var input = new Vector2(Input.GetAxisRaw("Horizontal"), Input.GetAxisRaw("Vertical"));
            // A press waits for the next tick, so a short tap still jumps.
            if (Input.GetKeyDown(jumpKey)) jumpPressed = true;
            if (session != null && session.UsesAuthoritativeMovement)
            {
                KnockdownOnset();
                Follow();
                if (walking) Walk(input);
                else if (session.IsConnected && Time.time >= nextNetworkIntent &&
                    input.x * input.x + input.y * input.y > .25f)
                {
                    // A server without continuous walking takes one cardinal
                    // world X/Z step per 100 ms and refuses anything else.
                    // Ignore camera pitch, quantize the combined input to the
                    // nearest of four headings, and keep a margin over the
                    // server's interval for jitter.
                    var yaw = transform.localEulerAngles.y * Math.PI / 180;
                    var heading = yaw + Math.Atan2(input.x, input.y);
                    var sector = Math.Round(heading * 2 / Math.PI) * Math.PI / 2;
                    var dx = (int)Math.Round(Math.Sin(sector));
                    var dz = (int)Math.Round(Math.Cos(sector));
                    nextNetworkIntent = Time.time + Mathf.Max(networkIntentInterval, MinStepInterval);
                    session.SendMovementIntent(dx, dz);
                }
            }
            else
            {
                MoveLocally((transform.forward * input.y + transform.right * input.x).normalized);
            }
            // The view comes round the corner of a ledge with them, so the same key goes on along it.
            var round = Mathf.MoveTowards(0, cornering, CornerTurn * Time.deltaTime);
            cornering -= round;
            if (round != 0) transform.Rotate(0, round, 0, Space.World);
            // Off while a screen such as the equipment screen uses the mouse.
            if (!look) return;
            transform.Rotate(0, Input.GetAxis("Mouse X") * lookSpeed, 0, Space.World);
            pitch = Mathf.Clamp(pitch - Input.GetAxis("Mouse Y") * lookSpeed, -pitchLimit, pitchLimit);
            var angles = transform.localEulerAngles;
            transform.localEulerAngles = new Vector3(pitch, angles.y, 0);
        }

        // Whether the run key is held, either of them.
        private bool Running() { return Input.GetKey(sprintKey) || Input.GetKey(sprintKeyAlt); }

        // Degrees to lean: away from the wall as long as the wallrun goes on.
        private float WallLean()
        {
            int wallX, wallZ;
            if (!Wallruns() || !StaticVoidWalk.Ridden(session.world.Column, x, z, y, vy, crouch, grip, wallran,
                session.Ways.Wallborne ? WalkWays.Endless : StaticVoidWalk.WallrunTicks(session.WallrunRule.seconds), session.world.WallHeight, out wallX, out wallZ)) return 0;
            return wallLean * StaticVoidWallLean.Away(transform.localEulerAngles.y, wallX, wallZ);
        }

        // Whether this player wallruns beside a wall: the run key held, with free hands.
        private bool Wallruns()
        {
            var ways = session.Ways;
            return session.world != null && CanWallrun(ways) && session.HandsFree && ways.Handy && session.IsConnected && Running() && !Downed();
        }

        // In this world, or for as long as something lets this player (walk.ts wallrunUnder).
        private bool CanWallrun(WalkWays ways) { return !ways.Grounded && (session.CanWallrun || ways.Wallborne); }

        /// Where this player is as predicted, for its own arms (StaticVoidViewModel):
        /// feet as the view goes by them, in the world's own space, the wall it
        /// is on (StaticVoidHands.Body.walls) and whether its hands can hold on to
        /// anything. False while the server doesn't walk it.
        internal bool TryBody(out StaticVoidBodies.Walker body, out Vector3 feet, out int walls, out bool able)
        {
            body = new StaticVoidBodies.Walker { x = x, z = z, y = y, vy = vy, crouch = crouch, grip = grip, wallran = wallran };
            feet = drawn;
            walls = 0;
            able = walking && session != null && session.world != null && session.IsConnected && session.HandsFree && session.Ways.Handy && !Downed();
            if (able && Wallruns() && StaticVoidWalk.RideWall(ride) != 0) walls = 1 << StaticVoidWalk.RideWall(ride);
            return walking;
        }

        /// Whether it slides down that wall rather than running on it.
        internal bool Slides => StaticVoidWalk.RideState(ride) == StaticVoidWalk.Slides;

        private void OnApplicationFocus(bool focused) { if (!focused) lean.Reset(transform); }
        private void OnDisable() { lean.Reset(transform); }

        // Take the server's newest row for this player: drop the inputs it has
        // applied and replay the rest from where it put us.
        private void Follow()
        {
            if (session.MotionVersion == seenMotion) return;
            seenMotion = session.MotionVersion;
            StaticVoidMotionState row;
            if (!session.TryLocalMotion(out row)) { walking = false; pending.Clear(); return; }
            if (!walking || row.jump != jump || row.sequence < acked) { Snap(row); return; }
            acked = row.sequence;
            if (Probes.On) foreach (var sent in pending) if (sent.sequence <= row.sequence) Probes.End(Probe.NetAck, sent.at);
            pending.RemoveAll(sent => sent.sequence <= row.sequence);
            double rx = row.x, rz = row.z, ry = row.y, rvy = row.vy;
            var rc = row.crouch;
            int rg = row.grip, rw = row.wallran, rk = row.kick, rr = Ride(row), rf = row.feathered, rp = row.pace, ra = row.way, rs = row.speed, ro = row.course;
            long began = pending.Count > 0 ? Probes.Begin() : 0;
            if (pending.Count > 0) Gather(rx, rz);
            foreach (var sent in pending) Step(ref rx, ref rz, ref ry, ref rvy, ref rc, ref rg, ref rw, ref rk, ref rr, ref rf, ref rp, ref ra, ref rs, ref ro, sent);
            Probes.End(Probe.PredictionReplay, began);
            double dx = rx - x, dz = rz - z, dy = ry - Reframe(x, z, rx, rz, y);
            if (Probes.On) Probes.Record(Probe.PredictionError, 100 * Math.Sqrt(dx * dx + dz * dz + dy * dy));
            if (dx * dx + dz * dz + dy * dy > SnapDistance * SnapDistance) { Snap(row); return; }
            Correct(rx, rz, ry, rg);
            vy = rvy; crouch = rc; wallran = rw; kick = rk; ride = rr; feathered = rf; pace = rp; way = ra; speed = rs; course = ro;
            Moved(0);
        }

        // Stand somewhere else after all: keep the view where it is and let the
        // difference fade out. Round a corner of the ledge it hangs from, or not
        // round it after all, the view turns with the hands as it does for a step.
        private void Correct(double tx, double tz, double ty, int holds)
        {
            double dx = tx - x, dz = tz - z, dy = ty - Reframe(x, z, tx, tz, y);
            previousY = Reframe(previousX, previousZ, previousX + dx, previousZ + dz, previousY) + dy;
            previousX += dx; previousZ += dz;
            offsetX -= dx; offsetZ -= dz; offsetY -= dy;
            cornering += 90 * StaticVoidWalk.Corner(grip, holds);
            x = tx; z = tz; y = ty; grip = holds;
        }

        // A height at one place as it counts at another (StaticVoidWalk.Reframe):
        // over the ground in the open, the world's own on a tower's or a town's columns.
        private double Reframe(double fromX, double fromZ, double toX, double toZ, double height)
        {
            var world = session.world;
            return world == null ? height : StaticVoidWalk.Reframe(world.Column, fromX, fromZ, toX, toZ, height);
        }

        // For whoever hears or draws how this player moves.
        private void Moved(double distance, bool fresh = false)
        {
            session.Moved(new StaticVoidMovementState { x = x, z = z, y = y, vy = vy, crouch = crouch, grip = grip,
                ride = StaticVoidWalk.RideState(ride), leaps = StaticVoidWalk.RideLeaps(ride), feathered = feathered }, distance, fresh);
        }

        // A knockdown just landed on this player. The server has stopped
        // moving them, so inputs it hasn't applied yet will come back as
        // steps not taken: drop them now and stand where its newest row says
        // (the difference fades out), instead of predicting on and being
        // pulled back through the whole reaction.
        private void KnockdownOnset()
        {
            if (session.KnockdownVersion == seenKnockdown) return;
            seenKnockdown = session.KnockdownVersion;
            pending.Clear();
            jumpPressed = false;
            StaticVoidMotionState row;
            if (!walking || !session.TryLocalMotion(out row) || row.jump != jump) return;
            acked = Math.Max(acked, row.sequence);
            Correct(row.x, row.z, Feet(row), row.grip);
            vy = row.vy; crouch = row.crouch; wallran = row.wallran; kick = row.kick; ride = Ride(row); feathered = row.feathered;
            pace = way = speed = course = 0;
        }

        // What a row says of a wall, as the walking keeps it.
        private static int Ride(StaticVoidMotionState row) { return StaticVoidWalk.Ride(row.ride, row.rideWall, row.leaps); }

        private void Snap(StaticVoidMotionState row)
        {
            // A server that started over (a new join) numbers from its row;
            // otherwise never reuse a number already sent.
            nextSequence = !walking || row.sequence < acked ? row.sequence + 1 : Math.Max(nextSequence, row.sequence + 1);
            // Put somewhere else it has no corner left to turn.
            cornering = walking && row.jump == jump ? cornering + 90 * StaticVoidWalk.Corner(grip, row.grip) : 0;
            walking = true;
            jump = row.jump;
            acked = row.sequence;
            pending.Clear();
            x = previousX = row.x;
            z = previousZ = row.z;
            vy = row.vy;
            crouch = row.crouch;
            grip = row.grip;
            wallran = row.wallran;
            kick = row.kick;
            ride = Ride(row);
            feathered = row.feathered;
            pace = row.pace;
            way = row.way;
            speed = row.speed;
            course = row.course;
            y = previousY = Feet(row);
            offsetX = offsetZ = offsetY = 0;
            clock = 0;
            Moved(0, true);
        }

        // Fixed 50 ms ticks, one input each, predicted at once and sent. The
        // view moves between the last two ticks, so it is smooth at any frame
        // rate.
        private void Walk(Vector2 keys)
        {
            clock = Mathf.Min(clock + Time.deltaTime, 5 * Tick);
            if (clock >= Tick) Gather(x, z);
            while (clock >= Tick)
            {
                clock -= Tick;
                previousX = x; previousZ = z; previousY = y;
                int mx, mz;
                // Up on a ridable the keys only steer it.
                StaticVoidRidableKind on;
                var up = session.TryRiding(out _, out on);
                var duck = !up && (Input.GetKey(crouchKey) || Input.GetKey(crouchKeyAlt));
                if (up) jumpPressed = false;
                // The keys go by where the view comes to rest: still on its way round the
                // corner of a ledge, it would send them back round it.
                var facing = transform.localEulerAngles.y + cornering;
                var moving = StaticVoidWalk.Input(facing, keys.x, keys.y, out mx, out mz);
                // Hold on every tick jump is held: in the air, into a wall, it mantles.
                var act = (jumpPressed ? StaticVoidWalk.Jump : 0) | (duck ? StaticVoidWalk.Duck : 0)
                    | (!up && Input.GetKey(jumpKey) ? StaticVoidWalk.Hold : 0);
                // Off a ledge the way they go, or with no key held the way they look: out, along the
                // wall, or up at it. Up too for whoever looks up and doesn't go sideways.
                if (jumpPressed && (pitch > -LookUp || Mathf.Abs(keys.x) > Mathf.Abs(keys.y))) act |= StaticVoidWalk.Looks(grip, facing, mx, mz);
                jumpPressed = false;
                // Sprint on every tick it is held while moving on foot, and in
                // the air whatever the other keys ask for: a wallrun goes by it.
                if (!up && Running() && !StaticVoidWalk.Clinging(grip) &&
                    (moving && (!duck || vy != 0) && session.CanSprint || vy != 0 && CanWallrun(session.Ways))) act |= StaticVoidWalk.Sprint;
                // A tick is sent to move, to jump, to crouch or stand, and
                // for every tick in the air, mantling, climbing or hanging, or
                // sliding down ground too steep to stand on. One more after a
                // walk or a sprint tells the server it is over, and that a crouch
                // from then on slides nowhere (StaticVoidWalk.Skids).
                var clinging = StaticVoidWalk.Clinging(grip);
                var needed = moving || vy != 0 || clinging || (act & StaticVoidWalk.Jump) != 0 || (up ? duck : session.Ways.Low(act)) != crouch || pace != 0 || speed != 0 || Slipping();
                if (!session.IsConnected || pending.Count >= MaxPending || Downed() || !needed) continue;
                var sent = new Sent { sequence = nextSequence++, mx = mx, mz = mz, act = act,
                    walked = act == 0 && !crouch && vy == 0 && !clinging && moving, asked = session.AsksToLoad, at = Probes.Begin() };
                int held = grip, ran = wallran;
                Step(ref x, ref z, ref y, ref vy, ref crouch, ref grip, ref wallran, ref kick, ref ride, ref feathered, ref pace, ref way, ref speed, ref course, sent);
                cornering += 90 * StaticVoidWalk.Corner(held, grip);
                Moved(Math.Sqrt((x - previousX) * (x - previousX) + (z - previousZ) * (z - previousZ)));
                Slowed(sent, out var goesX, out var goesZ, out var does);
                if (session.CanSprint && StaticVoidWalk.Ran(held, grip, crouch, ran, wallran, goesX, goesZ, does)) session.Sprinted();
                pending.Add(sent);
                if (sent.walked) session.SendWalk(sent.sequence, mx, mz);
                else session.SendStep(sent.sequence, mx, mz, act);
            }
            // As the server aims (arrow.ts eyeOf): by how tall it stands, or it and
            // what it rides together.
            StaticVoidRidableKind mount;
            eyeScale = Mathf.MoveTowards(eyeScale, (float)((session.TryRiding(out _, out mount) ? mount.tall : crouch ? StaticVoidWalk.Crouch : StaticVoidWalk.Body) / StaticVoidWalk.Body), Time.deltaTime * 4);
            var fade = Mathf.Exp(-Settle * Time.deltaTime);
            offsetX *= fade; offsetZ *= fade; offsetY *= fade;
            var t = clock / Tick;
            double px = previousX + (x - previousX) * t + offsetX, pz = previousZ + (z - previousZ) * t + offsetZ;
            var world = session.world;
            var py = StaticVoidReplicatedMovement.Between(world, previousX, previousZ, previousY, x, z, y, t, px, pz) + offsetY;
            float ground;
            if (world == null || !world.TryFeet(px, pz, py, out ground)) ground = 0;
            drawn = new Vector3((float)px, ground, (float)pz);
            var local = new Vector3((float)px, ground + eyeHeight * eyeScale, (float)pz);
            transform.position = world != null ? world.transform.TransformPoint(local) : local;
            lean.Aim(WallLean());
        }

        // One tick, as the server runs it, walkIntent (nothing held) and
        // stepIntent alike: walk, off an edge, sprint, jump, feather, wallrun, leap off a
        // wall, crouch and mantle (StaticVoidWalk.Move), with the hands free unless
        // a weapon is drawn.
        // Either way round everybody else (StaticVoidBodies.Among), in several
        // steps when it is a fast sprint (StaticVoidBodies.Run).
        private void Step(ref double px, ref double pz, ref double py, ref double pvy, ref bool pc, ref int pg, ref int pw, ref int pk, ref int pr, ref int pf, ref int pp, ref int pa, ref int ps, ref int po, Sent sent)
        {
            var world = session.world;
            Func<int, int, WalkColumn> columns = world != null ? (Func<int, int, WalkColumn>)world.Column : NoColumn;
            StaticVoidRidableKind on;
            if (session.TryRiding(out _, out on)) { Ridden(ref px, ref pz, ref py, ref pvy, ref pc, ref pg, ref pw, ref pk, ref pr, ref pf, ref pp, ref pa, ref ps, ref po, sent, on, columns); return; }
            int toX, toZ, bitsSent;
            Slowed(sent, out toX, out toZ, out bitsSent);
            var slopes = world != null && world.HasSlopes ? (Func<int, int, WalkGrade>)world.Slope : null;
            var rule = session.WallrunRule;
            var ways = session.Ways;
            var sprint = session.SprintStep;
            var skills = session.Skills;
            ways.Sprint(ref sprint, ref skills);
            var hands = session.HandsFree && ways.Handy;
            var wallrun = CanWallrun(ways) && world != null
                ? new WalkWallrun { Ticks = ways.Wallborne ? WalkWays.Endless : StaticVoidWalk.WallrunTicks(rule.seconds), Damper = rule.damper, Wall = world.WallHeight,
                    LeapUp = rule.leapUp, LeapOut = rule.leapOut, LeapPush = rule.leapPush, LeapGrace = rule.leapGrace } : null;
            var feather = ways.Feather(StaticVoidWalk.FeatherTicks(session.FeatherRule.seconds));
            // One that can't go on doesn't slide on either (walk.ts halted).
            if (ways.Still) pp = pa = ps = po = 0;
            var from = new StaticVoidBodies.Walker { x = px, z = pz, y = py, vy = pvy, crouch = pc, grip = pg, wallran = pw, kick = pk, ride = pr, feathered = pf, pace = pp, way = pa, speed = ps, course = po };
            var next = StaticVoidBodies.Run(from, toX, toZ, bitsSent, sprint, skills, (at, bits, step, gx, gz) => StaticVoidBodies.Among(at, gx, gz, bits, (mx, mz, act) =>
            {
                var w = at;
                StaticVoidWalk.Move(ref w.x, ref w.z, ref w.y, ref w.vy, ref w.crouch, ref w.grip, ref w.wallran, ref w.kick, ref w.ride, ref w.feathered, mx, mz, act, Solid, columns, hands, step, slopes, wallrun, feather);
                return w;
            }, others, columns, step));
            px = next.x; pz = next.z; py = next.y; pvy = next.vy; pc = next.crouch; pg = next.grip; pw = next.wallran; pk = next.kick; pr = next.ride; pf = next.feathered; pp = next.pace; pa = next.way; ps = next.speed; po = next.course;
        }

        // What a tick comes to on foot, as the server has it (index.ts stride):
        // slower, and no sprint, while they load what they shoot with or something
        // slows them, and whatever else is on them makes of it (WalkWays). It is sent
        // as the keys have it: the server knows best when that is over.
        private void Slowed(Sent sent, out int mx, out int mz, out int act)
        {
            mx = sent.mx; mz = sent.mz; act = sent.act;
            StaticVoidRidableKind on;
            var part = session.TryRiding(out _, out on) ? 0 : session.LadenPart(sent.asked);
            if (part > 0) StaticVoidWalk.Laden(ref mx, ref mz, ref act, part);
            session.Ways.Under(ref mx, ref mz, ref act);
        }

        // One tick up on a ridable (index.ts stride): at its pace, on the feet it
        // stands on, as tall as the two are, whatever keys are held.
        private void Ridden(ref double px, ref double pz, ref double py, ref double pvy, ref bool pc, ref int pg, ref int pw, ref int pk, ref int pr, ref int pf, ref int pp, ref int pa, ref int ps, ref int po, Sent sent,
            StaticVoidRidableKind on, Func<int, int, WalkColumn> columns)
        {
            var world = session.world;
            var slopes = world != null && world.HasSlopes ? (Func<int, int, WalkGrade>)world.Slope : null;
            var from = new StaticVoidBodies.Walker { x = px, z = pz, y = py, vy = pvy, crouch = pc, grip = pg, wallran = pw, kick = pk, ride = pr, feathered = pf, pace = pp, way = pa, speed = ps, course = po };
            // Up there they can only hold it where it is.
            var still = session.Ways.Still;
            int mx = still ? 0 : sent.mx, mz = still ? 0 : sent.mz;
            var gait = mx != 0 || mz != 0 ? StaticVoidWalk.Sprint : 0;
            var next = StaticVoidBodies.Run(from, mx, mz, gait, StaticVoidWalk.Step * on.pace, null, (at, bits, step, gx, gz) =>
            {
                // All of the two has to pass under what hangs there.
                var over = StaticVoidWalk.Headroom(columns, at.x, at.z, at.y, on.tall);
                return StaticVoidBodies.Among(at, gx, gz, bits, (toX, toZ, act) =>
                {
                    var w = at;
                    StaticVoidWalk.Move(ref w.x, ref w.z, ref w.y, ref w.vy, ref w.crouch, ref w.grip, ref w.wallran, ref w.kick, ref w.ride, ref w.feathered, toX, toZ, act, Solid, over, false, step, slopes, null, 0);
                    return w;
                }, others, columns, step, on.tall);
            });
            px = next.x; pz = next.z; py = next.y; pvy = next.vy; pc = next.crouch; pg = next.grip; pw = next.wallran; pk = next.kick; pr = next.ride; pf = next.feathered; pp = next.pace; pa = next.way; ps = next.speed; po = next.course;
        }

        // Whether the ground under the player gives way: standing on a slope that
        // slides them even with no key held.
        private bool Slipping()
        {
            var world = session.world;
            double dx, dz;
            return world != null && world.HasSlopes && vy == 0 && !StaticVoidWalk.Clinging(grip) &&
                StaticVoidWalk.Downhill(world.Slope, world.Column, Solid, StaticVoidWalk.CellOf(x), StaticVoidWalk.CellOf(z), out dx, out dz);
        }

        private static WalkColumn NoColumn(int cellX, int cellZ) { return null; }

        // Who the next ticks could run into: the living players and NPCs
        // within what a full queue of inputs covers, and the room's creature,
        // unless an older server makes its whole cell a wall (Solid). A server that lets characters through
        // each other says otherwise in its next row, and Follow goes by that.
        // No row tells how tall somebody on a mount of their own kind rides, or that an NPC crouches, so all
        // count as standing here. That is right for whoever meets them on the
        // level. Who comes down on a rider from above is held up by the server a
        // little higher, and Follow puts it right (bodies.test.cjs).
        private void Gather(double px, double pz)
        {
            others.Clear();
            var world = session.world;
            Func<int, int, WalkColumn> columns = world != null ? (Func<int, int, WalkColumn>)world.Column : NoColumn;
            StaticVoidRidable ridden;
            StaticVoidRidableKind on;
            // A ghostly one walks through everybody (index.ts stride).
            var ways = session.Ways;
            if (ways.Ghostly) return;
            var sprint = session.SprintStep;
            var skills = session.Skills;
            ways.Sprint(ref sprint, ref skills);
            var reach = MaxPending * Math.Max(StaticVoidWalk.Farthest(sprint, skills, ways.Quick), session.TryRiding(out ridden, out on) ? StaticVoidWalk.Step * on.pace : 0) + 2;
            foreach (var player in session.Players)
            {
                if (player.health == 0 || player.identity == session.Identity || Far(player.x - px, player.z - pz, reach)) continue;
                StaticVoidMotionState row;
                if (session.TryMotion(player.identity, out row))
                    Meet(columns, new StaticVoidBodies.Walker { x = row.x, z = row.z, y = row.y, vy = row.vy, crouch = row.crouch, grip = row.grip }, session.TryRidden("player:" + player.identity, out ridden, out on) ? on.tall : 0);
                else Post(columns, player.x, player.z);
            }
            foreach (var npc in session.Npcs)
            {
                if (npc.health == 0 || Far(npc.x - px, npc.z - pz, reach)) continue;
                if (npc.walks) Meet(columns, new StaticVoidBodies.Walker { x = npc.px, z = npc.pz, y = npc.y }, session.TryRidden("npc:" + npc.key, out ridden, out on) ? on.tall : 0);
                else Post(columns, npc.x, npc.z);
            }
            StaticVoidNpcState creature;
            if (session.TryCreature(out creature) && session.CreatureLives && !Far(creature.px - px, creature.pz - pz, reach))
                Meet(columns, new StaticVoidBodies.Walker { x = creature.px, z = creature.pz, y = creature.y });
            // One with somebody up is where they are, and met as them.
            foreach (var ridable in session.Ridables)
                if (ridable.health > 0 && string.IsNullOrEmpty(ridable.rider) && !Far(ridable.x - px, ridable.z - pz, reach) && session.TryRidableKind(ridable.kind, out on))
                    Meet(columns, new StaticVoidBodies.Walker { x = ridable.x, z = ridable.z, y = ridable.y }, on.seat);
        }

        private static bool Far(double dx, double dz, double reach) { return dx * dx + dz * dz > reach * reach; }

        private void Meet(Func<int, int, WalkColumn> columns, StaticVoidBodies.Walker body, double tall = 0)
        {
            others.Add(StaticVoidBodies.At(columns, body, tall));
        }

        // Somebody who stands on their cell: on the lowest floor there.
        private void Post(Func<int, int, WalkColumn> columns, int cellX, int cellZ)
        {
            var col = columns(cellX, cellZ);
            Meet(columns, new StaticVoidBodies.Walker { x = cellX, z = cellZ, y = col == null ? 0 : col.Base });
        }

        // Where the server's row has the feet: in the air, mid-mantle, climbing
        // or hanging at its own height, else standing, as tall as they are: at a
        // floor's edge still on that floor, crouched under a low ceiling too.
        private double Feet(StaticVoidMotionState row)
        {
            var world = session.world;
            if (world == null || row.vy != 0 || StaticVoidWalk.Clinging(row.grip)) return row.y;
            return StaticVoidWalk.Stand(world.Column, row.x, row.z, row.y, row.crouch ? StaticVoidWalk.Crouch : StaticVoidWalk.Body);
        }

        // The server consumes a downed or knocked-down player's input without
        // moving them, so nothing is predicted or sent until it lets go.
        private bool Downed()
        {
            if (session.KnockedDown) return true;
            foreach (var player in session.Players)
                if (player.identity == session.Identity) return player.health == 0;
            return false;
        }

        // What this client knows of the server's walls: solid tiles, unloaded
        // chunks and, from a server that says no more of it, the live creature's cell.
        private bool Solid(int cellX, int cellZ)
        {
            var world = session.world;
            if (world != null && world.IsSolid(cellX, cellZ)) return true;
            StaticVoidNpcState creature;
            if (session.TryCreature(out creature)) return false;
            foreach (var entity in session.Entities)
                if (entity != null && entity.health != 0 && entity.x == cellX && entity.z == cellZ) return true;
            return false;
        }

        private void MoveLocally(Vector3 move)
        {
            if (controller.isGrounded) verticalSpeed = jumpPressed ? (float)StaticVoidWalk.JumpSpeed : -1f;
            else verticalSpeed -= gravity * Time.deltaTime;
            jumpPressed = false;
            controller.Move((move * moveSpeed + Vector3.up * verticalSpeed) * Time.deltaTime);
        }
    }
}
