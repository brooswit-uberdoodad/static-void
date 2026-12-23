// What a ledge or a beam fills (TileShapes.cs), against the server's own: each
// object's span from the catalog, turned every way, and each point the boxes it
// is drawn as cover. The cases are network/world/shapes.test.cjs's.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using StaticVoid;

static class TileShapesCheck
{
    static double N(string s) => double.Parse(s, CultureInfo.InvariantCulture);
    static string[] Sides(string s) => s == "-" ? null : s.Select(c => c.ToString()).ToArray();
    static int Main(string[] args)
    {
        int objects = 0, points = 0, line = 0;
        var span = new WalkSpan();
        var parts = new List<TileShapes.Part>();
        foreach (var text in File.ReadLines(args[0]))
        {
            line++;
            var f = text.Split(' ');
            if (f[0] == "obj")
            {
                // As JsonUtility leaves them: an empty one where the catalog has none.
                var ledge = new TileLedge { sides = Sides(f[4]), @base = N(f[5]), height = N(f[6]) };
                var beam = new TileBeam { ways = Sides(f[7]), @base = N(f[8]), height = N(f[9]) };
                var height = int.Parse(f[2]);
                if (!TileShapes.IsCube(f[1], height, beam)) return Fail(line, "is no cube");
                span = TileShapes.Span(f[1], height, Sides(f[3]), ledge, beam, 0, int.Parse(f[10]), 0, int.Parse(f[11]));
                parts.Clear();
                if (span.Beam || span.Lip != 0) TileShapes.Parts(span, parts);
                objects++;
            }
            else if (f[0] == "span")
            {
                var is_ = new[] { span.Lo, span.Hi, span.Climb, span.Lip, span.LipLo, span.LipHi, span.Beam ? 1 : 0, span.Ways };
                for (var i = 0; i < is_.Length; i++) if (is_[i] != N(f[i + 1])) return Fail(line, "gives " + string.Join(" ", is_.Select(v => v.ToString("R", CultureInfo.InvariantCulture))) + " for " + text);
                // No box lies in another, and the sides left out are those that lie on one.
                for (var i = 0; i < parts.Count; i++) for (var j = 0; j < i; j++)
                {
                    var a = parts[i]; var b = parts[j];
                    if (a.X0 < b.X1 - 1e-9 && b.X0 < a.X1 - 1e-9 && a.Z0 < b.Z1 - 1e-9 && b.Z0 < a.Z1 - 1e-9) return Fail(line, "draws two boxes in one place");
                }
            }
            else
            {
                double x = N(f[1]), y = N(f[2]), z = N(f[3]);
                var inside = parts.Count(p => x > p.X0 && x < p.X1 && z > p.Z0 && z < p.Z1 && y > p.Lo && y < p.Hi);
                if (inside != (f[0] == "in" ? 1 : 0)) return Fail(line, "covers " + text + " " + inside + " times");
                points++;
            }
        }
        if (objects == 0 || points == 0) return Fail(line, "nothing to check");
        if (TileShapes.IsCube("beam", 0, null) || TileShapes.IsCube("beam", 0, new TileBeam()) || TileShapes.IsCube(null, 0, null)) return Fail(line, "takes no beam for one");
        Console.WriteLine("PASS tile shapes: " + objects + " objects, " + points + " points as the server has them");
        return 0;
    }
    static int Fail(int line, string why) { Console.Error.WriteLine("FAIL line " + line + ": it " + why); return 1; }
}
