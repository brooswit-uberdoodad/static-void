// Holding the melee button: a tap commits one attack, and a held button keeps
// attacking, one new press each time the last attack has landed or ended, so
// the server starts the next wind-up as soon as the recovery allows. Letting
// go stops the loop and drops a repeat that has not begun (a wind-up already
// under way still lands); an explicit tap buffered during a recovery is kept.
// Losing focus, pointer lock or input stops the loop and drops anything
// buffered, so recapturing the pointer never attacks. Plain C#: no Unity.
namespace StaticVoid
{
    public sealed class StaticVoidMeleeHold
    {
        /// What the game should send: nothing, a press (SendWindUp with a new
        /// action sequence and the current aim) or SendCancelAttack.
        public enum Act { None, Press, Cancel }

        /// How long a press waits for the server's row before the held loop
        /// presses again (the press was refused: a reaction, mid-recovery).
        public const float RetrySeconds = .5f;

        /// The button is held, with the game focused and input enabled.
        public bool Held { get; private set; }

        bool auto, awaiting;
        // A press went out since the last cancel. Kept apart from the held and
        // retry state: a press can still be in flight, or buffered on the
        // server, after the button came up and before any row shows it.
        bool sent;
        float sentAt;
        uint seenSeq;
        string seenPhase = "";

        /// The button went down (with focus and input; not a click that only
        /// recaptures the pointer): one explicit press.
        public Act Down(float now)
        {
            Held = true;
            auto = false;
            awaiting = true;
            sent = true;
            sentAt = now;
            return Act.Press;
        }

        /// The button came up: the loop stops, and a repeat it pressed that
        /// has not begun winding up is dropped. A tap's own attack completes.
        public Act Up()
        {
            if (!Held) return Act.None;
            Held = false;
            awaiting = false;
            if (!auto) return Act.None;
            auto = sent = false;
            return Act.Cancel;
        }

        /// Focus, pointer lock or input lost (a panel, pause, a weapon change):
        /// the loop stops and anything buffered is dropped, an explicit tap
        /// waiting out a recovery included, so it can't land after the loss.
        /// It cancels whenever a press went out since the last cancel, whether
        /// or not the server's row has shown it yet (a cancel never stops a
        /// wind-up that has begun). Safe to call every frame the loss lasts:
        /// it asks for one cancel.
        public Act Lost()
        {
            bool had = sent || Held || auto;
            Held = false;
            auto = awaiting = sent = false;
            return had ? Act.Cancel : Act.None;
        }

        /// Every frame, with this player's own attack row as the server last
        /// sent it (seq and phase; phase "" with no row). While held, presses
        /// again once nothing is winding up or waiting: as each strike lands,
        /// or after a refused press or an interrupted attack. Never more than
        /// one press is outstanding, so nothing piles up.
        public Act Update(float now, uint seq, string phase)
        {
            if (phase == null) phase = "";
            if (seq != seenSeq || phase != seenPhase) awaiting = false;
            seenSeq = seq;
            seenPhase = phase;
            if (!Held) return Act.None;
            if (phase == "windup" || phase == "release") return Act.None;
            if (awaiting && now - sentAt < RetrySeconds) return Act.None;
            awaiting = sent = true;
            sentAt = now;
            auto = true;
            return Act.Press;
        }
    }

    /// What this player's next press will wind up, as far as the server's rows
    /// told so far: the side after the last one's, with the weapon, arc and
    /// wind-up that side last had. Two weapons, or two fists, each keep a side
    /// (network/world/index.ts attackHand), so each is told with its own; one
    /// weapon cuts from both. Only for showing a press at once: the server's
    /// row corrects it.
    public sealed class StaticVoidNextCut
    {
        struct Cut { public string weapon; public float arc, windup; }
        Cut rightToLeft, leftToRight, last = new Cut { arc = 90, windup = .2f };

        public bool RightToLeft { get; private set; } = true;
        Cut Next
        {
            get { var side = RightToLeft ? rightToLeft : leftToRight; return string.IsNullOrEmpty(side.weapon) ? last : side; }
        }
        /// "" until the server has named one.
        public string Weapon => Next.weapon ?? "";
        public float Arc => Next.arc;
        public float WindupSeconds => Next.windup;

        /// One of this player's own attack rows. A side that has another weapon
        /// than it had means other hands: what the other side had is forgotten.
        public void Saw(string side, string weapon, float arc, float windupSeconds)
        {
            var cut = new Cut { weapon = string.IsNullOrEmpty(weapon) ? last.weapon : weapon,
                arc = arc > 0 ? arc : last.arc, windup = windupSeconds > 0 ? windupSeconds : last.windup };
            bool fromRight = side != "lr";
            var had = fromRight ? rightToLeft : leftToRight;
            bool changed = !string.IsNullOrEmpty(had.weapon) && had.weapon != cut.weapon;
            if (fromRight) rightToLeft = cut; else leftToRight = cut;
            if (changed) { if (fromRight) leftToRight = default(Cut); else rightToLeft = default(Cut); }
            last = cut;
            RightToLeft = !fromRight;
        }

        /// The cut Saw told of last was called off before it landed: it is still that side's turn.
        public void Dropped() => RightToLeft = !RightToLeft;
    }
}
