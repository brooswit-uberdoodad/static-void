using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using UnityEngine;

namespace StaticVoid
{
    // Playtester goals: a milestone ships a versioned list of goals as data
    // (PlaytestGoals.json). This runner, the event bus and the report never
    // change between milestones. Goals of kind "event" complete only from
    // events the game or engine raises for things that really happened;
    // goals of kind "observation" are the tester's own explicit answer.
    // Nothing here sends anything anywhere or records who is playing.

    [Serializable] public sealed class PlaytestField { public string key, value; }

    [Serializable] public sealed class PlaytestGoal
    {
        public string id, title, kind, prompt;
        public string @event;
        public PlaytestField[] where;
        public string[] evidence;
        public int count;
    }

    [Serializable] public sealed class PlaytestGoalList
    {
        public int format;
        public string milestone, title;
        public int version;
        public PlaytestGoal[] goals;
    }

    [Serializable] public sealed class PlaytestResult
    {
        public string id, status, at, note;
        public int hits;
        public PlaytestField[] evidence;
    }

    [Serializable] public sealed class PlaytestState
    {
        public string build, milestone;
        public int version;
        public bool tracking;
        public string started;
        public List<string> seeds = new List<string>();
        public List<string> rooms = new List<string>();
        public List<PlaytestResult> results = new List<PlaytestResult>();
    }

    /// One thing that happened, with only the fields a goal may match or quote.
    public sealed class PlaytestEvent
    {
        public readonly string Name;
        public readonly IReadOnlyDictionary<string, string> Fields;
        public PlaytestEvent(string name, IReadOnlyDictionary<string, string> fields)
        {
            Name = name;
            Fields = fields ?? new Dictionary<string, string>();
        }
    }

    /// Games and the engine raise events here. Raising costs nothing when no
    /// goals panel listens.
    public static class PlaytestEvents
    {
        public static event Action<PlaytestEvent> Raised;
        /// Sources of standing states (near a building, sharing a room) raise
        /// them again when asked, for example when tracking starts.
        public static event Action RestateRequested;
        public static void Restate() => RestateRequested?.Invoke();
        public static void Raise(string name, params (string key, object value)[] fields)
        {
            if (Raised == null || string.IsNullOrEmpty(name)) return;
            var map = new Dictionary<string, string>();
            foreach (var (key, value) in fields)
                map[key] = Convert.ToString(value, CultureInfo.InvariantCulture) ?? "";
            Raised(new PlaytestEvent(name, map));
        }
    }

    public sealed class PlaytestRun
    {
        public const string Pending = "pending", Done = "done", Seen = "seen", NotAsExpected = "not-as-expected";
        public readonly PlaytestGoalList List;
        public readonly PlaytestState State;
        public readonly string Build;
        readonly Func<string> clock;

        /// Throws ArgumentException with the reason when the list is malformed.
        public static PlaytestGoalList Parse(string json)
        {
            PlaytestGoalList list;
            try { list = JsonUtility.FromJson<PlaytestGoalList>(json); }
            catch (ArgumentException e) { throw new ArgumentException("Goals list is not valid JSON: " + e.Message); }
            if (list == null || list.format != 1) throw new ArgumentException("Goals list format must be 1.");
            if (string.IsNullOrEmpty(list.milestone) || list.version < 1)
                throw new ArgumentException("Goals list needs a milestone and a version of 1 or more.");
            if (list.goals == null || list.goals.Length == 0 || list.goals.Length > 64)
                throw new ArgumentException("Goals list needs 1 to 64 goals.");
            var ids = new HashSet<string>();
            foreach (var g in list.goals)
            {
                if (g == null || string.IsNullOrEmpty(g.id) || !ids.Add(g.id) || string.IsNullOrEmpty(g.title))
                    throw new ArgumentException("Every goal needs a unique id and a title.");
                if (g.kind == "event")
                {
                    if (string.IsNullOrEmpty(g.@event)) throw new ArgumentException("Goal " + g.id + " needs an event.");
                }
                else if (g.kind == "observation")
                {
                    if (!string.IsNullOrEmpty(g.@event)) throw new ArgumentException("Observation " + g.id + " can't complete from an event.");
                }
                else throw new ArgumentException("Goal " + g.id + " kind must be event or observation.");
                if (g.count < 0 || g.count > 1000) throw new ArgumentException("Goal " + g.id + " count must be 0..1000.");
            }
            return list;
        }

        public static string Key(PlaytestGoalList list, string build) =>
            "StaticVoid.Playtest." + list.milestone + ".v" + list.version + "." + build;

        /// saved is the JSON from an earlier run of this same build and list, or null.
        public PlaytestRun(PlaytestGoalList list, string build, string saved, Func<string> clock = null)
        {
            List = list;
            Build = build ?? "";
            this.clock = clock ?? (() => DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ", CultureInfo.InvariantCulture));
            PlaytestState state = null;
            if (!string.IsNullOrEmpty(saved))
            {
                try { state = JsonUtility.FromJson<PlaytestState>(saved); } catch (ArgumentException) { }
                if (state != null && (state.build != Build || state.milestone != list.milestone || state.version != list.version))
                    state = null;
            }
            State = state ?? Fresh();
            // Keep one result per goal, in the list's order.
            var byId = new Dictionary<string, PlaytestResult>();
            foreach (var r in State.results) if (r != null && r.id != null) byId[r.id] = r;
            State.results = new List<PlaytestResult>();
            foreach (var g in list.goals)
                State.results.Add(byId.TryGetValue(g.id, out var r) ? r : new PlaytestResult { id = g.id, status = Pending });
            State.seeds ??= new List<string>();
            State.rooms ??= new List<string>();
        }

        PlaytestState Fresh() => new PlaytestState { build = Build, milestone = List.milestone, version = List.version };

        public string Save() => JsonUtility.ToJson(State);

        public void Start()
        {
            if (State.tracking) return;
            State.tracking = true;
            State.started ??= clock();
        }

        public void Reset()
        {
            var fresh = new PlaytestRun(List, Build, null, clock);
            State.tracking = false;
            State.started = null;
            State.seeds = fresh.State.seeds;
            State.rooms = fresh.State.rooms;
            State.results = fresh.State.results;
        }

        public PlaytestResult ResultOf(string id) => State.results.Find(r => r.id == id);

        public int Completed
        {
            get
            {
                int n = 0;
                foreach (var r in State.results) if (r.status == Done || r.status == Seen) n++;
                return n;
            }
        }

        /// Returns true when the event changed any goal.
        public bool Observe(PlaytestEvent e)
        {
            if (!State.tracking || e == null) return false;
            bool changed = false;
            if (e.Fields.TryGetValue("seed", out var seed) && !string.IsNullOrEmpty(seed) && !State.seeds.Contains(seed) && State.seeds.Count < 32)
            { State.seeds.Add(seed); changed = true; }
            if (e.Fields.TryGetValue("room", out var room) && !string.IsNullOrEmpty(room) && !State.rooms.Contains(room) && State.rooms.Count < 8)
            { State.rooms.Add(room); changed = true; }
            for (int i = 0; i < List.goals.Length; i++)
            {
                var g = List.goals[i];
                var r = State.results[i];
                if (g.kind != "event" || r.status == Done || g.@event != e.Name || !Matches(g, e)) continue;
                r.hits++;
                changed = true;
                if (r.hits < Math.Max(1, g.count)) continue;
                r.status = Done;
                r.at = clock();
                // Quote only the fields the goal names, never anything else the event carried.
                var quoted = new List<PlaytestField>();
                foreach (var key in g.evidence ?? Array.Empty<string>())
                    if (e.Fields.TryGetValue(key, out var value)) quoted.Add(new PlaytestField { key = key, value = value });
                r.evidence = quoted.ToArray();
            }
            return changed;
        }

        static bool Matches(PlaytestGoal g, PlaytestEvent e)
        {
            foreach (var w in g.where ?? Array.Empty<PlaytestField>())
                if (w == null || !e.Fields.TryGetValue(w.key, out var v) || v != w.value) return false;
            return true;
        }

        /// The tester's answer to an observation goal. Event goals refuse it.
        public bool Mark(string id, bool asExpected, string note)
        {
            int i = Array.FindIndex(List.goals, g => g.id == id);
            if (i < 0 || List.goals[i].kind != "observation" || !State.tracking) return false;
            var r = State.results[i];
            r.status = asExpected ? Seen : NotAsExpected;
            r.at = clock();
            r.note = string.IsNullOrWhiteSpace(note) ? null : note.Trim();
            if (r.note != null && r.note.Length > 500) r.note = r.note.Substring(0, 500);
            return true;
        }

        public string Report()
        {
            var b = new StringBuilder();
            b.Append("# Playtest report: ").Append(string.IsNullOrEmpty(List.title) ? List.milestone : List.title).Append('\n');
            b.Append("Build: ").Append(Build).Append('\n');
            b.Append("Milestone: ").Append(List.milestone).Append(" (goals v").Append(List.version).Append(")\n");
            b.Append("Seeds seen: ").Append(State.seeds.Count == 0 ? "none" : string.Join(", ", State.seeds)).Append('\n');
            if (State.rooms.Count > 0) b.Append("Rooms: ").Append(string.Join(", ", State.rooms)).Append('\n');
            if (State.started != null) b.Append("Started: ").Append(State.started).Append('\n');
            b.Append("Generated: ").Append(clock()).Append('\n');
            b.Append("Result: ").Append(Completed).Append(" of ").Append(List.goals.Length).Append(" goals met\n\n");
            for (int i = 0; i < List.goals.Length; i++)
            {
                var g = List.goals[i];
                var r = State.results[i];
                string mark = r.status == Done || r.status == Seen ? "[x]" : r.status == NotAsExpected ? "[!]" : "[ ]";
                b.Append("- ").Append(mark).Append(' ').Append(g.title).Append(" (").Append(g.id);
                b.Append(g.kind == "observation" ? ", observation" : "").Append("): ").Append(Label(r.status));
                if (r.at != null) b.Append(" at ").Append(r.at);
                b.Append('\n');
                if (r.evidence != null && r.evidence.Length > 0)
                {
                    b.Append("  evidence:");
                    foreach (var f in r.evidence) b.Append(' ').Append(f.key).Append('=').Append(f.value);
                    b.Append('\n');
                }
                if (r.note != null) b.Append("  note: ").Append(r.note.Replace('\n', ' ')).Append('\n');
            }
            return b.ToString();
        }

        public static string Label(string status) =>
            status == Done ? "done" : status == Seen ? "seen as expected" :
            status == NotAsExpected ? "not as expected" : "pending";
    }
}
