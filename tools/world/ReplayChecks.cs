using System;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Text;
using StaticVoid;
using UnityEngine;

public static class ReplayChecks
{
    [Serializable] sealed class Frame
    {
        public string roomId;
        public ChunkData[] chunks;
    }
    [Serializable] sealed class Fixture
    {
        public int version, format;
        public string roomId, frameSha256, catalogSha256;
        public Route[] routes;
    }
    [Serializable] sealed class Route
    {
        public string name;
        public int x, z, cx, cz;
        public bool omit;
        public Step[] steps;
    }
    // Expected results are deliberately not deserialized.
    [Serializable] sealed class Step { public int dx, dz; }

    static string Digest(string text)
    {
        using (var sha = SHA256.Create())
            return BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(text)))
                .Replace("-", "").ToLowerInvariant();
    }

    public static string Run(string frameJson, string catalogJson, string fixtureJson)
    {
        var fixture = JsonUtility.FromJson<Fixture>(fixtureJson);
        if (fixture.version != 1 || fixture.format != 2 || Digest(frameJson) != fixture.frameSha256
            || Digest(catalogJson) != fixture.catalogSha256)
            throw new ArgumentException("Replay version or snapshot digest mismatch.");

        var frame = JsonUtility.FromJson<Frame>(frameJson);
        var catalog = JsonUtility.FromJson<WorldCatalog>(catalogJson);
        if (catalog.format != fixture.format || frame.roomId != fixture.roomId)
            throw new ArgumentException("Replay catalog or room mismatch.");
        foreach (var chunk in frame.chunks)
            if (chunk.format != fixture.format || chunk.roomId != fixture.roomId
                || chunk.catalog != fixture.catalogSha256)
                throw new ArgumentException("Replay chunk mismatch.");

        var lines = new List<string>();
        foreach (var route in fixture.routes)
        {
            var chunks = route.omit
                ? Array.FindAll(frame.chunks, c => c.cx != route.cx || c.cz != route.cz)
                : frame.chunks;
            var grid = new GridReplay(chunks, catalog.definitions);
            int x = route.x, z = route.z;
            for (int i = 0; i < route.steps.Length; i++)
            {
                var step = route.steps[i];
                if (Math.Abs((long)step.dx) + Math.Abs((long)step.dz) != 1)
                    throw new ArgumentException("Expected a cardinal unit step.");
                var cell = grid.Sample(x + step.dx, z + step.dz);
                if (cell == GridReplay.Cell.Open) { x += step.dx; z += step.dz; }
                string result = cell.ToString().ToLowerInvariant();
                lines.Add(FormattableString.Invariant($"{route.name} {i} {result} {x} {z}"));
            }
        }
        return string.Join("\n", lines);
    }
}
