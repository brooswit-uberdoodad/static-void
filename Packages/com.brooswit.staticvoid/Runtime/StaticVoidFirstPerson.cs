using UnityEngine;

namespace StaticVoid
{
    public sealed class StaticVoidFirstPerson : MonoBehaviour
    {
        public float moveSpeed = 4f;
        public float lookSpeed = 2f;
        public float pitchLimit = 80f;
        public float gravity = 20f;
        public StaticVoidRoomSession session;
        public float networkIntentInterval = .1f;
        // The world server accepts one step per 100 ms of its own clock.
        private const float MinStepInterval = .12f;
        private float pitch;
        private float verticalSpeed;
        private float nextNetworkIntent;
        private CharacterController controller;

        // Explicit leave only. Automatic reconnect keeps the player's view.
        internal void ResetNetworkInput()
        {
            nextNetworkIntent = 0f;
            pitch = 0f;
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
            var move = (transform.forward * input.y + transform.right * input.x).normalized;
            if (session != null && session.UsesAuthoritativeMovement)
            {
                if (session.IsConnected && Time.time >= nextNetworkIntent &&
                    input.x * input.x + input.y * input.y > .25f)
                {
                    // The reducer takes one cardinal world X/Z step per 100 ms
                    // and refuses anything else. Ignore camera pitch, quantize
                    // the combined input to the nearest of four headings, and
                    // keep a margin over the server's interval for jitter.
                    var yaw = transform.localEulerAngles.y * System.Math.PI / 180;
                    var heading = yaw + System.Math.Atan2(input.x, input.y);
                    var sector = System.Math.Round(heading * 2 / System.Math.PI) * System.Math.PI / 2;
                    var dx = (int)System.Math.Round(System.Math.Sin(sector));
                    var dz = (int)System.Math.Round(System.Math.Cos(sector));
                    nextNetworkIntent = Time.time + Mathf.Max(networkIntentInterval, MinStepInterval);
                    session.SendMovementIntent(dx, dz);
                }
            }
            else
            {
                MoveLocally(move);
            }
            transform.Rotate(0, Input.GetAxis("Mouse X") * lookSpeed, 0, Space.World);
            pitch = Mathf.Clamp(pitch - Input.GetAxis("Mouse Y") * lookSpeed, -pitchLimit, pitchLimit);
            var angles = transform.localEulerAngles;
            transform.localEulerAngles = new Vector3(pitch, angles.y, 0);
        }

        private void MoveLocally(Vector3 move)
        {
            if (controller.isGrounded) verticalSpeed = -1f;
            else verticalSpeed -= gravity * Time.deltaTime;
            controller.Move((move * moveSpeed + Vector3.up * verticalSpeed) * Time.deltaTime);
        }
    }
}
