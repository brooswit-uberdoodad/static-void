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

        bool auto, awaiting, dropped;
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
            dropped = false;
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
            return auto ? Act.Cancel : Act.None;
        }

        /// Focus, pointer lock or input lost (a panel, pause, a weapon change):
        /// the loop stops and anything buffered is dropped, an explicit tap
        /// waiting out a recovery included, so it can't land after the loss.
        /// Safe to call every frame the loss lasts: it asks for one cancel.
        public Act Lost()
        {
            bool had = !dropped && (Held || auto || awaiting || seenPhase == "windup" || seenPhase == "release");
            Held = false;
            auto = awaiting = false;
            if (had) dropped = true;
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
            if (seq != seenSeq || phase != seenPhase) awaiting = dropped = false;
            seenSeq = seq;
            seenPhase = phase;
            if (!Held) return Act.None;
            if (phase == "windup" || phase == "release") return Act.None;
            if (awaiting && now - sentAt < RetrySeconds) return Act.None;
            awaiting = true;
            sentAt = now;
            auto = true;
            return Act.Press;
        }
    }
}
