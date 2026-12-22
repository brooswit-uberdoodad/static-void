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
        /// Jump on the press, crouch while held (StaticVoidWalk.Move). Holding
        /// jump in the air while pushing into a wall mantles up to two cubes.
        public KeyCode jumpKey = KeyCode.Space;
        public KeyCode crouchKey = KeyCode.LeftControl;
        public KeyCode crouchKeyAlt = KeyCode.C;
        /// Sprint while held and moving, where the server has a sprint
        /// (StaticVoidRoomSession.CanSprint). Crouching wins over it.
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
        private float verticalSpeed;
        private float nextNetworkIntent;
        private CharacterController controller;

        // Continuous walking: the server's motion row for this player is the
        // truth; between rows the client predicts with the same steps.
        // walked: sent as walkIntent (upright, on a surface, no act), which
        // the server runs as Climb; otherwise stepIntent, run as Move.
        private struct Sent { public uint sequence; public int mx, mz, act; public bool walked; }
        private readonly List<Sent> pending = new List<Sent>();
        private bool walking;
        private int seenMotion = -1;
        private uint acked, jump, nextSequence = 1;
        private double x, z, y, previousX, previousZ, previousY, offsetX, offsetZ, offsetY;
        private double vy;
        private int grip;
        private bool crouch, jumpPressed;
        private float clock, eyeScale = 1;
        private int seenKnockdown;

        // Explicit leave only. Automatic reconnect keeps the player's view.
        internal void ResetNetworkInput()
        {
            nextNetworkIntent = 0f;
            pitch = 0f;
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

        private void Update()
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
            // Off while a screen such as the equipment screen uses the mouse.
            if (!look) return;
            transform.Rotate(0, Input.GetAxis("Mouse X") * lookSpeed, 0, Space.World);
            pitch = Mathf.Clamp(pitch - Input.GetAxis("Mouse Y") * lookSpeed, -pitchLimit, pitchLimit);
            var angles = transform.localEulerAngles;
            transform.localEulerAngles = new Vector3(pitch, angles.y, 0);
        }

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
            pending.RemoveAll(sent => sent.sequence <= row.sequence);
            double rx = row.x, rz = row.z, ry = row.y, rvy = row.vy;
            var rc = row.crouch;
            var rg = row.grip;
            foreach (var sent in pending) Step(ref rx, ref rz, ref ry, ref rvy, ref rc, ref rg, sent);
            double dx = rx - x, dz = rz - z, dy = ry - y;
            if (dx * dx + dz * dz + dy * dy > SnapDistance * SnapDistance) { Snap(row); return; }
            // Keep the view where it is and let the difference fade out.
            x = rx; z = rz; y = ry; vy = rvy; crouch = rc; grip = rg;
            previousX += dx; previousZ += dz; previousY += dy;
            offsetX -= dx; offsetZ -= dz; offsetY -= dy;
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
            // As Snap has it: in the air, mid-mantle, climbing or hanging the row's height stands.
            double rx = row.x, rz = row.z, ry = row.vy != 0 || StaticVoidWalk.Clinging(row.grip) ? row.y : Columns(row.x, row.z, row.y);
            double dx = rx - x, dz = rz - z, dy = ry - y;
            x = rx; z = rz; y = ry; vy = row.vy; crouch = row.crouch; grip = row.grip;
            previousX += dx; previousZ += dz; previousY += dy;
            offsetX -= dx; offsetZ -= dz; offsetY -= dy;
        }

        private void Snap(StaticVoidMotionState row)
        {
            // A server that started over (a new join) numbers from its row;
            // otherwise never reuse a number already sent.
            nextSequence = !walking || row.sequence < acked ? row.sequence + 1 : Math.Max(nextSequence, row.sequence + 1);
            walking = true;
            jump = row.jump;
            acked = row.sequence;
            pending.Clear();
            x = previousX = row.x;
            z = previousZ = row.z;
            vy = row.vy;
            crouch = row.crouch;
            grip = row.grip;
            y = previousY = vy != 0 || StaticVoidWalk.Clinging(grip) ? row.y : Columns(row.x, row.z, row.y);
            offsetX = offsetZ = offsetY = 0;
            clock = 0;
        }

        // Fixed 50 ms ticks, one input each, predicted at once and sent. The
        // view moves between the last two ticks, so it is smooth at any frame
        // rate.
        private void Walk(Vector2 keys)
        {
            clock = Mathf.Min(clock + Time.deltaTime, 5 * Tick);
            while (clock >= Tick)
            {
                clock -= Tick;
                previousX = x; previousZ = z; previousY = y;
                int mx, mz;
                var duck = Input.GetKey(crouchKey) || Input.GetKey(crouchKeyAlt);
                var moving = StaticVoidWalk.Input(transform.localEulerAngles.y, keys.x, keys.y, out mx, out mz);
                // Hold on every tick jump is held: in the air, into a wall, it mantles.
                var act = (jumpPressed ? StaticVoidWalk.Jump : 0) | (duck ? StaticVoidWalk.Duck : 0)
                    | (Input.GetKey(jumpKey) ? StaticVoidWalk.Hold : 0);
                jumpPressed = false;
                // Sprint on every tick it is held while moving on foot.
                if (moving && !duck && session.CanSprint && !StaticVoidWalk.Clinging(grip) &&
                    (Input.GetKey(sprintKey) || Input.GetKey(sprintKeyAlt))) act |= StaticVoidWalk.Sprint;
                // A tick is sent to move, to jump, to crouch or stand, and
                // for every tick in the air, mantling, climbing or hanging.
                var clinging = StaticVoidWalk.Clinging(grip);
                var needed = moving || vy != 0 || clinging || (act & StaticVoidWalk.Jump) != 0 || duck != crouch;
                if (!session.IsConnected || pending.Count >= MaxPending || Downed() || !needed) continue;
                var sent = new Sent { sequence = nextSequence++, mx = mx, mz = mz, act = act,
                    walked = act == 0 && !crouch && vy == 0 && !clinging && moving };
                var held = grip;
                Step(ref x, ref z, ref y, ref vy, ref crouch, ref grip, sent);
                if (StaticVoidWalk.Sprinted(held, grip, crouch, mx, mz, act)) session.Sprinted();
                pending.Add(sent);
                if (sent.walked) session.SendWalk(sent.sequence, mx, mz);
                else session.SendStep(sent.sequence, mx, mz, act);
            }
            eyeScale = Mathf.MoveTowards(eyeScale, crouch ? (float)(StaticVoidWalk.Crouch / StaticVoidWalk.Body) : 1, Time.deltaTime * 4);
            var fade = Mathf.Exp(-Settle * Time.deltaTime);
            offsetX *= fade; offsetZ *= fade; offsetY *= fade;
            var t = clock / Tick;
            double px = previousX + (x - previousX) * t + offsetX, pz = previousZ + (z - previousZ) * t + offsetZ;
            double py = previousY + (y - previousY) * t + offsetY;
            var world = session.world;
            float ground;
            if (world == null || !world.TryFeet(px, pz, py, out ground)) ground = 0;
            var local = new Vector3((float)px, ground + eyeHeight * eyeScale, (float)pz);
            transform.position = world != null ? world.transform.TransformPoint(local) : local;
        }

        // One tick, as the server runs it. walkIntent: reseat a stale height,
        // then walk on the cubes of any tower (StaticVoidWalk.Climb).
        // stepIntent: walk, sprint, jump, crouch and mantle (StaticVoidWalk.Move), with the hands free unless a weapon is drawn.
        private void Step(ref double px, ref double pz, ref double py, ref double pvy, ref bool pc, ref int pg, Sent sent)
        {
            var world = session.world;
            Func<int, int, WalkColumn> columns = world != null ? (Func<int, int, WalkColumn>)world.Column : (cx, cz) => null;
            if (sent.walked && pvy == 0 && !pc && pg == 0)
            {
                if (world == null) { StaticVoidWalk.Slide(ref px, ref pz, sent.mx, sent.mz, Solid); py = 0; return; }
                py = StaticVoidWalk.Reseat(world.Column, px, pz, py);
                StaticVoidWalk.Climb(ref px, ref pz, ref py, sent.mx, sent.mz, Solid, world.Column);
                return;
            }
            StaticVoidWalk.Move(ref px, ref pz, ref py, ref pvy, ref pc, ref pg, sent.mx, sent.mz, sent.act, Solid, columns, session.HandsFree, session.SprintStep);
        }

        // Where the server's row would stand after a reseat.
        private double Columns(double px, double pz, double py)
        {
            var world = session.world;
            return world == null ? py : StaticVoidWalk.Reseat(world.Column, px, pz, py);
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
        // chunks and the live creature's cell.
        private bool Solid(int cellX, int cellZ)
        {
            var world = session.world;
            if (world != null && world.IsSolid(cellX, cellZ)) return true;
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
