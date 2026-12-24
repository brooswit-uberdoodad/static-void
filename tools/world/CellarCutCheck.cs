// A saved outside-town cellar with a floor four cells below grade and a ceiling.
// Verify the visual cut agrees with the same planned height used for movement,
// and contrast a normal deep footing whose lower blocks aren't yet exposed.
using System;
using System.Collections.Generic;
using StaticVoid;
namespace UnityEngine { }
static class CellarCutCheck
{
    static void Need(bool value, string what) { if (!value) throw new Exception(what); }
    static void Main() {
        var town = new TownBlocks((id,x,y,z,t) => new WalkSpan { Lo = y, Hi = id == 1 ? y : y + 1 }, floorCap:id=>id==9, paintOf:id=>id==890?1:0);
        town.Apply(new StaticVoidTownsFrame {
            keys = new[] {"farm","footing","mixed","cap"},
            add = new[] {
                new StaticVoidWork { key="farm", town="ember", name="farm", index=1128, full="33", blocks=new[]{1,0,-4,0,0,1,0,0,0,0}},
                new StaticVoidWork { key="footing", town="ember", name="farm", index=1130, full="33333",
                    blocks=new[]{2,1,-4,0,0,2,1,-3,0,0,2,1,-2,0,0,2,1,-1,0,0,1,1,0,0,0}},
                new StaticVoidWork {key="mixed",town="ember",name="farm",index=1132,full="333",blocks=new[]{1,2,-4,0,0,890,2,-3,0,0,1,2,0,0,0}},
                new StaticVoidWork {key="cap",town="ember",name="farm",index=1134,full="33",blocks=new[]{9,3,-4,0,0,1,3,-2,0,0}}
            },
            masonry=new[]{
                new StaticVoidMasonry {work="farm",section=0,state="33"},
                new StaticVoidMasonry {work="footing",section=0,state="30000"},
                new StaticVoidMasonry {work="mixed",section=0,state="030"}, new StaticVoidMasonry{work="cap",section=0,state="00"}
            }
        },new List<TownBlocks.Work>(),new List<TownBlocks.Work>(),new List<TownBlocks.Change>());
        Need(town.Raised(0,0,0)==-4,"cellar movement base");
        Need(town.PaintAt(2,0)?.Paint==1 && town.Spans(2,0).Count==0,"paid mixed-column paint remains visible but nonphysical");
        Need(town.Raised(2,0,0)==-4 && town.Bed(2,0,0,b=>true).Value.Earth && town.Bed(2,0,0,b=>true).Value.Lo==-4,"paint cannot fill the planned cellar excavation gap");
        Need(town.Raised(3,0,0)==-2 && !town.Bed(3,0,0,b=>true).HasValue,"fused cap virtual top cannot create a false excavation gap");
        var bed=town.Bed(0,0,0,b=>true);
        Need(bed.HasValue && bed.Value.Lo==-4 && bed.Value.WS==-4,"excavate the below-grade floor, not the ceiling");
        Need(!town.Bed(1,0,0,b=>true).HasValue,"unfinished continuous foundation remains covered");
        var cut=GroundCut.Of(1,(x,z)=>x==0&&z==0?bed:null,(x,z)=>0);
        Need(cut!=null&&cut.Sides.Count>0,"cellar opens lower terrain and earth sides");
        town.Apply(new StaticVoidTownsFrame { keys=new[]{"farm","footing"}, masonry=new[]{new StaticVoidMasonry{work="farm",section=0,state="03"}} },
            new List<TownBlocks.Work>(),new List<TownBlocks.Work>(),new List<TownBlocks.Change>());
        var missing=town.Bed(0,0,0,b=>true);
        Need(missing.HasValue && missing.Value.Earth && missing.Value.Lo==-4,"destroyed floor still exposes excavated earth");
        var bare=GroundCut.Of(1,(x,z)=>x==0&&z==0?missing:null,(x,z)=>0);
        // Count actual horizontal upward-facing triangles, not merely the
        // lowered vertices of vertical retaining walls. A corner is one
        // quarter-cell of bare ground at exactly the movement base.
        int floorFaces=0; double floorArea=0;
        for(int i=0;i<bare.Sides.Count;i+=3) {
            var a=bare.Sides[i]; var b=bare.Sides[i+1]; var c=bare.Sides[i+2];
            if(a.Y!=-4||b.Y!=-4||c.Y!=-4) continue;
            double up=(b.Z-a.Z)*(c.X-a.X)-(b.X-a.X)*(c.Z-a.Z);
            if(Math.Abs(up)<1e-9) continue;
            Need(up>0,"bare earth triangle faces upward");
            floorFaces++; floorArea+=up/2;
        }
        Need(floorFaces==2 && Math.Abs(floorArea-.25)<1e-9,"destroyed cellar shows exactly one quarter-cell of horizontal earth at its movement base");
        // Cover all four quadrants and an interior cell, not just the first
        // corner of a single isolated chunk.
        for(int cz=0;cz<=1;cz++) for(int cx=0;cx<=1;cx++) {
            var q=GroundCut.Of(1,(x,z)=>x==cx&&z==cz?missing:null,(x,z)=>0);
            double area=0;
            for(int i=0;i<q.Sides.Count;i+=3) {
                var a=q.Sides[i];var b=q.Sides[i+1];var c=q.Sides[i+2];
                if(a.Y!=-4||b.Y!=-4||c.Y!=-4)continue;
                area+=((b.Z-a.Z)*(c.X-a.X)-(b.X-a.X)*(c.Z-a.Z))/2;
            }
            Need(Math.Abs(area-.25)<1e-9,"each of the four ground quadrants is closed upwards");
        }
        var interior=GroundCut.Of(2,(x,z)=>x==1&&z==1?missing:null,(x,z)=>0);
        double interiorArea=0;
        for(int i=0;i<interior.Sides.Count;i+=3) {
            var a=interior.Sides[i];var b=interior.Sides[i+1];var c=interior.Sides[i+2];
            if(a.Y!=-4||b.Y!=-4||c.Y!=-4)continue;
            interiorArea+=((b.Z-a.Z)*(c.X-a.X)-(b.X-a.X)*(c.Z-a.Z))/2;
        }
        Need(Math.Abs(interiorArea-1)<1e-9,"interior cellar cell has one complete square of earth, no gap or duplicate");
        town.Apply(new StaticVoidTownsFrame { keys=new[]{"farm","footing"}, masonry=new[]{new StaticVoidMasonry{work="farm",section=0,state="00"}} },
            new List<TownBlocks.Work>(),new List<TownBlocks.Work>(),new List<TownBlocks.Change>());
        Need(town.Bed(0,0,0,b=>true).Value.Earth,"empty planned cellar already excavated");
        Console.WriteLine("PASS actual C# cellar cut, bare earth before building/after destruction, movement base and unfinished footing");
    }
}
