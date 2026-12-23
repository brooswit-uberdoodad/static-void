using System;
using System.Collections.Generic;
using System.Reflection;
using StaticVoid;
using UnityEngine;

// The view leans away from the wall of a wallrun and from nothing else, and
// nothing but the picture knows of it: every case runs twice, with the lean and
// without, and what is sent and predicted is the same to the last digit.
partial class Dispatch
{
    static readonly StaticVoidWallLean lean = (StaticVoidWallLean)typeof(StaticVoidFirstPerson)
        .GetField("lean", BindingFlags.NonPublic | BindingFlags.Instance).GetValue(player);
    const double Rim = .5 + StaticVoidWalk.Radius;

    static void WallLean(string uri)
    {
        LeanSides(uri);
        LeanEasing(uri);
        var was = player.session;
        float most = player.wallLean;
        Check(uri + " leans 10 to 12 degrees unless told otherwise", most >= 10 && most <= 12);

        // A body in the air at the origin, walls square on whichever side.
        Func<int, int, bool> east = (x, z) => x == 1, west = (x, z) => x == -1, north = (x, z) => z == 1, south = (x, z) => z == -1;
        Func<int, int, bool> none = (x, z) => false, inner = (x, z) => x == 1 || z == 1;
        double side = 1 - Rim;
        Lean(uri, " a wall on the right", east, side, 0, 0, most);
        Lean(uri, " a wall on the left", west, -side, 0, 0, -most);
        Lean(uri, " the same wall going back", east, side, 0, 180, -most);
        Lean(uri, " a wall to the north, looking west", north, 0, side, 270, most);
        Lean(uri, " a wall to the south, looking west", south, 0, -side, 270, -most);
        Lean(uri, " head on", east, side, 0, 90, 0, turned: true);
        Lean(uri, " back to the wall", east, side, 0, 270, 0, turned: true);
        Lean(uri, " half turned to it", east, side, 0, 60, most / 2);
        Lean(uri, " a corner, along one wall and at the other", inner, side, side, 0, most);
        Lean(uri, " a corner, the other way about", inner, side, side, 90, -most);
        Lean(uri, " straight into a corner", inner, side, side, 45, 0, turned: true);
        Lean(uri, " a wall out of reach", east, side - .1, 0, 0, 0);
        Lean(uri, " no wall", none, 0, 0, 0, 0);
        Lean(uri, " Shift not held", east, side, 0, 0, 0, held: false);
        Lean(uri, " only Space held", east, side, 0, 0, 0, held: false, space: true);
        Lean(uri, " Space held too", east, side, 0, 0, most, space: true);
        Lean(uri, " on the ground", east, side, 0, 0, 0, y: 0, vy: 0, ticks: 0);
        Lean(uri, " the time used up", east, side, 0, 0, 0, used: 60);
        Lean(uri, " a game without wallruns", east, side, 0, 0, 0, seconds: 0);
        Lean(uri, " hanging", east, side, 0, 0, 0, vy: 0, grip: StaticVoidWalk.HangGrip + 1, ticks: 1, predict: false);
        Lean(uri, " climbing", east, side, 0, 0, 0, vy: 1, grip: StaticVoidWalk.ClimbGrip + 1, ticks: 1, predict: false);
        Lean(uri, " mantling", east, side, 0, 0, 0, vy: 1, grip: 1, ticks: 1, predict: false);
        Lean(uri, " the crouch key held", east, side, 0, 0, most, duck: true);
        Lean(uri, " a weapon drawn, a wall on the right", east, side, 0, 0, 0, drawn: true);
        Lean(uri, " a weapon drawn, a wall on the left", west, -side, 0, 0, 0, drawn: true);

        // Held, let go, held again, and used up: it follows, with no jump on screen.
        // It is let go in the last second, which has no leap in it, to stay near the wall.
        LeanStart(east, side, 0, 0, 20, 4, 41, 0, 3);
        Input.held.Add(KeyCode.LeftShift);
        float worst = 0, before = 0;
        Action<int> frames = n => { for (int i = 0; i < n; i++) { LeanFrame(); worst = Math.Max(worst, Math.Abs(lean.Roll - before)); before = lean.Roll; } };
        frames(30); float on = lean.Roll;
        Input.held.Remove(KeyCode.LeftShift); frames(30); float off = lean.Roll;
        Input.held.Add(KeyCode.LeftShift); frames(18); float again = lean.Roll;
        frames(75);
        Check(uri + " comes and goes with the held Shift", on > most * .9f && off < most * .1f && again > most * .6f, on + " " + off + " " + again);
        Check(uri + " goes when the time is used up", Used() == 60 && lean.Roll == 0, "used=" + Used() + " roll=" + lean.Roll);
        Check(uri + " never more than a degree and a half in a frame", worst < 1.5f, "most=" + worst);

        // Drawn on the way it ends, as smoothly as it came, and starts again when
        // put away; on either side.
        foreach (int way in new[] { 1, -1 })
        {
            LeanStart(way > 0 ? east : west, side * way, 0, 0, 20, 4, 0, 0, 3);
            Input.held.Add(KeyCode.LeftShift); worst = before = 0;
            frames(30); on = lean.Roll; int ran = Used();
            Stance(player.session, true); frames(3); again = lean.Roll; frames(60); off = lean.Roll;
            Check(uri + " a weapon drawn on a wallrun ends it, " + way, on * way > most * .9f && again * way < on * way && off == 0 && Used() - ran <= 1 && Kick() == 0,
                on + " " + again + " " + off + " used " + ran + " to " + Used());
            Stance(player.session, false); frames(30);
            Check(uri + " and put away it goes on, " + way, lean.Roll * way > most * .9f && Used() > ran + 5 && worst < 1.5f, "roll=" + lean.Roll + " most=" + worst);
        }

        // Along a wall that ends, round nothing: back to level. And turning all the
        // way round in a corner, no step bigger than the turn accounts for.
        LeanStart((x, z) => x == 1 && z < 3, side, 0, 0, 5, 4, 0, 0, 3);
        Input.held.Add(KeyCode.LeftShift); Input.vertical = 1; frames(20); on = lean.Roll; frames(80);
        Check(uri + " goes when the wall ends", on > most * .8f && Field("z") > 3 && lean.Roll == 0, on + " z=" + Field("z") + " roll=" + lean.Roll);
        LeanStart(inner, side, side, 0, 6, 4, 0, 0, 3);
        Input.held.Add(KeyCode.LeftShift); frames(30); worst = 0;
        Input.mouseX = 1.5f; frames(120); Input.mouseX = 0;
        Check(uri + " steady turning about in a corner", worst < 1 && Used() < 60, "most=" + worst + " used=" + Used());

        // What puts it back: at once on leaving, on losing the window or being
        // switched off, and eased when down or cut off.
        Action up = () => { LeanStart(east, side, 0, 0, 3, 4, 0, 0, 3); Input.held.Add(KeyCode.LeftShift); for (int i = 0; i < 30; i++) LeanFrame(); };
        Func<bool> level = () => lean.Roll == 0 && Math.Abs(player.transform.up.x) < 1e-6 && Math.Abs(player.transform.up.y - 1) < 1e-6;
        up(); Check(uri + " leant before each of these", !level() && lean.Roll > most * .9f);
        player.ResetNetworkInput(); Check(uri + " level on leaving", level());
        up(); Focus(true); Check(uri + " still leant when the window comes to the front", !level());
        Focus(false); Check(uri + " level when the window loses the keys", level());
        up(); Call("OnDisable"); Check(uri + " level when switched off", level());
        up(); player.session.StaticVoidSession_OnDisconnected(""); on = lean.Roll;
        LeanFrame(); Check(uri + " eases back when cut off", lean.Roll < on && lean.Roll > 0);
        for (int i = 0; i < 60; i++) LeanFrame(); Check(uri + " and is level", level());
        up(); on = lean.Roll;
        typeof(StaticVoidRoomSession).GetProperty("KnockedDownUntil", BindingFlags.NonPublic | BindingFlags.Instance).SetValue(player.session, Time.time + 5, null);
        LeanFrame(); Check(uri + " eases back when knocked down", player.session.KnockedDown && lean.Roll < on && lean.Roll > 0);
        up(); player.wallLean = 0; for (int i = 0; i < 60; i++) LeanFrame(); Check(uri + " none at 0 degrees", level()); player.wallLean = most;
        up(); player.look = false; for (int i = 0; i < 30; i++) LeanFrame();
        Check(uri + " holds while a screen has the mouse", Math.Abs(lean.Roll - most) < .1f && Math.Abs(player.transform.localEulerAngles.z - most) < .1f,
            "roll=" + lean.Roll + " shown=" + player.transform.localEulerAngles.z);
        player.look = true;

        Input.held.Clear(); Input.vertical = 1; Input.mouseX = Input.mouseY = 0; Time.deltaTime = .05f;
        player.session = was;
        player.ResetNetworkInput();
        if (was.IsConnected) was.ApplyMotion(Row(was, 0, 0, 0));
    }

    static void Focus(bool on) => typeof(StaticVoidFirstPerson).GetMethod("OnApplicationFocus", BindingFlags.NonPublic | BindingFlags.Instance).Invoke(player, new object[] { on });

    // A new session whose server has this body in the air, and the view turned to yaw.
    static void LeanStart(Func<int, int, bool> walls, double x, double z, float yaw, double y, double vy, int used, int grip, double seconds)
    {
        var session = new StaticVoidRoomSession { databaseUri = "wss://lean.invalid" };
        session.StaticVoidSession_OnConnected("{\"identity\":\"me\"}");
        session.world = new StreamedWorld { walls = walls, high = 40 };
        player.session = session;
        player.ResetNetworkInput();
        typeof(StaticVoidFirstPerson).GetField("eyeScale", BindingFlags.NonPublic | BindingFlags.Instance).SetValue(player, 1f);
        session.ApplyWallrun(new StaticVoidWallrunFrame { rows = seconds > 0 ? new[] { new StaticVoidWallrunRule {
            seconds = seconds, damper = .5, leapUp = 7.5, leapOut = 6, leapPush = 6, leapGrace = 3 } } : new StaticVoidWallrunRule[0] });
        var frame = Row(session, Math.Round(x * 4096) / 4096, Math.Round(z * 4096) / 4096, 0, 1);
        frame.rows[1].y = y; frame.rows[1].vy = vy; frame.rows[1].wallran = used; frame.rows[1].grip = grip;
        session.ApplyMotion(frame);
        Input.held.Clear(); Input.vertical = 0; Input.mouseX = Input.mouseY = 0;
        player.transform.localRotation = Quaternion.Euler(0, yaw, 0);
        Time.deltaTime = 1 / 60f;
    }

    // One frame at 60 a second; the server agrees with every tick at once.
    static void LeanFrame()
    {
        Time.time += Time.deltaTime;
        Call("Update");
        if (!player.session.IsConnected) return;
        var frame = Row(player.session, Field("x"), Field("z"), (uint)typeof(StaticVoidFirstPerson).GetField("nextSequence", BindingFlags.NonPublic | BindingFlags.Instance).GetValue(player) - 1, 1);
        frame.rows[1].y = Field("y"); frame.rows[1].vy = Field("vy"); frame.rows[1].wallran = Used(); frame.rows[1].kick = Kick();
        frame.rows[1].ride = StaticVoidWalk.RideState(Whole("ride")); frame.rows[1].rideWall = StaticVoidWalk.RideWall(Whole("ride")); frame.rows[1].leaps = StaticVoidWalk.RideLeaps(Whole("ride"));
        frame.rows[1].grip = Whole("grip"); frame.rows[1].crouch = Whole("crouch") != 0;
        player.session.ApplyMotion(frame);
    }

    static int Whole(string field) => Convert.ToInt32(typeof(StaticVoidFirstPerson).GetField(field, BindingFlags.NonPublic | BindingFlags.Instance).GetValue(player));

    static void Lean(string uri, string label, Func<int, int, bool> walls, double x, double z, float yaw, float want, double y = 3, double vy = 4,
        bool held = true, int used = 0, double seconds = 3, int grip = 0, bool duck = false, int ticks = 14, bool predict = true, bool turned = false, bool drawn = false, bool space = false)
    {
        float most = player.wallLean;
        var runs = new List<string>[2];
        var ways = new List<Vector3>[2];
        float reached = 0, wrong = 0;
        for (int run = 0; run < 2; run++)
        {
            player.wallLean = run == 0 ? most : 0;
            LeanStart(walls, x, z, yaw, y, vy, used, grip, seconds);
            if (held) Input.held.Add(KeyCode.LeftShift);
            if (space) Input.held.Add(KeyCode.Space);
            if (duck) Input.held.Add(KeyCode.C);
            if (drawn) Stance(player.session, true);
            // On the ground nothing is sent for a held Shift: only the keys' first look counts there.
            if (ticks == 0) { Call("Follow"); Check(uri + label + " leans nowhere", (float)typeof(StaticVoidFirstPerson).GetMethod("WallLean",
                BindingFlags.NonPublic | BindingFlags.Instance).Invoke(player, null) == 0); break; }
            // A grip kept by hand: what the server's row says is what counts.
            if (!predict) { Call("Follow"); Check(uri + label + " leans nowhere", Whole("grip") == grip && (float)typeof(StaticVoidFirstPerson).GetMethod("WallLean",
                BindingFlags.NonPublic | BindingFlags.Instance).Invoke(player, null) == 0); break; }
            var said = runs[run] = new List<string>();
            var way = ways[run] = new List<Vector3>();
            for (int i = 0; i < ticks * 3; i++)
            {
                // Looking up and down and about a little on the way.
                Input.mouseY = i % 7 - 3; Input.mouseX = (i % 5 - 2) * .1f;
                int steps = step_count(), walks = walk_count();
                LeanFrame();
                var view = player.transform;
                way.Add(view.forward);
                // The aim is sent as whole millionths.
                player.session.SendSwing((uint)(i + 1), view.forward, 0);
                lean.Level(view);
                var e = view.localEulerAngles; var p = view.position; var q = view.localRotation;
                said.Add(string.Join(" ", step_count() == steps ? "none" : step_sequence() + " " + step_x() + " " + step_z() + " " + step_act(), step_count() - steps, walk_count() - walks,
                    Field("x"), Field("z"), Field("y"), Field("vy"), Used(), Kick(), Whole("grip"), p.x, p.y, p.z, e.x, e.y, e.z, q.x, q.y, q.z, q.w));
            }
            if (run == 0) reached = lean.Roll;
            else wrong = Math.Abs(lean.Roll);
        }
        Input.mouseX = Input.mouseY = 0;
        player.wallLean = most;
        if (runs[1] == null) return;
        Check(uri + label + " leans " + want, Math.Abs(reached - want) < 1f && (want != 0 || reached == 0 || turned && Math.Abs(reached) < .2f), "roll=" + reached);
        int apart = 0; float off = 0;
        for (int i = 0; i < runs[0].Count; i++)
        {
            if (runs[0][i] != runs[1][i]) { if (apart++ == 0) Console.WriteLine(runs[0][i] + "\n" + runs[1][i]); }
            Vector3 a = ways[0][i], b = ways[1][i];
            off = Math.Max(off, Math.Max(Math.Abs(a.x - b.x), Math.Max(Math.Abs(a.y - b.y), Math.Abs(a.z - b.z))));
        }
        Check(uri + label + " sends, predicts, stands and aims the same", apart == 0 && wrong == 0 && off < 1e-6f, "frames=" + apart + " aim off by " + off);
    }

    static void LeanSides(string uri)
    {
        Func<float, int, int, float> way = StaticVoidWallLean.Away;
        Func<float, float, bool> near = (a, b) => Math.Abs(a - b) < 1e-6;
        Check(uri + " which side a wall is on", near(way(0, 1, 0), 1) && near(way(0, -1, 0), -1) && near(way(0, 0, 1), 0) && near(way(0, 0, -1), 0) &&
            near(way(90, 0, 1), -1) && near(way(90, 0, -1), 1) && near(way(90, 1, 0), 0) && near(way(180, 1, 0), -1) && near(way(270, 0, 1), 1));
        Check(uri + " in a corner", near(way(0, 1, 1), 1) && near(way(45, 1, 1), 0) && near(way(-45, 1, 1), 1) && near(way(90, 1, 1), -1) && near(way(135, 1, 1), -1));
        Check(uri + " walls on both sides cancel", way(0, 0, 0) == 0 && way(77, 0, 0) == 0);
        float worst = 0;
        foreach (var wall in new[] { new[] { 1, 0 }, new[] { 0, -1 }, new[] { 1, 1 }, new[] { -1, 1 } })
            for (float yaw = 0; yaw < 720; yaw += .1f) worst = Math.Max(worst, Math.Abs(way(yaw + .1f, wall[0], wall[1]) - way(yaw, wall[0], wall[1])));
        Check(uri + " no jump at any heading", worst < .003f, "most=" + worst);
    }

    static void LeanEasing(string uri)
    {
        var view = new Transform { localRotation = Quaternion.Euler(20, 50, 0) };
        Vector3 looks = view.forward;
        var was = view.localRotation;
        Func<int, float[]> ease = rate => {
            var own = new StaticVoidWallLean();
            var curve = new float[21];
            for (int i = 1; i <= rate; i++) { own.Level(view); own.Aim(i <= rate / 2 ? 11 : 0); own.Tilt(view, .3f, 1f / rate); if (i % (rate / 20) == 0) curve[i / (rate / 20)] = own.Roll; }
            own.Reset(view);
            return curve;
        };
        float[] slow = ease(20), usual = ease(60), fast = ease(240);
        bool rises = true, falls = true, alike = true;
        for (int i = 1; i <= 20; i++)
        {
            if (i <= 10) rises &= usual[i] > usual[i - 1] && usual[i] <= 11; else falls &= usual[i] < usual[i - 1] && usual[i] >= 0;
            alike &= Math.Abs(slow[i] - usual[i]) < .001f && Math.Abs(fast[i] - usual[i]) < .001f;
        }
        Check(uri + " leans in without passing it", rises && usual[1] < 11 * .3f && usual[6] > 11 * .9f && usual[6] < 11, string.Join(" ", usual));
        Check(uri + " and out", falls && usual[16] < 11 * .1f);
        Check(uri + " alike at 20, 60 and 240 frames a second", alike, string.Join(" ", slow));
        Check(uri + " level again to the last digit", view.localRotation.Equals(was));

        var one = new StaticVoidWallLean();
        one.Aim(11); one.Tilt(view, 0, .01f);
        Check(uri + " at once with no time to take", one.Roll == 11 && Math.Abs(view.localEulerAngles.z - 11) < 1e-3);
        Check(uri + " away from a wall on the right: its top to the left", view.up.x * Math.Cos(50 * Math.PI / 180) - view.up.z * Math.Sin(50 * Math.PI / 180) < -.15);
        Check(uri + " looking where it looked", Vector3.Angle(view.forward, looks) < .05f && Math.Abs(view.localEulerAngles.x - 20) < 1e-3 && Math.Abs(view.localEulerAngles.y - 50) < 1e-3);
        view.localRotation = Quaternion.Euler(0, 200, 0); one.Level(view);
        Check(uri + " a view turned by somebody else stays turned", view.localRotation.Equals(Quaternion.Euler(0, 200, 0)));
        one.Reset(view); one.Tilt(view, .3f, .01f);
        Check(uri + " level it leaves the view alone", one.Roll == 0 && view.localRotation.Equals(Quaternion.Euler(0, 200, 0)));
    }
}
