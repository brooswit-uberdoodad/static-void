using System;
using System.Collections.Generic;
using UnityEngine;

namespace StaticVoid
{
    // Raises playtest events from what the server actually sent: each applied
    // window is a server-confirmed position, seed and set of chunks, and each
    // snapshot is the server's list of players in the room. Nothing here reads
    // the keyboard or a button, so a goal marked from these events means the
    // thing happened in the world. Events carry no player identities.
    //
    // world.chunkCrossed  fromChunk, toChunk, seed, room
    // world.regionReached region, kind, distance, seed, room   (within 3 cells)
    // world.regionEntered region, kind, x, z, seed, room
    // world.seedChanged   fromSeed, toSeed, layoutChanged, seed, room
    // room.shared         players, seed, room
    public static class PlaytestWorldEvents
    {
        public const int ReachCells = 3;

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
        static void Hook()
        {
            StaticVoidSessionMenu.SessionStarted -= Watch;
            StaticVoidSessionMenu.SessionStarted += Watch;
        }

        static void Watch(StaticVoidRoomSession session, StreamedWorld world)
        {
            var watcher = new Watcher();
            if (world != null) world.WindowApplied += watcher.Window;
            if (session != null) session.StateChanged += snapshot => watcher.Players(snapshot, world);
        }

        public sealed class Watcher
        {
            long seed = -1;
            int x, z;
            string room;
            int players;
            bool sharedRaised;
            readonly Dictionary<long, uint> layouts = new Dictionary<long, uint>();
            readonly HashSet<string> near = new HashSet<string>(), inside = new HashSet<string>();

            public void Window(WorldWindow w)
            {
                if (w == null || w.Chunks == null) return;
                foreach (var c in w.Chunks)
                    if (c.cx == 0 && c.cz == 0 && !layouts.ContainsKey(w.Seed)) layouts[w.Seed] = Fingerprint(c);
                if (w.Seed != seed)
                {
                    if (seed >= 0)
                    {
                        string changed = layouts.TryGetValue(seed, out var a) && layouts.TryGetValue(w.Seed, out var b)
                            ? (a != b ? "true" : "false") : "unknown";
                        PlaytestEvents.Raise("world.seedChanged", ("fromSeed", seed), ("toSeed", w.Seed),
                            ("layoutChanged", changed), ("seed", w.Seed), ("room", w.RoomId));
                    }
                    near.Clear();
                    inside.Clear();
                    sharedRaised = false;
                }
                else if (w.RoomId == room)
                {
                    int fx = Chunk(x), fz = Chunk(z), tx = Chunk(w.X), tz = Chunk(w.Z);
                    // A walk, not a teleport: the server moved this player a few cells.
                    if ((fx != tx || fz != tz) && Math.Abs(w.X - x) + Math.Abs(w.Z - z) <= 4)
                        PlaytestEvents.Raise("world.chunkCrossed", ("fromChunk", fx + "," + fz),
                            ("toChunk", tx + "," + tz), ("seed", w.Seed), ("room", w.RoomId));
                }
                seed = w.Seed;
                room = w.RoomId;
                x = w.X;
                z = w.Z;
                foreach (var c in w.Chunks)
                    foreach (var r in c.regions ?? Array.Empty<WorldRegion>())
                    {
                        string key = r.name + "@" + r.minX + "," + r.minZ;
                        int d = r.Distance(x, z);
                        if (d <= ReachCells && near.Add(key))
                            PlaytestEvents.Raise("world.regionReached", ("region", r.name), ("kind", r.kind),
                                ("distance", d), ("seed", seed), ("room", room));
                        if (d == 0 && inside.Add(key))
                            PlaytestEvents.Raise("world.regionEntered", ("region", r.name), ("kind", r.kind),
                                ("x", x), ("z", z), ("seed", seed), ("room", room));
                        if (d > 0) inside.Remove(key);
                        if (d > ReachCells) near.Remove(key);
                    }
                SharedCheck();
            }

            public void Players(StaticVoidRoomSnapshot snapshot, StreamedWorld world)
            {
                players = snapshot?.players?.Length ?? 0;
                if (players < 2) sharedRaised = false;
                SharedCheck();
            }

            void SharedCheck()
            {
                if (sharedRaised || players < 2 || seed < 0) return;
                sharedRaised = true;
                PlaytestEvents.Raise("room.shared", ("players", players), ("seed", seed), ("room", room));
            }

            static int Chunk(int cell) => (int)Math.Floor((double)cell / StreamedWorld.Size);

            /// FNV-1a over a chunk's heights and tiles: equal for the same layout.
            static uint Fingerprint(ChunkData c)
            {
                uint h = 2166136261;
                void Add(int v) { unchecked { for (int i = 0; i < 4; i++) { h ^= (byte)(v >> (8 * i)); h *= 16777619; } } }
                foreach (var y in c.heights ?? Array.Empty<float>()) Add(Mathf.RoundToInt(y * 100));
                foreach (var t in c.tiles ?? Array.Empty<WorldTile>()) { Add(t.id); Add(t.x); Add(t.z); Add(t.turns); }
                return h;
            }
        }
    }
}
