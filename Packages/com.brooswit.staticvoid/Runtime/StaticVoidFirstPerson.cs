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
        private struct Sent { public uint sequence; public int mx, mz; }
        private readonly List<Sent> pending = new List<Sent>();
        private bool walking;
        private int seenMotion = -1;
        private uint acked, jump, nextSequence = 1;
        private double x, z, y, previousX, previousZ, previousY, offsetX, offsetZ, offsetY;
        private float clock;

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
            if (session != null && session.UsesAuthoritativeMovement)
            {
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
            double rx = row.x, rz = row.z, ry = row.y;
            foreach (var sent in pending) Step(ref rx, ref rz, ref ry, sent.mx, sent.mz);
            double dx = rx - x, dz = rz - z, dy = ry - y;
            if (dx * dx + dz * dz + dy * dy > SnapDistance * SnapDistance) { Snap(row); return; }
            // Keep the view where it is and let the difference fade out.
            x = rx; z = rz; y = ry;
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
            y = previousY = Columns(row.x, row.z, row.y);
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
                if (!session.IsConnected || pending.Count >= MaxPending || Downed() ||
                    !StaticVoidWalk.Input(transform.localEulerAngles.y, keys.x, keys.y, out mx, out mz)) continue;
                var sequence = nextSequence++;
                Step(ref x, ref z, ref y, mx, mz);
                pending.Add(new Sent { sequence = sequence, mx = mx, mz = mz });
                session.SendWalk(sequence, mx, mz);
            }
            var fade = Mathf.Exp(-Settle * Time.deltaTime);
            offsetX *= fade; offsetZ *= fade; offsetY *= fade;
            var t = clock / Tick;
            double px = previousX + (x - previousX) * t + offsetX, pz = previousZ + (z - previousZ) * t + offsetZ;
            double py = previousY + (y - previousY) * t + offsetY;
            var world = session.world;
            float ground;
            if (world == null || !world.TryFeet(px, pz, py, out ground)) ground = 0;
            var local = new Vector3((float)px, ground + eyeHeight, (float)pz);
            transform.position = world != null ? world.transform.TransformPoint(local) : local;
        }

        // One walking tick, as the server's walkIntent: reseat a stale
        // height, then walk on the cubes of any tower (StaticVoidWalk.Climb).
        private void Step(ref double px, ref double pz, ref double py, int mx, int mz)
        {
            var world = session.world;
            if (world == null) { StaticVoidWalk.Slide(ref px, ref pz, mx, mz, Solid); py = 0; return; }
            py = StaticVoidWalk.Reseat(world.Column, px, pz, py);
            StaticVoidWalk.Climb(ref px, ref pz, ref py, mx, mz, Solid, world.Column);
        }

        // Where the server's row would stand after a reseat.
        private double Columns(double px, double pz, double py)
        {
            var world = session.world;
            return world == null ? py : StaticVoidWalk.Reseat(world.Column, px, pz, py);
        }

        // The server consumes a downed player's input without moving them.
        private bool Downed()
        {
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
            if (controller.isGrounded) verticalSpeed = -1f;
            else verticalSpeed -= gravity * Time.deltaTime;
            controller.Move((move * moveSpeed + Vector3.up * verticalSpeed) * Time.deltaTime);
        }
    }
}
