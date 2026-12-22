using System;
using System.Collections.Generic;
using UnityEngine;

namespace StaticVoid
{
    /// Who in the room is knocked down, and until when, from the hit
    /// reactions the server rolled (StaticVoidRoomSession.HitsChanged). A new
    /// knockdown lasts as long as its row says; any other new reaction ends
    /// it, and so does its row going. Rows that were already there may be
    /// over, so nobody is down by them.
    public sealed class StaticVoidKnockdowns
    {
        readonly Dictionary<string, uint> seen = new Dictionary<string, uint>();
        readonly Dictionary<string, float> until = new Dictionary<string, float>();

        public void Read(StaticVoidHitFrame frame, float now)
        {
            if (frame == null) return;
            var gone = new HashSet<string>(seen.Keys);
            foreach (var h in frame.rows ?? new StaticVoidHitState[0])
            {
                if (string.IsNullOrEmpty(h.who)) continue;
                var key = Key(h.target, h.who);
                gone.Remove(key);
                uint before;
                var known = seen.TryGetValue(key, out before);
                seen[key] = h.seq;
                if (frame.initial || (known && before == h.seq)) continue;
                if (h.state == "knockdown") until[key] = now + (float)(h.duration / 1e6);
                else until.Remove(key);
            }
            foreach (var key in gone) { seen.Remove(key); until.Remove(key); }
        }

        /// target and who as a hit row has them: "player" and its identity,
        /// "npc" and its key.
        public bool Down(string target, string who, float now)
        {
            float end;
            return until.TryGetValue(Key(target, who), out end) && now < end;
        }

        static string Key(string target, string who) { return target + ":" + who; }
    }

    /// The hands of somebody else's character on walls and ledges
    /// (StaticVoidHands), frame by frame from their motion rows. A row doesn't
    /// say that somebody wallruns, so that is told from how fast they fell
    /// since the one before (StaticVoidWalk.Riding), for as long as rows keep
    /// coming.
    public sealed class StaticVoidGrasp
    {
        public readonly StaticVoidHands Hands = new StaticVoidHands();
        const float RideTimeout = .25f;
        uint sequence, jump;
        double fell;
        bool seen, riding;
        float since;

        /// able: alive, on its feet and with nothing in its hands. Their last
        /// row says nothing of that: a server that knocks somebody down leaves
        /// it as it was, grip and all. wallruns: whether this game has it.
        public void Follow(StaticVoidHands.Ground ground, StaticVoidMotionState row, bool able, bool wallruns, Vector3 feet, Vector3 forward, float delta)
        {
            since += delta;
            if (!seen || row.jump != jump || row.sequence < sequence)
            {
                Hands.Reset();
                riding = false;
            }
            else if (row.sequence != sequence)
            {
                riding = StaticVoidWalk.Riding(fell, row.vy, row.sequence - sequence);
                since = 0;
            }
            seen = true; jump = row.jump; sequence = row.sequence; fell = row.vy;
            var walls = able && wallruns && riding && since < RideTimeout
                ? StaticVoidWalk.Walls(ground.Columns, row.x, row.z, row.y, row.vy, row.crouch, row.grip, 0, 1, ground.Wall) : 0;
            Hands.Follow(ground, new StaticVoidHands.Body { x = row.x, z = row.z, y = row.y, vy = row.vy, crouch = row.crouch, grip = row.grip,
                able = able, walls = walls, feet = feet, forward = forward }, delta);
        }

        /// Whether somebody's hands may be on anything: health as their player
        /// row has it, whether they are free of gear, and not knocked down.
        public static bool Able(uint health, bool handsFree, bool knockedDown) { return health > 0 && handsFree && !knockedDown; }
    }
}
