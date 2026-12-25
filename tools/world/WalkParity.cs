// The client's StaticVoidWalk must land exactly where the server's walk.ts
// does. Usage: WalkParity.exe CASES [TOWER_CASES [JUMP_CASES [CLIMB_CASES [LEDGE_CASES
// [SPRINT_CASES [BODY_CASES [SLOPE_CASES [WALLRUN_CASES [RUSH_CASES [STEPDOWN_CASES [HOLDLEAP_CASES [CROUCH_CASES [CHAIN_CASES [OVERHEAD_CASES [SKID_CASES [LOADING_CASES [WAYS_CASES [RISING_CASES [LOW_CASES]]]]]]]]]]]]]]]]]]] (written by network/world/walk.test.cjs,
// tower.test.cjs, jump.test.cjs, climb.test.cjs, ledge.test.cjs, sprint.test.cjs,
// bodies.test.cjs, slope.test.cjs, wallrun.test.cjs, rush.test.cjs, stepdown.test.cjs, holdleap.test.cjs, crouch.test.cjs, chain.test.cjs, overhead.test.cjs, skid.test.cjs, loading.test.cjs, ways.test.cjs, rising-ground.test.cjs and low-overhang.test.cjs). BODY_CASES hold
// StaticVoidBodies to bodies.ts. SLOPE_CASES give cells of ground, some too steep
// to stand on. WALLRUN_CASES give a walker wallrun time and solid tiles their height.
// RUSH_CASES give a walker the skills its sprint builds up speed by. LOADING_CASES
// say what a tick comes to while something is being loaded. WAYS_CASES put on a walker
// what changes how it moves (WalkWays); their ticks are as they are asked of it.
// RISING_CASES and LOW_CASES have open land of some height and slope around what is built.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using StaticVoid;

static class WalkParity
{
    static double Number(string text) { return double.Parse(text, NumberStyles.Float, CultureInfo.InvariantCulture); }

    // Open land around what is built (rising-ground.test.cjs land): Y, rising by X
    // along X between From and To, and by Z along Z everywhere.
    sealed class Land : IWalkTerrain
    {
        public Func<int, int, WalkColumn> Built;
        public double Y, X, Z, From, To;
        public double? GroundAt(double x, double z) { return Y + X * Math.Max(From, Math.Min(To, x)) + Z * z; }
        public WalkColumn Column(int x, int z) { return Built(x, z); }
    }

    static int Main(string[] args)
    {
        var solid = new HashSet<long>();
        Func<int, int, bool> blocked = (x, z) => solid.Contains(((long)x << 32) ^ (uint)z);
        double x0 = 0, z0 = 0, y0 = 0;
        int cases = 0, ticks = 0, failures = 0, reach = 0, questions = 0, climbs = 0, moves = 0;
        double vy0 = 0;
        bool crouch0 = false, hands = true;
        int grip0 = 0, mantles = 0, climbing = 0, hanging = 0, slung = 0, sprints = 0;
        double sprint = 0, tall = 0;
        int crowded = 0, turned = 0, laden = 0;
        var others = new List<StaticVoidBodies.Other>();
        var columns = new Dictionary<long, WalkColumn>();
        Func<int, int, WalkColumn> built = (cx, cz) => { WalkColumn c; return columns.TryGetValue(((long)cx << 32) ^ (uint)cz, out c) ? c : null; }, column = built;
        // Cells of ground, each its corner's height and those east and north of
        // it: with any, a case has slopes.
        var grades = new Dictionary<long, WalkGrade>();
        double steep = 0;
        int slid = 0;
        // The walker's wallrun, null for none, and how high the solid tiles are.
        WalkWallrun wallrun = null;
        int wallran0 = 0, wallran = 0, kick0 = 0, ride0 = 0, leaps = 0, slides = 0, letgo = 0, looks = 0;
        // Its ticks of feathering in all, and those used.
        int feather = 0, feathered0 = 0, feathers = 0, both = 0;
        // What the walker's sprint builds up by, null for one speed.
        SprintSkills skills = null;
        int pace0 = 0, way0 = 0, speed0 = 0, course0 = 0, rushed = 0;
        // What is on it that changes how it moves.
        var ways = new WalkWays();
        int wayward = 0;
        var walls = new Dictionary<long, double>();
        Func<int, int, double> wall = (cx, cz) => { double h; return walls.TryGetValue(((long)cx << 32) ^ (uint)cz, out h) ? h : 0; };
        Func<int, int, WalkGrade> slope = (cx, cz) => { WalkGrade g; return grades.TryGetValue(((long)cx << 32) ^ (uint)cz, out g) ? g : default(WalkGrade); };
        Func<Func<int, int, WalkGrade>> slopes = () => grades.Count > 0 ? slope : null;
        var loaded = new HashSet<long>();
        var marks = new HashSet<string>();
        Func<int, int, long> pack = (a, b) => ((long)a << 32) ^ (uint)b;
        var lines = new List<string>(File.ReadAllLines(args[0]));
        for (int a = 1; a < args.Length; a++) lines.AddRange(File.ReadAllLines(args[a]));
        foreach (var line in lines)
        {
            var part = line.Split(' ');
            switch (part[0])
            {
                case "case": solid.Clear(); columns.Clear(); cases++; hands = true; sprint = 0; tall = 0; others.Clear(); grades.Clear(); steep = 0; column = built; wallrun = null; walls.Clear(); skills = null; ways = new WalkWays(); feather = 0; break;
                case "ways": ways = new WalkWays(); foreach (var way in part[1].Split(',')) ways.Add(way); break;
                case "hands": hands = part[1] == "1"; break;
                case "sprint": sprint = Number(part[1]); break;
                case "skills": skills = new SprintSkills { Sprint = Number(part[1]), Acceleration = Number(part[2]), Juke = Number(part[3]), TurnRate = Number(part[4]) }; break;
                case "land": column = new Land { Built = built, Y = Number(part[1]), X = Number(part[2]), Z = Number(part[3]), From = Number(part[4]), To = Number(part[5]) }.Column; break;
                case "steep": steep = Number(part[1]); break;
                case "wr": wallrun = new WalkWallrun { Ticks = int.Parse(part[1]), Damper = Number(part[2]), Wall = wall }; break;
                case "wj": wallrun.LeapUp = Number(part[1]); wallrun.LeapOut = Number(part[2]); wallrun.LeapPush = int.Parse(part[3]); wallrun.LeapGrace = int.Parse(part[4]); break;
                case "fe": feather = int.Parse(part[1]); break;
                case "tw": walls[((long)int.Parse(part[1]) << 32) ^ (uint)int.Parse(part[2])] = (float)Number(part[3]); break;
                case "g":
                {
                    // The client has the payload's numbers as floats.
                    float corner = (float)Number(part[3]), east = (float)Number(part[4]), north = (float)Number(part[5]), far = (float)Number(part[6]);
                    grades[((long)int.Parse(part[1]) << 32) ^ (uint)int.Parse(part[2])] =
                        new WalkGrade { Known = true, Y = corner, Steep = StaticVoidWalk.TooSteep(corner, east, north, far, steep) };
                    break;
                }
                case "col":
                    columns[((long)int.Parse(part[1]) << 32) ^ (uint)int.Parse(part[2])] =
                        new WalkColumn { Base = Number(part[3]), Spans = new List<WalkSpan>() };
                    break;
                case "sp":
                    column(int.Parse(part[1]), int.Parse(part[2])).Spans.Add(new WalkSpan { Lo = Number(part[3]), Hi = Number(part[4]),
                        Climb = part.Length > 5 ? int.Parse(part[5]) : 0 });
                    break;
                // A ledge out of the block above it (its faces, from where to where), and that block a beam instead.
                case "lip":
                case "beam":
                {
                    var spans = column(int.Parse(part[1]), int.Parse(part[2])).Spans;
                    var span = spans[spans.Count - 1];
                    if (part[0] == "beam") { span.Beam = true; span.Ways = int.Parse(part[3]); }
                    else { span.Lip = int.Parse(part[3]); span.LipLo = Number(part[4]); span.LipHi = Number(part[5]); }
                    spans[spans.Count - 1] = span;
                    break;
                }
                case "rp":
                    column(int.Parse(part[1]), int.Parse(part[2])).Spans.Add(new WalkSpan { Lo = Number(part[3]), Hi = Number(part[4]), Ramp = true,
                        X = Number(part[5]), Z = Number(part[6]), Dx = Number(part[7]), Dz = Number(part[8]) });
                    break;
                case "t": x0 = Number(part[1]); z0 = Number(part[2]); y0 = Number(part[3]); break;
                case "ti":
                {
                    y0 = StaticVoidWalk.Reseat(column, x0, z0, y0);
                    StaticVoidWalk.Climb(ref x0, ref z0, ref y0, int.Parse(part[1]), int.Parse(part[2]), blocked, column, slopes: slopes());
                    climbs++;
                    double ex = Number(part[3]), ez = Number(part[4]), ey = Number(part[5]);
                    if (x0 != ex || z0 != ez || y0 != ey)
                    {
                        if (failures++ < 5) Console.WriteLine("FAIL climb case " + cases + ": " + x0.ToString("R") + "," + z0.ToString("R") + "," + y0.ToString("R") + " expected " + part[3] + "," + part[4] + "," + part[5]);
                        x0 = ex; z0 = ez; y0 = ey;
                    }
                    break;
                }
                case "w":
                    x0 = Number(part[1]); z0 = Number(part[2]); y0 = Number(part[3]); vy0 = Number(part[4]); crouch0 = part[5] == "1";
                    grip0 = part.Length > 6 ? int.Parse(part[6]) : 0;
                    wallran0 = part.Length > 7 ? int.Parse(part[7]) : 0;
                    kick0 = part.Length > 8 ? int.Parse(part[8]) : 0;
                    ride0 = part.Length > 9 ? int.Parse(part[9]) : 0;
                    pace0 = part.Length > 10 ? int.Parse(part[10]) : 0;
                    way0 = part.Length > 11 ? int.Parse(part[11]) : 0;
                    feathered0 = part.Length > 12 ? int.Parse(part[12]) : 0;
                    speed0 = part.Length > 13 ? int.Parse(part[13]) : 0;
                    course0 = part.Length > 14 ? int.Parse(part[14]) : 0;
                    break;
                case "ru":
                {
                    // One tick of somebody who may sprint, among the others if there are any.
                    int mx = int.Parse(part[1]), mz = int.Parse(part[2]), asked = int.Parse(part[3]), steps = 0;
                    // As StaticVoidFirstPerson predicts it.
                    ways.Under(ref mx, ref mz, ref asked);
                    var most = sprint;
                    var by = skills;
                    ways.Sprint(ref most, ref by);
                    var free = hands && ways.Handy;
                    var run = ways.Grounded ? null : ways.Wallborne ? new WalkWallrun { Ticks = WalkWays.Endless, Damper = wallrun.Damper, Wall = wallrun.Wall,
                        LeapUp = wallrun.LeapUp, LeapOut = wallrun.LeapOut, LeapPush = wallrun.LeapPush, LeapGrace = wallrun.LeapGrace } : wallrun;
                    var floats = ways.Feather(feather);
                    if (ways.Still) pace0 = way0 = speed0 = course0 = 0;
                    if (mx != int.Parse(part[1]) || mz != int.Parse(part[2]) || asked != int.Parse(part[3])) wayward++;
                    var from = new StaticVoidBodies.Walker { x = x0, z = z0, y = y0, vy = vy0, crouch = crouch0, grip = grip0, wallran = wallran0, kick = kick0, ride = ride0, feathered = feathered0, pace = pace0, way = way0, speed = speed0, course = course0 };
                    var to = StaticVoidBodies.Run(from, mx, mz, asked, most, by, (at, bits, step, gx, gz) =>
                    {
                        steps++;
                        StaticVoidBodies.Tick tick = (ax, az, act) =>
                        {
                            var n = at;
                            StaticVoidWalk.Move(ref n.x, ref n.z, ref n.y, ref n.vy, ref n.crouch, ref n.grip, ref n.wallran, ref n.kick, ref n.ride, ref n.feathered, ax, az, act, blocked, column, free, step, slopes(), run, floats);
                            return n;
                        };
                        return others.Count > 0 ? StaticVoidBodies.Among(at, gx, gz, bits, tick, others, column, step, tall) : tick(gx, gz, bits);
                    });
                    if (steps > 1) rushed++;
                    moves++;
                    var expected = new StaticVoidBodies.Walker { x = Number(part[4]), z = Number(part[5]), y = Number(part[6]), vy = Number(part[7]), crouch = part[8] == "1",
                        grip = int.Parse(part[9]), wallran = int.Parse(part[10]), kick = int.Parse(part[11]), ride = int.Parse(part[12]), pace = int.Parse(part[13]), way = int.Parse(part[14]), feathered = int.Parse(part[15]),
                        speed = int.Parse(part[16]), course = int.Parse(part[17]) };
                    if (!to.Equals(expected) && failures++ < 5)
                        Console.WriteLine("FAIL sprint case " + cases + ": " + to.x.ToString("R") + "," + to.z.ToString("R") + "," + to.y.ToString("R") + "," + to.vy.ToString("R") + "," + to.crouch + "," + to.grip + "," + to.wallran + "," + to.kick + "," + to.ride + "," + to.pace + "," + to.way + "," + to.feathered + "," + to.speed + "," + to.course + " expected " + string.Join(",", part, 4, part.Length - 4));
                    x0 = expected.x; z0 = expected.z; y0 = expected.y; vy0 = expected.vy; crouch0 = expected.crouch;
                    grip0 = expected.grip; wallran0 = expected.wallran; kick0 = expected.kick; ride0 = expected.ride; feathered0 = expected.feathered; pace0 = expected.pace; way0 = expected.way; speed0 = expected.speed; course0 = expected.course;
                    break;
                }
                case "mv":
                {
                    int act = int.Parse(part[3]), held = grip0;
                    double goX, goZ;
                    if (vy0 == 0 && StaticVoidWalk.Downhill(slopes(), column, blocked, StaticVoidWalk.CellOf(x0), StaticVoidWalk.CellOf(z0), out goX, out goZ)) slid++;
                    int used = wallran0, floated = feathered0;
                    StaticVoidWalk.Move(ref x0, ref z0, ref y0, ref vy0, ref crouch0, ref grip0, ref wallran0, ref kick0, ref ride0, ref feathered0, int.Parse(part[1]), int.Parse(part[2]), act, blocked, column, hands, sprint, slopes(), wallrun, feather);
                    if (wallran0 > used) wallran++;
                    if (wallran0 > used + 1) leaps++;
                    if (StaticVoidWalk.Clinging(held) && StaticVoidWalk.Leaping(kick0) != 0) letgo++;
                    if (StaticVoidWalk.RideState(ride0) == StaticVoidWalk.Slides) slides++;
                    if (feathered0 > floated) { feathers++; if (wallran0 == used + 1) both++; }
                    if (sprint > 0 && StaticVoidWalk.Sprinted(held, grip0, crouch0, int.Parse(part[1]), int.Parse(part[2]), act)) sprints++;
                    moves++;
                    if (grip0 >= 1 && grip0 <= 4) mantles++;
                    if (StaticVoidWalk.Climbing(grip0)) climbing++;
                    if (StaticVoidWalk.Hanging(grip0)) hanging++;
                    if (StaticVoidWalk.Slung(grip0)) slung++;
                    double ex = Number(part[4]), ez = Number(part[5]), ey = Number(part[6]), evy = Number(part[7]);
                    bool ec = part[8] == "1";
                    int eg = part.Length > 9 ? int.Parse(part[9]) : 0;
                    int ew = part.Length > 10 ? int.Parse(part[10]) : 0;
                    int ek = part.Length > 11 ? int.Parse(part[11]) : 0;
                    int er = part.Length > 12 ? int.Parse(part[12]) : 0;
                    int ef = part.Length > 13 ? int.Parse(part[13]) : 0;
                    if (x0 != ex || z0 != ez || y0 != ey || vy0 != evy || crouch0 != ec || grip0 != eg || wallran0 != ew || kick0 != ek || ride0 != er || feathered0 != ef)
                    {
                        if (failures++ < 5) Console.WriteLine("FAIL move case " + cases + ": " + x0.ToString("R") + "," + z0.ToString("R") + "," + y0.ToString("R") + "," + vy0.ToString("R") + "," + crouch0 + "," + grip0 + "," + wallran0 + "," + kick0 + "," + ride0 + "," + feathered0 + " expected " + string.Join(",", part, 4, part.Length - 4));
                        x0 = ex; z0 = ez; y0 = ey; vy0 = evy; crouch0 = ec; grip0 = eg; wallran0 = ew; kick0 = ek; ride0 = er; feathered0 = ef;
                    }
                    break;
                }
                case "looks":
                    looks++;
                    if (StaticVoidWalk.Looks(int.Parse(part[1]), Number(part[2])) != int.Parse(part[3]) && failures++ < 5) Console.WriteLine("FAIL looks " + line);
                    break;
                case "tall": tall = Number(part[1]); break;
                case "o":
                    others.Add(new StaticVoidBodies.Other { x = Number(part[1]), z = Number(part[2]), y = Number(part[3]), height = Number(part[4]),
                        built = part[5] != "open", ground = part[5] != "open" ? Number(part[5]) : 0 });
                    break;
                case "at":
                {
                    // Where somebody at rest is for everybody else.
                    var stands = StaticVoidBodies.At(column, new StaticVoidBodies.Walker { x = Number(part[1]), z = Number(part[2]), y = Number(part[3]), crouch = part[5] == "1" });
                    if (stands.y != Number(part[4]) && failures++ < 5) Console.WriteLine("FAIL standing case " + cases + ": " + stands.y.ToString("R") + " expected " + part[4]);
                    crowded++;
                    break;
                }
                case "am":
                {
                    // One tick among the others from the walker "w" set.
                    int mx = int.Parse(part[1]), mz = int.Parse(part[2]), act = int.Parse(part[3]);
                    var from = new StaticVoidBodies.Walker { x = x0, z = z0, y = y0, vy = vy0, crouch = crouch0, grip = grip0, wallran = wallran0, kick = kick0, ride = ride0, feathered = feathered0 };
                    StaticVoidBodies.Tick tick = (ax, az, bits) =>
                    {
                        var n = from;
                        StaticVoidWalk.Move(ref n.x, ref n.z, ref n.y, ref n.vy, ref n.crouch, ref n.grip, ref n.wallran, ref n.kick, ref n.ride, ref n.feathered, ax, az, bits, blocked, column, hands, sprint, slopes(), wallrun, feather);
                        return n;
                    };
                    var to = StaticVoidBodies.Among(from, mx, mz, act, tick, others, column, sprint, tall);
                    var alone = tick(mx, mz, act);
                    crowded++;
                    if (to.x != alone.x || to.z != alone.z || to.y != alone.y) turned++;
                    if (to.x != Number(part[4]) || to.z != Number(part[5]) || to.y != Number(part[6]) || to.vy != Number(part[7]) ||
                        to.crouch != (part[8] == "1") || to.grip != int.Parse(part[9]) || to.wallran != (part.Length > 10 ? int.Parse(part[10]) : 0) || to.kick != (part.Length > 11 ? int.Parse(part[11]) : 0) || to.ride != (part.Length > 12 ? int.Parse(part[12]) : 0) || to.feathered != (part.Length > 13 ? int.Parse(part[13]) : 0))
                    {
                        if (failures++ < 5) Console.WriteLine("FAIL body case " + cases + ": " + to.x.ToString("R") + "," + to.z.ToString("R") + "," + to.y.ToString("R") + "," + to.vy.ToString("R") + "," + to.crouch + "," + to.grip + "," + to.wallran + "," + to.kick + "," + to.ride + "," + to.feathered + "," + to.speed + "," + to.course + " expected " + string.Join(",", part, 4, part.Length - 4));
                    }
                    break;
                }
                case "held": reach = int.Parse(part[1]); loaded.Clear(); marks.Clear(); break;
                // What a tick comes to while its walker loads something.
                case "la":
                    int lx = int.Parse(part[1]), lz = int.Parse(part[2]), lact = int.Parse(part[3]);
                    StaticVoidWalk.Laden(ref lx, ref lz, ref lact, Number(part[4]));
                    laden++;
                    if ((lx != int.Parse(part[5]) || lz != int.Parse(part[6]) || lact != int.Parse(part[7])) && failures++ < 5)
                        Console.WriteLine("FAIL loading case " + string.Join(" ", part) + ": " + lx + "," + lz + "," + lact);
                    break;
                case "c": loaded.Add(pack(int.Parse(part[1]), int.Parse(part[2]))); break;
                case "m": marks.Add(part[1] + " " + part[2] + " " + part[3] + " " + part[4]); break;
                case "q":
                {
                    questions++;
                    int qx = int.Parse(part[1]), qz = int.Parse(part[2]);
                    bool answer = StaticVoidWalk.Held(qx, qz, reach, 32, (cx, cz) => loaded.Contains(pack(cx, cz)),
                        (cx, cz, mx, mz) => marks.Contains(cx + " " + cz + " " + mx + " " + mz));
                    if (answer != (part[3] == "1") && failures++ < 5)
                        Console.WriteLine("FAIL held " + qx + "," + qz + " reach " + reach + ": " + answer);
                    break;
                }
                case "b": solid.Add(((long)int.Parse(part[1]) << 32) ^ (uint)int.Parse(part[2])); break;
                case "s": x0 = Number(part[1]); z0 = Number(part[2]); break;
                case "i":
                    StaticVoidWalk.Slide(ref x0, ref z0, int.Parse(part[1]), int.Parse(part[2]), blocked);
                    ticks++;
                    double x = Number(part[3]), z = Number(part[4]);
                    if (x0 != x || z0 != z)
                    {
                        if (failures++ < 5) Console.WriteLine("FAIL case " + cases + ": " + x0.ToString("R") + "," + z0.ToString("R") + " expected " + part[3] + "," + part[4]);
                        x0 = x; z0 = z;
                    }
                    break;
            }
        }
        if (failures > 0 || ticks == 0 || questions == 0) { Console.WriteLine("FAIL walk parity: " + failures + " of " + ticks + " ticks and " + questions + " held questions"); return 1; }
        if (args.Length > 1 && climbs == 0) { Console.WriteLine("FAIL walk parity: no climb ticks"); return 1; }
        if (args.Length > 2 && moves == 0) { Console.WriteLine("FAIL walk parity: no jump/crouch ticks"); return 1; }
        if (args.Length > 2 && mantles == 0) { Console.WriteLine("FAIL walk parity: no mantling ticks"); return 1; }
        if (args.Length > 3 && climbing == 0) { Console.WriteLine("FAIL walk parity: no ticks on a tagged face"); return 1; }
        if (args.Length > 4 && hanging == 0) { Console.WriteLine("FAIL walk parity: no ticks hanging from a ledge"); return 1; }
        if (args.Length > 5 && sprints == 0) { Console.WriteLine("FAIL walk parity: no sprinting ticks"); return 1; }
        if (args.Length > 6 && turned == 0) { Console.WriteLine("FAIL walk parity: nobody met anybody"); return 1; }
        if (args.Length > 7 && slid == 0) { Console.WriteLine("FAIL walk parity: no ticks sliding down a slope"); return 1; }
        if (args.Length > 8 && wallran == 0) { Console.WriteLine("FAIL walk parity: no wallrunning ticks"); return 1; }
        if (args.Length > 8 && leaps == 0) { Console.WriteLine("FAIL walk parity: no leaps off a wall"); return 1; }
        if (args.Length > 8 && slides == 0) { Console.WriteLine("FAIL walk parity: nobody slides on a wall"); return 1; }
        if (args.Length > 9 && rushed == 0) { Console.WriteLine("FAIL walk parity: no sprinting ticks of several steps"); return 1; }
        if (args.Length > 10 && (feathers == 0 || both == 0)) { Console.WriteLine("FAIL walk parity: no feathering ticks, or none in a wallrun"); return 1; }
        if (args.Length > 12 && (letgo == 0 || looks == 0)) { Console.WriteLine("FAIL walk parity: no leaps off a face or a ledge"); return 1; }
        if (args.Length > 14 && slung == 0) { Console.WriteLine("FAIL walk parity: no ticks hanging under a beam"); return 1; }
        if (args.Length > 17 && wayward == 0) { Console.WriteLine("FAIL walk parity: nothing changes how anybody moves"); return 1; }
        if (args.Length > 16 && laden == 0) { Console.WriteLine("FAIL walk parity: nobody loads anything"); return 1; }
        Console.WriteLine("PASS walk parity: " + ticks + " ticks, " + climbs + " climb ticks, " + moves + " jump/crouch ticks (" + mantles + " mantling, " + climbing + " on tagged faces, " + hanging + " hanging (" + slung + " under a beam), " + sprints + " sprinting, " + rushed + " sprinting in several steps, " + slid + " sliding, " + wallran + " wallrunning (" + slides + " sliding down one), " + leaps + " leaping off a wall, " + letgo + " off what was held, " + feathers + " feathering, " + both + " of them in a wallrun), " + crowded + " ticks among others (" + turned + " stopped or turned) in " + cases + " cases and " + questions + " held questions, and " + laden + " ticks while loading, match walk.ts exactly");
        return 0;
    }
}
