// The held melee button (Runtime/StaticVoidMeleeHold.cs), checked without
// Unity against a model of the world server's one-press attack rules
// (network/world/index.ts windUp, cancelAttack, strikeDue; windup.test.cjs runs
// the real ones) with a one-way delay each way: a tap swings once, holding
// repeats back to back after each recovery with nothing piling up, letting go
// stops the next repeat but completes a committed attack, and losing pointer
// lock ends the loop so recapturing never attacks. Exit code 1 on failure.
using System;
using System.Collections.Generic;
using StaticVoid;

static class MeleeHoldCheck
{
    static int failures;

    static void Expect(bool ok, string what)
    {
        if (ok) return;
        failures++;
        Console.Error.WriteLine("FAIL " + what);
    }

    // The server's attack row for one player, as windUp/cancelAttack/strikeDue
    // keep it: phase release while committed, its start and strike times, one
    // buffered press, and when the next wind-up may begin.
    sealed class Server
    {
        public double Windup = .2, Active = .1, Recovery = .4;
        public uint Seq;
        public string Phase = "";
        public double StartsAt, StrikeAt, ReadyAt, RefuseUntil;
        public bool Queued, EverQueuedWhileHeld;
        public readonly List<double> Strikes = new List<double>();
        bool Pending => Phase == "release";

        void Begin(double startsAt)
        {
            Seq++;
            Phase = "release";
            StartsAt = startsAt;
            StrikeAt = startsAt + Windup;
            Queued = false;
        }

        public void Press(double now)
        {
            if (now < RefuseUntil) return;
            if (Pending) { if (!Queued && StartsAt <= now) Queued = true; return; }
            Begin(Math.Max(now, ReadyAt));
        }

        public void Cancel(double now)
        {
            if (!Pending) return;
            if (StartsAt > now) Phase = "cancel"; else Queued = false;
        }

        // A reaction: drops the attack and refuses presses for a while.
        public void React(double now, double seconds)
        {
            if (Pending) Phase = "cancel";
            Queued = false;
            RefuseUntil = now + seconds;
        }

        public void Step(double now)
        {
            if (!Pending || now < StrikeAt - 1e-9) return;
            Strikes.Add(StrikeAt);
            ReadyAt = StrikeAt + Active + Recovery;
            Phase = "strike";
            if (Queued) Begin(ReadyAt);
        }
    }

    // A client and the server a one-way delay apart, stepped every frame.
    sealed class Sim
    {
        public readonly Server S = new Server();
        public readonly StaticVoidMeleeHold Hold = new StaticVoidMeleeHold();
        public double Now, Delay = .05;
        public const double Frame = 1 / 60.0;
        public int Presses, Cancels;
        sealed class ToServer { public double At; public Action<double> Act; }
        sealed class ToClient { public double At; public uint Seq; public string Phase; }
        readonly List<ToServer> toServer = new List<ToServer>();
        readonly List<ToClient> toClient = new List<ToClient>();
        uint seenSeq; string seenPhase = "";
        uint lastSentSeq; string lastSentPhase = "";

        public void Send(StaticVoidMeleeHold.Act act)
        {
            if (act == StaticVoidMeleeHold.Act.Press) { Presses++; toServer.Add(new ToServer { At = Now + Delay, Act = S.Press }); }
            if (act == StaticVoidMeleeHold.Act.Cancel) { Cancels++; toServer.Add(new ToServer { At = Now + Delay, Act = S.Cancel }); }
        }

        public void Down() => Send(Hold.Down((float)Now));
        public void Up() => Send(Hold.Up());
        public void Lost() => Send(Hold.Lost());

        public void Run(double seconds)
        {
            double end = Now + seconds;
            while (Now < end - 1e-9)
            {
                Now += Frame;
                for (int i = 0; i < toServer.Count; i++)
                    if (toServer[i].At <= Now) { toServer[i].Act(toServer[i].At); toServer.RemoveAt(i--); }
                S.Step(Now);
                if (S.Queued && Hold.Held) S.EverQueuedWhileHeld = true;
                if (S.Seq != lastSentSeq || S.Phase != lastSentPhase)
                {
                    lastSentSeq = S.Seq; lastSentPhase = S.Phase;
                    toClient.Add(new ToClient { At = Now + Delay, Seq = S.Seq, Phase = S.Phase });
                }
                for (int i = 0; i < toClient.Count; i++)
                    if (toClient[i].At <= Now) { seenSeq = toClient[i].Seq; seenPhase = toClient[i].Phase; toClient.RemoveAt(i--); }
                Send(Hold.Update((float)Now, seenSeq, seenPhase));
            }
        }
    }

    static bool Spaced(List<double> t, double gap)
    {
        for (int i = 1; i < t.Count; i++) if (Math.Abs(t[i] - t[i - 1] - gap) > Sim.Frame + 1e-6) return false;
        return true;
    }

    static int Main()
    {
        // A tap: released at once, still one wind-up, cut and recovery; nothing more.
        var tap = new Sim();
        tap.Down(); tap.Run(.02); tap.Up(); tap.Run(3);
        Expect(tap.S.Strikes.Count == 1, "tap once: one strike (got " + tap.S.Strikes.Count + ")");
        Expect(Math.Abs(tap.S.Strikes[0] - (.05 + .2)) < Sim.Frame + 1e-6, "tap once: lands one wind-up after the press arrives");
        Expect(tap.Presses == 1 && tap.Cancels == 0, "tap once: one press, no cancel");

        // Held: a strike every wind-up + cut + recovery (0.7 s), with no extra
        // click and never a buffered press piling up.
        var held = new Sim();
        held.Down(); held.Run(3.2);
        Expect(held.S.Strikes.Count == 5, "held repeat: five strikes in 3.2 s (got " + held.S.Strikes.Count + ")");
        Expect(Spaced(held.S.Strikes, .7), "held repeat: back to back, 0.7 s apart");
        Expect(!held.S.EverQueuedWhileHeld, "held repeat: no backlog");
        Expect(held.Presses == held.S.Strikes.Count + 1, "held repeat: one press per attack (the last waiting)");

        // Letting go during a recovery: the waiting repeat is dropped.
        var letGo = new Sim();
        letGo.Down(); letGo.Run(1.0); // strikes at .25 and .95
        letGo.Up(); letGo.Run(3);
        Expect(letGo.S.Strikes.Count == 2, "release stops: no attack after letting go in the recovery (got " + letGo.S.Strikes.Count + ")");
        Expect(letGo.Cancels == 1, "release stops: the waiting repeat is cancelled");

        // Letting go during a repeat's wind-up: that committed attack completes.
        var late = new Sim();
        late.Down(); late.Run(1.55); // the third wind-up began at 1.45
        late.Up(); late.Run(3);
        Expect(late.S.Strikes.Count == 3, "release mid wind-up: the committed attack lands, nothing after (got " + late.S.Strikes.Count + ")");

        // A tap buffered during a recovery is kept when the button comes up.
        var buffered = new Sim();
        buffered.Down(); buffered.Run(.02); buffered.Up(); buffered.Run(.3);
        buffered.Down(); buffered.Run(.02); buffered.Up(); buffered.Run(3);
        Expect(buffered.S.Strikes.Count == 2 && Spaced(buffered.S.Strikes, .7), "a buffered tap is kept and lands after the recovery");

        // A tap buffered during a recovery, then focus lost before it begins:
        // it is dropped, so it can't land while the game is away or on return.
        // A loss that lasts many frames asks for one cancel.
        // Checked after the server's row showed the buffered tap, and while the
        // tap is still in flight (the client still sees the first cut's strike
        // row); and with the game calling Lost every frame of the loss or only
        // once, since it may not read the attack row again until it is back.
        foreach (var settle in new[] { .1, 0 })
        foreach (var calls in new[] { 30, 1 })
        {
            var away = new Sim();
            away.Down(); away.Run(.02); away.Up(); away.Run(.3);
            away.Down(); away.Run(.02); away.Up(); if (settle > 0) away.Run(settle);
            string when = (settle > 0 ? " (after the server showed it" : " (still in flight") + (calls > 1 ? ", every frame)" : ", called once)");
            for (int i = 0; i < calls; i++) { away.Lost(); away.Run(Sim.Frame); }
            away.Run(3);
            Expect(away.S.Strikes.Count == 1, "focus lost: a buffered tap never lands" + when + " (got " + away.S.Strikes.Count + ")");
            Expect(away.Cancels == 1, "focus lost: one cancel for the whole loss" + when + " (got " + away.Cancels + ")");
        }

        // Focus lost long after a tap finished: a harmless cancel at most, and
        // only the one.
        var idle = new Sim();
        idle.Down(); idle.Run(.02); idle.Up(); idle.Run(2);
        for (int i = 0; i < 30; i++) { idle.Lost(); idle.Run(Sim.Frame); }
        idle.Run(1);
        Expect(idle.S.Strikes.Count == 1 && idle.Cancels <= 1, "focus lost when idle: nothing lands, one cancel at most");

        // Pointer lock lost while held: the loop ends and the waiting repeat is
        // dropped; the click that recaptures the pointer is not a press.
        var lost = new Sim();
        lost.Down(); lost.Run(.4);
        lost.Lost(); lost.Run(.5);
        int afterLost = lost.S.Strikes.Count;
        lost.Run(3); // the recapture click only captures: no Down
        Expect(afterLost == 1 && lost.S.Strikes.Count == 1, "recapture: nothing after losing pointer lock (got " + lost.S.Strikes.Count + ")");
        Expect(!lost.Hold.Held, "recapture: the loop is over");
        lost.Up(); lost.Run(1);
        Expect(lost.S.Strikes.Count == 1, "recapture: the button coming up afterwards sends nothing");

        // A reaction interrupts a held loop; it carries on once presses are taken again.
        var hit = new Sim();
        hit.Down(); hit.Run(.4);
        hit.S.React(hit.Now, .6); hit.Run(2.5);
        Expect(hit.S.Strikes.Count >= 2, "held through a reaction: attacks resume after it");
        Expect(!hit.S.EverQueuedWhileHeld, "held through a reaction: no backlog");

        // What a press shows before the server's row: the next hand's own weapon.
        var next = new StaticVoidNextCut();
        Expect(next.RightToLeft && next.Weapon == "" && next.Arc == 90 && next.WindupSeconds == .2f, "next cut: before any row, right to left with nothing known");
        next.Saw("rl", "axe", 120, .4f);
        Expect(!next.RightToLeft && next.Weapon == "axe" && next.Arc == 120 && next.WindupSeconds == .4f, "next cut: one weapon comes back the other way");
        next.Saw("lr", "axe", 120, .4f);
        next.Saw("rl", "sword", 90, .22f);
        Expect(!next.RightToLeft && next.Weapon == "sword" && next.WindupSeconds == .22f, "next cut: another weapon in hand, and nothing of the one before it");
        next.Saw("lr", "knife", 60, .1f);
        next.Saw("rl", "sword", 90, .22f);
        for (int i = 0; i < 3; i++)
        {
            Expect(!next.RightToLeft && next.Weapon == "knife" && next.Arc == 60 && next.WindupSeconds == .1f, "next cut: a pair, the off hand's turn");
            next.Saw("lr", "knife", 60, .1f);
            Expect(next.RightToLeft && next.Weapon == "sword" && next.Arc == 90 && next.WindupSeconds == .22f, "next cut: a pair, the main hand's turn");
            next.Saw("rl", "sword", 90, .22f);
        }
        next.Saw("lr", "knife", 60, .1f);
        next.Dropped();
        Expect(!next.RightToLeft && next.Weapon == "knife", "next cut: one called off is still that hand's turn");

        if (failures > 0) return 1;
        Console.WriteLine("PASS melee hold: tap once, held repeat (0.7 s apart, no backlog), release stops in a recovery, completes mid wind-up, buffered tap kept, a buffered tap dropped on focus loss (shown or still in flight), recapture never attacks, resumes after a reaction; the next cut is told with the next hand's own weapon");
        return 0;
    }
}
