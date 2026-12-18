using System;
using System.Collections.Generic;

namespace StaticVoid
{
    // Offline cell queries over an already verified snapshot, not player movement.
    public sealed class GridReplay
    {
        public enum Cell { Missing, Blocked, Open }

        readonly Dictionary<int, TileDefinition> definitions = new Dictionary<int, TileDefinition>();
        readonly Dictionary<(int, int), ChunkData> resident = new Dictionary<(int, int), ChunkData>();
        readonly int reach;

        public GridReplay(ChunkData[] chunks, TileDefinition[] catalog)
        {
            foreach (var d in catalog)
            {
                definitions.Add(d.id, d);
                if (d.solidHeight > 0)
                    reach = Math.Max(reach, Math.Max(d.halfX, d.halfZ));
            }
            foreach (var chunk in chunks)
                resident.Add((chunk.cx, chunk.cz), chunk);
        }

        static int ChunkAt(int cell) => (int)Math.Floor((double)cell / StreamedWorld.Size);

        public Cell Sample(int x, int z)
        {
            // A neighboring chunk can own a solid overlapping this cell.
            // Missing coverage takes precedence even over a known blocker.
            bool blocked = false;
            for (int cx = ChunkAt(x - reach); cx <= ChunkAt(x + reach); cx++)
            for (int cz = ChunkAt(z - reach); cz <= ChunkAt(z + reach); cz++)
            {
                if (!resident.TryGetValue((cx, cz), out var chunk)) return Cell.Missing;
                foreach (var p in chunk.tiles)
                {
                    var d = definitions[p.id];
                    bool turn = (p.turns & 1) != 0;
                    if (d.solidHeight > 0 && Math.Abs(x - p.x) <= (turn ? d.halfZ : d.halfX)
                        && Math.Abs(z - p.z) <= (turn ? d.halfX : d.halfZ))
                        blocked = true;
                }
            }
            return blocked ? Cell.Blocked : Cell.Open;
        }
    }
}
