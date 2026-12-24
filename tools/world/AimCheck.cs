// What a stroke is for, as the client works it out (Runtime/StaticVoidAim.cs),
// over the server's own cases (network/world/fixtures/aim-cases.cjs says how
// one is written): made-up places from aim.test.cjs, and strokes in a real room
// from gather.test.cjs, whose pick is the thing that lost units to the stroke (or had none left).
// The things come in the order the client would have them and in the opposite one.
// Usage: AimCheck.exe CASES... Exit code 1 on failure.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using StaticVoid;

static class AimCheck
{
    static double N(string s) { return double.Parse(s, NumberStyles.Float, CultureInfo.InvariantCulture); }
    static string[] Parts(string s, char by) { return s.Length == 0 ? new string[0] : s.Split(by); }

    sealed class Cell
    {
        public WalkColumn Column;
        public double Ground, Wall;
    }

    static int Main(string[] args)
    {
        int cases = 0, picked = 0, failures = 0;
        foreach (var file in args)
        {
            int before = cases;
            foreach (var line in File.ReadLines(file))
            {
                if (line.Length == 0) continue;
                var part = line.Split('|');
                var at = part[1].Split(' ').Select(N).ToArray();
                var way = part[2].Split(' ').Select(int.Parse).ToArray();
                int want = int.Parse(part[3]);
                var things = Parts(part[4], ';').Select(t => t.Split(',').Select(N).ToArray())
                    .Select(t => new StaticVoidAim.Thing { X = t[0], Z = t[1], Reach = t[2], Ground = t[3] }).ToList();
                double flat = N(part[5]);
                var cells = new Dictionary<string, Cell>();
                foreach (var c in Parts(part[6], ';').Select(c => c.Split(',')))
                {
                    var cell = new Cell { Ground = N(c[2]), Wall = N(c[3]) };
                    if (c.Length > 4)
                    {
                        cell.Column = new WalkColumn { Base = cell.Ground, Spans = c.Skip(4).Where(s => s != "none").Select(s => s.Split(':'))
                            .Select(s => new WalkSpan { Lo = N(s[0]), Hi = N(s[1]), Ramp = s[2] == "r", Beam = s[2] == "b" }).ToList() };
                    }
                    cells[c[0] + "," + c[1]] = cell;
                }
                Func<int, int, double, bool> closed = (k, j, h) =>
                {
                    Cell c;
                    return cells.TryGetValue(k + "," + j, out c) ? StaticVoidAim.Shut(c.Column, c.Ground, c.Wall, h) : StaticVoidAim.Shut(null, flat, 0, h);
                };
                int got = StaticVoidAim.Aimed(things, at[0], at[1], at[2], way[0], way[1], closed);
                things.Reverse();
                int turned = StaticVoidAim.Aimed(things, at[0], at[1], at[2], way[0], way[1], closed);
                if (turned >= 0) turned = things.Count - 1 - turned;
                cases++;
                if (want >= 0) picked++;
                if (got == want && turned == want) continue;
                failures++;
                if (failures < 10) Console.Error.WriteLine("FAIL " + part[0] + ": " + got + " and " + turned + ", the server " + want);
            }
            if (cases == before) { failures++; Console.Error.WriteLine("FAIL no cases in " + file); }
        }
        if (failures > 0) return 1;
        Console.WriteLine("PASS the client's hint and the server's stroke are at the same thing: " + cases + " cases, " + picked + " of them at something");
        return 0;
    }
}
