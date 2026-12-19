// The client's StaticVoidWalk must land exactly where the server's walk.ts
// does. Usage: WalkParity.exe CASES (written by network/world/walk.test.cjs).
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using StaticVoid;

static class WalkParity
{
    static double Number(string text) { return double.Parse(text, NumberStyles.Float, CultureInfo.InvariantCulture); }

    static int Main(string[] args)
    {
        var solid = new HashSet<long>();
        Func<int, int, bool> blocked = (x, z) => solid.Contains(((long)x << 32) ^ (uint)z);
        double x0 = 0, z0 = 0;
        int cases = 0, ticks = 0, failures = 0;
        foreach (var line in File.ReadAllLines(args[0]))
        {
            var part = line.Split(' ');
            switch (part[0])
            {
                case "case": solid.Clear(); cases++; break;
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
        if (failures > 0 || ticks == 0) { Console.WriteLine("FAIL walk parity: " + failures + " of " + ticks + " ticks"); return 1; }
        Console.WriteLine("PASS walk parity: " + ticks + " ticks in " + cases + " cases match walk.ts exactly");
        return 0;
    }
}
