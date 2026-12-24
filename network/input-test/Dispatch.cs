using System;
using System.Reflection;
using System.Runtime.InteropServices;
using StaticVoid;
using UnityEngine;

partial class Dispatch
{
    [DllImport("libbridge.so")] static extern int moves();
    [DllImport("libbridge.so")] static extern int last_x();
    [DllImport("libbridge.so")] static extern int last_y();
    [DllImport("libbridge.so")] static extern int walk_count();
    [DllImport("libbridge.so")] static extern uint walk_sequence();
    [DllImport("libbridge.so")] static extern int walk_x();
    [DllImport("libbridge.so")] static extern int walk_z();
    [DllImport("libbridge.so")] static extern int shot_count();
    [DllImport("libbridge.so")] static extern uint shot_sequence();
    [DllImport("libbridge.so")] static extern int shot_x();
    [DllImport("libbridge.so")] static extern int shot_y();
    [DllImport("libbridge.so")] static extern int shot_z();
    [DllImport("libbridge.so")] static extern int use_count();
    [DllImport("libbridge.so")] static extern uint use_sequence();
    [DllImport("libbridge.so")] static extern int use_slot();
    [DllImport("libbridge.so")] static extern int use_is(string text);
    [DllImport("libbridge.so")] static extern int use_x();
    [DllImport("libbridge.so")] static extern int use_y();
    [DllImport("libbridge.so")] static extern int use_z();
    [DllImport("libbridge.so")] static extern int bash_count();
    [DllImport("libbridge.so")] static extern uint bash_sequence();
    [DllImport("libbridge.so")] static extern int bash_x();
    [DllImport("libbridge.so")] static extern int bash_z();
    [DllImport("libbridge.so")] static extern int turn_count();
    [DllImport("libbridge.so")] static extern int trade_count();
    [DllImport("libbridge.so")] static extern uint trade_sequence();
    [DllImport("libbridge.so")] static extern uint trade_n();
    [DllImport("libbridge.so")] static extern uint trade_gold();
    [DllImport("libbridge.so")] static extern int trade_is(string text);
    [DllImport("libbridge.so")] static extern int trader_is(string text);
    [DllImport("libbridge.so")] static extern int gather_count();
    [DllImport("libbridge.so")] static extern uint gather_sequence();
    [DllImport("libbridge.so")] static extern int gather_x();
    [DllImport("libbridge.so")] static extern int gather_z();
    [DllImport("libbridge.so")] static extern int block_count();
    [DllImport("libbridge.so")] static extern int block_last();
    [DllImport("libbridge.so")] static extern int block_x();
    [DllImport("libbridge.so")] static extern int block_z();
    [DllImport("libbridge.so")] static extern int swing_count();
    [DllImport("libbridge.so")] static extern uint swing_sequence();
    [DllImport("libbridge.so")] static extern int swing_x();
    [DllImport("libbridge.so")] static extern int swing_z();
    [DllImport("libbridge.so")] static extern int swing_strafe();
    [DllImport("libbridge.so")] static extern int windup_count();
    [DllImport("libbridge.so")] static extern uint windup_sequence();
    [DllImport("libbridge.so")] static extern int windup_x();
    [DllImport("libbridge.so")] static extern int windup_z();
    [DllImport("libbridge.so")] static extern int windup_strafe();
    [DllImport("libbridge.so")] static extern int release_count();
    [DllImport("libbridge.so")] static extern uint release_sequence();
    [DllImport("libbridge.so")] static extern int release_x();
    [DllImport("libbridge.so")] static extern int release_z();
    [DllImport("libbridge.so")] static extern int release_strafe();
    [DllImport("libbridge.so")] static extern int cancel_count();
    [DllImport("libbridge.so")] static extern int mount_count();
    [DllImport("libbridge.so")] static extern uint mount_sequence();
    [DllImport("libbridge.so")] static extern int dismount_count();
    [DllImport("libbridge.so")] static extern uint dismount_sequence();
    [DllImport("libbridge.so")] static extern int step_count();
    [DllImport("libbridge.so")] static extern uint step_sequence();
    [DllImport("libbridge.so")] static extern int step_x();
    [DllImport("libbridge.so")] static extern int step_z();
    [DllImport("libbridge.so")] static extern int step_act();
    static readonly StaticVoidFirstPerson player = new StaticVoidFirstPerson();
    static int failures;

    static void Call(string method) =>
        typeof(StaticVoidFirstPerson).GetMethod(method,BindingFlags.NonPublic|BindingFlags.Instance)
            .Invoke(player,null);

    static void Frame(string label,int local=0,int dx=0,int dy=0,int yaw=0,float advance=1)
    {
        int before = moves(), prior = CharacterController.moves;
        Time.time += advance;
        player.transform.localEulerAngles = new Vector3(0,yaw,0);
        Call("Update");
        bool send = dx!=0 || dy!=0;
        if (moves()-before != (send ? 1 : 0) || CharacterController.moves-prior != local ||
            (send && (last_x()!=dx || last_y()!=dy)))
        {
            failures++;
            Console.WriteLine("FAIL "+label+": intents="+(moves()-before)+" local="+(CharacterController.moves-prior));
        }
        else Console.WriteLine("PASS "+label);
    }

    static double Field(string name) =>
        (double)typeof(StaticVoidFirstPerson).GetField(name,BindingFlags.NonPublic|BindingFlags.Instance).GetValue(player);

    static void Check(string label,bool ok,string detail="")
    {
        if (!ok) { failures++; Console.WriteLine("FAIL "+label+" "+detail); }
        else Console.WriteLine("PASS "+label);
    }

    // One 50 ms frame of continuous walking: at most one walk input, never a
    // cardinal step or a local controller move.
    static void Walk(string label,int yaw,uint sequence=0,int mx=0,int mz=0)
    {
        int before = walk_count(), steps = moves(), ticks = step_count(), prior = CharacterController.moves;
        Time.time += .05f;
        Time.deltaTime = .05f;
        player.transform.localEulerAngles = new Vector3(0,yaw,0);
        Call("Update");
        bool send = sequence != 0;
        Check(label, walk_count()-before == (send ? 1 : 0) && moves() == steps && step_count() == ticks && CharacterController.moves == prior &&
            (!send || (walk_sequence()==sequence && walk_x()==mx && walk_z()==mz)),
            "walks="+(walk_count()-before)+" seq="+walk_sequence()+" m="+walk_x()+","+walk_z());
    }

    // One 50 ms frame that must send one stepIntent tick with these act bits.
    static void Step(string label,int yaw,uint sequence,int mx,int mz,int act)
    {
        int before = step_count(), walks = walk_count();
        Time.time += .05f;
        Time.deltaTime = .05f;
        player.transform.localEulerAngles = new Vector3(0,yaw,0);
        Call("Update");
        Check(label, step_count()-before == 1 && walk_count() == walks && step_sequence() == sequence &&
            step_x() == mx && step_z() == mz && step_act() == act,
            "steps="+(step_count()-before)+" seq="+step_sequence()+" m="+step_x()+","+step_z()+" act="+step_act());
    }

    static StaticVoidMotionFrame Row(StaticVoidRoomSession session,double x,double z,uint sequence,uint jump=0) =>
        new StaticVoidMotionFrame { roomId = session.roomId, rows = new[] {
            new StaticVoidMotionState { identity = "other", roomId = session.roomId, x = 9, z = 9 },
            new StaticVoidMotionState { identity = session.Identity, roomId = session.roomId, x = x, z = z, sequence = sequence, jump = jump } } };

    static void Main()
    {
        Call("Awake");
        Frame("offline preview",local:1);
        var session = player.session = new StaticVoidRoomSession();
        Frame("unconfigured session",local:1);
        foreach (var uri in new[]{"wss://host.invalid","ws://192.168.1.2:3000"}) {
            session = player.session = new StaticVoidRoomSession {databaseUri=uri};
            Frame(uri+" pending");
            // Simulate an admitted transport callback, not address validation.
            session.StaticVoidSession_OnConnected("{\"identity\":\"me\"}");
            Input.mouseY = 3;
            Frame(uri+" connected",dx:-1,yaw:270);
            if (player.transform.localEulerAngles.x == 0) throw new Exception("missing pitch");
            Input.mouseY = 0;
            player.ResetNetworkInput();
            Frame(uri+" fresh input",dy:1,advance:.01f);
            if (player.transform.localEulerAngles.x != 0) throw new Exception("inherited pitch");

            // The server reports where this player stands between cells:
            // walking replaces cardinal steps, in 50 ms ticks facing west.
            session.world = new StreamedWorld();
            // A shot goes out with its aim scaled so the longest axis is 1000000.
            int shotsBefore = shot_count();
            session.SendShoot(7, new Vector3(0, .5f, -2));
            Check(uri+" shoots", shot_count()-shotsBefore == 1 && shot_sequence() == 7 &&
                shot_x() == 0 && shot_y() == 250000 && shot_z() == -1000000,
                "shots="+(shot_count()-shotsBefore)+" aim="+shot_x()+","+shot_y()+","+shot_z());
            session.SendShoot(8, new Vector3(0, 0, 0));
            session.SendShoot(0, new Vector3(1, 0, 0));
            Check(uri+" no shot without aim or number", shot_count()-shotsBefore == 1, "shots="+(shot_count()-shotsBefore));
            session.ApplyShots(new StaticVoidShotFrame { roomId = "elsewhere", rows = new[] { new StaticVoidShotState { id = "1" } } });
            Check(uri+" ignores another room's shots", session.Shots.Length == 0);
            session.ApplyShots(new StaticVoidShotFrame { roomId = session.roomId, rows = new[] { new StaticVoidShotState { id = "1" } } });
            Check(uri+" keeps the room's shots", session.Shots.Length == 1);
            // A quick slot's item goes out by its own id, with an aim like a shot's.
            int usesBefore = use_count();
            session.SendUse(17, 2, "i#5", new Vector3(0, .5f, -2));
            Check(uri+" uses the item in a quick slot", use_count()-usesBefore == 1 && use_sequence() == 17 && use_slot() == 2 && use_is("i#5") == 1 &&
                use_x() == 0 && use_y() == 250000 && use_z() == -1000000, "uses="+(use_count()-usesBefore)+" aim="+use_x()+","+use_y()+","+use_z());
            session.SendUse(18, 2, "", Vector3.forward);
            Check(uri+" uses nothing from an empty slot", use_count()-usesBefore == 1);
            // A bash goes out flat, its facing scaled so the longer axis is 1000000;
            // with no facing it still goes (anything in reach counts).
            int bashesBefore = bash_count();
            session.SendBash(9, new Vector3(2, 5, -1));
            Check(uri+" bashes", bash_count()-bashesBefore == 1 && bash_sequence() == 9 &&
                bash_x() == 1000000 && bash_z() == -500000, "bashes="+(bash_count()-bashesBefore)+" aim="+bash_x()+","+bash_z());
            session.SendBash(10, Vector3.up);
            Check(uri+" bash without facing", bash_count()-bashesBefore == 2 && bash_x() == 0 && bash_z() == 0);
            session.SendBash(0, Vector3.forward);
            Check(uri+" no bash without a number", bash_count()-bashesBefore == 2);
            // So does a stroke at a tree, a mine or a deposit.
            int gathersBefore = gather_count();
            session.SendGather(12, new Vector3(-1, -3, 4));
            Check(uri+" gathers", gather_count()-gathersBefore == 1 && gather_sequence() == 12 &&
                gather_x() == -250000 && gather_z() == 1000000, "gathers="+(gather_count()-gathersBefore)+" aim="+gather_x()+","+gather_z());
            session.SendGather(0, Vector3.forward);
            Check(uri+" gathers nothing without a number", gather_count()-gathersBefore == 1);
            // Turning to somebody to deal with, a line taken up as it was shown, and turning away.
            int turnsBefore = turn_count(), tradesBefore = trade_count();
            session.SendTradeWith(13, "alpha/ember#7");
            Check(uri+" turns to a trader", turn_count()-turnsBefore == 1 && trade_sequence() == 13 && trader_is("alpha/ember#7") == 1);
            session.SendTrade(14, new StaticVoidTradeLine { side = "sell", what = "wood", n = 10, gold = 19 });
            Check(uri+" sells", trade_count()-tradesBefore == 1 && trade_sequence() == 14 && trade_is("sell wood") == 1 && trade_n() == 10 && trade_gold() == 19);
            session.SendTrade(15, new StaticVoidTradeLine { side = "sell", what = "wood" });
            session.SendTrade(0, new StaticVoidTradeLine { side = "sell", what = "wood", n = 10 });
            Check(uri+" deals in nothing without how many or a number", trade_count()-tradesBefore == 1);
            session.SendTradeWith(16, "");
            Check(uri+" turns away", turn_count()-turnsBefore == 2 && trader_is("") == 1);
            // A swing goes out like a bash, with the strafe as -1, 0 or 1.
            int swingsBefore = swing_count();
            session.SendSwing(11, new Vector3(-4, 3, 2), -7);
            Check(uri+" swings", swing_count()-swingsBefore == 1 && swing_sequence() == 11 && swing_x() == -1000000 &&
                swing_z() == 500000 && swing_strafe() == -1, "swings="+(swing_count()-swingsBefore)+" aim="+swing_x()+","+swing_z()+" strafe="+swing_strafe());
            session.SendSwing(12, Vector3.forward, 0);
            Check(uri+" swing forward", swing_count()-swingsBefore == 2 && swing_x() == 0 && swing_z() == 1000000 && swing_strafe() == 0);
            session.SendSwing(0, Vector3.forward, 1);
            Check(uri+" no swing without a number", swing_count()-swingsBefore == 2);
            session.ApplySwings(new StaticVoidSwingFrame { roomId = "elsewhere", rows = new[] { new StaticVoidSwing { identity = "x", seq = 1 } } });
            Check(uri+" ignores another room's swings", session.Swings.Length == 0);
            session.ApplySwings(new StaticVoidSwingFrame { roomId = session.roomId, rows = new[] {
                new StaticVoidSwing { identity = "x", seq = 3, side = "lr", arc = 100, stop = 40, reason = "pierce" } } });
            Check(uri+" keeps the room's swings", session.Swings.Length == 1 && session.Swings[0].side == "lr" && session.Swings[0].seq == 3);
            // Telegraphed melee: the press winds up (numbered, flat aim, strafe
            // as a sign), the release commits it, and a cancel drops it.
            int windupsBefore = windup_count(), releasesBefore = release_count(), cancelsBefore = cancel_count();
            uint sentWindUp = 0; int sentCancel = 0;
            Action<uint> onWindUp = seq => sentWindUp = seq; Action onCancel = () => sentCancel++;
            session.WindUpSent += onWindUp; session.CancelSent += onCancel;
            session.SendWindUp(13, new Vector3(2, 9, 4), 5);
            Check(uri+" winds up", windup_count()-windupsBefore == 1 && windup_sequence() == 13 && windup_x() == 500000 &&
                windup_z() == 1000000 && windup_strafe() == 1 && sentWindUp == 13, "aim="+windup_x()+","+windup_z()+" strafe="+windup_strafe());
            session.SendWindUp(0, Vector3.forward, 0);
            Check(uri+" no wind-up without a number", windup_count()-windupsBefore == 1 && sentWindUp == 13);
            session.SendReleaseAttack(13, new Vector3(-1, 0, 0), -3);
            Check(uri+" releases", release_count()-releasesBefore == 1 && release_sequence() == 13 && release_x() == -1000000 &&
                release_z() == 0 && release_strafe() == -1);
            session.SendCancelAttack();
            Check(uri+" cancels", cancel_count()-cancelsBefore == 1 && sentCancel == 1);
            session.WindUpSent -= onWindUp; session.CancelSent -= onCancel;
            Check(uri+" no attack rows yet", session.Attacks.Length == 0 && !session.AttacksSeen);
            session.ApplyAttacks(new StaticVoidAttackFrame { roomId = "elsewhere", rows = new[] { new StaticVoidAttack { key = "x", seq = 1 } } });
            Check(uri+" ignores another room's attacks", session.Attacks.Length == 0 && !session.AttacksSeen);
            session.ApplyAttacks(new StaticVoidAttackFrame { roomId = session.roomId, initial = true, rows = new StaticVoidAttack[0] });
            Check(uri+" an empty first frame shows the server has attacks", session.AttacksSeen);
            session.ApplyAttacks(new StaticVoidAttackFrame { roomId = session.roomId, rows = new[] {
                new StaticVoidAttack { key = "creature:"+session.roomId, target = "creature", who = session.roomId, seq = 2, phase = "windup", windup = 600000, delay = 0, side = "rl", arc = 120 } } });
            Check(uri+" keeps the room's attacks", session.Attacks.Length == 1 && session.Attacks[0].phase == "windup" && session.Attacks[0].windup == 600000);
            int gearFrames = 0; Action<StaticVoidGearFrame> onGear = f => gearFrames++;
            session.GearChanged += onGear;
            session.ApplyGear(new StaticVoidGearFrame { roomId = "elsewhere", rows = new[] { new StaticVoidGear { key = "x", seq = 1 } } });
            Check(uri+" ignores another room's gear", session.Gear.Length == 0 && gearFrames == 0);
            session.ApplyGear(new StaticVoidGearFrame { roomId = session.roomId, rows = new[] {
                new StaticVoidGear { key = "npc:n", target = "npc", who = "n", seq = 3, kind = "draw", item = "sword", takes = 300000 } } });
            Check(uri+" keeps the room's gear changes", session.Gear.Length == 1 && session.Gear[0].item == "sword" && session.Gear[0].takes == 300000 && gearFrames == 1);
            session.GearChanged -= onGear;
            string blows = ""; Action<BlowEvent> onBlow = b => blows += b.part + " " + b.stage + b.outcome + ";";
            session.Blows.Mine += onBlow;
            Func<string, bool, string, StaticVoidBlowFrame> blow = (room, initial, outcome) => new StaticVoidBlowFrame { roomId = room, initial = initial, rows = new[] {
                new StaticVoidBlow { id = "k/1", target = "player", who = session.Identity, seq = initial ? 1u : 3u, part = "off", weapon = "dagger", outcome = outcome } } };
            session.ApplyBlows(blow(session.roomId, true, "hit")); session.ApplyBlows(blow("elsewhere", false, ""));
            Check(uri+" no cue for what stood in the room, nor for another room's", blows == "", blows);
            session.ApplyBlows(blow(session.roomId, false, "")); session.ApplyBlows(blow(session.roomId, false, "")); session.ApplyBlows(blow(session.roomId, false, "miss"));
            Check(uri+" one cue for this player's own blow, and one for how it went", blows == "off begun;off endedmiss;", blows);
            session.Blows.Mine -= onBlow;
            StaticVoidMeleeTiming timing;
            Check(uri+" no swing timings yet", session.MeleeTimings.Length == 0 && !session.TryMeleeTiming("sword", out timing));
            session.ApplyMeleeTimings(new StaticVoidMeleeTimingFrame { rows = new[] {
                new StaticVoidMeleeTiming { weapon = "sword", windup = 200000, active = 90000, recovery = 330000 },
                new StaticVoidMeleeTiming { weapon = "*", windup = 0, active = 0, recovery = 600000 },
                new StaticVoidMeleeTiming { weapon = "", windup = 600000, active = 110000, recovery = 0 } } });
            Check(uri+" a weapon's own swing timing", session.TryMeleeTiming("sword", out timing) && timing.active == 90000
                && Math.Abs(timing.ActiveSeconds - .09f) < 1e-6 && Math.Abs(timing.WindupSeconds - .2f) < 1e-6 && Math.Abs(timing.RecoverySeconds - .33f) < 1e-6);
            Check(uri+" an untimed weapon takes the default", session.TryMeleeTiming("club", out timing) && timing.weapon == "*" && timing.recovery == 600000);
            Check(uri+" the creature's timing", session.TryMeleeTiming("", out timing) && timing.windup == 600000 && timing.active == 110000);
            int blocksBefore = block_count();
            session.SetBlocking(true);
            Check(uri+" raises a block", block_count()-blocksBefore == 1 && block_last() == 1);
            session.SetBlocking(false);
            Check(uri+" lowers a block", block_count()-blocksBefore == 2 && block_last() == 0);
            session.SetBlocking(true, Vector3.forward);
            Check(uri+" raises facing forward", block_count()-blocksBefore == 3 && block_last() == 1 && block_x() == 0 && block_z() == 1000000);
            session.SetBlocking(false);
            // A held guard: raised once, the facing again only after a turn,
            // and again while held if the server shows it lowered.
            blocksBefore = block_count();
            Time.unscaledTime = 100f;
            session.HoldGuard(true, Vector3.forward);
            Check(uri+" a held guard raises", block_count()-blocksBefore == 1 && block_last() == 1 && block_z() == 1000000);
            Time.unscaledTime = 100.05f;
            session.HoldGuard(true, Vector3.forward);
            Check(uri+" held, nothing new to send", block_count()-blocksBefore == 1);
            Time.unscaledTime = 100.2f;
            session.HoldGuard(true, Vector3.right);
            Check(uri+" turning sends the new facing", block_count()-blocksBefore == 2 && block_x() == 1000000 && block_z() == 0);
            Time.unscaledTime = 100.6f;
            session.HoldGuard(true, Vector3.right);
            Check(uri+" asks again while the server shows it lowered", block_count()-blocksBefore == 3 && block_last() == 1);
            session.HoldGuard(false, Vector3.right);
            Check(uri+" letting go lowers it", block_count()-blocksBefore == 4 && block_last() == 0);
            session.HoldGuard(false, Vector3.right);
            Check(uri+" and only once", block_count()-blocksBefore == 4);
            session.ApplyBlocks(new StaticVoidBlockFrame { roomId = "elsewhere", rows = new[] { new StaticVoidBlock { identity = "x", seq = 1 } } });
            Check(uri+" ignores another room's blocks", session.Blocks.Length == 0);
            session.ApplyBlocks(new StaticVoidBlockFrame { roomId = session.roomId, rows = new[] {
                new StaticVoidBlock { identity = "x", seq = 2, by = "y", cause = "swing", swing = 7 } } });
            Check(uri+" keeps the room's blocks", session.Blocks.Length == 1 && session.Blocks[0].swing == 7 && session.Blocks[0].seq == 2);
            session.ApplyStrikes(new StaticVoidStrikeFrame { roomId = "elsewhere", rows = new[] { new StaticVoidStrike { by = "x", swing = 1 } } });
            Check(uri+" ignores another room's strikes", session.Strikes.Length == 0);
            session.ApplyStrikes(new StaticVoidStrikeFrame { roomId = session.roomId, rows = new[] {
                new StaticVoidStrike { by = "y", swing = 7, place = 0, target = "creature", outcome = "kill", y = 2.5 } } });
            Check(uri+" keeps the room's strikes", session.Strikes.Length == 1 && session.Strikes[0].swing == 7 && session.Strikes[0].outcome == "kill" && session.Strikes[0].y == 2.5);
            session.ApplyHits(new StaticVoidHitFrame { roomId = "elsewhere", rows = new[] { new StaticVoidHitState { target = "creature", who = "x" } } });
            Check(uri+" ignores another room's hits", session.Hits.Length == 0);
            session.ApplyHits(new StaticVoidHitFrame { roomId = session.roomId, rows = new[] {
                new StaticVoidHitState { target = "creature", who = session.roomId, state = "stagger", seq = 2 } } });
            Check(uri+" keeps the room's hits", session.TryHit("creature", session.roomId, out var hit) && hit.state == "stagger" && hit.seq == 2 &&
                !session.TryHit("player", session.roomId, out _));
            session.ApplyMotion(Row(session,.25,0,0));
            Walk(uri+" walk west",yaw:270,sequence:1,mx:-1000,mz:0);
            Walk(uri+" keep walking",yaw:270,sequence:2,mx:-1000,mz:0);
            Check(uri+" predicted two ticks", Field("x") == StaticVoidWalk.Quantize(StaticVoidWalk.Quantize(.25 - .2) - .2), "x="+Field("x"));
            var predicted = Field("x");
            // The server applied the first input only: replay the second.
            session.ApplyMotion(Row(session,StaticVoidWalk.Quantize(.25 - .2),0,1));
            Call("Follow");
            Check(uri+" replays unapplied input", Field("x") == predicted && Field("offsetX") == 0, "x="+Field("x"));
            // The server put us a little further on: fold the difference into
            // the view instead of snapping.
            session.ApplyMotion(Row(session,-.1,0,2));
            Call("Follow");
            Check(uri+" small correction fades", Field("x") == -.1 && Math.Abs(Field("offsetX") - (predicted + .1)) < 1e-9, "offset="+Field("offsetX"));
            Input.horizontal = 1;
            Walk(uri+" diagonal is normalized",yaw:0,sequence:3,mx:707,mz:707);
            Input.horizontal = 0;
            Input.vertical = 0;
            // One more tick tells the server that it stands, so that crouch pressed later slides nowhere; then nothing.
            Step(uri+" stops mid-cell",yaw:0,sequence:4,mx:0,mz:0,act:0);
            Walk(uri+" and stands without a word",yaw:0);
            Input.vertical = 1;
            for (uint s = 5; s < 31; s++) Walk(uri+" toward the wall "+s,yaw:270,sequence:s,mx:-1000,mz:0);
            Check(uri+" stops at the wall face", Math.Abs(Field("x") - (-2.5 + StaticVoidWalk.Radius)) < 1e-3, "x="+Field("x"));
            // A jump (new world, recovery) snaps; a new join renumbers.
            session.ApplyMotion(Row(session,20,20,30,1));
            Call("Follow");
            Check(uri+" jump snaps", Field("x") == 20 && Field("offsetX") == 0, "x="+Field("x"));
            Walk(uri+" numbering continues after a jump",yaw:0,sequence:31,mx:0,mz:1000);
            // A knockdown on this player: the server takes inputs without
            // moving them, so the client drops what it predicted, sends
            // nothing while the key is held, and walks on once it ends. A
            // room's first frame only sets where things stand.
            Func<uint,bool,StaticVoidHitFrame> downed = (seq,initial) => new StaticVoidHitFrame { roomId = session.roomId, initial = initial,
                rows = new[] { new StaticVoidHitState { target = "player", who = session.Identity, state = "knockdown", seq = seq, duration = 300000 } } };
            session.ApplyHits(downed(1,true));
            Check(uri+" an old knockdown is not a new one", !session.KnockedDown);
            session.ApplyHits(downed(1,false));
            Check(uri+" the same knockdown again is not a new one", !session.KnockedDown);
            session.ApplyHits(downed(2,false));
            Check(uri+" knocked down", session.KnockedDown);
            Walk(uri+" knocked down: held keys send nothing",yaw:0);
            Check(uri+" knockdown drops predicted steps", Field("z") == 20 && Field("x") == 20, "z="+Field("z"));
            session.ApplyMotion(Row(session,20,20,31,1));
            Call("Follow");
            Walk(uri+" still knocked down",yaw:0);
            Check(uri+" no pull back during a knockdown", Field("z") == 20, "z="+Field("z"));
            Time.time += .3f;
            Check(uri+" knockdown ends", !session.KnockedDown);
            Walk(uri+" held keys walk on after a knockdown",yaw:0,sequence:32,mx:0,mz:1000);
            session.ApplyMotion(Row(session,0,0,0));
            Walk(uri+" a new join numbers from one",yaw:0,sequence:1,mx:0,mz:1000);
            Edge(uri, session);
            Moves(uri,session);
            Sprint(uri, session);
            Rush(uri, session);
            Wallrun(uri, session);
            Feather(uri, session);
            Loading(uri, session);
            Vault(uri, session);
            Skid(uri, session);
            WallLean(uri);
            player.session = session;
            Ride(uri, session);
            session.Disconnect();
            Check(uri+" disconnect forgets the sprint", !session.CanSprint);
            Check(uri+" disconnect forgets the wallrun", !session.CanWallrun);
            Check(uri+" disconnect forgets feathering", session.FeatherRule.seconds == 0);
            Check(uri+" disconnect forgets what a fall takes", session.FallRule.damage == 0 && session.FallRule.Takes(20) == 0);
            Check(uri+" disconnect forgets what is loaded", !session.TryLoading(out _) && session.LadenPart(true) == 0);
            Check(uri+" disconnect forgets the ridables", session.Ridables.Length == 0 && !session.TryRidableKind("steed", out _));
            Frame(uri+" disconnected");
            Walk(uri+" no walking after disconnect",yaw:0);
            Check(uri+" disconnect clears shots", session.Shots.Length == 0);
            Check(uri+" disconnect clears hits", session.Hits.Length == 0);
            Check(uri+" disconnect clears swings", session.Swings.Length == 0);
            Check(uri+" disconnect clears strikes", session.Strikes.Length == 0);
            Check(uri+" disconnect clears attacks", session.Attacks.Length == 0 && !session.AttacksSeen);
            Check(uri+" and gear changes", session.Gear.Length == 0);
            Time.deltaTime = .016f;
        }
        Corners();
        Addresses();
        Environment.ExitCode = failures == 0 ? 0 : 1;
    }

    // Crouched half over a floor's edge with a low ceiling beyond it, where
    // nobody could stand: the server's row stands on that floor, and so does
    // this client, both when it takes the row whole and when a knockdown lands.
    static void Edge(string uri,StaticVoidRoomSession session)
    {
        var world = session.world;
        var floor = new WalkColumn { Base = 0, Spans = new[] { new WalkSpan { Lo = 2.75, Hi = 3 } } };
        var ceiling = new WalkColumn { Base = 0, Spans = new[] { new WalkSpan { Lo = 4.1, Hi = 4.35 } } };
        session.world = new StreamedWorld { tower = (x, z) => x <= 0 ? floor : ceiling };
        foreach (var crouch in new[] { true, false }) {
            string who = crouch ? " crouched" : " with no room to stand";
            double feet = crouch ? 3 : 0;
            Func<uint,StaticVoidMotionFrame> row = jump => {
                var frame = Row(session,.6,0,1,jump);
                frame.rows[1].y = 3;
                frame.rows[1].crouch = crouch;
                return frame;
            };
            session.ApplyMotion(row(5));
            player.ResetNetworkInput();
            Call("Follow");
            Check(uri+" snaps to a floor's edge"+who, Field("x") == .6 && Field("y") == feet, "y="+Field("y"));
            typeof(StaticVoidFirstPerson).GetField("y",BindingFlags.NonPublic|BindingFlags.Instance).SetValue(player,3.5);
            typeof(StaticVoidFirstPerson).GetField("seenKnockdown",BindingFlags.NonPublic|BindingFlags.Instance).SetValue(player,-1);
            Call("KnockdownOnset");
            Check(uri+" knocked down at a floor's edge"+who, Field("y") == feet && Field("offsetY") == 3.5 - feet, "y="+Field("y"));
        }
        session.world = world;
        player.ResetNetworkInput();
        session.ApplyMotion(Row(session,0,0,0));
        Walk(uri+" walks on in the open",yaw:0,sequence:1,mx:0,mz:1000);
    }

    // What is told of how this player moves (StaticVoidMovementSounds): every
    // tick with how far it went, a correction as going nowhere, and being put
    // somewhere as that. Leaves one walked tick (sequence 1) sent.
    static void Moves(string uri,StaticVoidRoomSession session)
    {
        var told = new System.Collections.Generic.List<string>();
        StaticVoidMovementState last = default(StaticVoidMovementState);
        Action<StaticVoidMovementState,double,bool> onMoved = (at, distance, fresh) => { last = at; told.Add(fresh ? "put" : distance == 0 ? "stays" : distance.ToString("0.0", System.Globalization.CultureInfo.InvariantCulture)); };
        Func<string> all = () => { var s = string.Join(" ", told.ToArray()); told.Clear(); return s; };
        session.OwnMoved += onMoved;
        player.ResetNetworkInput();
        session.ApplyMotion(Row(session,5,5,0,60));
        Walk(uri+" walks, telling",yaw:0,sequence:1,mx:0,mz:1000);
        string said = all();
        Check(uri+" tells where it is put, then each tick", said == "put 0.2" && last.x == 5 && last.z == Field("z"), said);
        session.ApplyMotion(Row(session,5,5.1,1,60));
        Call("Follow");
        said = all();
        Check(uri+" tells a correction as no distance", said == "stays" && last.z == Field("z"), said);
        Input.held.Add(KeyCode.Space);
        typeof(StaticVoidFirstPerson).GetField("jumpPressed",BindingFlags.NonPublic|BindingFlags.Instance).SetValue(player,true);
        Step(uri+" jumps, telling",yaw:0,sequence:2,mx:0,mz:1000,act:StaticVoidWalk.Jump | StaticVoidWalk.Hold);
        Input.held.Clear();
        said = all();
        Check(uri+" tells the takeoff", said == "0.2" && last.vy > 6 && last.y > 0, said+" vy="+last.vy);
        session.ApplyMotion(Row(session,0,0,0,61));
        Call("Follow");
        Check(uri+" tells being put elsewhere", all() == "put" && last.x == 0 && last.vy == 0);
        session.OwnMoved -= onMoved;
        // Jump pressed in a hang toward +x says which way they look: out, along it either way, or at it with nothing more.
        var asked = new[] { 0, 0 };
        var above = false;
        Action<string,int,int,bool> hangs = (label, yaw, act, press) => {
            var hang = Row(session,5,5,0,62);
            hang.rows[1].y = 1.2; hang.rows[1].grip = 10;
            player.ResetNetworkInput();
            session.ApplyMotion(hang);
            Input.held.Add(KeyCode.Space);
            typeof(StaticVoidFirstPerson).GetField("jumpPressed",BindingFlags.NonPublic|BindingFlags.Instance).SetValue(player,press);
            typeof(StaticVoidFirstPerson).GetField("pitch",BindingFlags.NonPublic|BindingFlags.Instance).SetValue(player,above ? -60f : 0f);
            Step(uri+" hanging, "+label,yaw:yaw,sequence:1,mx:asked[0],mz:asked[1],act:act);
            Input.held.Clear();
        };
        float forward = Input.vertical; Input.vertical = 0;
        // The same with keys held to go some way: it goes by that, by whichever keys.
        Action<string,int,float,float,int,int,int> goes = (label, yaw, keyX, keyZ, mx, mz, looks) => {
            asked = new[] { mx, mz }; Input.horizontal = keyX; Input.vertical = keyZ;
            hangs(label,yaw,StaticVoidWalk.Jump | StaticVoidWalk.Hold | looks,true);
            asked = new[] { 0, 0 }; Input.horizontal = Input.vertical = 0;
        };
        hangs("jump facing the ledge",90,StaticVoidWalk.Jump | StaticVoidWalk.Hold,true);
        hangs("jump looking along it",0,StaticVoidWalk.Jump | StaticVoidWalk.Hold | StaticVoidWalk.Plus,true);
        hangs("jump looking along it the other way",180,StaticVoidWalk.Jump | StaticVoidWalk.Hold | StaticVoidWalk.Minus,true);
        hangs("jump half toward it",50,StaticVoidWalk.Jump | StaticVoidWalk.Hold,true);
        hangs("jump facing away",270,StaticVoidWalk.Jump | StaticVoidWalk.Hold | StaticVoidWalk.Away,true);
        hangs("jump half away",230,StaticVoidWalk.Jump | StaticVoidWalk.Hold | StaticVoidWalk.Away,true);
        hangs("jump more along it than away",200,StaticVoidWalk.Jump | StaticVoidWalk.Hold | StaticVoidWalk.Minus,true);
        hangs("jump only held facing away",270,StaticVoidWalk.Hold,false);
        goes("jump strafing left, facing the ledge",90,-1,0,0,1000,StaticVoidWalk.Plus);
        goes("jump strafing right, facing the ledge",90,1,0,0,-1000,StaticVoidWalk.Minus);
        goes("jump strafing left, facing away",270,-1,0,0,-1000,StaticVoidWalk.Minus);
        goes("jump strafing right, facing away",270,1,0,0,1000,StaticVoidWalk.Plus);
        goes("jump going forward, looking along it",0,0,1,0,1000,StaticVoidWalk.Plus);
        goes("jump going forward, looking along it the other way",180,0,1,0,-1000,StaticVoidWalk.Minus);
        goes("jump going forward, facing the ledge",90,0,1,1000,0,0);
        goes("jump going forward, facing away",270,0,1,-1000,0,StaticVoidWalk.Away);
        goes("jump going back, facing the ledge",90,0,-1,-1000,0,StaticVoidWalk.Away);
        goes("jump strafing into the ledge, looking along it",0,1,0,1000,0,0);
        // Looking up is up, forward too, but for whoever strafes.
        above = true;
        hangs("jump looking up, turned along it",0,StaticVoidWalk.Jump | StaticVoidWalk.Hold,true);
        goes("jump going forward, looking up along it",0,0,1,0,1000,0);
        goes("jump strafing left, looking up at the ledge",90,-1,0,0,1000,StaticVoidWalk.Plus);
        above = false;
        Input.vertical = forward;
        player.ResetNetworkInput();
        session.ApplyMotion(Row(session,0,0,0));
        Walk(uri+" walks on after it",yaw:0,sequence:1,mx:0,mz:1000);
    }

    // Holding Shift, facing north, with one walked tick (sequence 1) sent so far.
    static void Sprint(string uri,StaticVoidRoomSession session)
    {
        double speed = 6;
        Input.held.Add(KeyCode.LeftShift);
        Walk(uri+" an older server is never sent a sprint",yaw:0,sequence:2,mx:0,mz:1000);
        session.ApplySprint(new StaticVoidSprintFrame { rows = new StaticVoidSprintRule[0] });
        Check(uri+" no row, no sprint", !session.CanSprint);
        session.ApplySprint(new StaticVoidSprintFrame { rows = new[] { new StaticVoidSprintRule { speed = speed, recovery = 350000 } } });
        Check(uri+" the server's sprint", session.CanSprint && !session.Winded && Math.Abs(session.SprintRule.RecoverySeconds - .35f) < 1e-6);
        Time.unscaledTime = 200f;
        session.HoldGuard(true, Vector3.forward);
        // Each tick says so and is predicted at the server's speed.
        double z = Field("z");
        Step(uri+" sprints",yaw:0,sequence:3,mx:0,mz:1000,act:StaticVoidWalk.Sprint);
        Check(uri+" at the sprint's speed", Math.Abs(Field("z") - z - speed * StaticVoidWalk.TickSeconds) < 1e-3, "z="+(Field("z")-z));
        Input.held.Remove(KeyCode.LeftShift); Input.held.Add(KeyCode.RightShift);
        Step(uri+" either Shift",yaw:0,sequence:4,mx:0,mz:1000,act:StaticVoidWalk.Sprint);
        // The server has applied the first of the two: the second is replayed alike.
        z = Field("z");
        session.ApplyMotion(Row(session,Field("x"),StaticVoidWalk.Quantize(z - speed * StaticVoidWalk.TickSeconds),3));
        Call("Follow");
        Check(uri+" replays a sprinting tick", Math.Abs(Field("z") - z) < 1e-3, "z="+Field("z"));
        // No attack leaves while it lasts, nor anything that plays one.
        int sent = windup_count()+swing_count()+shot_count()+bash_count(), blocks = block_count(), told = 0;
        Action<uint> onWindUp = _ => told++;
        session.WindUpSent += onWindUp;
        Action attack = () => {
            session.SendWindUp(20, Vector3.forward, 0); session.SendSwing(20, Vector3.forward, 0);
            session.SendShoot(20, Vector3.forward); session.SendBash(20, Vector3.forward);
        };
        Func<int> attacks = () => windup_count()+swing_count()+shot_count()+bash_count()-sent;
        attack(); session.SendActionIntent(20, 0);
        session.HoldGuard(true, Vector3.forward); session.SetBlocking(true, Vector3.forward);
        Check(uri+" no attack or guard while sprinting", session.Winded && attacks() == 0 && told == 0 && block_count() == blocks);
        // Let go: walking on at once, still recovering, and then not.
        Input.held.Clear();
        for (uint s = 5; s < 11; s++) {
            Walk(uri+" walks on after a sprint "+s,yaw:0,sequence:s,mx:0,mz:1000);
            attack(); session.HoldGuard(true, Vector3.forward);
        }
        Check(uri+" recovering for the server's time", session.Winded && attacks() == 0 && told == 0 && block_count() == blocks);
        Time.time += .15f;
        Check(uri+" recovered", !session.Winded);
        attack();
        Check(uri+" attacks again", attacks() == 4 && told == 1, "sent="+attacks()+" told="+told);
        session.HoldGuard(true, Vector3.forward);
        Check(uri+" a guard still held goes up again", block_count()-blocks == 1 && block_last() == 1);
        session.HoldGuard(false, Vector3.forward);
        session.WindUpSent -= onWindUp;
        // Standing still, or crouching, the key does nothing.
        Input.held.Add(KeyCode.LeftShift);
        Input.vertical = 0;
        // One tick says that the walk is over.
        Step(uri+" stands with Shift held",yaw:0,sequence:11,mx:0,mz:0,act:0);
        Walk(uri+" standing with Shift held sends nothing",yaw:0);
        Input.vertical = 1;
        Input.held.Add(KeyCode.C);
        player.ResetNetworkInput();
        session.ApplyMotion(Row(session,0,0,0));
        Step(uri+" crouching wins over it",yaw:0,sequence:1,mx:0,mz:1000,act:StaticVoidWalk.Duck);
        Check(uri+" and is no sprint", !session.Winded && Low());
        Step(uri+" nor asked for from then on",yaw:0,sequence:2,mx:0,mz:1000,act:StaticVoidWalk.Duck);
        Check(uri+" while it is crouched", !session.Winded && Low());
        // Crouching is for the ground: in the air both keys go out, and it sprints on standing up, as the server has it.
        var falls = Row(session,0,0,1,1); falls.rows[1].y = .5; falls.rows[1].vy = -1;
        player.ResetNetworkInput();
        session.ApplyMotion(falls);
        uint next = 1;
        do {
            Step(uri+" but not in the air",yaw:0,sequence:++next,mx:0,mz:1000,act:StaticVoidWalk.Sprint | StaticVoidWalk.Duck);
            Check(uri+" where nobody crouches", Low() == (Field("vy") == 0) && session.Winded, "y="+Field("y")+" vy="+Field("vy"));
        } while (Field("vy") != 0 && next < 20);
        Check(uri+" it came down", next > 3 && next < 20, "ticks="+next);
        Step(uri+" down again it wins",yaw:0,sequence:++next,mx:0,mz:1000,act:StaticVoidWalk.Duck);
        Check(uri+" and is crouched", Low());
        Input.held.Clear();
    }

    // A sprint that builds up speed and loses some in a turn: each tick is
    // predicted as the server runs it (StaticVoidBodies.Run, WalkParity.cs), in
    // one go or replayed from the pace and heading its row tells.
    static void Rush(string uri,StaticVoidRoomSession session)
    {
        var world = session.world;
        session.world = new StreamedWorld();
        var rule = new StaticVoidSprintRule { speed = 6, recovery = 350000, builds = true, sprint = 1, turnRate = 15 };
        // The server's own body, and what it does with a tick.
        var body = new StaticVoidBodies.Walker();
        SprintSkills skills = null;
        Action<int,int,int> does = (mx, mz, act) => body = StaticVoidBodies.Run(body, mx, mz, act, 6 * StaticVoidWalk.TickSeconds, skills, (at, bits, step, gx, gz) => {
            StaticVoidWalk.Move(ref at.x, ref at.z, ref at.y, ref at.vy, ref at.crouch, ref at.grip, ref at.wallran, ref at.kick, ref at.ride, ref at.feathered, gx, gz, bits, (x, z) => x == -3, (x, z) => null, true, step, null, null, 0);
            return at;
        });
        Func<uint,StaticVoidMotionFrame> row = sequence => {
            var frame = Row(session,body.x,body.z,sequence,40);
            frame.rows[1].y = body.y; frame.rows[1].vy = body.vy; frame.rows[1].pace = body.pace; frame.rows[1].way = body.way; frame.rows[1].speed = body.speed; frame.rows[1].course = body.course;
            return frame;
        };
        Func<bool> same = () => Field("x") == body.x && Field("z") == body.z && Int("pace") == body.pace && Int("way") == body.way && Int("speed") == body.speed && Int("course") == body.course;
        Func<string> both = () => "x="+Field("x")+" z="+Field("z")+" pace="+Int("pace")+" way="+Int("way")+" speed="+Int("speed")+" course="+Int("course")+" server x="+body.x+" z="+body.z+" pace="+body.pace+" way="+body.way+" speed="+body.speed+" course="+body.course;
        uint s = 0;
        Action begin = () => { body = new StaticVoidBodies.Walker { x = 20 }; s = 0; player.ResetNetworkInput(); session.ApplyMotion(row(0)); Call("Follow"); };
        Action<string,int,int,int,int> run = (label, ticks, yaw, mx, mz) => {
            bool sent = true, alike = true;
            string wrong = "";
            for (int i = 0; i < ticks; i++) {
                int before = step_count();
                Time.time += .05f; Time.deltaTime = .05f;
                player.transform.localEulerAngles = new Vector3(0,yaw,0);
                Call("Update");
                sent &= step_count()-before == 1 && step_sequence() == ++s && step_x() == mx && step_z() == mz && step_act() == StaticVoidWalk.Sprint;
                does(mx, mz, StaticVoidWalk.Sprint);
                // A long run hears from the server now and then.
                if (i % 16 == 15) { session.ApplyMotion(row(s)); Call("Follow"); }
                if (alike && !same()) { alike = false; wrong = "tick "+i+" "+both(); }
            }
            Check(uri+label+" is sent", sent, "seq="+step_sequence()+" m="+step_x()+","+step_z()+" act="+step_act());
            Check(uri+label+" as the server", alike, wrong);
        };
        Input.held.Add(KeyCode.LeftShift);
        // A rule that says nothing of building up is one speed.
        session.ApplySprint(new StaticVoidSprintFrame { rows = new[] { new StaticVoidSprintRule { speed = 6, recovery = 350000 } } });
        Check(uri+" an older server's sprint builds up nothing", session.Skills == null);
        begin(); run(" one speed",10,0,0,1000);
        Check(uri+" and stays at it", body.pace == 0);
        session.ApplySprint(new StaticVoidSprintFrame { rows = new[] { rule } });
        skills = session.Skills;
        Check(uri+" the player's skills", skills != null && skills.Sprint == 1 && skills.Acceleration == 0 && skills.Juke == 0 && skills.TurnRate == 15);
        begin(); run(" starts to sprint",1,0,0,1000);
        Check(uri+" from half as fast again as a walk", body.pace == 1500000, "pace="+body.pace);
        run(" builds up speed",90,0,0,1000);
        Check(uri+" to three times a walk", body.pace == 3000000, "pace="+body.pace);
        // Looking elsewhere while the keys keep the way is no turn.
        Input.vertical = 0; Input.horizontal = -1;
        run(" looks aside",5,90,0,1000);
        Check(uri+" and loses nothing by it", body.pace == 3000000, "pace="+body.pace);
        Input.vertical = 1; Input.horizontal = 0;
        run(" turns a little",1,1,17,1000);
        Check(uri+" which costs speed", body.pace < 2000000 && body.pace > 1500000, "pace="+body.pace);
        run(" turns",1,90,1000,0);
        Check(uri+" down to where it started and no lower", body.pace == 1500000, "pace="+body.pace);
        run(" builds it up again",20,90,1000,0);
        Check(uri+" from there", body.pace == 1875000, "pace="+body.pace);
        // The server has applied some ticks of the next: the rest, a turn among them, are replayed from its row.
        run(" ahead",2,90,1000,0);
        var applied = row(s);
        run(" further ahead",3,90,1000,0); run(" and turning",1,0,0,1000); run(" and on",3,0,0,1000);
        session.ApplyMotion(applied);
        Call("Follow");
        Check(uri+" replays them alike", same(), both());
        // Let go, standing: one more tick says so, and the next sprint starts over.
        Input.held.Clear(); Input.vertical = 0;
        Step(uri+" tells the server it stopped",yaw:0,sequence:++s,mx:0,mz:0,act:0);
        body = StaticVoidBodies.Run(body, 0, 0, 0, 6 * StaticVoidWalk.TickSeconds, skills, (at, bits, step, gx, gz) => at);
        Check(uri+" and forgets its speed", same() && body.pace == 0 && body.way == 0, both());
        Walk(uri+" and then nothing",yaw:0);
        Input.vertical = 1; Input.held.Add(KeyCode.LeftShift);
        run(" sprints again",1,0,0,1000);
        Check(uri+" from the start", body.pace == 1500000, "pace="+body.pace);
        // Other data turns more gently.
        rule.juke = 1; rule.turnRate = 300;
        session.ApplySprint(new StaticVoidSprintFrame { rows = new[] { rule } });
        skills = session.Skills;
        begin(); run(" better at turning",90,0,0,1000); run(" turns with it",1,1,17,1000);
        Check(uri+" and loses less", body.pace > 2900000 && body.pace < 3000000, "pace="+body.pace);
        Input.held.Clear();
        session.ApplySprint(new StaticVoidSprintFrame { rows = new[] { new StaticVoidSprintRule { speed = 6, recovery = 350000 } } });
        session.world = world;
    }

    // Beside the wall at x = -3 with Shift held and no way pressed: each tick is
    // predicted as the server runs it (StaticVoidWalk.Move, WalkParity.cs), from
    // whatever its row says is used of the time, in one go or replayed.
    static void Wallrun(string uri,StaticVoidRoomSession session)
    {
        var world = session.world;
        session.world = new StreamedWorld();
        double beside = -2.5 + StaticVoidWalk.Radius;
        var rule = new StaticVoidWallrunRule { seconds = 1, damper = .5 };
        // The server's own body, and what it does with a tick.
        var body = new StaticVoidBodies.Walker();
        WalkWallrun has = null;
        bool free = true;
        Action<int,int,int> does = (mx, mz, act) => StaticVoidWalk.Move(ref body.x, ref body.z, ref body.y, ref body.vy, ref body.crouch, ref body.grip, ref body.wallran, ref body.kick, ref body.ride, ref body.feathered,
            mx, mz, act, (x, z) => x == -3, (x, z) => null, free, 0, null, has, 0);
        Action tick = () => does(0, 0, StaticVoidWalk.Sprint);
        Func<uint,uint,StaticVoidMotionFrame> row = (sequence, jump) => {
            var frame = Row(session,body.x,body.z,sequence,jump);
            frame.rows[1].y = body.y; frame.rows[1].vy = body.vy; frame.rows[1].wallran = body.wallran; frame.rows[1].kick = body.kick;
            frame.rows[1].ride = StaticVoidWalk.RideState(body.ride); frame.rows[1].rideWall = StaticVoidWalk.RideWall(body.ride); frame.rows[1].leaps = StaticVoidWalk.RideLeaps(body.ride);
            return frame;
        };
        Func<bool> same = () => Field("y") == body.y && Field("vy") == body.vy && Used() == body.wallran && Kick() == body.kick && Int("ride") == body.ride && Field("x") == body.x && Field("z") == body.z;
        Func<string> both = () => "y="+Field("y")+" vy="+Field("vy")+" used="+Used()+" kick="+Kick()+" ride="+Int("ride")+" x="+Field("x")+" server y="+body.y+" vy="+body.vy+" used="+body.wallran+" kick="+body.kick+" ride="+body.ride+" x="+body.x;
        Action<double,double,int,uint> put = (y, vy, used, jump) => {
            body = new StaticVoidBodies.Walker { x = beside, y = y, vy = vy, wallran = used };
            player.ResetNetworkInput();
            session.ApplyMotion(row(0,jump));
            Call("Follow");
        };
        Input.vertical = 0;
        Input.held.Add(KeyCode.LeftShift);
        uint s = 0;
        StaticVoidMovementState? told = null;
        Action<StaticVoidMovementState,double,bool> onMoved = (at, distance, fresh) => told = at;
        Action<string,int> run = (label, ticks) => {
            for (int i = 0; i < ticks; i++) {
                Step(uri+label+" "+i,yaw:0,sequence:++s,mx:0,mz:0,act:StaticVoidWalk.Sprint);
                tick();
                Check(uri+label+" as the server "+i, same(), both());
            }
        };
        // A game that wallruns and doesn't sprint, till further down.
        session.ApplySprint(new StaticVoidSprintFrame { rows = new StaticVoidSprintRule[0] });
        put(3,2,0,11);
        for (int i = 0; i < 6; i++) {
            Step(uri+" an older server's wall is only a wall "+i,yaw:0,sequence:++s,mx:0,mz:0,act:0); does(0, 0, 0);
            Check(uri+" and a held Shift nothing "+i, same(), both());
        }
        Check(uri+" and uses nothing", body.wallran == 0);
        session.ApplyWallrun(new StaticVoidWallrunFrame { rows = new StaticVoidWallrunRule[0] });
        Check(uri+" no row, no wallrun", !session.CanWallrun);
        session.ApplyWallrun(new StaticVoidWallrunFrame { rows = new[] { rule } });
        Check(uri+" the server's wallrun", session.CanWallrun && session.WallrunRule.seconds == 1 && session.WallrunRule.damper == .5);
        has = new WalkWallrun { Ticks = 20, Damper = .5, Wall = (x, z) => x == -3 ? 8 : 0 };
        s = 0; put(3,4,0,12);
        run(" wallruns",4);
        Check(uri+" and uses its time", body.wallran == 4);
        // The server has applied two of the next five: the rest are replayed from its row.
        for (int i = 0; i < 2; i++) { Step(uri+" ahead "+i,yaw:0,sequence:++s,mx:0,mz:0,act:StaticVoidWalk.Sprint); tick(); }
        var applied = row(s,12);
        for (int i = 0; i < 3; i++) { Step(uri+" further ahead "+i,yaw:0,sequence:++s,mx:0,mz:0,act:StaticVoidWalk.Sprint); tick(); }
        session.ApplyMotion(applied);
        Call("Follow");
        Check(uri+" replays a wallrun from the server's row", same() && body.wallran == 9, both());
        // It had used more than this client thought: the replay runs out where the server does.
        body = new StaticVoidBodies.Walker { x = beside, y = body.y + .1, vy = body.vy, wallran = 19 };
        var spent = row(s - 2,12);
        for (int i = 0; i < 2; i++) tick();
        session.ApplyMotion(spent);
        Call("Follow");
        Check(uri+" takes the server's word for the time used", same() && body.wallran == 20, both());
        run(" falls as ever once it is used up",3);
        // Either Shift does it, with the crouch key held or going somewhere too, and Space alone
        // held does nothing there; nor is a leap lost or made by letting go of Space.
        Action<string,KeyCode[],float,int> keyed = (label, keys, forward, act) => {
            Input.held.Clear(); foreach (var key in keys) Input.held.Add(key); Input.vertical = forward;
            int mz = forward > 0 ? 1000 : 0;
            for (int i = 0; i < 3; i++) {
                Step(uri+label+" "+i,yaw:0,sequence:++s,mx:0,mz:mz,act:act); does(0, mz, act);
                Check(uri+label+" as the server "+i, same(), both());
            }
        };
        s = 0; put(6,-1,0,40);
        keyed(" Space beside a wall",new[] { KeyCode.Space },0,StaticVoidWalk.Hold);
        Check(uri+" which is no wallrun", body.wallran == 0);
        keyed(" the right Shift",new[] { KeyCode.RightShift },0,StaticVoidWalk.Sprint);
        keyed(" Shift with Space held too",new[] { KeyCode.LeftShift, KeyCode.Space },0,StaticVoidWalk.Sprint | StaticVoidWalk.Hold);
        keyed(" Shift with crouch held",new[] { KeyCode.LeftShift, KeyCode.C },0,StaticVoidWalk.Sprint | StaticVoidWalk.Duck);
        Check(uri+" standing up", !Low() && !body.crouch);
        Check(uri+" which are", body.wallran == 9);
        s = 0; put(6,-1,0,41);
        keyed(" Shift along it",new[] { KeyCode.LeftShift },1,StaticVoidWalk.Sprint);
        Check(uri+" where nobody sprints", body.wallran == 3 && !session.CanSprint && !session.Winded);
        Input.held.Clear(); Input.held.Add(KeyCode.LeftShift); Input.vertical = 0;
        // Somewhere new in mid-air, as a page that comes back finds it.
        s = 0; put(6,-1,17,13);
        run(" goes on with what the row leaves",5);
        Check(uri+" which was three ticks", body.wallran == 20);
        s = 0; put(1,-4,5,14);
        for (int i = 0; i < 40 && body.vy != 0; i++) run(" down to the ground "+i,1);
        Check(uri+" which gives it back", body.vy == 0 && body.wallran == 0, both());
        // Letting go of Shift only drops it. Space pressed, with Shift held still, leaps, once
        // the server says how.
        Action<string,int> springs = (label, mx) => {
            Input.held.Add(KeyCode.LeftShift); Input.held.Add(KeyCode.Space); Input.vertical = mx > 0 ? 1 : 0;
            typeof(StaticVoidFirstPerson).GetField("jumpPressed",BindingFlags.NonPublic|BindingFlags.Instance).SetValue(player,true);
            var act = StaticVoidWalk.Sprint | StaticVoidWalk.Jump | StaticVoidWalk.Hold;
            Step(uri+label,yaw:90,sequence:++s,mx:mx,mz:0,act:act); does(mx, 0, act);
            Check(uri+label+" as the server", same(), both());
            Input.held.Remove(KeyCode.Space);
        };
        Action<string> away = label => {
            Input.held.Remove(KeyCode.LeftShift); Input.vertical = 1;
            Step(uri+label,yaw:90,sequence:++s,mx:1000,mz:0,act:0); does(1000, 0, 0);
            Check(uri+label+" as the server", same(), both());
        };
        Action<string> hold = label => { Input.held.Add(KeyCode.LeftShift); Input.vertical = 0; run(label,3); };
        rule.seconds = 3; has.Ticks = 60;
        session.ApplyWallrun(new StaticVoidWallrunFrame { rows = new[] { rule } });
        s = 0; put(6,-1,0,15);
        hold(" before leaps"); springs(" Space where nobody leaps",1000);
        Check(uri+" which costs nothing", body.wallran == 3 && body.vy < 0);
        rule = new StaticVoidWallrunRule { seconds = 3, damper = .5, leapUp = 7.5, leapOut = 6, leapPush = 6, leapGrace = 3 };
        has = new WalkWallrun { Ticks = 60, Damper = .5, Wall = has.Wall, LeapUp = 7.5, LeapOut = 6, LeapPush = 6, LeapGrace = 3 };
        session.ApplyWallrun(new StaticVoidWallrunFrame { rows = new[] { rule } });
        s = 0; put(6,-1,0,16);
        hold(" to let go of"); away(" lets go of Shift"); away(" and falls");
        Check(uri+" which leaps off nothing and costs nothing", body.wallran == 3 && body.vy < 0 && StaticVoidWalk.Leaping(body.kick) == 0 && StaticVoidWalk.RideLeaps(body.ride) == 0);
        s = 0; put(6,-1,0,46);
        hold(" with leaps"); springs(" leaps off the wall",1000);
        Check(uri+" for a second, out from a slide and no higher", body.wallran == 23 && body.vy < 0 && body.x > beside + .29);
        away(" is carried on");
        // Replayed from the server's rows: from on the leap, and from before it.
        applied = row(s,46);
        for (int i = 0; i < 3; i++) away(" ahead on a leap "+i);
        session.ApplyMotion(applied); Call("Follow");
        Check(uri+" replays the rest of a leap from the server's row", same(), both());
        s = 0; put(6,-1,0,17);
        hold(" once more"); applied = row(s,17);
        springs(" ahead into a leap",1000); away(" and on it");
        session.ApplyMotion(applied); Call("Follow");
        Check(uri+" replays a leap once", same() && body.wallran == 23, both());
        for (int i = 0; i < 6; i++) away(" to the end of it "+i);
        // From a run it goes up, and out no further than it is asked to.
        s = 0; put(1,4,0,45);
        hold(" on the way up"); told = null; session.OwnMoved += onMoved;
        springs(" leaps up from a run",0);
        Check(uri+" for a second, up alone", same() && body.wallran == 23 && body.vy > 6 && body.x == beside, both());
        Check(uri+" and says so", told != null && told.Value.leaps == 1 && told.Value.ride == 0);
        hold(" back on the wall"); Check(uri+" which it runs on", told.Value.ride == StaticVoidMovementState.WallRun);
        for (int i = 0; i < 40 && told.Value.ride == StaticVoidMovementState.WallRun; i++) hold(" till it falls "+i);
        Check(uri+" and then slides down", told.Value.ride == StaticVoidMovementState.WallSlide && body.vy < 0, both());
        session.OwnMoved -= onMoved;
        // Shift let go on the way up leaps no higher.
        s = 0; put(1,4,0,47);
        hold(" on the way up again"); told = null; session.OwnMoved += onMoved;
        Input.held.Remove(KeyCode.LeftShift);
        Step(uri+" lets go on the way up",yaw:0,sequence:++s,mx:0,mz:0,act:0); does(0, 0, 0);
        Check(uri+" and goes no higher for it", same() && body.wallran == 3 && body.vy < 4 && told != null && told.Value.leaps == 0, both());
        session.OwnMoved -= onMoved;
        // Space held on after a leap makes no second one, back on the wall or not.
        s = 0; put(1,4,0,48);
        hold(" up to a leap"); springs(" with one press",0);
        keyed(" Space held on after it",new[] { KeyCode.LeftShift, KeyCode.Space },0,StaticVoidWalk.Sprint | StaticVoidWalk.Hold);
        keyed(" and on",new[] { KeyCode.LeftShift, KeyCode.Space },0,StaticVoidWalk.Sprint | StaticVoidWalk.Hold);
        Check(uri+" is one leap", StaticVoidWalk.RideLeaps(body.ride) == 1 && body.wallran == 29, both());
        springs(" pressed anew",0);
        Check(uri+" is two", StaticVoidWalk.RideLeaps(body.ride) == 2 && body.wallran == 49, both());
        // Space held and let go on the way out, with Shift still held, leaps off nothing.
        s = 0; put(6,-1,0,42);
        Input.held.Add(KeyCode.LeftShift); Input.vertical = 0;
        keyed(" with Space held as well",new[] { KeyCode.LeftShift, KeyCode.Space },0,StaticVoidWalk.Sprint | StaticVoidWalk.Hold);
        Input.held.Remove(KeyCode.Space); Input.vertical = 1;
        Step(uri+" Space let go on the way out",yaw:90,sequence:++s,mx:1000,mz:0,act:StaticVoidWalk.Sprint); does(1000, 0, StaticVoidWalk.Sprint);
        Check(uri+" which is no leap", same() && body.wallran == 3 && body.vy < 0, both());
        springs(" and then pressed",1000); Check(uri+" which is one", body.wallran == 23 && body.x > beside + .29, both());
        // Where characters sprint, neither the run nor the time after it leaves a hand free to attack.
        session.ApplySprint(new StaticVoidSprintFrame { rows = new[] { new StaticVoidSprintRule { speed = 6, recovery = 350000 } } });
        s = 0; Time.time += 5; put(6,-1,0,43);
        keyed(" Space where characters sprint",new[] { KeyCode.Space },0,StaticVoidWalk.Hold);
        Check(uri+" leaves the hands free", !session.Winded);
        keyed(" Shift where characters sprint",new[] { KeyCode.LeftShift },0,StaticVoidWalk.Sprint);
        Check(uri+" doesn't, on the wall", session.Winded && body.wallran == 3);
        Time.time += .3f; Check(uri+" nor just after", session.Winded); Time.time += .2f; Check(uri+" and does later", !session.Winded);
        put(20,-1,60,44); s = 0;
        keyed(" Shift with the time used up",new[] { KeyCode.LeftShift },0,StaticVoidWalk.Sprint);
        Check(uri+" takes nothing", !session.Winded && body.wallran == 60);
        session.ApplySprint(new StaticVoidSprintFrame { rows = new StaticVoidSprintRule[0] });
        Input.held.Clear();
        // A row that leaves a second and no more: Space does nothing.
        body = new StaticVoidBodies.Walker { x = beside, y = 6, vy = -1, wallran = 40, kick = StaticVoidWalk.Kick * 4 + 4 * StaticVoidWalk.Slides + 2, ride = StaticVoidWalk.Ride(StaticVoidWalk.Slides, 2, 0) };
        s = 0; player.ResetNetworkInput(); session.ApplyMotion(row(0,18)); Call("Follow");
        springs(" with a second left it leaps off nothing",1000);
        Check(uri+" and keeps that second", body.wallran == 40 && body.vy < 0);
        // Something drawn on the way, once the server's stance row says so: the
        // run ends there as on the server, and the chance to leap with it.
        Action<bool> drawn = on => { free = !on; Stance(session, on); };
        s = 0; put(6,-1,0,19);
        hold(" with free hands"); drawn(true); hold(" with a weapon drawn");
        Check(uri+" which uses nothing", body.wallran == 3 && body.kick == 0);
        springs(" is no leap with it drawn",1000);
        Check(uri+" and costs nothing", body.wallran == 3 && body.vy < 0);
        s = 0; put(6,-1,0,20); drawn(false);
        hold(" before drawing"); drawn(true); hold(" drawn a while"); drawn(false); springs(" is no leap once it is put away",1000);
        Check(uri+" until it runs again", body.wallran == 3 && body.vy < 0);
        s = 0; put(6,-1,0,21);
        hold(" once more before drawing"); drawn(true); hold(" drawn once more"); drawn(false); hold(" put away"); springs(" leaps again",1000);
        Check(uri+" after another wallrun", body.wallran == 26 && StaticVoidWalk.RideLeaps(body.ride) == 1);
        drawn(true); away(" goes on with that leap when it is drawn"); drawn(false);
        // Ticks sent before this client heard of it: the server's row has them
        // without a wallrun, and the rest are replayed that way.
        s = 0; put(6,-1,0,22);
        hold(" before word of it"); free = false; tick(); tick(); applied = row(s + 2,22);
        for (int i = 0; i < 3; i++) Step(uri+" without word of it "+i,yaw:0,sequence:++s,mx:0,mz:0,act:StaticVoidWalk.Sprint);
        Check(uri+" runs on until then", Used() == 6);
        tick(); drawn(true); session.ApplyMotion(applied); Call("Follow");
        Check(uri+" and then stops where the server has", same() && body.wallran == 3, both());
        drawn(false);
        Input.held.Clear();
        Input.vertical = 1;
        session.ApplySprint(new StaticVoidSprintFrame { rows = new[] { new StaticVoidSprintRule { speed = 6, recovery = 350000 } } });
        session.world = world;
        player.ResetNetworkInput();
        session.ApplyMotion(Row(session,0,0,0));
        Walk(uri+" walks on after a wallrun",yaw:0,sequence:1,mx:0,mz:1000);
    }

    // Up on a steed (ridables.ts): the keys only steer it, at its own pace, and
    // the view is up in its seat. Getting on and off is asked for by key.
    static void Ride(string uri,StaticVoidRoomSession session)
    {
        var world = session.world;
        session.world = new StreamedWorld();
        var kinds = new[] { new StaticVoidRidableKind { kind = "steed", pace = 1.5, seat = 1.4, tall = 2.4, health = 8, weapon = "" } };
        Func<string,string,double,StaticVoidRidable> steed = (rider, refuses, x) => new StaticVoidRidable {
            key = "s1", kind = "steed", rider = rider, refuses = refuses, faction = "", x = x, z = 5, y = 0, fz = 1, health = 8 };
        Action<StaticVoidRidable> near = row => session.ApplyRidables(new StaticVoidRidableFrame { roomId = session.roomId, kinds = kinds, rows = new[] { row } });
        StaticVoidRidable found;
        Input.held.Clear();
        Input.vertical = 0;
        player.ResetNetworkInput();
        session.ApplyMotion(Row(session,5,5,0,60));
        Call("Follow");
        near(steed("", "", 6.5));
        Check(uri+" finds the steed beside", session.TryMountable(5, 5, 0, out found) && found.key == "s1" && !session.TryRiding(out _, out _));
        near(steed("", "locked", 6.5));
        Check(uri+" offers no locked one", !session.TryMountable(5, 5, 0, out found));
        near(steed("npc:n1", "", 6.5));
        Check(uri+" offers no taken one", !session.TryMountable(5, 5, 0, out found) && session.TryRidden("npc:n1", out found, out _) && found.key == "s1");
        near(steed("", "", 9));
        Check(uri+" offers none out of reach", !session.TryMountable(5, 5, 0, out found));
        int asked = Math.Max(0, mount_count());
        session.SendMount(7, "s1");
        session.SendMount(0, "s1");
        session.SendMount(8, "");
        Check(uri+" asks to get on once", mount_count() == asked + 1 && mount_sequence() == 7);
        near(steed("player:"+session.Identity, "", 5));
        Check(uri+" is up", session.TryRiding(out found, out var on) && found.key == "s1" && on.pace == 1.5);
        Input.vertical = 1;
        double z = Field("z");
        Input.held.Add(KeyCode.LeftShift);
        Input.held.Add(KeyCode.Space);
        Input.held.Add(KeyCode.LeftControl);
        for (int i = 1; i <= 4; i++) {
            Walk(uri+" rides on, whatever else is held "+i,yaw:0,sequence:(uint)i,mx:0,mz:1000);
            z += StaticVoidWalk.Step * 1.5;
            Check(uri+" at the steed's pace "+i, Math.Abs(Field("z") - z) < .002 && Field("y") == 0, "z="+Field("z")+" not "+z);
        }
        var eyes = typeof(StaticVoidFirstPerson).GetField("eyeScale", BindingFlags.NonPublic | BindingFlags.Instance);
        Check(uri+" looks from as high as the two reach", Math.Abs((float)eyes.GetValue(player) - 2.4 / 1.8) < .001, "at "+eyes.GetValue(player));
        // Under what a person walks beneath the two of them don't fit; a cube higher they do.
        foreach (var roof in new[] { 2, 3 }) {
            player.ResetNetworkInput();
            session.ApplyMotion(Row(session,5,5,0,60));
            near(steed("player:"+session.Identity, "", 5));
            session.world.tower = (x, tz) => new WalkColumn { Base = 0, Spans = tz >= 7 ? new[] { new WalkSpan { Lo = roof, Hi = roof + 1 } } : new WalkSpan[0] };
            for (int i = 1; i <= 8; i++) Walk(uri+" rides at a roof "+roof+" up "+i,yaw:0,sequence:(uint)i,mx:0,mz:1000);
            z = Field("z");
            Check(uri+" stops only at a roof too low for both, "+roof+" up", roof == 2 ? z > 6 && z < 6.21 : z > 7.3, "z="+z);
        }
        session.world.tower = null;
        player.ResetNetworkInput();
        session.ApplyMotion(Row(session,5,5,0,60));
        near(steed("player:"+session.Identity, "", 5));
        Input.held.Clear();
        int asks = dismount_count();
        session.SendDismount(9);
        Check(uri+" asks to get off", dismount_count() == asks + 1 && dismount_sequence() == 9);
        near(steed("", "", 5));
        z = Field("z");
        Walk(uri+" walks away",yaw:0,sequence:1,mx:0,mz:1000);
        Check(uri+" at a walk", Field("z") - z <= StaticVoidWalk.Step + .002, "went "+(Field("z") - z));
        session.world = world;
        player.ResetNetworkInput();
        session.ApplyMotion(Row(session,0,0,0));
        Walk(uri+" walks on after a ride",yaw:0,sequence:1,mx:0,mz:1000);
    }

    // Up against a block with one press of Space, held on: one the hands find
    // no hold on is gone up at once, one they do is caught and hung from until
    // Space is pressed again. Every tick is predicted as the server runs it.
    static void Vault(string uri,StaticVoidRoomSession session)
    {
        var world = session.world;
        var open = new WalkColumn { Base = 0, Spans = new WalkSpan[0] };
        Func<double,bool,WalkColumn> block = (hi, ramp) => new WalkColumn { Base = 0, Spans = ramp
            ? new[] { new WalkSpan { Lo = 0, Hi = hi }, new WalkSpan { Lo = hi, Hi = hi + 1, Ramp = true, X = 2, Z = 0, Dx = -1 } }
            : new[] { new WalkSpan { Lo = 0, Hi = hi } } };
        foreach (var kind in new[] { "two high", "two and a half with a slope on it", "three high",
            "two high, feathering", "two and a half with a slope on it, feathering", "three high, feathering" }) {
            // Feathering, the jump goes high enough for the hands to find the edge of the slope.
            bool hangs = kind.StartsWith("three") || kind.EndsWith("on it, feathering");
            int feathers = kind.EndsWith("feathering") ? 20 : 0;
            session.ApplyFeather(new StaticVoidFeatherFrame { rows = feathers > 0 ? new[] { new StaticVoidFeatherRule { seconds = 1 } } : new StaticVoidFeatherRule[0] });
            var there = block(kind.StartsWith("three") ? 3 : kind.Contains("half") ? 2.5 : 2, kind.Contains("slope"));
            Func<int,int,WalkColumn> tower = (x, z) => x >= 2 ? there : open;
            session.world = new StreamedWorld { tower = tower };
            var body = new StaticVoidBodies.Walker { x = 1.2 };
            uint s = 0;
            player.ResetNetworkInput();
            session.ApplyMotion(Row(session,body.x,body.z,0));
            Call("Follow");
            Action<string,bool> tick = (label, space) => {
                bool press = space && !Input.held.Contains(KeyCode.Space);
                Input.held.Clear();
                if (space) Input.held.Add(KeyCode.Space);
                if (press) typeof(StaticVoidFirstPerson).GetField("jumpPressed",BindingFlags.NonPublic|BindingFlags.Instance).SetValue(player,true);
                int act = (space ? StaticVoidWalk.Hold : 0) | (press ? StaticVoidWalk.Jump : 0);
                Step(uri+" "+kind+label,yaw:90,sequence:++s,mx:1000,mz:0,act:act);
                StaticVoidWalk.Move(ref body.x, ref body.z, ref body.y, ref body.vy, ref body.crouch, ref body.grip, ref body.wallran, ref body.kick, ref body.ride, ref body.feathered,
                    1000, 0, act, (x, z) => false, tower, true, 0, null, null, feathers);
                Check(uri+" "+kind+label+" as the server", Field("x") == body.x && Field("y") == body.y && Field("vy") == body.vy && Int("grip") == body.grip,
                    "x="+Field("x")+" y="+Field("y")+" grip="+Int("grip")+" server x="+body.x+" y="+body.y+" grip="+body.grip);
            };
            bool caught = false, stood = false;
            Action<string,int> held = (label, n) => { for (int i = 0; i < n; i++) { tick(label+" "+i,true); caught |= body.grip >= 9; stood |= body.x > 1.6 && body.vy == 0 && body.grip == 0 && body.y >= 2; } };
            // The server's row comes behind: what it hasn't had yet is replayed on it.
            Action<string> late = label => {
                var frame = Row(session,body.x,body.z,s,0); var at = frame.rows[1];
                at.y = body.y; at.vy = body.vy; at.grip = body.grip; at.kick = body.kick; at.feathered = body.feathered;
                frame.rows[1] = at;
                for (int i = 0; i < 3; i++) tick(label+" ahead "+i,true);
                session.ApplyMotion(frame); Call("Follow");
                Check(uri+" "+kind+label+" replays as the server", Field("x") == body.x && Field("y") == body.y && Int("grip") == body.grip,
                    "x="+Field("x")+" y="+Field("y")+" grip="+Int("grip")+" server x="+body.x+" y="+body.y+" grip="+body.grip);
            };
            held(" one press held",4); late(" going up");
            held(" held on",5); late(" at the edge");
            held(" held longer",16); late(" after it");
            Check(uri+" "+kind+(hangs ? " is hung from" : " is gone up, never hung from"), hangs ? caught && !stood && body.grip >= 9 : stood && !caught, "y="+body.y+" grip="+body.grip);
            if (hangs) {
                tick(" let go",false);
                held(" a new press",4); late(" up from it"); held(" held up",14);
                Check(uri+" "+kind+" is gone up by a new press", stood && body.y >= 2.5, "y="+body.y+" grip="+body.grip);
            }
            Input.held.Clear();
        }
        session.world = world;
        player.ResetNetworkInput();
        session.ApplyMotion(Row(session,0,0,0));
        session.ApplyFeather(new StaticVoidFeatherFrame { rows = new[] { new StaticVoidFeatherRule { seconds = 1 } } });
        Walk(uri+" walks on after the blocks",yaw:0,sequence:1,mx:0,mz:1000);
    }

    // Crouch pressed on the move slides on that way (StaticVoidWalk.Skids): each
    // tick is predicted as the server runs it, in one go or replayed from a row
    // that comes behind, off a walk and a sprint that builds up speed, whatever is
    // pressed and looked at meanwhile, until it rests or crouch is let go.
    static void Skid(string uri,StaticVoidRoomSession session)
    {
        var world = session.world;
        session.world = new StreamedWorld();
        session.ApplySprint(new StaticVoidSprintFrame { rows = new[] { new StaticVoidSprintRule { speed = 6, recovery = 350000, builds = true, sprint = 1, turnRate = 15 } } });
        var skills = session.Skills;
        var body = new StaticVoidBodies.Walker();
        uint s = 0;
        Func<StaticVoidMotionFrame> row = () => {
            var frame = Row(session,body.x,body.z,s,60); var at = frame.rows[1];
            at.y = body.y; at.vy = body.vy; at.crouch = body.crouch; at.grip = body.grip; at.pace = body.pace; at.way = body.way; at.speed = body.speed; at.course = body.course;
            at.ride = StaticVoidWalk.RideState(body.ride); at.rideWall = StaticVoidWalk.RideWall(body.ride); at.leaps = StaticVoidWalk.RideLeaps(body.ride);
            frame.rows[1] = at;
            return frame;
        };
        Func<bool> same = () => Field("x") == body.x && Field("z") == body.z && Low() == body.crouch && Int("pace") == body.pace && Int("way") == body.way && Int("speed") == body.speed && Int("course") == body.course && Int("ride") == body.ride;
        Func<string> both = () => "x="+Field("x")+" z="+Field("z")+" low="+Low()+" pace="+Int("pace")+" way="+Int("way")+" speed="+Int("speed")+" course="+Int("course")+" ride="+Int("ride")+" server x="+body.x+" z="+body.z+" low="+body.crouch+" pace="+body.pace+" way="+body.way+" speed="+body.speed+" course="+body.course+" ride="+body.ride;
        Action begin = () => { body = new StaticVoidBodies.Walker { x = 20 }; s = 0; player.ResetNetworkInput(); session.ApplyMotion(row()); Call("Follow"); };
        // Keys: w forward, d right, S Shift, C crouch, J Space held from this tick on.
        Action<string,string,int,int> run = (label, keys, yaw, ticks) => {
            Input.vertical = keys.Contains("w") ? 1 : 0; Input.horizontal = keys.Contains("d") ? 1 : 0;
            bool press = keys.Contains("J") && !Input.held.Contains(KeyCode.Space);
            Input.held.Clear();
            if (keys.Contains("S")) Input.held.Add(KeyCode.LeftShift);
            if (keys.Contains("C")) Input.held.Add(KeyCode.LeftControl);
            if (keys.Contains("J")) Input.held.Add(KeyCode.Space);
            if (press) typeof(StaticVoidFirstPerson).GetField("jumpPressed",BindingFlags.NonPublic|BindingFlags.Instance).SetValue(player,true);
            bool sent = true, alike = true; string wrong = "";
            for (int i = 0; i < ticks; i++) {
                int before = step_count(), walks = walk_count();
                // At rest, crouched or not, with no way pressed there is nothing to tell. One tick more after a walk says that it is over.
                bool rests = keys == "C" ? body.crouch && body.pace == 0 : keys == "" && !body.crouch && body.pace == 0 && body.speed == 0;
                Time.time += .05f; Time.deltaTime = .05f;
                player.transform.localEulerAngles = new Vector3(0,yaw,0);
                Call("Update");
                if (rests) { sent &= step_count() == before && walk_count() == walks; if (alike && !same()) { alike = false; wrong = "resting "+both(); } continue; }
                s++;
                bool walked = walk_count()-walks == 1;
                sent &= walked ? step_count() == before && walk_sequence() == s : step_count()-before == 1 && step_sequence() == s;
                // The server knows the tick by what was sent, and nothing else.
                int mx = walked ? walk_x() : step_x(), mz = walked ? walk_z() : step_z(), act = walked ? 0 : step_act();
                body = StaticVoidBodies.Run(body, mx, mz, act, session.SprintStep, skills, (at, bits, step, gx, gz) => {
                    StaticVoidWalk.Move(ref at.x, ref at.z, ref at.y, ref at.vy, ref at.crouch, ref at.grip, ref at.wallran, ref at.kick, ref at.ride, ref at.feathered, gx, gz, bits, (x, z) => x == -3, (x, z) => null, true, step, null, null, 20);
                    return at;
                });
                if (i % 16 == 15) { session.ApplyMotion(row()); Call("Follow"); }
                if (alike && !same()) { alike = false; wrong = "tick "+i+" "+both(); }
            }
            Check(uri+" slide,"+label+" is sent", sent, "seq="+step_sequence()+" not "+s);
            Check(uri+" slide,"+label+" as the server", alike, wrong);
        };
        Func<bool> slides = () => body.crouch && body.pace > 0 && StaticVoidWalk.RideState(body.ride) == StaticVoidWalk.Slid;
        foreach (var sprints in new[] { false, true }) {
            string gait = sprints ? " off a sprint" : " off a walk", go = sprints ? "wS" : "w";
            begin(); run(gait+", moving",go,0,30);
            double z = body.z;
            run(gait+", crouch",go+"C",0,1);
            Check(uri+gait+" crouch slides", slides() && body.way == 0, both());
            run(gait+", looking aside",go+"C",90,3); run(gait+", another way",sprints ? "dSC" : "dC",180,3);
            Check(uri+gait+" nothing turns it", slides() && body.x == 20 && body.way == 0, both());
            // The rows come behind: the turn of the head and the keys are replayed on them.
            var late = row();
            run(gait+", ahead","C",45,4); session.ApplyMotion(late); Call("Follow");
            Check(uri+gait+" replays alike", same(), both());
            run(gait+", to rest","C",45,40);
            Check(uri+gait+" rests, crouched", body.crouch && body.pace == 0 && StaticVoidWalk.RideState(body.ride) == 0 && body.z > z + (sprints ? 5 : 1), "from "+z+" "+both());
            run(gait+", creeping","wC",0,4);
            Check(uri+gait+" and creeps like anybody", body.crouch && body.pace == 0, both());
            // A row from inside the slide, with its end since.
            begin(); run(gait+", again",go,0,30); run(gait+", crouched again",go+"C",0,2);
            late = row();
            run(gait+", crouch let go",go,0,1);
            Check(uri+gait+" is up when crouch is let go", !body.crouch && StaticVoidWalk.RideState(body.ride) == 0, both());
            run(gait+", on",go,0,3); session.ApplyMotion(late); Call("Follow");
            Check(uri+gait+" its end replays alike", same(), both());
        }
        // What the last tick did is what goes on, whatever the keys say by the one crouch goes down on: let go, another way, a sprint only now.
        foreach (string go in new[] { "w", "wS" }) foreach (string now in new[] { "C", "dC", "dSC", "wSC" }) {
            string what = " "+go+" then "+now;
            begin(); run(what+", moving",go,0,30);
            double z = body.z; int speed = body.speed; var late = row();
            run(what,now,now == "wSC" ? 135 : 0,1);
            Check(uri+what+" slides on as it went", slides() && body.way == 0 && body.x == 20 && Math.Abs((body.z - z) / StaticVoidWalk.Step * StaticVoidWalk.Pace - speed) < 5000, "from "+z+" at "+speed+" "+both());
            session.ApplyMotion(late); Call("Follow");
            Check(uri+what+" replays alike", same(), both());
            run(what+", on",now,0,3);
            Check(uri+what+" and on", slides() && body.way == 0 && body.x == 20, both());
        }
        begin(); run(" standing","C",0,3);
        Check(uri+" crouch standing still slides nowhere", body.crouch && body.pace == 0 && body.z == 0 && body.x == 20, both());
        foreach (string now in new[] { "wC", "wSC" }) {
            begin(); run(" setting off "+now,now,0,3);
            Check(uri+" "+now+" from standing is a crouch", body.crouch && body.pace == 0 && StaticVoidWalk.RideState(body.ride) == 0, both());
            // Stopped the tick before, it stands: one tick says so, and then nothing.
            begin(); run(" walks "+now,"w",0,6); run(" stops "+now,"",0,4); run(" then "+now,now,0,3);
            Check(uri+" "+now+" after a stop is a crouch", body.crouch && body.pace == 0, both());
        }
        // Up against the wall at x = -3 it isn't moving, however hard it pushes.
        foreach (string go in new[] { "w", "wS" }) foreach (string now in new[] { "C", go+"C", "dC" }) {
            begin(); body = new StaticVoidBodies.Walker { x = 0 }; session.ApplyMotion(row()); Call("Follow");
            run(" to the wall "+go+now,go,270,30); double x = body.x;
            Check(uri+" "+go+" is up against it", x < -2 && x > -2.5 && body.speed == 0, both());
            run(" at the wall "+go+now,now,270,3);
            Check(uri+" "+go+" then "+now+" at a wall is a crouch", body.crouch && body.pace == 0 && StaticVoidWalk.RideState(body.ride) == 0 && body.x == x, both());
        }
        Input.held.Clear(); Input.vertical = 1; Input.horizontal = 0;
        session.ApplySprint(new StaticVoidSprintFrame { rows = new[] { new StaticVoidSprintRule { speed = 6, recovery = 350000 } } });
        session.world = world;
        player.ResetNetworkInput();
        session.ApplyMotion(Row(session,0,0,0));
        Walk(uri+" walks on after the slides",yaw:0,sequence:1,mx:0,mz:1000);
    }

    // In the air with Space held, beside the wall at x = -3 or away from it:
    // each tick is predicted as the server runs it (StaticVoidWalk.Move,
    // WalkParity.cs), from whatever its row says is used of the time.
    static void Feather(string uri,StaticVoidRoomSession session)
    {
        var world = session.world;
        session.world = new StreamedWorld();
        double beside = -2.5 + StaticVoidWalk.Radius;
        var body = new StaticVoidBodies.Walker();
        WalkWallrun has = null;
        int ticks = 0;
        Action<int> does = act => StaticVoidWalk.Move(ref body.x, ref body.z, ref body.y, ref body.vy, ref body.crouch, ref body.grip, ref body.wallran, ref body.kick, ref body.ride, ref body.feathered,
            0, 0, act, (x, z) => x == -3, (x, z) => null, true, 0, null, has, ticks);
        Func<uint,uint,StaticVoidMotionFrame> row = (sequence, jump) => {
            var frame = Row(session,body.x,body.z,sequence,jump);
            frame.rows[1].y = body.y; frame.rows[1].vy = body.vy; frame.rows[1].wallran = body.wallran; frame.rows[1].feathered = body.feathered;
            return frame;
        };
        Func<bool> same = () => Field("y") == body.y && Field("vy") == body.vy && Used() == body.wallran && Int("feathered") == body.feathered;
        Func<string> both = () => "y="+Field("y")+" vy="+Field("vy")+" used="+Int("feathered")+","+Used()+" server y="+body.y+" vy="+body.vy+" used="+body.feathered+","+body.wallran;
        // Speeds are whole numbers of 1/4096.
        Func<double,bool> near = vy => Math.Abs(body.vy - vy) < .001;
        uint s = 0;
        Action<double,double,double,int,uint> put = (x, y, vy, used, jump) => {
            body = new StaticVoidBodies.Walker { x = x, y = y, vy = vy, feathered = used };
            s = 0;
            player.ResetNetworkInput();
            session.ApplyMotion(row(0,jump));
            Call("Follow");
        };
        Action<string,int,bool,bool> run = (label, n, space, shift) => {
            Input.held.Clear();
            if (space) Input.held.Add(KeyCode.Space);
            if (shift) Input.held.Add(KeyCode.LeftShift);
            int act = (space ? StaticVoidWalk.Hold : 0) | (shift ? StaticVoidWalk.Sprint : 0);
            for (int i = 0; i < n; i++) {
                Step(uri+label+" "+i,yaw:0,sequence:++s,mx:0,mz:0,act:act);
                does(act);
                Check(uri+label+" as the server "+i, same(), both());
            }
        };
        Input.vertical = 0;
        session.ApplySprint(new StaticVoidSprintFrame { rows = new StaticVoidSprintRule[0] });
        session.ApplyWallrun(new StaticVoidWallrunFrame { rows = new StaticVoidWallrunRule[0] });
        put(5,6,-1,0,50);
        run(" Space held on an older server",3,true,false);
        Check(uri+" is a fall", body.vy == -4 && body.feathered == 0, both());
        session.ApplyFeather(new StaticVoidFeatherFrame { rows = new StaticVoidFeatherRule[0] });
        Check(uri+" no row, no feathering", session.FeatherRule.seconds == 0);
        session.ApplyFall(new StaticVoidFallFrame { rows = new StaticVoidFallRule[0] });
        Check(uri+" nor any harm in a fall", session.FallRule.Takes(20) == 0);
        session.ApplyFall(new StaticVoidFallFrame { rows = new[] { new StaticVoidFallRule { safe = 10, full = 20, damage = 3, curve = 1 } } });
        Check(uri+" one says what it takes", session.FallRule.Takes(10) == 0 && session.FallRule.Takes(15.5) == 2 && session.FallRule.Takes(20) == 3);
        session.ApplyFeather(new StaticVoidFeatherFrame { rows = new[] { new StaticVoidFeatherRule { seconds = 1 } } });
        ticks = 20;
        put(5,6,2,0,51);
        run(" Space held",6,true,false);
        Check(uri+" is half the gravity, up and down", near(-1) && body.feathered == 6, both());
        run(" let go",2,false,false);
        Check(uri+" is all of it", near(-3) && body.feathered == 6, both());
        run(" held again",3,true,false);
        Check(uri+" goes on", near(-4.5) && body.feathered == 9, both());
        // The server has applied two of the next five: the rest are replayed from its row.
        run(" ahead",2,true,false); var applied = row(s,51); run(" further ahead",3,true,false);
        session.ApplyMotion(applied); Call("Follow");
        Check(uri+" replays feathering from the server's row", same() && body.feathered == 14, both());
        // It had used more than this client thought: the replay runs out where the server does.
        body = new StaticVoidBodies.Walker { x = 5, y = body.y + .1, vy = body.vy, feathered = 19 };
        applied = row(s - 2,51);
        does(StaticVoidWalk.Hold); does(StaticVoidWalk.Hold);
        session.ApplyMotion(applied); Call("Follow");
        Check(uri+" takes the server's word for the feathering used", same() && body.feathered == 20, both());
        put(5,1,-3,12,52);
        // Heard by whoever listens to it (StaticVoidMovementSounds): down once, at that speed.
        double told = -3, came = 0, landing = 0;
        int landings = 0;
        int feathers = -1; var feathering = true;
        Action<StaticVoidMovementState,double,bool> hears = (at, distance, fresh) => { if (told < 0 && at.vy == 0) { landings++; landing = told; } told = at.vy; feathers = at.feathered; };
        session.OwnMoved += hears;
        for (int i = 0; i < 40 && body.vy != 0; i++) { came = body.vy; run(" down to the ground "+i,1,true,false); feathering &= feathers == body.feathered; session.ApplyMotion(row(s,52)); Call("Follow"); }
        session.OwnMoved -= hears;
        Check(uri+" gives it all back", body.y == 0 && body.vy == 0 && body.feathered == 0, both());
        Check(uri+" tells how long it has feathered", feathering, both());
        Check(uri+" lands once, as fast as it came", landings == 1 && landing == came && came > -8, landings+" at "+landing+", not "+came);
        // With a wallrun: a quarter of it going up, and two times that run out apart.
        session.ApplyWallrun(new StaticVoidWallrunFrame { rows = new[] { new StaticVoidWallrunRule { seconds = .5f, damper = .5 } } });
        has = new WalkWallrun { Ticks = 10, Damper = .5, Wall = (x, z) => x == -3 ? 8 : 0 };
        put(beside,6,4,0,53);
        run(" both beside a wall",4,true,true);
        Check(uri+" is a quarter of the gravity", near(3) && body.feathered == 4 && body.wallran == 4, both());
        run(" both on",6,true,true); run(" the wall's spent",4,true,true);
        Check(uri+" and feathers on", near(-.5) && body.feathered == 14 && body.wallran == 10, both());
        put(beside,4,2,15,54);
        run(" both with little left",5,true,true); run(" feathering spent",5,true,true);
        Check(uri+" and wallruns on", body.feathered == 20 && body.wallran == 10, both());
        Input.held.Clear();
        Input.vertical = 1;
        session.ApplyWallrun(new StaticVoidWallrunFrame { rows = new StaticVoidWallrunRule[0] });
        session.ApplySprint(new StaticVoidSprintFrame { rows = new[] { new StaticVoidSprintRule { speed = 6, recovery = 350000 } } });
        session.world = world;
        player.ResetNetworkInput();
        session.ApplyMotion(Row(session,0,0,0));
        Walk(uri+" walks on after feathering",yaw:0,sequence:1,mx:0,mz:1000);
    }

    // The server's stance row for this player: something drawn, or nothing.
    // What has to be loaded: from the press each tick is predicted at the part of
    // the speed the server walks them at (walk.ts laden, loading.test.cjs), with
    // no sprint, until its row says that it is over; the keys go out as they are.
    static void Loading(string uri,StaticVoidRoomSession session)
    {
        var world = session.world;
        session.world = new StreamedWorld();
        session.ApplySprint(new StaticVoidSprintFrame { rows = new[] { new StaticVoidSprintRule { speed = 6, recovery = 350000 } } });
        var body = new StaticVoidBodies.Walker();
        // The server's side: whether it is loading as the tick arrives.
        bool busy = false;
        const double part = .4;
        double mired = 0; // the part it walks at under 'slowed'
        var ways = new WalkWays(); // and what else is on it
        Action<int,int,int> does = (mx, mz, act) => {
            if (busy || mired > 0) StaticVoidWalk.Laden(ref mx, ref mz, ref act, !busy ? mired : mired > 0 ? Math.Min(part, mired) : part);
            ways.Under(ref mx, ref mz, ref act);
            double most = 6 * StaticVoidWalk.TickSeconds; SprintSkills none = null;
            ways.Sprint(ref most, ref none);
            body = StaticVoidBodies.Run(body, mx, mz, act, most, none, (at, bits, step, gx, gz) => {
                StaticVoidWalk.Move(ref at.x, ref at.z, ref at.y, ref at.vy, ref at.crouch, ref at.grip, ref at.wallran, ref at.kick, ref at.ride, ref at.feathered, mx, mz, bits, (x, z) => x == -3, (x, z) => null, true, step, null, null, 0);
                return at;
            });
        };
        Func<uint,StaticVoidMotionFrame> row = sequence => {
            var frame = Row(session,body.x,body.z,sequence,70);
            frame.rows[1].y = body.y; frame.rows[1].vy = body.vy;
            return frame;
        };
        Func<bool> same = () => Field("x") == body.x && Field("z") == body.z;
        Func<string> both = () => "x="+Field("x")+" z="+Field("z")+" server x="+body.x+" z="+body.z;
        uint s = 0;
        Action<string,int,bool> run = (label, ticks, shift) => {
            bool sent = true, alike = true;
            string wrong = "";
            for (int i = 0; i < ticks; i++) {
                int before = step_count(), walks = walk_count();
                Time.time += .05f; Time.deltaTime = .05f;
                player.transform.localEulerAngles = new Vector3(0,0,0);
                Call("Update");
                s++;
                sent &= shift ? step_count()-before == 1 && step_sequence() == s && step_z() == 1000 && step_act() == StaticVoidWalk.Sprint
                    : walk_count()-walks == 1 && walk_sequence() == s && walk_z() == 1000;
                does(0, 1000, shift ? StaticVoidWalk.Sprint : 0);
                if (alike && !same()) { alike = false; wrong = "tick "+i+" "+both(); }
            }
            Check(uri+label+" is sent as the keys have it", sent);
            Check(uri+label+" as the server", alike, wrong);
        };
        Action<bool,bool> tell = (loading, loaded) => session.ApplyLoading(new StaticVoidLoadingFrame { rows = new[] {
            new StaticVoidLoading { weapon = "crossbow", part = part, takes = 1500000, cools = 300000, loading = loading, loaded = loaded } } });
        Action press = () => session.SendShoot(30, Vector3.forward);
        Action begin = () => { body = new StaticVoidBodies.Walker { x = 20 }; s = 0; player.ResetNetworkInput(); session.ApplyMotion(row(0)); Call("Follow"); };
        begin();
        Time.time += 2;
        press(); run(" with a bow a press slows nobody",3,false);
        Check(uri+" an older server says nothing of loading", !session.TryLoading(out _));
        tell(false, false);
        Check(uri+" what is in hand", session.TryLoading(out var hand) && hand.weapon == "crossbow" && !hand.loaded && !hand.loading);
        run(" unloaded it walks as ever",3,false);
        // From the press on, before a word from the server.
        double from = Field("z");
        press(); busy = true; run(" loading it walks slower at once",4,false);
        Check(uri+" at that part of its speed", Math.Abs(Field("z") - from - 4 * part * StaticVoidWalk.Step) < 4 / 4096.0 * 2, "z="+(Field("z")-from));
        tell(true, false); run(" and once the server says so",3,false);
        Input.held.Add(KeyCode.LeftShift);
        run(" and never sprints",3,true);
        Check(uri+" which leaves nobody winded", !session.Winded);
        // The server has applied some of them: the rest are replayed from its row alike.
        var applied = row(s);
        run(" ahead",3,true);
        session.ApplyMotion(applied); Call("Follow");
        Check(uri+" replays them alike", same(), both());
        // Loaded: what was sent since, the server ran at full speed.
        applied = row(s); busy = false;
        for (int i = 0; i < 2; i++) { Time.time += .05f; Call("Update"); s++; does(0, 1000, StaticVoidWalk.Sprint); }
        Check(uri+" until it hears otherwise", !same());
        tell(false, true); session.ApplyMotion(applied); Call("Follow");
        Check(uri+" goes at full speed from when it was loaded", same(), both());
        run(" and sprints, still loaded",4,true);
        Input.held.Clear();
        Time.time += 1;
        // A press lets it go; one in its recovery is no loading, one after it is.
        press(); tell(false, false); press();
        run(" shooting slows nobody, nor a press in the recovery",3,false);
        Time.time += .3f;
        press(); busy = true; run(" but one after it does",2,false);
        // One the server refused is over as soon as its row for a tick after it comes, or in a moment.
        busy = false; begin(); Time.time += 1;
        press();
        Time.time += .05f; Call("Update"); s++; does(0, 1000, 0);
        Check(uri+" a press it refused was taken for one", !same());
        Time.time += .7f; Time.deltaTime = 0;
        session.ApplyMotion(row(s)); Call("Follow"); Time.deltaTime = .05f;
        run(" and is put right",3,false);
        // Another weapon in hand is not being loaded.
        press();
        session.ApplyLoading(new StaticVoidLoadingFrame { rows = new StaticVoidLoading[0] });
        run(" nor is what is put away",3,false);
        tell(false, false);
        // Slowed (effects.ts SLOWED): half from the server's row to the end of it, never a
        // sprint, and the least of the two with something to load.
        Time.time += 1;
        Action<string,double> mire = (who, until) => session.ApplyConditions(new StaticVoidConditionsFrame { roomId = session.roomId,
            rows = who == null ? new StaticVoidCondition[0] : new[] { new StaticVoidCondition { who = who, @is = "slowed", until = until } } });
        begin();
        mire("npc:one", 9e6); run(" somebody else slowed changes nothing",2,false);
        from = Field("z");
        mire("player:"+session.Identity, 9e6); mired = StaticVoidWalk.Slowed; run(" slowed it walks slower",4,false);
        Check(uri+" at half its speed", Math.Abs(Field("z") - from - 2 * StaticVoidWalk.Step) < 4 / 4096.0 * 2, "z="+(Field("z")-from));
        Input.held.Add(KeyCode.LeftShift); run(" slowed it never sprints",3,true); Input.held.Clear();
        press(); busy = true; run(" and loading is slower yet",3,false);
        tell(false, false); Time.time += 1; busy = false; run(" slowed still",2,false);
        // The clock an answer brings ends it where the row comes late; its going does without one.
        session.ApplyUseAnswer(new StaticVoidUseAnswer { roomId = session.roomId, now = 8e6, answer = "" });
        run(" a second before its end",2,false);
        Time.realtimeSinceStartupAsDouble += 1.5; mired = 0; run(" past its end at full speed",3,false);
        mire("player:"+session.Identity, 19e6); mired = StaticVoidWalk.Slowed; run(" slowed again",2,false);
        mire(null, 0); mired = 0; run(" and over when its row goes",2,false);
        // What else changes how they move (WalkWays), until its time or, at 0, for as long as its row is there.
        Action<string,double> on = (way, until) => {
            session.ApplyConditions(new StaticVoidConditionsFrame { roomId = session.roomId, rows = new[] {
                new StaticVoidCondition { who = "npc:one", @is = "rooted", until = 0 }, new StaticVoidCondition { who = "player:"+session.Identity, @is = way, until = until } } });
            ways = new WalkWays(); ways.Add(way);
        };
        begin();
        from = Field("z");
        on("quick", 0); run(" quick it walks faster, with somebody else rooted",4,false);
        Check(uri+" by half", Math.Abs(Field("z") - from - 6 * StaticVoidWalk.Step) < 4 / 4096.0 * 2, "z="+(Field("z")-from));
        Input.held.Add(KeyCode.LeftShift);
        on("swift", 29e6); run(" swift it sprints faster",4,true);
        Time.realtimeSinceStartupAsDouble += 30; ways = new WalkWays(); run(" until its time",2,true);
        Input.held.Clear();
        from = Field("z");
        on("rooted", 0); run(" rooted it stays where it is, whatever it asks",4,false);
        Check(uri+" there and then", Field("z") == from);
        mire(null, 0); ways = new WalkWays(); run(" and walks on when that goes",2,false);
        session.world = world;
        session.ApplyMotion(Row(session,0,0,0));
        Call("Follow");
    }

    static void Stance(StaticVoidRoomSession session, bool drawn) => session.ApplyItems(new StaticVoidItemsFrame { roomId = session.roomId,
        stances = new[] { new StaticVoidStanceState { identity = session.Identity, roomId = session.roomId, drawn = drawn, handsFree = !drawn } } });
    static int Int(string name) => (int)typeof(StaticVoidFirstPerson).GetField(name,BindingFlags.NonPublic|BindingFlags.Instance).GetValue(player);
    static bool Low() => (bool)typeof(StaticVoidFirstPerson).GetField("crouch",BindingFlags.NonPublic|BindingFlags.Instance).GetValue(player);
    static int Kick() => (int)typeof(StaticVoidFirstPerson).GetField("kick",BindingFlags.NonPublic|BindingFlags.Instance).GetValue(player);
    static int Used() => (int)typeof(StaticVoidFirstPerson).GetField("wallran",BindingFlags.NonPublic|BindingFlags.Instance).GetValue(player);

    // Which room a page opens, and that only a route that allows it opens the playtest room.
    static void Addresses()
    {
        BrowserSessionAddress.Authority = "fixture.invalid";
        BrowserSessionAddress.Database = "fixture";
        BrowserSessionAddress.PageTemplate = "/builds/{revision}/play/index.html";
        string page = "https://fixture.invalid/builds/" + new string('a', 40) + "/play/index.html";
        string desktop = "staticvoid://app/index.html?online=playtest&server=127.0.0.1:3000&database=fixture";
        foreach (bool playtest in new[] {false, true})
        {
            BrowserSessionAddress.Playtest = playtest;
            string say = playtest ? "with a playtest room: " : "without: ";
            foreach (string way in new[] {"host", "join"})
            {
                Check(say + way + " connects", BrowserSessionAddress.Endpoint(page + "?online=" + way) == "wss://fixture.invalid");
                Check(say + way + " plays in alpha", BrowserSessionAddress.RoomFor(page + "?online=" + way) == "alpha");
            }
            Check(say + "the playtest page", BrowserSessionAddress.Endpoint(page + "?online=playtest") == (playtest ? "wss://fixture.invalid" : null));
            Check(say + "its room", BrowserSessionAddress.RoomFor(page + "?online=playtest") == (playtest ? "playtest" : "alpha"));
            foreach (string query in new[] {"", "?online=Playtest", "?online=playtest&room=beta", "?x&?online=playtest", "?online=playtests"})
                Check(say + "refuses '" + query + "'", BrowserSessionAddress.Endpoint(page + query) == null);
            Check(say + "another host", BrowserSessionAddress.Endpoint(page.Replace("fixture.", "other.") + "?online=playtest") == null);
            Check(say + "the desktop app has none", BrowserSessionAddress.Endpoint(desktop) == null);
            Check(say + "nor its room", BrowserSessionAddress.RoomFor(desktop) == "alpha" && BrowserSessionAddress.RoomFor(null) == "alpha");
        }
        BrowserSessionAddress.Playtest = false;
    }
}
