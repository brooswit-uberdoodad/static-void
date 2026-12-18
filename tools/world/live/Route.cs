// Offline harness: run the sample's actual prediction entry on the module's trace.
using System;
using System.IO;
using System.Web.Script.Serialization;
using StaticVoid;
using Window = StaticVoid.SurveyPredictionV1.Window;

static class Route
{
    static void Check(bool ok) { if (!ok) throw new InvalidOperationException("Unexpected survey route"); }
    public static void Main(string[] args)
    {
        var json = new JavaScriptSerializer { MaxJsonLength = 16000000 };
        var route = json.Deserialize<Window[]>(File.ReadAllText(args[0]));
        var catalog = json.Deserialize<WorldCatalog>(File.ReadAllText(args[1]));
        const string hash = "f65a4b9f718edd04c5921717a5632ac65dbd0ff7cc75577b929830c9e078a10e";
        var chunk = route[0].chunks[0];
        Check(chunk.catalog == hash);
        using (var rejected = new SurveyPredictionV1("alpha", route[0].joinId, catalog, hash))
        {
            // Same-ID solid shrub catalog. No prediction before a matching window.
            chunk.catalog = "f506cc252805466420f12b18aa621ef0e9db011251713e6da8e795788d3ecad3";
            Check(!rejected.Observe(route[0]) && !rejected.Active);
            Check(SurveyController.WindowError(route[0]) ==
                "Client and server terrain definitions don't match.\nUse matching builds, then Host or Join.");
            chunk.catalog = hash;
            Check(SurveyController.WindowError(route[0]) == "Invalid survey window.");
        }
        Console.WriteLine("PASS mismatch menu guidance, inactive predictor, distinct generic error");
        using var session = new SurveyPredictionV1("alpha", route[0].joinId, catalog, hash);
        Check(route.Length == 36 && session.Observe(route[0]));
        for (int i = 1; i < route.Length; i++)
        {
            var next = route[i];
            int dx = i == 1 ? -1 : i <= 22 ? 1 : 0;
            int dz = i <= 22 ? 0 : -1;
            Check(session.TryStep(dx, dz, out var intent) && intent == (next.joinId, (uint)i, dx, dz));
            Check(session.State.x == next.x && session.State.z == next.z);
            Check(session.Observe(next) && session.State.pending == 0);
        }
        Check(!session.TryStep(1, 0, out _) && session.State == (35u,20,-13,20,-13,0,false));
        Check(session.TryStep(0, 1, out var north) && north.sequence == 36);
        Console.WriteLine("PASS offline sampler: all 35 steps match; east blocked without sequence; north still available");
    }
}
