// What an inventory's keys are for somebody who plays for the first time, told by
// the engine's own code: the lines of StaticVoidInventory.cs that hold its keys and
// load them, taken out by keys.py, with nothing kept on this machine. The editor
// has to find something wrong with a game's default keys wherever one key would
// do two things there or the engine has to move one, and nowhere else.
//
//   KeysCheck.exe RESOURCE-TYPES.json ITEMS.json...
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using StaticVoid.Authoring;

namespace UnityEngine
{
    // A player's own choices: none at first, and what was kept since.
    static class PlayerPrefs
    {
        public static readonly Dictionary<string, string> Kept = new Dictionary<string, string>();
        public static string GetString(string key, string other) => Kept.TryGetValue(key, out var value) ? value : other;
        public static void SetString(string key, string value) => Kept[key] = value;
    }
}

namespace StaticVoid
{
    public sealed class Key { public string action, key; }
    public sealed class Catalog { public Key[] keys; public string[] quickSlots; }

    public sealed partial class StaticVoidInventory
    {
        const string PrefsPrefix = "";
        readonly Catalog catalog;
        readonly Dictionary<string, UnityEngine.KeyCode> keys = new Dictionary<string, UnityEngine.KeyCode>();

        // As StaticVoidItemCatalog.Parse has them.
        StaticVoidInventory(string items)
        {
            var root = new JsonText(items).Root;
            Func<string, List<JsonNode>> list = name => root[name] == null ? new List<JsonNode>() : root[name].Members.ConvertAll(m => m.Value);
            catalog = new Catalog { keys = list("keys").ConvertAll(k => new Key { action = k["action"]?.Text, key = k["key"]?.Text }).ToArray(), quickSlots = list("quickSlots").Select(s => s.Text).Where(s => !string.IsNullOrEmpty(s)).Take(4).ToArray() };
        }

        static int checks;
        static void That(bool ok, string what) { checks++; if (!ok) throw new Exception("FAIL " + what); }

        // What each key does for a new player, and whether the engine had to move any.
        static Dictionary<string, string> New(string items, out bool moved)
        {
            UnityEngine.PlayerPrefs.Kept.Clear();
            var it = new StaticVoidInventory(items);
            it.LoadKeys();
            moved = UnityEngine.PlayerPrefs.Kept.Count > 0;
            return Actions.Where(it.Used).ToDictionary(a => a, a => it.keys[a].ToString());
        }

        static bool Right(string items, params string[] when)
        {
            var keys = New(items, out bool moved);
            return !moved && keys.Values.Distinct().Count() == keys.Count && !keys.Values.Intersect(when.Append("always").SelectMany(w => Engine[w])).Any();
        }

        static int Main(string[] args)
        {
            string types = File.ReadAllText(args[0]);
            // One with goals to play by and land that is seen from far has more of the engine's own.
            bool more = false;
            Func<string, ProjectData> open = items => new ProjectData("{\"name\":\"Keys\",\"documents\":[{\"document\":\"items\",\"file\":\"i\"},{\"document\":\"world\",\"file\":\"w\"}" + (more ? ",{\"document\":\"goals\",\"file\":\"g\"}" : "") + "],\"manifest\":\"m\",\"authored\":[\"i\"],\"generated\":[],\"types\":" + types + "}", f => f == "g" ? "{\"format\":1,\"goals\":[]}" : f == "w" ? "{\"terrain\":{\"profile\":{\"view\":{\"default\":0,\"max\":" + (more ? 256 : 0) + "}}}}" : items);
            Func<string, List<string>> wrong = items => { var p = open(items); return p.Records(p.TypeOf("key-binding")).SelectMany(r => p.Problems(r)).Select(x => x.Record.Key + ": " + x.Text).ToList(); };
            Func<int, string[], string> game = (slots, rows) => "{\"items\":[],\"quickSlots\":[" + string.Join(",", Enumerable.Range(0, slots).Select(i => "\"quick:" + i + "\"")) + "],\"keys\":[" + string.Join(",", rows.Select(r => "{\"action\":\"" + r.Split(' ')[0] + "\",\"key\":\"" + r.Split(' ')[1] + "\"}")) + "]}";

            // The editor knows the actions and the engine's own keys for them.
            var fields = open(game(4, new string[0])).TypeOf("key-binding").Fields;
            That(fields[0].Options.SequenceEqual(Actions), "the actions");
            foreach (var pair in Defaults) That(fields[1].Starts[pair.Key] == pair.Value.ToString() && fields[1].Options.Contains(pair.Value.ToString()), pair.Key + " is " + pair.Value);
            That(fields[1].Starts.Count == Defaults.Count, "and no others");

            // Tayne's: the first key of an empty list is another action's.
            var both = New(game(4, new[] { "pickUp X" }), out bool moved);
            That(both["pickUp"] == "X" && both["drop"] == "X" && !moved, "a new player picks up and drops with one key");
            That(wrong(game(4, new[] { "pickUp X" })).Single().StartsWith("pickUp: \"Drop\" has this key already."), "and the editor says so");
            both = New(game(4, new[] { "pickUp X", "drop G" }), out moved);
            That(both["pickUp"] == "X" && both["drop"] == "G" && wrong(game(4, new[] { "pickUp X", "drop G" })).Count == 0, "each its own, and it is right");

            // What the rest of the engine listens to is known, and when it does.
            var held = open(game(4, new string[0])).TypeOf("key-binding").OnceHeld;
            Func<string, IEnumerable<string>> known = document => held.Where(h => h.Document == document).SelectMany(h => h.Keys).OrderBy(k => k);
            foreach (var when in new[] { ("always", ""), ("goals", "goals"), ("view", "world") }) That(known(when.Item2).SequenceEqual(Engine[when.Item1].OrderBy(k => k)), when.Item1 + ": " + string.Join(" ", Engine[when.Item1]));
            foreach (var key in Engine["always"]) That(wrong(game(4, new[] { "inventory " + key.ToLowerInvariant() })).Any(w => w.Contains("nothing here can change that. Free are B, F, G, H, I and more.")), key + " in small letters");

            // Any two actions on any keys of the engine's or a free one, with none to all of the quick slots.
            var all = Defaults.Values.Select(k => k.ToString()).Concat(new[] { "F", "W", "G" }).ToArray();
            int bad = 0, good = 0;
            foreach (var there in new[] { false, true })
            for (int slots = there ? 4 : 0; slots <= 4; slots += 2)
                foreach (var a in Actions) foreach (var b in Actions) if (string.CompareOrdinal(a, b) < 0)
                    foreach (var k in all) foreach (var l in all)
                    {
                        string items = game(slots, new[] { a + " " + k, b + " " + l });
                        more = there;
                        bool right = Right(items, there ? new[] { "goals", "view" } : new string[0]);
                        if (right) good++; else bad++;
                        var says = wrong(items);
                        That(right == (says.Count == 0), items + " is " + (right ? "right" : "wrong") + ", and the editor says " + string.Join("; ", says));
                    }
            That(good > 1000 && bad > 1000, "some of each: " + good + " and " + bad);
            // And the games there are.
            more = true;
            foreach (var file in args.Skip(1)) That(Right(File.ReadAllText(file), "goals", "view") && wrong(File.ReadAllText(file)).Count == 0, file);
            Console.WriteLine("PASS default keys: " + checks + " checks, " + bad + " games where the engine gives one key to two actions or moves one");
            return 0;
        }
    }
}
