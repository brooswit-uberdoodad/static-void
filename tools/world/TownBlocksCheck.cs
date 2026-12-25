// The towns' blocks as the client keeps them (Runtime/TownBlocks.cs), fed the
// rows the world server's views gave a player before and after a breach was
// opened (towns.test.cjs --cases): the spans over every cell must be the
// server's own, in its order, and only the blocks knocked out may be reported.
// Then outposts and their roads (country.test.cjs --cases): the height their
// ground is laid out over is the server's, before a block of them stands.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using StaticVoid;

namespace UnityEngine { }

static class TownBlocksCheck
{
    static void Need(bool ok, string what) { if (!ok) throw new Exception("FAIL " + what); }
    static double N(string s) => double.Parse(s, CultureInfo.InvariantCulture);
    static WalkSpan Span(string s)
    {
        var n = s.Split(',');
        return new WalkSpan { Lo = N(n[0]), Hi = N(n[1]), Ramp = n[2] == "1", X = N(n[3]), Z = N(n[4]), Dx = N(n[5]), Dz = N(n[6]), Climb = int.Parse(n[7]) };
    }
    static IEnumerable<string> Parts(string s) => s.Length == 0 ? new string[0] : s.Split(';');

    static int Main(string[] args)
    {
        var known = new Dictionary<(int, int, int, int, int), WalkSpan>();
        var towns = new TownBlocks((id, x, y, z, turns) => known.TryGetValue((id, x, y, z, turns), out var s) ? s : (WalkSpan?)null);
        var sent = new HashSet<string>();
        int frames = 0, cells = 0, spans = 0, opened = 0;
        List<string> work = new List<string>(), section = new List<string>(), cell = new List<string>();
        foreach (var line in File.ReadLines(args[0]))
        {
            if (line.StartsWith("frame")) { work.Clear(); section.Clear(); cell.Clear(); continue; }
            if (line.StartsWith("work")) { work.Add(line); continue; }
            if (line.StartsWith("section")) { section.Add(line); continue; }
            if (line.StartsWith("cell")) { cell.Add(line); continue; }
            if (line != "end") continue;
            var add = new List<StaticVoidWork>();
            foreach (var w in work.Select(l => l.Split(' ')))
            {
                var blocks = Parts(w[6]).Select(b => b.Split(',').Select(int.Parse).ToArray()).ToArray();
                var over = Parts(w[7]).Select(Span).ToArray();
                for (int i = 0; i < blocks.Length; i++) known[(blocks[i][0], blocks[i][1], blocks[i][2], blocks[i][3], blocks[i][4])] = over[i];
                if (sent.Add(w[1])) add.Add(new StaticVoidWork { key = w[1], town = w[2], name = w[3], index = int.Parse(w[4]), full = w[5], blocks = blocks.SelectMany(b => b).ToArray() });
            }
            var changes = new List<TownBlocks.Change>();
            var added = new List<TownBlocks.Work>();
            // Out of order, as rows may come.
            add.Reverse();
            towns.Apply(new StaticVoidTownsFrame { keys = work.Select(l => l.Split(' ')[1]).ToArray(), add = add.ToArray(),
                masonry = section.Select(l => l.Split(' ')).Select(m => new StaticVoidMasonry { work = m[1], section = int.Parse(m[2]), state = m[3] }).ToArray() },
                added, new List<TownBlocks.Work>(), changes);
            Need(added.Count == add.Count, "every work is read");
            Need(frames > 0 || changes.Count == 0, "what stood before is no news");
            if (frames > 0) { opened = changes.Count; Need(changes.All(c => c.Now == 0 && c.Was == 3), "only what was knocked out changed"); }
            foreach (var c in cell.Select(l => l.Split(' ')))
            {
                var expected = Parts(c[3]).Select(Span).ToArray();
                var got = towns.Spans(int.Parse(c[1]), int.Parse(c[2]));
                Need(expected.SequenceEqual(got), "cell " + c[1] + "," + c[2] + " in frame " + frames);
                cells++; spans += got.Count;
            }
            frames++;
        }
        Need(frames == 2 && opened == 2 && spans > 1000, frames + " frames, " + opened + " opened, " + spans + " spans");
        var gone = new List<TownBlocks.Work>();
        towns.Apply(new StaticVoidTownsFrame { keys = new string[0] }, new List<TownBlocks.Work>(), gone, new List<TownBlocks.Change>());
        Need(gone.Count == sent.Count && towns.Works.Count == 0, "all of it goes when it is far");
        int lands = 0, laid = 0, bare = 0;
        var works = new List<string[]>();
        var ground = new List<string[]>();
        foreach (var l in File.ReadLines(args[1]).Select(text => text.Split(' ')))
        {
            if (l[0] == "land") { works.Clear(); ground.Clear(); continue; }
            if (l[0] == "work") { works.Add(l); continue; }
            if (l[0] == "ground") { ground.Add(l); continue; }
            if (l[0] != "done") continue;
            var add = works.Select(w =>
            {
                var blocks = Parts(w[5]).SelectMany(b => b.Split(',').Select(int.Parse)).ToArray();
                return new StaticVoidWork { key = w[1], town = w[2], name = w[3], index = int.Parse(w[4]), full = new string('3', blocks.Length / 5), blocks = blocks };
            }).ToArray();
            var land = new TownBlocks((id, x, y, z, turns) => new WalkSpan { Lo = y, Hi = y + 1 });
            land.Apply(new StaticVoidTownsFrame { keys = add.Select(w => w.key).ToArray(), add = add },
                new List<TownBlocks.Work>(), new List<TownBlocks.Work>(), new List<TownBlocks.Change>());
            foreach (var g in ground)
            {
                int? expected = g[3] == "none" ? (int?)null : int.Parse(g[3]);
                Need(land.Raised(int.Parse(g[1]), int.Parse(g[2]), float.Parse(g[4], System.Globalization.CultureInfo.InvariantCulture)) == expected, "ground of " + g[1] + "," + g[2] + " in land " + lands);
                if (expected == null) bare++; else laid++;
            }
            lands++;
        }
        Need(lands == 3 && laid > 300 && bare > 20, lands + " lands, " + laid + " cells laid, " + bare + " bare");
        // Paint-only state: three records, one real footing, never an extra slab.
        var paint = new TownBlocks((id,x,y,z,turns)=> new WalkSpan { Lo = id==1 ? y : y-.25, Hi = id==1 ? y+1 : y }, paintOf: id=>id==890?1:0);
        var marks = new StaticVoidWork { key="road",town="alpha",name="road",index=1128, full="353", blocks=new [] {890,0,5,0,0, 1,1,4,0,0, 890,1,5,0,0} };
        Action<string,bool> frame = (state,add) => paint.Apply(new StaticVoidTownsFrame {keys=new[]{"road"}, add=add?new[]{marks}:new StaticVoidWork[0], masonry=new[]{new StaticVoidMasonry{work="road",section=0,state=state}}},new List<TownBlocks.Work>(),new List<TownBlocks.Work>(),new List<TownBlocks.Change>());
        frame("000",true);
        Need(paint.PaintAt(0,0)==null && paint.Raised(0,0,5.17f)==null && paint.Spans(0,0).Count==0,"unpaid paint preserves natural ground");
        frame("353",false);
        Need(paint.PaintAt(0,0)?.Paint==1 && paint.Raised(0,0,5.17f)==null && paint.Spans(0,0).Count==0,"paid paint preserves natural ground");
        Need(paint.PaintAt(1,0)?.Paint==1 && paint.Raised(1,0,4.4f)==4 && paint.Spans(1,0).Count==1,"actual footing remains; no paint slab");
        frame("050",false);
        Need(paint.PaintAt(0,0)==null && paint.Spans(0,0).Count==0 && paint.Spans(1,0).Count==1,"removal clears paint, not the physical footing");
        Console.WriteLine("PASS town blocks: " + spans + " spans over " + cells + " cells as the server has them, a two-block breach included; ground under " + laid + " cells of outposts, their roads and paths");
        return 0;
    }
}
