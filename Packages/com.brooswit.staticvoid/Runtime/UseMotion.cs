using System;

namespace StaticVoid
{
    /// Where a character's off hand is in using an item: raising it, the moment
    /// it is drunk, read out, thrown or put down, and back to how the hand was.
    /// The times are the server's (UseEvent); the clip is the game's, one per
    /// motion, whose active marker is the moment of use:
    ///
    ///   cast     the clip from its start to the marker, over the item's cast
    ///   use      from the marker to its end, over the recovery. With no cast
    ///            the hand still comes up first, quickly, so what is thrown is
    ///            seen before it goes
    ///   broken   let go at once, from wherever it was
    ///
    /// Something thrown or put down has left the hand at the marker; a potion or
    /// a scroll stays in it until it is lowered. Free of UnityEngine, so it is
    /// checked without the editor (tools/world/UseMotionCheck.cs).
    public sealed class UseMotion
    {
        public const string Drink = "drink", Read = "read", Throw = "throw", Place = "place";

        /// The state a rig's clip for a motion goes by: "useDrink".
        public static string State(string motion) =>
            string.IsNullOrEmpty(motion) ? "" : "use" + char.ToUpperInvariant(motion[0]) + motion.Substring(1);

        /// Whether the item is gone from the hand once it is used.
        public static bool Leaves(string motion) => motion == Throw || motion == Place;

        // Into the motion and out of it, and how long the hand takes to come up
        // when the item has no cast.
        const float FadeIn = .1f, FadeOut = .15f, Raise = .16f, LetGo = .12f;
        // With no word of how a cast ended (the row was lost), it is let go.
        const float Overdue = 1.5f;

        public string Motion { get; private set; } = "";
        public string Item { get; private set; } = "";
        public bool Active { get; private set; }
        /// How far through the clip, in its own seconds.
        public float ClipTime { get; private set; }
        /// How much of the arm is the motion's, 0 to 1.
        public float Weight { get; private set; }
        /// Whether the item is in the hand.
        public bool Holding => Active && !gone && Weight >= .5f;

        float length, marker, cast, recover, time, raise, raiseFrom;
        bool used, broken, gone;

        /// It began: seconds is the item's cast.
        public void Begin(string motion, string item, float clipLength, float clipMarker, float seconds)
        {
            // From one straight into the next: the arm is already up.
            Start(motion, item, clipLength, clipMarker);
            cast = Math.Max(.01f, seconds);
        }

        /// It took effect: seconds is the item's recovery. Works the same for an
        /// item whose cast was never seen, or that has none.
        public void Used(string motion, string item, float clipLength, float clipMarker, float seconds)
        {
            if (!Active || used || broken || Motion != motion || Item != item) Start(motion, item, clipLength, clipMarker);
            used = true;
            recover = Math.Max(.05f, seconds);
            time = 0;
            raiseFrom = ClipTime;
            // What is left of the way up, quickly.
            raise = marker > 0 ? Math.Min(Raise, recover * .4f) * Math.Max(0, marker - ClipTime) / marker : 0;
        }

        /// Broken off, or the hand is wanted for something else.
        public void End() => broken = true;

        public void Clear() { Active = false; Weight = 0; ClipTime = 0; Motion = Item = ""; }

        void Start(string motion, string item, float clipLength, float clipMarker)
        {
            if (!Active) Weight = 0;
            Active = true;
            Motion = motion ?? "";
            Item = item ?? "";
            length = Math.Max(.01f, clipLength);
            marker = Math.Min(length, Math.Max(0, clipMarker));
            time = ClipTime = 0;
            used = broken = gone = false;
        }

        public void Step(float dt)
        {
            if (!Active) return;
            time += dt;
            if (broken)
            {
                Weight = Math.Max(0, Weight - dt / LetGo);
                if (Weight <= 0) Clear();
                return;
            }
            float into = FadeIn;
            if (!used)
            {
                into = Math.Min(FadeIn, cast * .4f);
                ClipTime = marker * Math.Min(1, time / cast);
                if (time > cast + Overdue) End();
            }
            else if (time < raise)
            {
                into = Math.Min(FadeIn, raise * .4f);
                ClipTime = raiseFrom + (marker - raiseFrom) * (time / raise);
            }
            else
            {
                gone = Leaves(Motion);
                float after = Math.Max(.01f, recover - raise), over = Math.Min(1, (time - raise) / after);
                ClipTime = marker + (length - marker) * over;
                float left = recover - time, fade = Math.Min(FadeOut, after * .4f);
                if (left <= 0) { Clear(); return; }
                if (left < fade) { Weight = Math.Min(Weight, left / fade); return; }
            }
            Weight = Math.Min(1, Weight + dt / Math.Max(.01f, into));
        }
    }
}
