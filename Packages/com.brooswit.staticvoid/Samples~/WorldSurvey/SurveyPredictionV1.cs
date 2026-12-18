using System;

namespace StaticVoid
{
    // One instance per verified join, for the private survey only. The SDK
    // observer binds the connection. Supply a verified catalog and frames;
    // this does not replace StreamedWorld's geometry checks. Dispose on stop.
    public sealed class SurveyPredictionV1 : IDisposable
    {
        [Serializable] public sealed class Window
        {
            public string roomId, joinId;
            public uint processed;
            public int x, z;
            public ChunkData[] chunks;
        }

        readonly string roomId, joinId, catalogHash;
        readonly TileDefinition[] definitions;
        GridPrediction prediction;
        bool closed;

        public SurveyPredictionV1(string roomId, string joinId, WorldCatalog catalog, string catalogHash)
        {
            if (string.IsNullOrEmpty(roomId) || string.IsNullOrEmpty(joinId) ||
                catalogHash?.Length != 64 || catalog?.format != 2 || catalog.definitions == null)
                throw new ArgumentException("Expected a bound survey join and catalog.");
            this.roomId = roomId;
            this.joinId = joinId;
            this.catalogHash = catalogHash;
            definitions = catalog.definitions;
        }

        public bool Active => prediction != null;
        public (uint processed, int confirmedX, int confirmedZ, int x, int z, int pending, bool held) State
        {
            get
            {
                var p = prediction ?? throw new InvalidOperationException("No active survey.");
                return (p.ConfirmedSequence, p.ConfirmedX, p.ConfirmedZ, p.X, p.Z, p.Count, p.Held);
            }
        }

        public bool Observe(Window frame)
        {
            if (closed || frame == null || frame.roomId != roomId || frame.joinId != joinId ||
                frame.chunks?.Length != 9 || (prediction == null && frame.processed != 0))
                return false;
            var cx = Math.Floor((double)frame.x / StreamedWorld.Size);
            var cz = Math.Floor((double)frame.z / StreamedWorld.Size);
            var seen = new System.Collections.Generic.HashSet<(int,int)>();
            foreach (var c in frame.chunks)
                if (c == null || c.roomId != roomId || c.format != 2 || c.catalog != catalogHash ||
                    Math.Abs(c.cx - cx) > 1 || Math.Abs(c.cz - cz) > 1 || !seen.Add((c.cx, c.cz)))
                    return false;

            // The interest window moves with the confirmed cell, not the projection.
            var grid = new GridReplay(frame.chunks, definitions);
            if (prediction != null)
                return prediction.Confirm(frame.processed, frame.x, frame.z, grid);
            prediction = new GridPrediction(grid, frame.x, frame.z);
            return true;
        }

        public bool TryStep(int dx, int dz, out (string joinId, uint sequence, int dx, int dy) intent)
        {
            intent = default;
            if (!Active || !prediction.CanQueue ||
                prediction.TryStep(dx, dz, out uint sequence) != GridReplay.Cell.Open) return false;
            intent = (joinId, sequence, dx, dz);
            return true;
        }

        public void Dispose()
        {
            closed = true;
            prediction = null;
        }
    }
}
