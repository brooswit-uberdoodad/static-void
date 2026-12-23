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

    /// The hands and feet of somebody else's character on walls, ledges and
    /// climbs (StaticVoidHands), frame by frame from their motion rows: on the
    /// wall a row says they are on (rideWall), for as long as rows keep coming.
    public sealed class StaticVoidGrasp
    {
        public readonly StaticVoidHands Hands = new StaticVoidHands();
        const float RideTimeout = .25f;
        uint sequence, jump;
        bool seen;
        float since;

        /// able: alive, on its feet and with nothing in its hands. Their last
        /// row says nothing of that: a server that knocks somebody down leaves
        /// it as it was, grip and all.
        public void Follow(StaticVoidHands.Ground ground, StaticVoidMotionState row, bool able, Vector3 feet, Vector3 forward, float delta)
        {
            since += delta;
            if (!seen || row.jump != jump || row.sequence < sequence)
                Hands.Reset();
            if (!seen || row.jump != jump || row.sequence != sequence) since = 0;
            seen = true; jump = row.jump; sequence = row.sequence;
            var walls = able && row.rideWall != 0 && since < RideTimeout ? 1 << row.rideWall : 0;
            Hands.Follow(ground, new StaticVoidHands.Body { x = row.x, z = row.z, y = row.y, vy = row.vy, crouch = row.crouch, grip = row.grip,
                able = able, walls = walls, slides = row.ride == StaticVoidWalk.Slides, feet = feet, forward = forward }, delta);
        }

        StaticVoidNpcState npc;

        /// The same for an NPC that walks, from its row. Its rows have no
        /// sequence: a new one is one that has it elsewhere.
        public void Follow(StaticVoidHands.Ground ground, StaticVoidNpcState row, bool able, Vector3 feet, Vector3 forward, float delta)
        {
            var next = sequence;
            if (!seen || row.px != npc.px || row.pz != npc.pz || row.y != npc.y) next++;
            npc = row;
            Follow(ground, new StaticVoidMotionState { x = row.px, z = row.pz, y = row.y, vy = row.vy, crouch = row.crouch, grip = row.grip,
                ride = row.ride, rideWall = row.rideWall, leaps = row.leaps, sequence = next }, able, feet, forward, delta);
        }

        /// Whether somebody's hands may be on anything: health as their player
        /// row has it, whether they are free of gear, and not knocked down.
        public static bool Able(uint health, bool handsFree, bool knockedDown) { return health > 0 && handsFree && !knockedDown; }
    }
}
