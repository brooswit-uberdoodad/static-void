using System;
using UnityEngine;

namespace StaticVoid
{
    /// The view's lean away from the wall of a wallrun: a roll about the way it
    /// looks, eased in and out, and nothing else. Whoever turns the view levels
    /// it first (Level) and leans it again when done (Tilt), so that yaw, pitch
    /// and the inputs worked out from them never have the roll in them.
    public sealed class StaticVoidWallLean
    {
        // Past this it counts as level and still, and the view is left alone.
        const float Still = .001f;
        float roll, speed, target;
        bool tilted;
        Quaternion level, shown;

        /// Degrees about the view's forward, above 0 with its top to the left.
        public float Roll => roll;

        /// How far to lean away from walls: 1 with one square on the right, -1
        /// on the left, 0 for one straight ahead or behind and for one on
        /// either side. yaw is clockwise from +z; wallX and wallZ add up the ways
        /// to the walls touched (StaticVoidWalk.Ridden). In a corner the wall
        /// ahead adds nothing to the one beside, so turning there is smooth.
        public static float Away(float yaw, int wallX, int wallZ)
        {
            var a = yaw * Math.PI / 180;
            return (float)Math.Max(-1, Math.Min(1, Math.Cos(a) * wallX - Math.Sin(a) * wallZ));
        }

        /// Takes the roll off the view, back to the very rotation it was put on.
        /// If somebody has turned the view since, theirs stands. Until the next
        /// Aim it heads for level.
        public void Level(Transform view)
        {
            if (tilted && view.localRotation.Equals(shown)) view.localRotation = level;
            tilted = false;
            target = 0;
        }

        /// The roll to head for, in degrees.
        public void Aim(float degrees) { target = degrees; }

        /// Rolls the view on towards where it heads. seconds: about how long a
        /// whole lean takes; 0 for at once. The same at any frame rate, and never
        /// past it from a standing start.
        public void Tilt(Transform view, float seconds, float delta)
        {
            if (seconds <= 0) { roll = target; speed = 0; }
            else
            {
                // A critically damped spring, solved for the whole frame.
                float w = 4 / seconds, off = roll - target, v = (speed + w * off) * delta, fade = Mathf.Exp(-w * delta);
                roll = target + (off + v) * fade;
                speed = (speed - w * v) * fade;
                if (Mathf.Abs(roll - target) < Still && Mathf.Abs(speed) < Still * w) { roll = target; speed = 0; }
            }
            if (roll == 0) return;
            level = view.localRotation;
            view.localRotation = level * Quaternion.Euler(0, 0, roll);
            shown = view.localRotation;
            tilted = true;
        }

        /// Level at once.
        public void Reset(Transform view)
        {
            Level(view);
            roll = speed = 0;
        }
    }
}
