// Mono-only receiver check over the survey reducer/view trace. No Unity calls.
using System;
using System.IO;
using System.Linq;
using System.Web.Script.Serialization;
using StaticVoid;
using Window = StaticVoid.SurveyPredictionV1.Window;

public static class ConfirmChecks
{
    static void Require(bool ok, string label)
    {
        if (!ok) throw new InvalidOperationException(label);
    }

    static void Step(SurveyPredictionV1 session, string join, uint sequence, int dx, int dz)
    {
        Require(session.TryStep(dx, dz, out var intent) &&
            intent == (join, sequence, dx, dz), "wrong moveIntentV1");
    }

    static Window Rebind(Window frame, string room, string join) => new Window {
        roomId = room, joinId = join, processed = frame.processed,
        x = frame.x, z = frame.z, chunks = frame.chunks
    };

    public static void Main(string[] files)
    {
        var json = new JavaScriptSerializer();
        var start = json.Deserialize<Window>(File.ReadAllText(files[0]));
        var catalog = json.Deserialize<WorldCatalog>(File.ReadAllText(files[1]));
        string hash;
        using (var sha = System.Security.Cryptography.SHA256.Create())
            hash = BitConverter.ToString(sha.ComputeHash(File.ReadAllBytes(files[1]))).Replace("-", "").ToLowerInvariant();
        var trace = json.Deserialize<Window[]>(File.ReadAllText(files[2]));
        Require(trace.Length == 4 && start.roomId == "alpha" && start.x == 0 && start.z == 0 &&
            trace[0].chunks.Length == 9 && start.chunks.Length == 9, "expected alpha start and four windows");
        foreach (var c in start.chunks)
            Require(json.Serialize(c) == json.Serialize(trace[0].chunks.Single(t => t.cx == c.cx && t.cz == c.cz)),
                "initial window differs from pinned snapshot");
        Require(!trace[0].chunks.Any(c => c.cx == -2) &&
            trace.Skip(1).All(f => f.chunks.Count(c => c.cx == -2) == 3), "west window did not shift");

        string join = trace[0].joinId;
        const string next = "a5a99a82-9a12-4030-b7ed-336629ba303e";
        Require(next != join, "test epochs must differ");
        var session = new SurveyPredictionV1(start.roomId, join, catalog, hash);
        Func<Window, bool> deliver = session.Observe;
        Require(!session.TryStep(-1, 0, out _) && !deliver(trace[1]) && deliver(trace[0]), "initial binding");
        var foreign = trace[1].chunks[0];
        foreign.catalog = "wrong";
        Require(!deliver(trace[1]), "foreign catalog");
        foreign.catalog = hash;
        Step(session, join, 1, -1, 0);
        Step(session, join, 2, -1, 0);
        Step(session, join, 3, 0, 1);
        Require(!deliver(trace[0]) && !deliver(Rebind(trace[1], "beta", join)) &&
            !deliver(Rebind(trace[1], "alpha", next)) &&
            session.State == (0u, 0, 0, -2, 1, 3, false), "in-flight delay or foreign frame");
        Require(deliver(trace[1]) && session.State == (1u, -1, 0, -2, 1, 2, false), "first west");
        Require(deliver(trace[2]) && !deliver(trace[2]) && !deliver(trace[1]) &&
            session.State == (2u, -1, 0, -1, 1, 1, false), "unchanged position must retire second west and replay north");
        Require(deliver(trace[3]) && session.State == (3u, -1, 1, -1, 1, 0, false), "authoritative north");

        // Teardown with pending input; even a retained observer cannot rebind.
        Step(session, join, 4, 0, -1);
        session.Dispose();
        session.Dispose();
        Require(!deliver(trace[0]) && !deliver(trace[3]) && !session.Active &&
            !session.TryStep(-1, 0, out _), "closed observer");
        using (var fresh = new SurveyPredictionV1(start.roomId, next, catalog, hash))
        {
            Require(!fresh.Observe(trace[0]) && fresh.Observe(Rebind(trace[0], "alpha", next)), "new join only");
            Step(fresh, next, 1, -1, 0);
            Require(!fresh.Observe(trace[1]) && !fresh.Observe(Rebind(trace[2], "alpha", next)) &&
                fresh.State == (0u, 0, 0, -1, 0, 1, false), "old join or unissued prefix");
            Step(fresh, next, 2, -1, 0);
            Require(fresh.Observe(Rebind(trace[2], "alpha", next)) &&
                fresh.State == (2u, -1, 0, -1, 0, 0, false), "coalesced prefix");
        }
        PredictionCoverage.Run(start.chunks, catalog.definitions);
        Console.WriteLine("PASS survey v1: delayed west/west/north, rejected step correction, replay, join isolation and teardown");
    }
}
