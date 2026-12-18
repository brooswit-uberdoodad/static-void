using System;
using System.Collections.Generic;

namespace StaticVoid
{
    // Offline survey sample, one instance per authenticated session. No input,
    // transforms or transport here. Only Confirm can change the authoritative base.
    public sealed class GridPrediction
    {
        const int Limit = 9_999_800; // survey moveIntent
        public const int MaxPending = 16;
        readonly Queue<(int dx, int dz)> pending = new Queue<(int, int)>(MaxPending);
        GridReplay grid;

        public int ConfirmedX { get; private set; }
        public int ConfirmedZ { get; private set; }
        public uint ConfirmedSequence { get; private set; }
        public int X { get; private set; }
        public int Z { get; private set; }
        public int Count => pending.Count;
        public bool Held { get; private set; }
        public bool CanQueue => !Held && Count < MaxPending && ConfirmedSequence < uint.MaxValue - (uint)Count;

        static bool InBounds(int x, int z) => x >= -Limit && x <= Limit && z >= -Limit && z <= Limit;

        public GridPrediction(GridReplay grid, int x, int z, uint confirmedSequence = 0)
        {
            if (!InBounds(x, z)) throw new ArgumentOutOfRangeException();
            this.grid = grid ?? throw new ArgumentNullException(nameof(grid));
            X = ConfirmedX = x;
            Z = ConfirmedZ = z;
            ConfirmedSequence = confirmedSequence;
        }

        GridReplay.Cell Project(int dx, int dz)
        {
            int x = X + dx, z = Z + dz;
            if (!InBounds(x, z)) return GridReplay.Cell.Blocked;
            var result = grid.Sample(x, z);
            if (result == GridReplay.Cell.Open) { X = x; Z = z; }
            return result;
        }

        // Only an open local step allocates a sequence. Never silently drop
        // inputs to make room or wrap the counter into an earlier session.
        public GridReplay.Cell TryStep(int dx, int dz, out uint sequence)
        {
            sequence = 0;
            if (Math.Abs((long)dx) + Math.Abs((long)dz) != 1)
                throw new ArgumentException("Expected a cardinal unit step.");
            if (Held) return GridReplay.Cell.Missing;
            if (!CanQueue) throw new InvalidOperationException("Prediction window exhausted.");
            var result = Project(dx, dz);
            if (result == GridReplay.Cell.Open)
            {
                pending.Enqueue((dx, dz));
                sequence = ConfirmedSequence + (uint)Count;
            }
            return result;
        }

        // Cumulative last PROCESSED input, including a rejected move. The
        // legacy control simulates it; SurveyPredictionV1 uses the sender view.
        public bool Confirm(uint sequence, int x, int z, GridReplay grid)
        {
            if (sequence <= ConfirmedSequence || sequence - ConfirmedSequence > (uint)Count ||
                !InBounds(x, z) || grid == null) return false;
            while (ConfirmedSequence < sequence)
            {
                pending.Dequeue();
                ConfirmedSequence++;
            }
            ConfirmedX = x;
            ConfirmedZ = z;
            Refresh(grid);
            return true;
        }

        // Re-evaluate, never resend. A now-blocked input contributes no motion
        // but remains pending; an unknown cell stalls the entire remaining suffix.
        public void Refresh(GridReplay grid)
        {
            this.grid = grid ?? throw new ArgumentNullException(nameof(grid));
            X = ConfirmedX;
            Z = ConfirmedZ;
            Held = false;
            foreach (var step in pending)
            {
                if (Project(step.dx, step.dz) != GridReplay.Cell.Missing) continue;
                Held = true;
                break;
            }
        }
    }
}
