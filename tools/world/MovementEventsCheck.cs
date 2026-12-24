// What moving sounds like and when (Runtime/MovementEvents.cs), checked without
// Unity: real ticks of StaticVoidWalk.Move, told as this player's prediction
// tells them, as another player's rows and as an NPC's, which must all sound
// alike. Exit code 1 on failure.
using System;
using System.Collections.Generic;
using System.Linq;
using StaticVoid;
using Move = StaticVoid.StaticVoidMovementState;
using W = StaticVoid.StaticVoidWalk;

namespace UnityEngine { }

static class MovementEventsCheck
{
    static int failures;
    static void Expect(bool ok, string what)
    {
        if (ok) return;
        failures++;
        Console.Error.WriteLine("FAIL " + what);
    }

    const int Forward = 1000;
    const double Tick = W.TickSeconds;

    // ---- What is heard ----
    static MovementEvents events;
    static readonly List<MovementEvent> heard = new List<MovementEvent>();
    static int cleared;
    static double now;
    static void Start()
    {
        events = new MovementEvents();
        heard.Clear();
        cleared = 0;
        now = 10;
        events.Happened += heard.Add;
        events.Cleared += () => cleared++;
    }
    static string Kinds() { return string.Join(" ", heard.Select(e => e.kind).ToArray()); }
    static int Count(string kind) { return heard.Count(e => e.kind == kind); }
    static void Hears(string expected, string what)
    {
        Expect(Kinds() == expected, what + ": \"" + Kinds() + "\", not \"" + expected + "\"");
        heard.Clear();
    }

    // ---- Somebody who really walks ----
    static Func<int, int, WalkColumn> columns = (x, z) => null;
    static Func<int, int, bool> solid = (x, z) => false;
    const double Sprint = .3;
    static Move Walked(Move m, int mx, int mz, int act)
    {
        W.Move(ref m.x, ref m.z, ref m.y, ref m.vy, ref m.crouch, ref m.grip, mx, mz, act, solid, columns, true, Sprint);
        return m;
    }
    struct Keys { public int mx, mz, act; }
    static IEnumerable<Keys> Hold(double seconds, int mx, int mz, int act)
    {
        for (int i = 0; i < (int)Math.Round(seconds / Tick); i++) yield return new Keys { mx = mx, mz = mz, act = act };
    }
    static List<Move> Path(Move from, params IEnumerable<Keys>[] keys)
    {
        var path = new List<Move> { from };
        foreach (var k in keys.SelectMany(k => k)) path.Add(Walked(path[path.Count - 1], k.mx, k.mz, k.act));
        return path;
    }
    // The same beside a wall at z = -2 with wallrunning and leaps off it.
    static List<Move> Beside(double vy, params IEnumerable<Keys>[] keys)
    {
        var skill = new WalkWallrun { Ticks = 200, Damper = .2, Wall = (x, z) => z == -2 ? 80 : 0, LeapUp = 7.5, LeapOut = 6, LeapPush = 6, LeapGrace = 3 };
        var w = new StaticVoidBodies.Walker { z = -1.2, y = 40, vy = vy };
        Func<Move> told = () => new Move { x = w.x, z = w.z, y = w.y, vy = w.vy, crouch = w.crouch, grip = w.grip, ride = W.RideState(w.ride), leaps = W.RideLeaps(w.ride), feathered = w.feathered };
        var path = new List<Move> { told() };
        foreach (var k in keys.SelectMany(k => k))
        {
            W.Move(ref w.x, ref w.z, ref w.y, ref w.vy, ref w.crouch, ref w.grip, ref w.wallran, ref w.kick, ref w.ride, ref w.feathered, k.mx, k.mz, k.act, (x, z) => z == -2, columns, true, Sprint, null, skill, 0);
            path.Add(told());
        }
        return path;
    }
    // The same with the leaps it makes, in a game with no wallrunning.
    static List<Move> Climbed(Move from, params IEnumerable<Keys>[] keys)
    {
        var w = new StaticVoidBodies.Walker { x = from.x, z = from.z, y = from.y };
        var path = new List<Move> { from };
        foreach (var k in keys.SelectMany(k => k))
        {
            W.Move(ref w.x, ref w.z, ref w.y, ref w.vy, ref w.crouch, ref w.grip, ref w.wallran, ref w.kick, ref w.ride, ref w.feathered, k.mx, k.mz, k.act, solid, columns, true, Sprint, null, null, 0);
            path.Add(new Move { x = w.x, z = w.z, y = w.y, vy = w.vy, crouch = w.crouch, grip = w.grip, ride = W.RideState(w.ride), leaps = W.RideLeaps(w.ride), feathered = w.feathered });
        }
        return path;
    }
    // The same as fast as a tick goes, in a game of one sprint speed: on foot, and sliding along the ground.
    static List<Move> Rushed(Move from, params IEnumerable<Keys>[] keys)
    {
        var w = new StaticVoidBodies.Walker { x = from.x, z = from.z, y = from.y };
        var path = new List<Move> { from };
        foreach (var k in keys.SelectMany(k => k))
        {
            w = StaticVoidBodies.Run(w, k.mx, k.mz, k.act, Sprint, null, (at, act, step, mx, mz) =>
            {
                W.Move(ref at.x, ref at.z, ref at.y, ref at.vy, ref at.crouch, ref at.grip, ref at.wallran, ref at.kick, ref at.ride, ref at.feathered, mx, mz, act, solid, columns, true, step, null, null, 0);
                return at;
            });
            path.Add(new Move { x = w.x, z = w.z, y = w.y, vy = w.vy, crouch = w.crouch, grip = w.grip, ride = W.RideState(w.ride), leaps = W.RideLeaps(w.ride), feathered = w.feathered });
        }
        return path;
    }
    static double Between(Move a, Move b) { return Math.Sqrt((a.x - b.x) * (a.x - b.x) + (a.z - b.z) * (a.z - b.z)); }

    static StaticVoidMotionState Row(string who, Move m, uint jump = 0)
    {
        return new StaticVoidMotionState { identity = who, roomId = "a", x = m.x, z = m.z, y = m.y, vy = m.vy, crouch = m.crouch, grip = m.grip, ride = m.ride, leaps = m.leaps, feathered = m.feathered, jump = jump };
    }
    static StaticVoidNpcState Npc(string key, Move m, uint health = 5)
    {
        return new StaticVoidNpcState { key = key, roomId = "a", walks = true, health = health, px = m.x, pz = m.z, y = m.y, vy = m.vy, crouch = m.crouch, grip = m.grip, ride = m.ride, leaps = m.leaps, feathered = m.feathered };
    }
    static void Players(params StaticVoidMotionState[] rows) { events.Players(new StaticVoidMotionFrame { roomId = "a", rows = rows }, "me", now); }
    static void Npcs(params StaticVoidNpcState[] rows) { events.Npcs(new StaticVoidNpcFrame { roomId = "a", rows = rows }, now); }

    // The same way told in each of the three ways. Every row and tick comes twice
    // over, as other people's changes send them again.
    static void AsMe(List<Move> path)
    {
        Start();
        events.Own("me", path[0], 0, true, now);
        for (int i = 1; i < path.Count; i++)
        {
            now += Tick;
            events.Own("me", path[i], Between(path[i - 1], path[i]), false, now);
            events.Own("me", path[i], 0, false, now); // the server agrees
            Players(Row("me", path[Math.Max(0, i - 4)])); // and says so later
        }
    }
    static void AsPlayer(List<Move> path)
    {
        Start();
        Players(Row("other", path[0]));
        for (int i = 1; i < path.Count; i++)
        {
            now += Tick;
            Players(Row("other", path[i]));
            Players(Row("other", path[i]), Row("third", new Move { x = i }));
        }
    }
    static void AsNpc(List<Move> path)
    {
        Start();
        Npcs(Npc("n", path[0]));
        for (int i = 2; i < path.Count; i += 2)
        {
            now += 2 * Tick;
            Npcs(Npc("n", path[i]));
            Npcs(Npc("n", path[i]), Npc("post", new Move { x = 3 }));
        }
    }
    static void Everybody(string expected, string what, List<Move> path)
    {
        AsMe(path); Hears(expected, what + ", me");
        AsPlayer(path); Hears(expected, what + ", another player");
        AsNpc(path); Hears(expected, what + ", an NPC");
    }

    // A fall of real ticks with Space held (feathering, seconds of it) and let go.
    static List<Move> Dropped(Move from, int feather, params IEnumerable<Keys>[] keys)
    {
        var w = new StaticVoidBodies.Walker { x = from.x, z = from.z, y = from.y, vy = from.vy };
        var path = new List<Move> { from };
        foreach (var k in keys.SelectMany(k => k))
        {
            W.Move(ref w.x, ref w.z, ref w.y, ref w.vy, ref w.crouch, ref w.grip, ref w.wallran, ref w.kick, ref w.ride, ref w.feathered, k.mx, k.mz, k.act, solid, columns, true, Sprint, null, null, feather);
            path.Add(new Move { x = w.x, z = w.z, y = w.y, vy = w.vy, crouch = w.crouch, grip = w.grip, ride = W.RideState(w.ride), leaps = W.RideLeaps(w.ride), feathered = w.feathered });
        }
        return path;
    }

    // What goes on while the way is told as each of the three: at each moment
    // whether it feathers, whether it falls fast, and at what speed.
    struct Air { public bool feathers, falls; public double speed; public Move at; }
    // PN's: at 10 it begins to hurt, and at 20 it takes 3.
    static readonly StaticVoidFallRule Falls = new StaticVoidFallRule { safe = 10, full = 20, damage = 3, curve = 1 };
    static List<Air> Rushes(List<Move> path, string how)
    {
        Start();
        events.fall = Falls;
        var who = how == "npc" ? "npc:n" : how == "me" ? "player:me" : "player:other";
        var air = new List<Air>();
        for (int i = 0; i < path.Count; i += how == "npc" && i > 0 ? 2 : 1)
        {
            if (how == "npc" && i == 1) i = 2;
            if (i >= path.Count) break;
            now += how == "npc" ? 2 * Tick : Tick;
            for (int twice = 0; twice < 2; twice++)
                if (how == "me") events.Own("me", path[i], i > 0 && twice == 0 ? Between(path[i - 1], path[i]) : 0, i == 0, now);
                else if (how == "npc") Npcs(Npc("n", path[i]));
                else Players(Row("other", path[i]));
            Move at, down;
            bool feathers = events.Feathering(who, now, out at), falls = events.Falling(who, now, out down);
            air.Add(new Air { feathers = feathers, falls = falls, speed = -down.vy, at = path[i] });
        }
        return air;
    }

    static void AirRushing()
    {
        var wind = new MovementSoundTable.Sound { @event = "fall", clips = new[] { "wind" }, soft = .2f, volume = .5f };
        Expect(Math.Abs(wind.Swell(0) - .1) < 1e-6 && Math.Abs(wind.Swell(.5) - .3) < 1e-6 && Math.Abs(wind.Swell(1) - .5) < 1e-6, "as loud as it is deadly");
        // 11.6 still takes nothing, as it is rounded; 18.4 takes all 3.
        Expect(Falls.Deadly(11.6, 3) == 0 && Falls.Takes(11.6) == 0 && Falls.Takes(11.7) == 1 && Falls.Deadly(11.7, 3) > 0 && Falls.Deadly(11.7, 3) < .01, "from the first health it takes");
        Expect(Falls.Deadly(18.3, 3) < 1 && Falls.Deadly(18.3, 3) > .99 && Falls.Deadly(18.4, 3) == 1 && Falls.Deadly(20, 3) == 1, "to the last");
        Expect(Falls.Deadly(11.7, 1) == 1 && Falls.Deadly(15.1, 2) == 1 && Falls.Deadly(15.1, 3) < .6, "of what they have left");
        Expect(Falls.Deadly(20, 9) < .4, "and never all of it where it can't kill");
        Expect(new StaticVoidFallRule().Takes(20) == 0 && new StaticVoidFallRule().Deadly(0, 0) == 0, "no rule, no harm");
        foreach (var rule in new[] { Falls, new StaticVoidFallRule { safe = 5, full = 12, damage = 40, curve = 2 }, new StaticVoidFallRule { safe = 0, full = 20, damage = 9, curve = .5 } })
            for (uint health = 1; health <= 45; health += health < 6 ? 1u : 13u)
                for (double v = 0; v < 20; v += .01)
                {
                    double a = rule.Deadly(v, health), b = rule.Deadly(v + .01, health);
                    int takes = rule.Takes(v);
                    if (b < a || b > 1 || a > 0 && takes == 0 || a == 1 != (takes >= health) || health > 1 && b - a > .15)
                    { Expect(false, "it grows with the harm, without a jump, at " + v + " with " + health + " of " + rule.damage + ": " + a + " " + b + " " + takes); break; }
                }

        var tall = new Move { y = 14, vy = -1 };
        var letGo = Hold(2, 0, 0, 0);
        foreach (var how in new[] { "me", "player", "npc" })
        {
            // Down a tower with nothing held: only the fast part of it, until it lands.
            columns = (x, z) => null;
            var air = Rushes(Dropped(tall, 0, letGo), how);
            Hears("fall land", "a long fall, " + how);
            Expect(air.All(a => a.falls == (Falls.Takes(-a.at.vy) > 0) && !a.feathers && (!a.falls || a.speed == -a.at.vy)), "it rushes exactly while landing would hurt, " + how);
            Expect(air.Count(a => a.falls) > 4 && !air.Last().falls && air.Last().at.y == 0, "and not once it is down, " + how);
            var louder = air.Where(a => a.falls).Select(a => wind.Swell(Falls.Deadly(a.speed, 3))).ToList();
            Expect(louder.Zip(louder.Skip(1), (a, b) => b > a || a == .5f).All(b => b), "louder all the way, " + how);
            Rushes(Path(new Move(), Hold(Tick, 0, 0, W.Jump), Hold(1, 0, 0, 0)), how);
            Hears("jump land", "and none of it in a jump, " + how);

            // Feathering: from the first tick of it until the key is let go, and again.
            var float1 = Dropped(new Move { y = 14, vy = 3 }, 40, Hold(.8, 0, 0, W.Hold), Hold(.4, 0, 0, 0), Hold(.6, 0, 0, W.Hold), letGo);
            air = Rushes(float1, how);
            Hears("feather fall feather land", "feathering twice on the way down, " + how);
            int step = how == "npc" ? 2 : 1, first = air.FindIndex(a => a.feathers);
            Expect(first == 1, "it is heard at once, " + how + ": " + first);
            int let = 1 + 16 / step, again = 1 + 24 / step;
            Expect(air.Skip(1).Take(let - 1).All(a => a.feathers) && !air[let + 1].feathers && !air[again - 1].feathers && air[again].feathers, "while Space does something, " + how);
            Expect(!air.Last().feathers && !air.Last().falls, "and not on the ground, " + how);
            // Its time used up, the key held down does nothing more.
            air = Rushes(Dropped(new Move { y = 14, vy = 3 }, 10, Hold(3, 0, 0, W.Hold)), how);
            Expect(air.FindLastIndex(a => a.feathers) * step <= 14 && air.Count(a => a.feathers) * step >= 10, "until its time is used up, " + how);
            // Held all the way down.
            air = Rushes(Dropped(new Move { y = 3, vy = -1 }, 60, Hold(3, 0, 0, W.Hold)), how);
            int down = air.FindIndex(a => a.at.vy == 0 && a.at.y == 0);
            Expect(down > 0 && air[down - 1].feathers && !air[down].feathers, "gone as it lands, " + how);
            // Fast and feathering: both.
            air = Rushes(Dropped(new Move { y = 30, vy = -12 }, 60, Hold(.5, 0, 0, W.Hold)), how);
            Expect(air.Skip(1).All(a => a.feathers && a.falls), "a fast fall feathered is both, " + how);

            // Into a hang: neither from then on.
            columns = (x, z) => x >= 1 ? Column(new WalkSpan { Lo = 0, Hi = 4 }) : Column();
            foreach (int held in new[] { 0, W.Hold })
            {
                var caught = new Move { x = -.6, y = held == 0 ? 6.5 : 6, vy = -11 };
                var path = Dropped(caught, 60, Hold(1, Forward, 0, held));
                int hung = path.FindIndex(m => W.Clinging(m.grip));
                if (hung < 0) { Expect(false, "it takes hold on the way down, held " + held); continue; }
                air = Rushes(path.Take(hung + 4).ToList(), how);
                Expect(air.Any(a => a.falls) && air.Any(a => a.feathers) == (held != 0), "it was rushing, " + how + " " + held);
                Expect(air.All(a => !W.Clinging(a.at.grip) || !a.falls && !a.feathers), "hands on something end it, " + how + " " + held);
            }
            columns = (x, z) => null;

            // Everybody at the same speed is as loud.
            var loud = Rushes(Dropped(tall, 0, letGo), how).Where(a => a.falls && a.speed == 15).Select(a => wind.Swell(Falls.Deadly(a.speed, 3))).Distinct().ToList();
            Expect(loud.All(l => Math.Abs(l - .3) < 1e-6), "the same loudness, " + how);
        }

        Move at;
        // Rows that stop coming: a stalled connection leaves nobody roaring in mid-air.
        Start(); events.fall = Falls;
        var stuck = new Move { y = 9, vy = -15, feathered = 3 };
        Players(Row("o", new Move { y = 9.7, vy = -14.5, feathered = 2 })); Players(Row("o", stuck));
        Expect(events.Falling("player:o", now, out at) && at.vy == -15 && events.Feathering("player:o", now, out at), "both going on");
        for (int i = 0; i < 9; i++) { now += Tick; Players(Row("o", stuck)); }
        Expect(!events.Falling("player:o", now, out at) && !events.Feathering("player:o", now, out at), "until it hangs still");
        heard.Clear(); Players(Row("o", stuck)); Hears("", "and it stays so");
        stuck.y -= .8; stuck.vy = -16; stuck.feathered++; Players(Row("o", stuck));
        Hears("feather fall", "until it goes on");
        // Somebody else's row, or a correction, doesn't cut it.
        stuck.y -= .8; Players(Row("o", stuck));
        Expect(events.Feathering("player:o", now, out at), "one row without is no end");
        stuck.y -= .8; Players(Row("o", stuck));
        Expect(!events.Feathering("player:o", now, out at) && events.Falling("player:o", now, out at), "two are");
        // Put elsewhere, dead, gone, or another room.
        Players(Row("o", new Move { x = 30 }, 1));
        Expect(!events.Falling("player:o", now, out at), "a respawn ends it");
        Npcs(Npc("n", stuck)); Expect(events.Falling("npc:n", now, out at), "whoever is there already is heard falling");
        Npcs(Npc("n", stuck, 0)); Expect(!events.Falling("npc:n", now, out at), "the dead aren't");
        Players(Row("o", stuck, 2)); Players(); Expect(!events.Falling("player:o", now, out at) && events.Remembered == 0, "nor whoever left");
        Players(Row("o", stuck, 2)); events.Clear(); Expect(!events.Falling("player:o", now, out at) && events.Remembered == 0, "nor anybody once the room is gone");
        events.Creature("a", true, stuck, now); Expect(events.Falling("creature", now, out at), "the creature falls like anybody");
        events.Creature("a", false, stuck, now); Expect(!events.Falling("creature", now, out at), "until it is dead");
        // A game without the rule is never told.
        Start(); Players(Row("o", new Move { y = 9, vy = -19 })); Players(Row("o", new Move { y = 8, vy = -20 })); Hears("", "no fast falls where falls take nothing");
    }

    static WalkColumn Column(params WalkSpan[] spans) { return new WalkColumn { Base = 0, Spans = spans }; }

    static int Main(string[] args)
    {
        // The server's own sums (impact.test.cjs): safe, full, damage, curve, speed, what it takes.
        if (args.Length > 0)
        {
            var cases = System.IO.File.ReadAllLines(args[0]).Select(l => l.Split(' ').Select(n => double.Parse(n, System.Globalization.CultureInfo.InvariantCulture)).ToArray()).ToList();
            Expect(cases.Count > 1000, "the server's falls: " + cases.Count);
            foreach (var c in cases)
            {
                int takes = new StaticVoidFallRule { safe = c[0], full = c[1], damage = c[2], curve = c[3] }.Takes(c[4]);
                Expect(takes == c[5], "a fall takes what the server says, at " + string.Join(" ", c) + ": " + takes);
            }
        }

        var still = Hold(.5, 0, 0, 0);

        // Feet by the distance covered.
        var walk = Path(new Move(), Hold(9, Forward, 0, 0), still);
        foreach (var way in new Action<List<Move>>[] { AsMe, AsPlayer, AsNpc })
        {
            way(walk);
            var steps = heard.Where(e => e.kind == "step").ToList();
            Expect(steps.Count == heard.Count && steps.Count >= 19 && steps.Count <= 21, "36 cells of walking, 1.8 a step, is 20 steps: " + Kinds());
            var gaps = steps.Skip(1).Zip(steps, (b, a) => b.x - a.x).ToList();
            Expect(gaps.All(g => g > 1.35 && g < 2.25), "evenly: " + string.Join(" ", gaps.Select(g => g.ToString("0.00")).ToArray()));
            Expect(steps[0].x < 1.5, "the first after half a stride: " + steps[0].x);
            Expect(steps.All(e => Math.Abs(e.speed - 4) < .5), "at 4 cells a second");
            Expect(steps.Select((e, i) => e.seq == i).All(b => b), "counted, for the clips to take turns");
        }
        AsPlayer(Path(new Move(), Hold(9, Forward, 0, W.Sprint)));
        int ran = heard.Count;
        double length = heard.Skip(1).Average(e => e.speed);
        Expect(ran >= 22 && ran <= 26 && Math.Abs(length - 6) < .3, "54 cells of sprinting is longer and quicker strides: " + ran + " at " + length);
        AsPlayer(Path(new Move(), Hold(9, Forward, 0, W.Duck)));
        Expect(heard.Count >= 13 && heard.Count <= 15 && heard.All(e => e.speed < 2.6), "18 cells crouched is shorter and slower ones: " + heard.Count);

        // Keys held, no way made: nothing. Nor for being jostled on the spot.
        solid = (x, z) => x >= 2;
        var wall = Path(new Move(), Hold(3, Forward, 0, 0));
        var stuck = wall.FindIndex(m => m.x == wall[wall.Count - 1].x);
        AsMe(wall); int before = heard.Count;
        Expect(before == 1 && stuck < 12, "one step to the wall and none against it: " + before);
        Everybody("", "walking against a wall", Path(wall[wall.Count - 1], Hold(3, Forward, 0, 0)));
        solid = (x, z) => false;
        Start();
        for (int i = 0; i < 400; i++) { now += Tick; Players(Row("other", new Move { x = i % 2 * .1 })); }
        Hears("", "shoved to and fro in a crowd");

        // A jump: off, nothing in the air whatever keys are held, and down.
        Everybody("jump land", "a jump on the spot", Path(new Move(), Hold(Tick, 0, 0, W.Jump), Hold(1.45, 0, 0, 0)));
        var leap = Path(new Move(), Hold(Tick, Forward, 0, W.Jump), Hold(.65, Forward, 0, 0));
        Everybody("jump land", "and on the move, " + Between(leap[0], leap[leap.Count - 1]).ToString("0.0") + " cells of it in the air", leap);
        AsPlayer(leap);
        Expect(heard[1].speed == 5.5 && heard[1].y == 0, "it lands at the speed it came down: " + heard[1].speed);
        AsMe(Path(new Move(), Enumerable.Repeat(Hold(Tick, 0, 0, W.Jump).Concat(Hold(.65, 0, 0, 0)), 5).SelectMany(k => k)));
        Hears("jump land jump land jump land jump land jump land", "jumping on and on");

        // Feathered with jump held: the same takeoff and one landing, later, at
        // the speed it really came down.
        var body = new Move();
        int used = 0;
        var feathered = new List<Move> { body };
        for (int i = 0; i < 40; i++)
        {
            int rode = 0, kick = 0, ride = 0;
            W.Move(ref body.x, ref body.z, ref body.y, ref body.vy, ref body.crouch, ref body.grip, ref rode, ref kick, ref ride, ref used, 0, 0,
                (i == 0 ? W.Jump : 0) | (i < 32 ? W.Hold : 0), solid, columns, true, 0, null, null, 20);
            feathered.Add(body);
        }
        int touch = feathered.FindIndex(1, m => m.vy == 0);
        double came = -feathered[touch - 1].vy;
        Expect(touch > 15 && feathered[40].vy == 0 && used == 0, "feathering 20 ticks of a jump takes longer: " + touch);
        Everybody("jump land", "a feathered jump", feathered);
        foreach (var way in new Action<List<Move>>[] { AsMe, AsPlayer })
        {
            way(feathered);
            Expect(heard[1].speed == came && came != 5.5 && heard[1].y == 0, "it lands at the speed it came down: " + heard[1].speed + ", not " + came);
        }

        AirRushing();

        // Down from a height: a landing by how far it fell. (Walking stops at an edge.)
        columns = (x, z) => x < 1 ? Column(new WalkSpan { Lo = 0, Hi = 10 }) : Column();
        AsPlayer(Path(new Move { y = 10 }, Hold(Tick, Forward, 0, W.Jump), Hold(1.5, Forward, 0, 0)));
        Expect(Kinds() == "jump land" && heard[1].speed > 14 && heard[1].y == 0, "a fall of ten cells: " + Kinds() + " " + heard.Last().speed);
        columns = (x, z) => x < 1 ? Column(new WalkSpan { Lo = 0, Hi = 1 }) : Column();
        AsPlayer(Path(new Move { y = 1 }, Hold(Tick, Forward, 0, W.Jump), Hold(.9, Forward, 0, 0)));
        Expect(Kinds().StartsWith("jump land") && heard[1].speed > 5.5 && heard[1].speed < 10, "and of one: " + Kinds() + " " + heard[1].speed);
        Start();
        Players(Row("o", new Move { y = 1 })); Players(Row("o", new Move { y = .9, vy = -1 })); Players(Row("o", new Move { y = .2, vy = -4 })); Players(Row("o", new Move()));
        Hears("land", "the ground gone from under its feet is no takeoff");
        Players(Row("o", new Move { y = .1, vy = -1.0 / 4096 })); Players(Row("o", new Move()));
        Hears("step", "and a hand's breadth is a footfall");
        Expect(MovementEvents.Landing(-9, 0, 0, 0) == 9 && MovementEvents.Landing(-9, W.Spent, 0, 0) == 9 && MovementEvents.Landing(W.FallSpeed, 0, 0, 0) == 20, "a landing is how fast it was");
        Expect(MovementEvents.Landing(-9, 0, 0, W.HangGrip + 1) == 0 && MovementEvents.Landing(-9, 0, -10, 0) == 0 && MovementEvents.Landing(5, 0, 0, 0) == 0 && MovementEvents.Landing(0, 0, 0, 0) == 0,
            "a catch, a fall going on, a head bumped and standing are none");

        // Onto somebody's head: one landing, with the rest of the way down.
        var others = new List<StaticVoidBodies.Other> { StaticVoidBodies.At(columns = (x, z) => null, new StaticVoidBodies.Walker()) };
        var on = new List<Move> { new Move { y = 5, vy = -1 } };
        for (int i = 0; i < 60; i++)
        {
            var m = on[on.Count - 1];
            int mx = 0;
            var from = new StaticVoidBodies.Walker { x = m.x, z = m.z, y = m.y, vy = m.vy };
            var next = StaticVoidBodies.Among(from, mx, 0, 0, (a, b, act) =>
            {
                var w = from;
                W.Move(ref w.x, ref w.z, ref w.y, ref w.vy, ref w.crouch, ref w.grip, a, b, act, solid, columns, true);
                return w;
            }, others, columns);
            on.Add(new Move { x = next.x, z = next.z, y = next.y, vy = next.vy, grip = next.grip });
        }
        int met = on.FindIndex(m => m.vy == -1.0 / 4096);
        Expect(met > 0 && on[met].y > 1.5 && on[59].y == 0 && on[59].vy == 0, "it comes down on a head and slips off: " + met);
        Everybody("land", "landing on somebody is one landing", on);
        AsPlayer(on);
        Expect(heard[0].y > 1.5 && heard[0].speed > 5, "on the head, at that speed: " + heard[0].y + " " + heard[0].speed);
        // Off a head and down a tower is another fall.
        var tower = new List<Move> { new Move { y = 20, vy = -8 }, new Move { y = 19, vy = -1.0 / 4096 } };
        for (int i = 1; i <= 15; i++) tower.Add(new Move { y = 19 - i, vy = -i });
        tower.Add(new Move());
        AsPlayer(tower);
        Expect(Kinds() == "land land" && heard[1].speed == 15, "off a head and down a tower: " + Kinds());

        // Down a small step: feet all the way, one of them where it comes down.
        foreach (double low in new[] { .5, 1 })
        {
            columns = (x, z) => Column(new WalkSpan { Lo = 0, Hi = x < 2 ? 5 : 5 - low });
            var stepped = Path(new Move { y = 5 }, Hold(1.5, Forward, 0, 0));
            int bottom = stepped.FindIndex(m => m.y == 5 - low);
            Expect(stepped.Any(m => m.grip == W.Stepped) && bottom > 0 && stepped[bottom].vy == 0, "it walks down " + low);
            foreach (var way in new Action<List<Move>>[] { AsMe, AsPlayer, AsNpc })
            {
                way(stepped);
                Expect(heard.All(e => e.kind == "step") && heard.Count(e => e.y == 5 - low && Math.Abs(e.x - stepped[bottom].x) < .45) == 1, "a step down of " + low + ": " + Kinds());
            }
        }
        // Over a deeper edge crouched: lowered into a hang, which the hands take
        // hold of once, and no takeoff, landing or step on the way.
        columns = (x, z) => x < 2 ? Column(new WalkSpan { Lo = 0, Hi = 10 }) : Column();
        var lowered = Path(new Move { x = 1.4, y = 10 }, Hold(3, Forward, 0, W.Duck), still);
        Expect(W.Hanging(lowered.Last().grip) && lowered.Last().y < 9, "it hangs from the edge: " + lowered.Last().grip + " at " + lowered.Last().y);
        foreach (var way in new Action<List<Move>>[] { AsMe, AsPlayer, AsNpc })
        {
            way(lowered);
            Expect(heard.Count(e => e.kind == "catch") == 1 && heard.All(e => e.kind == "catch" || e.kind == "step") && heard.Last().kind == "catch", "ducking off an edge into a hang: " + Kinds());
        }

        // A ledge three cells up: jump at it, catch it, pull up, stand on it.
        // A gap under the block that is held, so that a press there pulls up instead of pushing off.
        columns = (x, z) => x >= 1 ? Column(new WalkSpan { Lo = 0, Hi = 1.5 }, new WalkSpan { Lo = 2, Hi = 3 }) : Column();
        var foot = new Move { x = .1 };
        var hang = Path(foot, Hold(Tick, Forward, 0, W.Jump), Hold(1.5, Forward, 0, 0));
        Expect(W.Hanging(hang[hang.Count - 1].grip), "it hangs there");
        Everybody("jump catch", "jumping at a ledge and catching it", hang);
        var up = Path(hang[hang.Count - 1], Hold(Tick, Forward, 0, W.Jump | W.Hold), Hold(1.5, Forward, 0, W.Hold));
        var top = up.FindIndex(m => m.y == 3 && m.grip == 0);
        Expect(top > 0, "and pulls up");
        AsMe(up.Take(top).ToList()); Hears("", "nothing while still pulling up");
        AsMe(up.Take(top + 1).ToList()); Hears("mantle", "the humph as it is done");
        AsNpc(up); Expect(Kinds().StartsWith("mantle") && Count("mantle") == 1 && Count("land") == 0, "an NPC too: " + Kinds());
        Everybody("land", "letting go is no mantle", Path(hang[hang.Count - 1], Hold(Tick, 0, 0, W.Duck), Hold(1.45, 0, 0, 0)));
        // A peek: up a little and back to the hang.
        Everybody("", "nor is a look over it and back", Path(hang[hang.Count - 1], Hold(Tick, 0, 0, W.Jump | W.Hold), Hold(.15, 0, 0, W.Hold), Hold(1.3, 0, 0, 0)));

        // Along the ledge: hand over hand, and a chained catch is a catch.
        var along = Path(hang[hang.Count - 1], Hold(1.5, 0, Forward, 0));
        Expect(W.Hanging(along[along.Count - 1].grip) && Between(along[0], along[along.Count - 1]) > 2.5, "it gets along the ledge");
        foreach (var way in new Action<List<Move>>[] { AsMe, AsPlayer, AsNpc })
        {
            way(along);
            Expect(heard.Count == Count("climb") && heard.Count >= 4 && heard.Count <= 6, "3 cells along a ledge, .6 a hold: " + Kinds());
        }

        // Up at a beam three cells over the ground: caught once, the same along it, and off it a landing.
        columns = (x, z) => new WalkColumn { Base = 0, Spans = z == 0 ? new[] { new WalkSpan { Lo = 2.8, Hi = 3.1, Beam = true, Ways = 3 } } : new WalkSpan[0] };
        var slung = Path(new Move(), Hold(Tick, 0, 0, W.Jump), Hold(.5, 0, 0, 0));
        Expect(W.Slung(slung[slung.Count - 1].grip), "it hangs under the beam: " + slung[slung.Count - 1].grip);
        Everybody("jump catch", "jumping at a beam and catching it", slung);
        var under = Path(slung[slung.Count - 1], Hold(1.5, Forward, 0, 0));
        Expect(W.Slung(under[under.Count - 1].grip) && Between(under[0], under[under.Count - 1]) > 2.5, "it gets along the beam");
        foreach (var way in new Action<List<Move>>[] { AsMe, AsPlayer, AsNpc })
        {
            way(under);
            Expect(heard.Count == Count("climb") && heard.Count >= 4 && heard.Count <= 6, "3 cells along a beam, .6 a hold: " + Kinds());
        }
        Everybody("land", "letting go of a beam", Path(slung[slung.Count - 1], Hold(Tick, 0, 0, W.Duck), Hold(1, 0, 0, 0)));

        // A mantle in one go, two cells up.
        columns = (x, z) => x >= 1 ? Column(new WalkSpan { Lo = 0, Hi = 2 }) : Column();
        AsPlayer(Path(foot, Hold(Tick, Forward, 0, W.Jump | W.Hold), Hold(.6, Forward, 0, W.Hold)));
        Hears("jump mantle", "straight up onto a lower ledge");

        // Climbing: holds by the way climbed, none while still.
        columns = (x, z) => x >= 1 ? Column(new WalkSpan { Lo = 0, Hi = 9, Climb = 15 }) : Column();
        var climb = Path(foot, Hold(1.5, Forward, 0, W.Hold));
        Expect(W.Climbing(climb[climb.Count - 1].grip), "it climbs");
        foreach (var way in new Action<List<Move>>[] { AsMe, AsPlayer, AsNpc })
        {
            way(climb);
            Expect(heard.Count == Count("climb") && heard.Count >= 7 && heard.Count <= 8, climb[climb.Count - 1].y + " cells of climbing, .6 a hold: " + Kinds());
        }
        AsNpc(climb); heard.Clear();
        for (int i = 0; i < 40; i++) { now += Tick; Npcs(Npc("n", climb[climb.Count - 1])); }
        Hears("", "holding still on it");
        var off = climb[climb.Count - 1];
        AsNpc(climb); heard.Clear();
        off.grip = W.Spent; off.vy = 6.5; now += Tick; Npcs(Npc("n", off));
        Hears("jump", "a leap off a climb is a takeoff");
        // One really made: jump let go, pressed again within the moment, and out, whoever it is.
        var leapt = Climbed(foot, Hold(.5, Forward, 0, W.Hold), Hold(.1, 0, 0, 0), Hold(Tick, 0, 0, W.Jump | W.Hold), Hold(.25, 0, 0, W.Hold));
        Expect(leapt[leapt.Count - 1].leaps == 1 && leapt[leapt.Count - 1].x < foot.x - 1, "it leaps out");
        foreach (var way in new Action<List<Move>>[] { AsMe, AsPlayer, AsNpc })
        {
            way(leapt);
            Expect(Count("jump") == 1 && heard.Count == 1 + Count("climb"), "and is heard to, once: " + Kinds());
        }
        heard.Clear();
        columns = (x, z) => null;

        // A leap off a wall, still in the air.
        Start();
        Players(Row("o", new Move { vy = -3, y = 4 })); Players(Row("o", new Move { vy = 7.5, y = 4 })); Players(Row("o", new Move { vy = 6.5, y = 4.3 }));
        Hears("jump", "a leap off a wall is a takeoff");

        // Along a wall: feet while it runs, one long scrape while it slides.
        Start();
        Move side = new Move { y = 3, vy = -1, ride = Move.WallRun }, at;
        events.Own("me", side, 0, true, now);
        for (int i = 0; i < 40; i++) { now += Tick; side.x += .3; events.Own("me", side, .3, false, now); }
        Expect(heard.Count == Count("wallstep") && heard.Count >= 5 && heard.Count <= 6, "12 cells along a wall: " + Kinds());
        heard.Clear();
        side.ride = Move.WallSlide;
        for (int i = 0; i < 40; i++) { now += Tick; side.y -= .05; events.Own("me", side, .01, false, now); events.Own("me", side, 0, false, now); }
        Hears("slide", "sliding starts once");
        Expect(events.Sliding("player:me", out at) && at.y == side.y, "and goes on where it is");
        side.ride = 0; now += Tick; events.Own("me", side, 0, false, now);
        Expect(!events.Sliding("player:me", out at), "until it leaves the wall");
        side.ride = Move.WallSlide; events.Own("me", side, 0, false, now);
        events.Clear();
        Expect(!events.Sliding("player:me", out at) && cleared == 1 && events.Remembered == 0, "or the room");

        // The same from real ticks: a slide and the leap out from it, which gains
        // no height, and a run and the leap up from it, heard alike by everybody.
        Everybody("slide jump", "a slide and the leap out from it", Beside(-1, Hold(1, 0, 0, W.Sprint), Hold(Tick, 0, 0, W.Sprint | W.Jump), Hold(.35, 0, 0, 0)));
        Everybody("wallstep wallstep wallstep wallstep jump", "a run and the leap up from it", Beside(5, Hold(1.6, Forward, 0, W.Sprint), Hold(Tick, Forward, 0, W.Sprint | W.Jump), Hold(.35, Forward, 0, 0)));

        // Along the ground: one long scrape and no feet, however far it goes.
        var skid = Rushed(new Move(), Hold(Tick, Forward, 0, W.Sprint), Hold(Tick, Forward, 0, W.Sprint | W.Duck), Hold(2, 0, 0, W.Duck));
        Expect(Between(skid[1], skid[skid.Count - 1]) > 2.5, "a slide off a sprint goes a good way: " + Between(skid[1], skid[skid.Count - 1]));
        Everybody("skid", "a slide along the ground", skid);
        Everybody("skid jump land", "gone on from into a jump, on its feet again", Rushed(new Move(), Hold(Tick, Forward, 0, W.Sprint), Hold(Tick, Forward, 0, W.Sprint | W.Duck), Hold(.3, 0, 0, W.Duck), Hold(Tick, 0, 0, W.Jump), Hold(1.45, 0, 0, 0)));
        Everybody("", "crouching where it stands is no slide", Rushed(new Move(), Hold(1, 0, 0, W.Duck)));
        AsPlayer(skid.GetRange(0, 5));
        Expect(events.Sliding("player:other", out at) && at.ride == Move.GroundSlide, "it goes on until it rests");
        for (int i = 5; i < skid.Count; i++) { now += Tick; Players(Row("other", skid[i])); }
        Expect(!events.Sliding("player:other", out at) && skid[skid.Count - 1].crouch, "and is over then, still crouched");
        // Carried by a leap, whose rows say the same in the air, nobody slides.
        Start();
        Players(Row("o", new Move())); Players(Row("o", new Move { x = .4, y = .3, vy = 4, ride = Move.GroundSlide })); Players(Row("o", new Move { x = .8, y = .5, vy = 3, ride = Move.GroundSlide }));
        Hears("jump", "a leap an item gave is a takeoff");
        Expect(!events.Sliding("player:o", out at), "and no slide");

        // This player's own ticks, corrected by the server.
        var jump = Path(new Move(), Hold(Tick, 0, 0, W.Jump), Hold(.9, 0, 0, 0));
        int down = jump.FindIndex(2, m => m.vy == 0);
        Start();
        events.Own("me", jump[0], 0, true, now);
        for (int i = 1; i <= down; i++) { now += Tick; events.Own("me", jump[i], 0, false, now); }
        Hears("jump land", "a jump as predicted");
        events.Own("me", jump[down - 2], 0, false, now);
        for (int i = down - 1; i < jump.Count; i++) { now += Tick; events.Own("me", jump[i], 0, false, now); }
        Hears("", "put back into the air for two ticks, it isn't heard landing again");
        Start();
        events.Own("me", jump[3], 0, true, now); events.Own("me", jump[2], 0, false, now);
        Hears("", "nor does being put back up in a jump leap again");
        events.Own("me", new Move { x = 1.4 }, 0, false, now);
        for (int i = 0; i < 9; i++) events.Own("me", new Move { x = i % 2 }, 0, false, now);
        Hears("", "and corrections cover no ground");

        // Joining, coming back, and being put somewhere.
        Start();
        Players(Row("o", jump[5]), Row("p", side)); Npcs(Npc("n", up[3]), Npc("m", climb[9]));
        Hears("slide", "whoever is there already, in the air or climbing, says nothing; a scrape that was going on is heard from here");
        Start();
        Players(Row("o", new Move()));
        Players(Row("o", new Move { x = 1, y = 5, vy = 3 }, 1));
        Players(Row("o", new Move { x = 40 }, 1));
        Players(Row("o", new Move { x = 40 }, 2));
        Hears("", "a respawn or a shove is no jump, no landing and no step");
        Npcs(Npc("n", new Move())); Npcs(Npc("n", new Move { x = 1 })); Npcs(Npc("n", new Move { x = 2 }));
        Hears("", "nor is an NPC's");
        Players(Row("o", jump[down - 1])); Npcs(Npc("n", jump[down - 1])); heard.Clear();
        Players(); Npcs();
        Expect(events.Remembered == 0, "whoever leaves is forgotten");
        Players(Row("o", jump[down])); Npcs(Npc("n", jump[down]));
        Hears("", "and comes back as somebody new");
        Npcs(Npc("n", jump[down - 1])); heard.Clear(); Npcs(Npc("n", jump[down], 0)); Npcs(Npc("n", jump[down]));
        Hears("", "the dead make no sound falling");
        Players(Row("o", jump[down - 1])); events.Clear(); Players(Row("o", jump[down]));
        Hears("", "nor does losing the connection and coming back");
        Players(Row("o", jump[down - 1])); heard.Clear(); cleared = 0;
        events.Players(new StaticVoidMotionFrame { roomId = "b", rows = new[] { Row("o", jump[down]) } }, "me", now);
        Hears("", "nor another room");
        Expect(cleared == 1, "which ends the sounds of this one");

        // The creature goes a cell at a time.
        Start();
        for (int i = 0; i <= 10; i++) { events.Creature("a", true, i, 0, now); events.Creature("a", true, i, 0, now); now += .5; }
        Expect(heard.Count == Count("step") && heard.Count >= 7 && heard.All(e => e.who == "creature"), "the creature's feet: " + Kinds());
        heard.Clear(); events.Creature("a", false, 0, 0, now); events.Creature("a", true, 11, 0, now);
        Hears("", "but not while it is dead");

        // A town that is born and dies all day.
        Start();
        for (int i = 0; i < 5000; i++) Npcs(Npc("n" + i, new Move { x = i }), Npc("n" + (i + 1), new Move { ride = 0 }));
        Expect(events.Remembered <= 2, "takes no more room: " + events.Remembered);

        // The game's table.
        Func<string, float, string, MovementSoundTable.Sound> sound = (kind, from, clip) => new MovementSoundTable.Sound { @event = kind, from = from, clips = clip == null ? new string[0] : new[] { clip } };
        var table = new MovementSoundTable { sounds = new[] { sound("land", 12, "hard"), null, sound("land", 0, "soft"), sound("step", 5, "run"), sound("jump", 0, null) } };
        Expect(table.For("land", 3).clips[0] == "soft" && table.For("land", 15).clips[0] == "hard", "a hard landing may have its own sound");
        Expect(table.For("step", 4) == null && table.For("jump", 0) == null && table.For("catch", 0) == null && new MovementSoundTable().For("step", 1) == null, "what has none is silent");
        var loud = new MovementSoundTable.Sound { volume = .8f, soft = .25f, full = 16 };
        Expect(Math.Abs(loud.Volume(0) - .2) < 1e-6 && Math.Abs(loud.Volume(8) - .5) < 1e-6 && Math.Abs(loud.Volume(20) - .8) < 1e-6, "louder the harder");
        Expect(new MovementSoundTable.Sound { volume = .5f }.Volume(3) == .5f, "unless the game doesn't say so");

        Console.WriteLine(failures == 0 ? "PASS movement events" : failures + " failures");
        return failures == 0 ? 0 : 1;
    }
}
