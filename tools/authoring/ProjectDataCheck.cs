// The editor's data on its own, without Unity: what it leaves alone, what a
// change changes, and what can be told about a game. Run by check.sh with
//   ProjectDataCheck GAME_DIRECTORY DESCRIPTION OUT UNTOUCHED CASES...
// where the description is what project/open.cjs says of the directory. It
// writes one edited file in OUT for check.sh to compare on its own. The cases are
// those in project/cases, which the save is held to as well.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using StaticVoid.Authoring;

static class ProjectDataCheck
{
    static int checks;
    static void That(bool ok, string what) { checks++; if (!ok) throw new Exception("FAIL " + what); }
    static void Same(string a, string b, string what) => That(a == b, what + ": \"" + a + "\" is not \"" + b + "\"");
    static string[] P(params string[] path) => path;
    static string Refused(Action act) { try { act(); } catch (InvalidOperationException e) { return e.Message; } throw new Exception("FAIL it was allowed"); }

    static int Main(string[] args)
    {
        Json();
        Small();
        Whole(args[0], File.ReadAllText(args[1]));
        Kept(File.ReadAllText(args[1]), File.ReadAllText(args[3]));
        Lists(File.ReadAllText(args[1]));
        Firsts(File.ReadAllText(args[1]));
        foreach (var cases in args.Skip(4))
        {
            // Those of one kind, or of a few in a game with these items and sounds.
            var all = new JsonText(File.ReadAllText(cases));
            if (all.Root["alike"] != null) { Looks(File.ReadAllText(args[1]), all); continue; }
            foreach (var one in all.Root["kinds"] == null ? new List<JsonNode> { all.Root } : all.Root["kinds"].Members.Select(m => m.Value).ToList()) Cases(File.ReadAllText(args[1]), all, one);
            if (all.Root["document"]?["tilesets"] != null) { Worlds(File.ReadAllText(args[1])); Buildings(File.ReadAllText(args[1])); Studies(File.ReadAllText(args[1])); Units(File.ReadAllText(args[1])); Folk(File.ReadAllText(args[1])); Plans(File.ReadAllText(args[1])); }
            if (all.Root["kinds"]?.Members[0].Value["kind"].Text == "town-structure") Scopes(File.ReadAllText(args[1]), all);
            if (all.Root["kinds"]?.Members[0].Value["kind"].Text == "town-tileset") TownTiles(File.ReadAllText(args[1]), all);
            if (all.Root["kinds"]?.Members[0].Value["kind"].Text == "town-wall-pattern") WallPatterns(File.ReadAllText(args[1]), all);
            if (all.Root["kinds"]?.Members[0].Value["kind"].Text == "town") Towns(File.ReadAllText(args[1]), all);
            if (all.Root["sounds"] != null) Sounds(File.ReadAllText(args[1]), all);
        }
        Edited(args[0], File.ReadAllText(args[1]), args[2]);
        Console.WriteLine("PASS editor data: " + checks + " checks on " + Path.GetFileName(args[0]));
        return 0;
    }

    // What a file may be, as JSON.parse has it, and how a change is written.
    static void Json()
    {
        foreach (var bad in new[] { "", "{", "[1,]", "{\"a\":1,}", "{a:1}", "01", "1.", ".5", "+1", "1e", "-", "\"\n\"", "\"\\x\"", "'a'", "[1] 2", "nul", "\"a", "{\"a\" 1}", "[1 2]", "NaN", "\"\\u12g4\"" })
        {
            bool read = true;
            try { new JsonText(bad); } catch (FormatException) { read = false; }
            That(!read, "it read " + bad);
        }
        foreach (var good in new[] { "0", "-0.5e+3", "\"\\u00e9\\n\\/\"", "\uFEFF{}", " [ ] ", "[[],{}]", "{\"a\":{\"a\":null}}" }) Same(new JsonText(good).Text, good, "kept");
        Same(new JsonText("\"\\ud83d\\ude00\\t\"").Root.Text, "\ud83d\ude00\t", "escapes");
        That(new JsonText("{\"a\":1,\"a\":2}").Root["a"].Text == "2", "the last of two counts");
        Same(new JsonText(JsonText.Quote("a\"\\\n\u0001é")).Root.Text, "a\"\\\n\u0001é", "quoted");

        // Spaced as its neighbours are, whatever a file's habits.
        Func<string, Func<JsonText, TextChange>, string> after = (text, change) => { var j = new JsonText(text); var c = change(j); j.Apply(c); string now = j.Text; j.Apply(c.Back); Same(j.Text, text, "taken back"); return now; };
        Same(after("{\"a\":1,\"b\":2}", j => j.Add(j.Root, "c", "3")), "{\"a\":1,\"b\":2,\"c\":3}", "tight");
        Same(after("{\"a\": 1}", j => j.Add(j.Root, "c", "3")), "{\"a\": 1, \"c\": 3}", "loose");
        Same(after("{\n  \"a\": 1\n}", j => j.Add(j.Root, "c", "3")), "{\n  \"a\": 1,\n  \"c\": 3\n}", "a line each");
        Same(after("{\"a\": 1, \"d\": 4}", j => j.Add(j.Root, "b", "2", P("a", "b", "c", "d"))), "{\"a\": 1, \"b\": 2, \"d\": 4}", "in its place");
        Same(after("{\"d\": 4}", j => j.Add(j.Root, "a", "1", P("a", "d"))), "{\"a\": 1, \"d\": 4}", "first");
        Same(after("{}", j => j.Add(j.Root, "a", "1")), "{\"a\": 1}", "into nothing");
        Same(after("[1, 2]", j => j.Insert(j.Root, 1, "9")), "[1, 9, 2]", "between");
        Same(after("[\n 1\n]", j => j.Insert(j.Root, 1, "2")), "[\n 1,\n 2\n]", "after one");
        Same(after("[1, 2, 3]", j => j.Remove(j.Root, 0)), "[2, 3]", "the first out");
        Same(after("[1, 2, 3]", j => j.Remove(j.Root, 2)), "[1, 2]", "the last out");
        Same(after("{\n \"a\": 1\n}", j => j.Remove(j.Root, 0)), "{}", "the only one out");
        Same(after("{ \"a\" : [1.50, 1e2] , \"b\":2 }", j => j.Replace(j.Root["b"], "3")), "{ \"a\" : [1.50, 1e2] , \"b\":3 }", "the rest as written");
    }

    const string Kinds = @"{""documents"":[{""id"":""tiles"",""label"":""Tiles""},{""id"":""world"",""label"":""World""},{""id"":""away"",""label"":""Away"",""readOnly"":""Set elsewhere.""}],""types"":[
      {""id"":""tile"",""saves"":true,""label"":""Tile"",""document"":""tiles"",""shape"":""list"",""at"":[""definitions""],""key"":""id"",""fields"":[
        {""key"":""id"",""kind"":""int"",""label"":""Number"",""min"":1,""required"":true},{""key"":""shape"",""kind"":""choice"",""options"":[""block"",""floor""]},
        {""key"":""height"",""kind"":""int"",""min"":1,""max"":8,""when"":{""shape"":[""block""]}},{""key"":""rgb"",""kind"":""colour"",""label"":""Colour""},
        {""key"":""corner"",""kind"":""ref"",""to"":""tile""},{""key"":""sides"",""kind"":""list"",""max"":2,""of"":{""kind"":""choice"",""options"":[""n"",""s""]}},
        {""key"":""boxes"",""kind"":""list"",""of"":{""kind"":""record"",""fields"":[{""key"":""width"",""kind"":""number"",""above"":0,""required"":true}]}}]},
      {""id"":""plan"",""saves"":true,""label"":""Plan"",""document"":""world"",""shape"":""map"",""at"":[""plans""],""refs"":[{""at"":[""legend"",""*"",""id""],""to"":""tile""},{""at"":[""rows"",""*""],""to"":""tile"",""other"":[""0""]}]},
      {""id"":""cost"",""saves"":true,""label"":""Cost"",""document"":""world"",""shape"":""map"",""at"":[""costs""],""keyTo"":""tile""},
      {""id"":""song"",""label"":""Song"",""document"":""world"",""shape"":""map"",""at"":[""songs""],""fields"":[{""key"":""loud"",""kind"":""int""}]},
      {""id"":""settings"",""saves"":true,""label"":""Settings"",""document"":""world"",""shape"":""record"",""at"":[],""keys"":[""seeds""]},
      {""id"":""route"",""saves"":true,""label"":""Route"",""document"":""away"",""shape"":""list"",""at"":[""routes""],""key"":""host""}]}";

    static string Described(string authored = "\"t.json\",\"w.json\"") => "{\"name\":\"Small\",\"documents\":[{\"document\":\"tiles\",\"file\":\"t.json\"},{\"document\":\"world\",\"file\":\"w.json\"},{\"document\":\"away\",\"file\":\"r.json\"}],\"types\":" + Kinds +
            ",\"manifest\":\"game.json\",\"authored\":[" + authored + "],\"generated\":[{\"file\":\"t.json\",\"type\":\"tile\",\"keys\":[2],\"fields\":[\"boxes\"],\"by\":\"tools/boxes.py\"},{\"file\":\"w.json\",\"type\":\"cost\",\"by\":\"tools/costs.py\",\"from\":\"costs.csv\"}]}";
    static ProjectData Make(out Dictionary<string, string> texts, string authored = "\"t.json\",\"w.json\"")
    {
        var t = texts = new Dictionary<string, string>
        {
            ["t.json"] = "{\n  \"format\": 2,\n  \"definitions\": [\n    {\"id\": 1, \"rgb\": 255, \"strange\": {\"deep\": [1.50, \"é\"]}},\n    {\"id\": 2, \"shape\": \"block\", \"height\": 2, \"corner\": 1, \"boxes\": [{\"width\": 1.0}]},\n    {\"id\": 5, \"shape\": \"floor\"}\n  ]\n}\n",
            ["w.json"] = "{\"seeds\":[7],\"plans\":{\"hut\":{\"legend\":{\"#\":{\"id\":2}},\"rows\":[0,5]}},\"costs\":{\"5\":{\"wood\":1}},\"songs\":{\"hum\":{\"loud\":1}},\"unheard\":true}",
            ["r.json"] = "{\"routes\":[{\"host\":\"a\"}]}",
        };
        return new ProjectData(Described(authored), f => t[f]);
    }

    static void Small()
    {
        var p = Make(out var was);
        That(!p.Changed && p.Unsaved().Count == 0 && p.Changes().Count == 0 && p.CanUndo == null, "opened and left alone");
        That(p.Problems().Count == 0, "nothing wrong with it");
        var one = p.Find("tile", "1");

        // One field: one place in the file.
        p.Set(one, P("rgb"), "16711680");
        Same(p.TextOf("t.json"), was["t.json"].Replace("\"rgb\": 255", "\"rgb\": 16711680"), "a colour");
        Same(string.Join(";", p.Changes().Select(c => c.Name + " " + c.What)), "1 Colour", "what changed");
        That(p.Undo().Key == "1" && !p.Changed && p.CanRedo == "Change rgb", "undone");
        p.Redo();
        That(p.Changed, "done again");
        p.MarkSaved();
        That(!p.Changed && p.Changes().Count == 0, "saved");
        p.Undo();
        That(p.Changed && p.Unsaved()[0].was.Contains("16711680"), "undone past the save");

        // A drag is one step, and another field another.
        p = Make(out was);
        one = p.Find("tile", "1");
        for (int i = 1; i < 9; i++) p.Set(p.Again(one), P("rgb"), i.ToString(), "drag");
        p.Settle();
        p.Set(p.Again(one), P("rgb"), "77", "drag");
        p.Undo();
        That(p.Find("tile", "1").Node["rgb"].Text == "8", "the second drag alone");
        p.Undo();
        Same(p.TextOf("t.json"), was["t.json"], "the first drag at once");
        That(p.CanUndo == null, "two steps");
        // A drag that is of several fields, of which one wasn't there.
        for (int i = 1; i < 5; i++) { p.Set(p.Find("tile", "1"), P("rgb"), i.ToString(), "drag"); p.Set(p.Find("tile", "1"), P("height"), i.ToString(), "drag"); }
        That(p.Find("tile", "1").Node["height"].Text == "4", "a field put in by a drag");
        p.Undo();
        That(p.TextOf("t.json") == was["t.json"] && p.CanUndo == null, "two fields in one drag");
        int before = p.Version;
        p.Set(p.Find("tile", "1"), P("rgb"), "255");
        That(p.Version == before && p.CanUndo == null, "the same value is no change");

        // Fields put in, in their place, and taken out.
        p.Set(p.Find("tile", "1"), P("shape"), "\"block\"");
        That(p.TextOf("t.json").Contains("{\"id\": 1, \"shape\": \"block\", \"rgb\": 255, \"strange\""), "a field in its place");
        p.Set(p.Find("tile", "1"), P("sides"), "[]");
        p.AddTo(p.Find("tile", "1"), P("sides"), Form.Fresh(p, p.TypeOf("tile").Fields[5], p.Find("tile", "1").Node["sides"]));
        p.AddTo(p.Find("tile", "1"), P("sides"), Form.Fresh(p, p.TypeOf("tile").Fields[5], p.Find("tile", "1").Node["sides"]));
        That(p.TextOf("t.json").Contains("\"sides\": [\"n\", \"s\"]"), "each side once");
        That(!Form.Of(p, p.Find("tile", "1")).First(r => r.Label == "Sides").CanAdd, "no more than there may be");
        p.Remove(p.Find("tile", "1"), P("sides"));
        p.Remove(p.Find("tile", "1"), P("shape"));
        Same(p.TextOf("t.json"), was["t.json"], "taken out again");

        // What the form shows, and that nothing in the record is left out.
        var form = Form.Of(p, p.Find("tile", "1"));
        Same(string.Join(",", form.Select(r => r.Label + (r.Value == null ? "?" : ""))), "Number,Shape?,Colour,Corner?,Sides?,Boxes?,Strange", "the form");
        That(form.Last().Rows[0].Rows.Count == 2 && !form[0].CanRemove && form[2].CanRemove, "all the way down");
        That(Form.Of(p, p.Find("tile", "2")).First(r => r.Label == "Boxes").Locked.Contains("tools/boxes.py"), "locked boxes");
        That(Form.Of(p, p.Find("plan", "hut"))[0].Rows[0].Rows[0].To.Id == "tile", "a picker without a description");
        Same(Form.Of(p, p.Find("plan", "hut"))[1].Rows[0].Others.Single(), "0", "and what else it may say");
        That(Form.KeyOf(p.Find("tile", "5"), null) == "5" && Form.KeyOf(p.Find("plan", "hut"), null) == "\"hut\"" && Form.KeyOf(p.Find("tile", "5"), new JsonText("\"2\"").Root) == "\"5\"", "a key as it is written there");

        // What people type.
        string wrong;
        var fields = p.TypeOf("tile").Fields;
        Same(Form.Parse(fields[3], null, "#ff8000", out wrong), "16744448", "a colour as people write it");
        Same(Form.Parse(new FieldType { Kind = "number" }, null, " .5 ", out wrong), "0.5", "a number as people write it");
        That(Form.Parse(fields[2], null, "9", out wrong) == null && wrong == "This must be 8 or less.", "too much");
        That(Form.Parse(fields[2], null, "2.5", out wrong) == null && Form.Parse(fields[2], null, "tall", out wrong) == null, "no whole number");

        // Wrong ones.
        p.Set(p.Find("tile", "2"), P("corner"), "44");
        Same(p.Problems().Single().Text, "There is no tile 44.", "a reference to nothing");
        That(Form.Of(p, p.Find("tile", "2")).Single(r => r.Problem != null).Label == "Corner", "shown at its field");
        p.Undo();
        p.Set(p.Find("tile", "5"), P("height"), "3");
        That(p.Problems().Single().Text == "This is only for shape block.", "a field for another shape");
        p.Undo();
        // What the game has a record by stays, as a save has it; that of a new one doesn't.
        That(Refused(() => p.Set(p.Find("tile", "5"), P("id"), "2")).Contains("nothing here can tell what goes by it"), "a tile that the game has gets another number");
        That(Form.Of(p, p.Find("tile", "5")).Single(r => r.Path[0] == "id").Locked != null && Form.Of(p, p.Find("tile", "5")).Single(r => r.Path[0] == "shape").Locked == null, "only its number is shown as fixed");
        var newer = p.Duplicate(p.Find("tile", "5"));
        That(Form.Of(p, newer).Single(r => r.Path[0] == "id").Locked == null, "the number of a new tile can be chosen");
        p.Set(newer, P("id"), "2");
        That(p.Problems().Count(x => x.Text.StartsWith("Another tile")) == 2, "one number twice");
        var shared = p.Records(p.TypeOf("tile")).Where(r => r.Key == "2").ToList();
        That(shared.Count == 2 && shared.Single(r => p.Locked(r, P("id")) == null).Node["shape"].Text == p.Find("tile", "5").Node["shape"].Text, "of two that share a number the new one can get another");
        while (p.Changed) p.Undo();
        p.Rules.Add(new ProjectData.Rule { Type = "tile", Look = (d, r, say) => { if (r.Key == "1") say(P("rgb"), "Too blue."); } });
        That(p.Problems().Single().Text == "Too blue.", "a rule of a game's own");
        p.Rules.Clear();

        // Who may be changed.
        That(Refused(() => p.Set(p.Find("tile", "2"), P("boxes", "0", "width"), "2")).Contains("tools/boxes.py"), "made boxes");
        p.Set(p.Find("tile", "2"), P("height"), "3");
        p.Undo();
        Refused(() => p.Set(p.Find("cost", "5"), P("wood"), "2"));
        Refused(() => p.Delete(p.Find("cost", "5")));
        That(p.Locked(p.Find("cost", "5")) == "Made by tools/costs.py from costs.csv, which would write over a change here.", "whose it is and from what");
        // A file the game says nothing of can be looked at and not changed; what a script makes is a script's all the same.
        var some = Make(out _, "\"w.json\"");
        That(some.Locked(some.Find("tile", "1")).StartsWith("Small doesn't say") && some.Locked(some.Find("tile", "1")).Contains("game.json"), "nobody's");
        That(Form.Of(some, some.Find("tile", "1")).All(r => r.Locked != null && !r.CanAdd && !r.CanRemove), "a form to look at");
        Refused(() => some.Set(some.Find("tile", "1"), P("rgb"), "1"));
        Refused(() => some.Duplicate(some.Find("tile", "1")));
        That(some.Locked(some.Find("tile", "2"), P("boxes")).Contains("tools/boxes.py") && some.Locked(some.Find("plan", "hut")) == null, "each by its own");
        Same(Refused(() => p.Set(p.Find("route", "a"), P("host"), "\"b\"")), "Set elsewhere.", "read only");

        // Only what can be checked may be changed, by the word of whoever saves it.
        var song = p.Find("song", "hum");
        foreach (var refused in new[] { Refused(() => p.Set(song, P("loud"), "2")), Refused(() => p.Duplicate(song)), Refused(() => p.Delete(song)), Refused(() => p.Remove(song, P("loud"))) })
            That(refused.Contains("whether a change to this is right"), "a kind that nobody can check");
        That(Form.Of(p, song).All(r => r.Locked != null && r.Value != null), "shown all the same");
        That(Refused(() => p.Set(p.Find("tile", "1"), P("strange", "deep", "0"), "2")).Contains("Nothing can check this field"), "nor a field of it");
        That(Refused(() => p.Delete(p.Find("tile", "1"))).Contains("can't be taken out") && p.Locked(p.Find("tile", "1")) == null, "nor taken out");

        // Another record, and one fewer.
        Same(string.Join(",", p.UsedBy(p.Find("tile", "5")).Select(r => r.Type.Id)), "plan,cost", "used by");
        That(Refused(() => p.Duplicate(p.Find("tile", "1"))).Contains("nothing can check its strange"), "no other with what nobody described");
        var copy = p.Duplicate(p.Find("tile", "5"));
        Same(copy.Key, "6", "the next number that is free");
        p.Set(p.Find("tile", "5"), P("corner"), "6");
        That(Refused(() => p.Delete(p.Find("tile", "6"))).Contains("tile 5"), "still in use");
        p.Undo();
        copy = p.Find("tile", "6");
        That(p.TextOf("t.json").Contains("\n    {\"id\": 6, \"shape\": \"floor\"}\n"), "a line of its own, whole");
        Same(string.Join(";", p.Changes().Select(c => c.Name + " " + c.What)), "6 new", "a new one, and no other");
        p.Delete(copy);
        Same(p.TextOf("t.json"), was["t.json"], "and gone");
        That(p.Duplicate(p.Find("plan", "hut")).Key == "hut-copy", "a name that is free");
        p.Undo();
        Same(p.TextOf("w.json"), was["w.json"], "a map as it was");

        Which();

        // Finding.
        Same(string.Join(",", p.Search("tile").Select(r => r.Key)), "1,2,5", "by kind");
        That(p.Search("5")[0].Type.Id == "tile" && p.Search("strange").Single().Key == "1" && p.Search("nowhere").Count == 0, "by key and by what is in it");
    }

    // Which record is the one that was saved: that one keeps its number, whatever is done to it, and however like it a new one is.
    static void Which()
    {
        ProjectData p = null;
        Func<string, List<ResourceRecord>> those = key => p.Records(p.TypeOf("tile")).Where(r => r.Key == key).ToList();
        Func<ResourceRecord, string> told = r => (r.Node["shape"]?.Text ?? "none") + (p.Locked(r, P("id")) != null ? " stays" : " free");
        Func<ResourceRecord, bool> goes = r =>
        {
            try { p.Delete(r); } catch (InvalidOperationException e) { That(e.Message.Contains("can't be taken out"), e.Message); return false; }
            p.Undo();
            return true;
        };
        Func<string> all = () => string.Join("; ", p.Records(p.TypeOf("tile")).Where(r => r.Key != "1" && r.Key != "2").Select(r => r.Key + " " + told(r)));
        const string was = "5 floor stays", both = "5 block stays; 5 floor free";
        Action copy = () => p.Duplicate(those("5")[0]);
        Action edit = () => p.Set(those("5")[0], P("shape"), "\"block\"");
        Action give = () => p.Set(those("6")[0], P("id"), "5");
        Action settle = () => p.Settle();

        // In any order: the copy made first or last, the change before or after it gets the number.
        foreach (var order in new[] { new[] { copy, edit, give }, new[] { edit, copy, () => p.Set(those("6")[0], P("shape"), "\"floor\""), give }, new[] { copy, give, edit } })
        {
            p = Make(out var texts);
            Same(all(), was, "as it was saved");
            var seen = new List<string> { all() };
            foreach (var step in order) { step(); settle(); seen.Add(all()); }
            Same(all(), both, "the one that was saved stays, the copy is free");
            That(Refused(() => p.Set(those("5")[0], P("id"), "9")).Contains("nothing here can tell what goes by it"), "nor does it get another");
            // Taken back and done again, one by one, and all of it twice.
            for (int round = 0; round < 2; round++)
            {
                for (int i = seen.Count - 2; i >= 0; i--) { p.Undo(); Same(all(), seen[i], "taken back to " + i); }
                Same(p.TextOf("t.json"), texts["t.json"], "to the last character");
                for (int i = 1; i < seen.Count; i++) { p.Redo(); Same(all(), seen[i], "done again to " + i); }
            }
            // Put right by the copy, saved, and opened again: then each of the two is known by its own.
            p.Set(those("5")[1], P("id"), "7");
            Same(all(), "5 block stays; 7 floor free", "put right");
            That(!goes(those("5")[0]) && goes(those("7")[0]), "only the copy can go");
            p.MarkSaved();
            Same(all(), "5 block stays; 7 floor stays", "saved");
            var again = p.TextOf("t.json");
            p.Undo();
            Same(all(), "5 block stays; 5 floor free", "undone past the save: it can get the number that it was saved with");
            That(!goes(those("5")[0]) && !goes(those("5")[1]), "but not go");
            p.Set(those("5")[1], P("id"), "7");
            Same(p.TextOf("t.json"), again, "and has it again");
            Same(all(), "5 block stays; 7 floor stays", "which then stays");
            Make(out var fresh);
            fresh["t.json"] = again;
            p = new ProjectData(Described(), f => fresh[f]);
            Same(all(), "5 block stays; 7 floor stays", "opened again");
        }

        Func<ResourceRecord, string> raw = r => p.TextOf("t.json").Substring(r.Node.Start, r.Node.End - r.Node.Start);
        // Two can be the same but for that, to the last character.
        p = Make(out _);
        p.Duplicate(those("5")[0]);
        p.Set(those("6")[0], P("height"), "3");
        p.Duplicate(those("6")[0]);
        p.Delete(those("6")[0]);
        p.Set(those("7")[0], P("id"), "5");
        p.Set(those("5")[0], P("height"), "3");
        That(raw(those("5")[0]) == raw(those("5")[1]) && p.Locked(those("5")[0], P("id")) != null && p.Locked(those("5")[1], P("id")) == null, "two that are the same but for where they come from");

        // One that was made and taken out, and comes back, is still a new one; so is one that comes back after a save without it.
        p = Make(out _);
        copy();
        p.Delete(those("6")[0]);
        p.Undo();
        Same(all(), was + "; 6 floor free", "a new one that came back");
        p.Delete(those("6")[0]);
        p.MarkSaved();
        p.Undo();
        Same(all(), was + "; 6 floor free", "also after a save");
        p.Undo();
        Same(all(), was, "and gone");
    }

    static ProjectData Open(string root, string description) => new ProjectData(description, f => File.ReadAllText(Path.Combine(root, f)));

    static void Leaves(JsonNode n, string at, HashSet<string> into)
    {
        if (n.Members.Count == 0) { into.Add(at); return; }
        for (int i = 0; i < n.Members.Count; i++) Leaves(n.Members[i].Value, at + "/" + (n.Members[i].Key ?? i.ToString()), into);
    }
    static void Shown(FormRow r, HashSet<string> into)
    {
        if (r.Value != null && r.Rows.All(x => x.Value == null)) into.Add("/" + string.Join("/", r.Path));
        foreach (var x in r.Rows) Shown(x, into);
    }

    // A real game: every record shown whole, nothing found wrong with it, and
    // a change to any of them that can be taken back to the last character.
    static void Whole(string root, string description)
    {
        var told = Open(root, description);
        foreach (var type in told.Types) if (!type.Saves) foreach (var r in told.Records(type)) That(told.Locked(r) != null, type.Label + " can be changed, and not saved");
        That(told.Types.Where(t => t.Saves).Select(t => t.Id).SequenceEqual(new[] { "tile", "world-settings", "tileset", "tileset-tile", "spawn-list", "structure", "camp", "calling", "ridable", "placed-ridable", "town-tileset", "town-wall-pattern", "town-tile", "town-link", "town-structure", "town-block", "town-building", "deposit", "town", "town-unit", "called-unit", "study", "town-rules", "item", "equipment-slot", "condition", "gathering-spot", "trader", "field-look", "key-binding", "inventory-settings", "movement-sound", "movement-sound-settings", "combat-sound", "gear-sound", "use-sound", "goal-list", "goal" }), "what can be saved");
        // The rest is as if all of it could be: every kind will.
        var p = Open(root, description.Replace("\"saves\":false", "\"saves\":true"));
        var problems = p.Problems();
        foreach (var x in problems.Take(20)) Console.WriteLine("  " + x.Record.Type.Label + " " + x.Record.Name + ", " + string.Join(" ", x.Path) + ": " + x.Text);
        That(problems.Count == 0, problems.Count + " problems in a game that runs");
        var random = new Random(5);
        int shown = 0, changed = 0;
        foreach (var type in p.Types)
        {
            // Every record of a few, and some of many: the forms are made alike.
            var all = p.Records(type);
            foreach (var r in all.Count < 80 ? all : all.Where((x, i) => i % (all.Count / 40) == 0).ToList())
            {
                HashSet<string> has = new HashSet<string>(), seen = new HashSet<string>();
                foreach (var m in r.Node.Holds ? r.Node.Members : new List<JsonMember>())
                    // What has forms of its own is shown there.
                    if ((type.Shape != "record" || type.Keys.Contains(m.Key)) && type.Fields?.Any(f => f.Key == m.Key && f.Kind == "records") != true) Leaves(m.Value, "/" + m.Key, has);
                foreach (var row in Form.Of(p, r)) Shown(row, seen);
                has.ExceptWith(seen);
                That(has.Count == 0 || !r.Node.Holds, type.Label + " " + r.Name + " hides " + has.FirstOrDefault());
                shown++;
            }
            if (all.Count == 0) continue;
            var one = all[random.Next(all.Count)];
            string file = p.TextOf(one.File);
            var number = one.Node.Members.Where(m => type.Shape != "record" || type.Keys.Contains(m.Key)).FirstOrDefault(m => m.Key != type.Key && m.Value.Kind == JsonKind.Number);
            if (number == null || p.Locked(one, P(number.Key)) != null) continue;
            p.Set(one, P(number.Key), "123456");
            string now = p.TextOf(one.File);
            Same(now, file.Substring(0, number.Value.Start) + "123456" + file.Substring(number.Value.End), "only that number");
            That(p.Changes().Count >= 1 && p.Changes().All(c => c.File == one.File), "told as a change");
            p.Undo();
            Same(p.TextOf(one.File), file, "back to the last character");
            changed++;
        }
        That(!p.Changed, "left as it was");
        Console.WriteLine("  " + shown + " records shown whole, " + changed + " kinds changed and taken back");
    }

    // What is said of a record, field by field, is what the save says of it.
    static void Cases(string description, JsonText all, JsonNode cases)
    {
        var good = cases["good"];
        string kind = cases["kind"].Text;
        Func<JsonText, JsonNode, ProjectData> holding = (text, its) => Holding(description, kind, text, its["document"] ?? text.Root["document"], its["good"].Members.Select(m => m.Value), null, good.Members.Select(m => m.Key).ToArray(), cases["in"]?.Text);
        Func<ProjectData> game = () => holding(all, cases);
        // Of its own file: the others are only there to be named.
        Func<ProjectData, IEnumerable<Problem>> wrong = p => p.Problems().Where(x => x.Record.File == "t");
        var type = game().TypeOf(kind);
        // Of those that are in other records, the ones in the record that the cases name.
        string home = cases["in"]?.Text;
        Func<ProjectData, List<ResourceRecord>> those = p => p.Records(p.TypeOf(kind)).Where(r => home == null || r.HomePath.Last() == home).ToList();
        That(type.Saves && those(game()).Count == good.Members.Count, "a game with each " + kind);
        That(!wrong(game()).Any(), "a good " + kind + ": " + string.Join("; ", wrong(game()).Select(x => x.Text)));
        // A game with one field of a record as a case has it. What the game has a record by can't be changed: that game was made with it.
        Func<JsonNode, ProjectData> with = c =>
        {
            var p = game();
            // By where it is: several may have the same key.
            int nth = good.IndexOf(c[kind].Text);
            var record = those(p)[nth];
            string field = c["field"].Text;
            if (field == type.Key && p.Locked(record, P(field)) != null)
            {
                var one = good.Members[nth].Value;
                var text = new JsonText((c["value"] == null ? all.Remove(one, one.IndexOf(field)) : all.Replace(one[field], all.Raw(c["value"]))).On(all.Text));
                int among = all.Root["kinds"] == null ? -1 : all.Root["kinds"].Members.FindIndex(m => m.Value == cases);
                return holding(text, among < 0 ? text.Root : text.Root["kinds"].Members[among].Value);
            }
            if (c["value"] == null) p.Remove(record, P(field)); else p.Set(record, P(field), all.Raw(c["value"]));
            return p;
        };
        foreach (var c in cases["bad"].Members.Select(m => m.Value))
        {
            var p = with(c);
            string field = c["field"].Text;
            var says = wrong(p).Where(x => c["kindOf"] == null || x.Record.Type.Id == c["kindOf"].Text).Select(x => string.Join("/", x.Path) + ": " + x.Text).ToList();
            string what = c[kind].Text + " " + all.Raw(c) + " gives " + string.Join("; ", says);
            if (c["server"] != null) That(says.Count == 0, what); else That(says.Contains((c["at"]?.Text ?? field) + ": " + c["says"].Text), what);
        }
        foreach (var c in cases["fine"]?.Members.Select(m => m.Value).ToList() ?? new List<JsonNode>())
        {
            var p = with(c);
            That(!wrong(p).Any(), all.Raw(c) + " gives " + string.Join("; ", wrong(p).Select(x => string.Join("/", x.Path) + ": " + x.Text)));
        }
    }
    // Two tilesets with some of the same names: a plan is offered, and is a user of, what is in its own.
    static void Scopes(string description, JsonText all)
    {
        var plans = all.Root["kinds"].Members[0].Value["good"];
        Func<ProjectData> game = () => Holding(description, "town-structure", all, all.Root["document"], plans.Members.Select(m => m.Value), null, plans.Members.Select(m => m.Key).ToArray(), null);
        var p = game();
        Func<string, string, string, string> offers = (plan, field, to) =>
        {
            var f = ProjectData.FieldAt(p.TypeOf("town-structure"), field.Split('/'));
            return string.Join(" ", p.Choices(p.Find("town-structure", plan), f, p.TypeOf(to)).SelectMany(r => ProjectData.Calls(f, r)).Distinct());
        };
        Func<string, string> both = field => string.Join(", ", new[] { "hut", "keep" }.Select(plan => offers(plan, field, field.EndsWith("frame") ? "town-wall-pattern" : field.Contains("links") ? "town-link" : "town-tile")));
        foreach (string at in new[] { "levels/0/", "basement/" })
        {
            Same(both(at + "groups/0"), "room work, room vaults hoist", "groups for " + at);
            Same(both(at + "rooms/0"), "bench, vault", "rooms for " + at);
            Same(both(at + "frame"), "wall, wall tower", "walls for " + at);
        }
        Same(both("links/0") + "; " + both("basement/links/0"), ", hoist; , hoist", "stairs");
        Func<string, string, string, string> users = (kind, key, home) => string.Join(" ", p.UsedBy(p.Records(p.TypeOf(kind)).Single(r => r.Key == key && r.HomePath.Last() == home)).Where(r => r.Type.Id == "town-structure").Select(r => r.Key));
        Same(users("town-wall-pattern", "wall", "hut") + ", " + users("town-wall-pattern", "wall", "stone") + ", " + users("town-tile", "floor", "stone"), "hut works tower steps, , keep", "who uses what");
        // One that names no tileset there is has that wrong with it, and is offered nothing.
        p.Set(p.Find("town-structure", "keep"), P("tileset"), "\"barn\"");
        Same(string.Join("; ", p.Problems().Where(x => x.Record.Key == "keep").Select(x => x.Text)), "There is no town tileset barn.", "only that");
        Same(offers("keep", "levels/0/frame", "town-wall-pattern"), "", "and nothing is offered");
        // A new one is made of what is in the tileset that it gets.
        p = game();
        var made = p.New(p.TypeOf("town-structure"));
        That(!p.Problems().Any(x => x.Record.Is(made) && x.Text.Contains(" in ")), "a new one: " + made.Node["tileset"].Text + ", " + string.Join("; ", p.Problems().Select(x => x.Text)));
    }
    // What the plans of a town are made of: tiles go next to each other by the words on their sides.
    static void TownTiles(string description, JsonText all)
    {
        var sets = all.Root["kinds"].Members[0].Value["good"];
        Func<ProjectData> game = () => Holding(description, "town-tileset", all, all.Root["document"], sets.Members.Select(m => m.Value), null, sets.Members.Select(m => m.Key).ToArray(), null);
        var p = game();
        string was = p.TextOf("t");
        Func<string, ResourceRecord> set = key => p.Find("town-tileset", key);
        Func<string, ResourceRecord> of = name => p.In(set("stone"), p.TypeOf("town-tile")).Single(r => r.Key == name);
        Func<IEnumerable<Problem>, string> told = found => string.Join("; ", found.Select(x => x.Record.Type.Id + " " + x.Record.Key + " " + string.Join("/", x.Path) + ": " + x.Text));
        Func<string> wrong = () => told(p.Problems().Where(x => x.Record.File == "t"));
        Func<string, string, string> words = (key, field) => { var f = ProjectData.FieldAt(p.TypeOf("town-tileset"), field.Split('/')); return string.Join(" ", p.Choices(set(key), f, p.TypeOf("town-tile")).SelectMany(r => ProjectData.Calls(f, r)).Distinct().OrderBy(x => x, StringComparer.Ordinal)); };

        // The words are those of its own tiles, each by itself.
        Same(words("hut", "passable/0") + ", " + words("stone", "wide/0"), "door open solid, arch door open solid", "words on the sides");
        var weights = Form.Of(p, set("stone")).Single(r => r.Path.Last() == "weights");
        Same(string.Join(" ", p.KeysLeft(set("stone"), weights.Field.Keys, weights.Value).Distinct().OrderBy(x => x, StringComparer.Ordinal)), "door open solid", "those with no weight yet");
        Same(string.Join(" ", p.KeysLeft(set("hut"), weights.Field.Keys, null).Distinct().OrderBy(x => x, StringComparer.Ordinal)), "door open solid", "and in another");

        // Who needs a tile: what goes by a word that only it has, and by its name, group or room.
        Func<string, string> users = name => string.Join(", ", p.UsedBy(of(name)).Select(r => r.Type.Id + " " + r.Key));
        Same(users("nook"), "town-tileset stone", "the only one with that side");
        Same(users("store"), "", "one like others");
        Same(users("vault"), "town-structure keep", "the only one of its room");
        Same(users("foot"), "town-link hoist, town-link hoist", "one that stairs stand on");
        foreach (string name in new[] { "nook", "vault", "foot" }) That(Refused(() => p.Delete(of(name))).Contains("used by"), "a tile that is used: " + name);

        // What needs one is named when that goes, though nobody touched it, and not when another tile has it too.
        p.Set(of("vault"), P("group"), "\"room\"");
        Same(told(p.Beside()), "town-structure keep levels/0/groups/1: There is no group of town tiles vaults in stone.", "the last of a group");
        p.Set(of("floor"), P("group"), "\"vaults\"");
        Same(told(p.Beside()), "", "until another is in it");
        while (p.CanUndo != null) p.Undo();
        p.Set(of("nook"), P("sockets", "3"), "\"solid\"");
        Same(told(p.Beside()), "town-tileset stone weights/arch: There is no side of a town tile arch.", "the last of a side");
        p.Undo();
        p.Set(of("foot"), P("name"), "\"step\"");
        Same(told(p.Beside()), "town-link hoist foot: There is no town tile foot.; town-link hoist foot: There is no town tile foot.", "what both stairs stand on");
        p.Undo();
        // What led nowhere before isn't of this change.
        p.Set(p.Find("town-structure", "keep"), P("border"), "\"hedge\"");
        p.MarkSaved();
        p.Set(of("store"), P("weight"), "7");
        Same(wrong() + ", " + told(p.Beside()), "town-structure keep border: There is no side of a town tile hedge in stone., ", "wrong already");
        p = game();

        // New ones are right as they are.
        var tile = p.AddIn(set("stone"), P("tiles"), p.TypeOf("town-tile"));
        Same(wrong() + tile.Node["rows"].Members.Count, "4", "one more tile");
        var link = p.AddIn(set("stone"), P("links"), p.TypeOf("town-link"));
        Same(wrong() + link.Key, "new-stairs-and-ladders", "and one more way up");
        Same(string.Join(" ", p.Choices(link, p.TypeOf("town-link").Fields.Single(f => f.Key == "foot"), p.TypeOf("town-tile")).Select(r => r.Key)), "foot head nook", "from and to what can be turned");
        That(Refused(() => p.AddIn(set("hut"), P("links"), p.TypeOf("town-link"))) == "Lower end: This must be a tile that can be turned. There is none here yet.", "and none where nothing can");
        Same(string.Join(" ", p.Choices(set("hut"), p.TypeOf("town-tileset").Fields.Single(f => f.Key == "floor"), p.TypeOf("tile")).Select(r => r.Key)), "6", "a floor is one by its shape");
        That(p.CanMake(p.TypeOf("town-tileset")), "and a whole tileset");
        var made = p.New(p.TypeOf("town-tileset"));
        Same(wrong() + p.In(made, p.TypeOf("town-tile")).Count, "town-tileset new-town-tileset passable: There must be at least 1.1", "with a tile, and it says what is left to choose");
        made = p.Rename(made, "barn");
        Same(p.In(made, p.TypeOf("town-tile")).Single().HomePath.Last(), "barn", "that goes along");
        p.Delete(made);
        while (p.CanUndo != null) p.Undo();
        Same(p.TextOf("t"), was, "all taken back");
    }
    // Which tiles a town's own look can have for which: what is offered, and what is told of any other. test.cjs holds the engine to the same.
    static void Looks(string description, JsonText cases)
    {
        const string world = "{\"format\": 1, \"towns\": {\"towns\": [{\"name\": \"ember\", \"paint\": {}}]}}";
        var p = new ProjectData("{\"name\":\"Cases\",\"documents\":[{\"document\":\"tiles\",\"file\":\"i\"},{\"document\":\"world\",\"file\":\"t\"}],\"authored\":[\"t\"],\"generated\":[],\"types\":" + Types(description) + "}",
            f => f == "t" ? world : "{\"format\": 2, \"definitions\": " + cases.Raw(cases.Root["tiles"]) + "}");
        var of = p.TypeOf("town").Fields.Single(f => f.Key == "paint").Of;
        foreach (var group in cases.Root["alike"].Members.Select(m => m.Value.Members.Select(o => o.Value.Text).ToList()))
            foreach (string one in group)
            {
                Same(string.Join(" ", p.Choices(p.Find("town", "ember"), of, p.TypeOf("tile"), one).Select(r => r.Key)), string.Join(" ", group), "tiles for " + one);
                foreach (var other in p.Records(p.TypeOf("tile")))
                {
                    p.Set(p.Find("town", "ember"), P("paint", one), other.Key);
                    That(p.Problems(p.Find("town", "ember")).Any(x => x.Text == of.Fits && x.Path.SequenceEqual(P("paint", one))) != group.Contains(other.Key), one + " as " + other.Key);
                    p.Undo();
                }
            }
    }
    // What stands along the sides of a tileset's tiles: each by its name in it, and all of it is one map by the words on those sides.
    static void Towns(string description, JsonText all)
    {
        // Tiles that are like 4 but for one thing each, and one that is like it in all but its name.
        const string tiles = "{\"format\": 2, \"definitions\": [{\"id\": 1}, {\"id\": 2}, {\"id\": 4, \"shape\": \"block\", \"height\": 1, \"rgb\": 1}, {\"id\": 6, \"shape\": \"floor\"}, {\"id\": 7, \"shape\": \"block\", \"height\": 1, \"name\": \"Ash\"}, "
            + "{\"id\": 8, \"shape\": \"block\", \"height\": 2}, {\"id\": 9, \"shape\": \"block\", \"height\": 1, \"capRgb\": 5}, {\"id\": 10, \"shape\": \"block\", \"height\": 1, \"capRgb\": 6}, {\"id\": 11, \"shape\": \"block\", \"height\": 1, \"ledge\": {\"sides\": [\"n\"], \"base\": 0, \"height\": 0.5}}]}";
        all = new JsonText(all.Raw(all.Root).Replace(all.Raw(all.Root["beside"]["tiles"]), tiles));
        var towns = all.Root["kinds"].Members[0].Value["good"];
        var p = Holding(description, "town", all, all.Root["document"], towns.Members.Select(m => m.Value));
        string was = p.TextOf("t");
        var type = p.TypeOf("town");
        Func<string, FieldType> field = key => type.Fields.Single(f => f.Key == key);
        Func<string> wrong = () => string.Join("; ", p.Problems().Where(x => x.Record.File == "t").Select(x => x.Record.Type.Id + " " + x.Record.Key + " " + string.Join("/", x.Path) + ": " + x.Text));
        ResourceRecord ember = p.Find("town", "ember"), tide = p.Find("town", "tide");
        Func<string, string> like = sign => string.Join(" ", p.Choices(ember, field("paint").Of, p.TypeOf("tile"), sign).Select(r => r.Key));
        Same(string.Join(", ", new[] { "4", "6", "9", "11", "1", "77" }.Select(like)), "4 7, 6, 9 10, 11, , ", "what each tile can look like");
        Same(string.Join(" ", p.Choices(ember, field("enemies").Of, type).Select(r => r.Key)), "tide", "at war with any but itself");
        p.Set(ember, P("paint", "4"), "7");
        Same(wrong(), "", "one of those");
        p.Set(p.Find("town", "ember"), P("paint", "4"), "8");
        Same(wrong().Substring(0, 60), "town ember paint/4: This must have the same shape and height", "and none of the others");
        p.Undo(); p.Undo();
        That(p.UsedBy(p.Find("tile", "4")).Any(r => r.Is(ember)) && p.UsedBy(tide).Any(r => r.Is(ember)), "who goes by what");
        var more = p.Duplicate(ember);
        Same(wrong() + more.Key + " " + string.Join(" ", p.In(more, p.TypeOf("town-unit")).Select(r => r.Key)), "ember-copy hand ranger", "one more like it, with its own people");
        p.Set(more, P("name"), "\"dusk\"");
        That(p.CanMake(type) && p.Duplicate(p.Find("town", "dusk")) != null && !p.CanMake(type), "4 of them, and no more");
        while (p.CanUndo != null) p.Undo();
        Same(p.TextOf("t"), was, "all taken back");
    }

    static void WallPatterns(string description, JsonText all)
    {
        var walls = all.Root["kinds"].Members[0].Value["good"];
        Func<ProjectData> game = () => Holding(description, "town-wall-pattern", all, all.Root["document"], walls.Members.Select(m => m.Value), null, walls.Members.Select(m => m.Key).ToArray(), "stone");
        var p = game();
        string was = p.TextOf("t");
        var type = p.TypeOf("town-wall-pattern");
        Func<string, string, ResourceRecord> of = (home, name) => p.In(p.Find("town-tileset", home), type).Single(r => r.Key == name);
        Func<string> wrong = () => string.Join("; ", p.Problems().Where(x => x.Record.File == "t").Select(x => x.Record.Type.Id + " " + x.Record.Key + " " + string.Join("/", x.Path) + ": " + x.Text));
        Func<string, string, string> left = (home, name) => { var r = of(home, name); return string.Join(" ", p.KeysLeft(r, type.Body.Keys, r.Node).Distinct().OrderBy(x => x, StringComparer.Ordinal)); };
        Same(left("hut", "wall") + ", " + left("stone", "wall") + ", " + left("stone", "tower"), "open, arch open, open", "the sides with nothing yet, by the tiles of each");
        Same(string.Join(" ", p.Choices(of("stone", "wall"), type.Body.Of.Of.Of, p.TypeOf("tile")).Select(r => r.Key)), "4", "made of what is a block");

        // Its form is that map, with one row for each side, also those with nothing.
        var form = Form.Of(p, of("stone", "wall")).Single();
        Same(form.Label + " " + string.Join(" ", form.Rows.Where(r => r.Value != null).Select(r => r.Label)), "Sides solid door", "the sides that are there");
        // A new side is as many columns with nothing in them as the tileset's tiles are wide.
        string fresh = Form.Fresh(p, type.Body.Of, null, of("stone", "wall"));
        Same(fresh, "[[], [], [], []]", "a new side");
        p.Set(of("stone", "wall"), P("arch"), fresh);
        Same(wrong() + string.Join(" ", of("stone", "wall").Node.Members.Select(m => m.Key)), "solid door arch", "one more side");
        p.Set(of("stone", "wall"), P("arch", "1"), "[0, 4]");
        Same(wrong() + p.TextOf("t").Contains("\"arch\": [[], [0, 4], [], []]"), "True", "and one column of it");
        // It goes with the only tile that has that side.
        That(p.UsedBy(p.In(p.Find("town-tileset", "stone"), p.TypeOf("town-tile")).Single(t => t.Key == "nook")).Any(r => r.Is(of("stone", "wall"))), "which tile that needs");
        p.Remove(of("stone", "wall"), P("arch"));

        // By name in their own tileset only: another may have the same.
        That(Refused(() => p.Delete(of("stone", "tower"))).Contains("used by"), "a plan stands in it");
        var more = p.Duplicate(of("stone", "wall"));
        Same(wrong() + more.Key + " " + more.HomePath.Last(), "wall-copy stone", "one more like it, beside it");
        more = p.Rename(more, "fence");
        Same(wrong() + more.Key, "fence", "by another name");
        That(Refused(() => p.Rename(more, "tower")) != "", "not by one that is there");
        var plan = p.Find("town-structure", "keep");
        p.Set(plan, P("levels", "0", "frame"), "\"fence\"");
        Same(wrong(), "", "a plan has it");
        That(Refused(() => p.Delete(more)).Contains("used by"), "and needs it then");
        That(Refused(() => p.Rename(more, "hedge")) == "It is used as fence by town structure keep.", "under that name");
        while (p.CanUndo != null) p.Undo();
        Same(p.TextOf("t"), was, "all taken back");
        // One in a tileset of the same name's twin can go, and be made from nothing.
        p.Delete(of("stone", "wall"));
        Same(wrong() + string.Join(" ", p.In(p.Find("town-tileset", "stone"), type).Select(r => r.Key)), "tower", "one that nothing needs");
        var made = p.AddIn(p.Find("town-tileset", "stone"), P("frames"), type);
        Same(wrong() + made.Key + " " + made.Node.Members.Count, "new-town-wall-pattern 0", "a new one, with nothing along any side");
        while (p.CanUndo != null) p.Undo();
        Same(p.TextOf("t"), was, "and that as well");
    }
    // A list that says of what format it is, that has an end, and of which a game has a few.
    static void Lists(string description)
    {
        Func<int, string> many = n => "{\"format\":1,\"milestone\":\"m\",\"version\":1,\"title\":\"Many\",\"goals\":[" + string.Join(",", Enumerable.Range(0, n).Select(i => "{\"id\":\"g" + i + "\",\"title\":\"t\",\"kind\":\"observation\"}")) + "]}";
        Func<string, string, ProjectData> game = (a, b) => new ProjectData("{\"name\":\"Lists\",\"documents\":[{\"document\":\"goals\",\"file\":\"a\"},{\"document\":\"goals\",\"file\":\"b\"}],\"manifest\":\"m\",\"authored\":[\"a\",\"b\"],\"generated\":[],\"types\":" + Types(description) + "}", f => f == "a" ? a : b);
        var p = game(many(63), many(64).Replace("Many", "Full"));
        Same(p.Find("goal-list", "", "b").Name, "Full", "each list by its title");
        That(p.Find("goal", "g3", "b").File == "b" && p.Find("goal", "g3").File == "a", "a goal of that list");
        That(p.Problems().Count == 0, "as many as there can be");
        That(Refused(() => p.Duplicate(p.Find("goal", "g1", "b"))) == "There can be at most 64 of these.", "and no more");
        var more = p.Duplicate(p.Find("goal", "g1", "a"));
        That(more.Key == "g1-copy" && more.File == "a" && p.Problems().Count == 0, "one more in the other");
        p.Undo();
        That(Refused(() => p.Delete(p.Find("goal", "g1"))).Contains("can't be taken out") && Refused(() => p.Duplicate(p.Find("goal-list", ""))) == "There is one of these.", "none is taken out");
        // By an event now, which it has to say; then by the tester again, and it can go.
        p.Set(p.Find("goal", "g1"), P("kind"), "\"event\"");
        That(p.Problems().Single().Text == "This is needed." && Form.Of(p, p.Find("goal", "g1")).Single(r => r.Problem != null).Label == "Event", "the event is asked for");
        p.Set(p.Find("goal", "g1"), P("event"), "\"\"");
        That(p.Problems().Single().Text == "This can't be empty." && !Form.Of(p, p.Find("goal", "g1")).Single(r => r.Label == "Event").CanRemove, "and has to say something");
        p.Set(p.Find("goal", "g1"), P("event"), "\"door\"");
        That(p.Problems().Count == 0, "now it is right");
        p.Set(p.Find("goal", "g1"), P("kind"), "\"observation\"");
        That(p.Problems().Single().Text == "This is only for kind event." && Form.Of(p, p.Find("goal", "g1")).Single(r => r.Label == "Event").CanRemove, "it is for the other kind, and can go");
        p.Remove(p.Find("goal", "g1"), P("event"));
        That(p.Problems().Count == 0, "and is gone");
        That(game(many(65), many(1)).Problems().Single().Text == "There can be at most 64 of these.", "one too many");
        // The game takes the whole list or none of it, so one that was wrong before counts once its file is changed.
        p = game(many(3).Replace("\"g2\",\"title\":\"t\"", "\"g2\",\"title\":\"\""), many(1));
        That(!p.Counts(p.Find("goal", "g2")), "nothing is changed yet");
        p.Set(p.Find("goal", "g1"), P("title"), "\"now\"");
        That(p.Counts(p.Find("goal", "g2")) && p.Counts(p.Find("goal-list", "", "a")) && !p.Counts(p.Find("goal-list", "", "b")), "all in the file that was changed");
        p = game(many(1).Replace("\"format\":1", "\"format\":2"), many(1));
        That(p.Locked(p.Find("goal", "g0", "a")).Contains("isn't in format 1") && p.Locked(p.Find("goal-list", "", "a")) != null && p.Locked(p.Find("goal", "g0", "b")) == null, "another format is only looked at");
    }
    // Kinds with no records yet, in a game whose items are half by hand and half by a script.
    static void Firsts(string description)
    {
        const string was = "{\n  \"items\": [\n    {\"id\": \"gold\", \"name\": \"Gold\"},\n    {\"id\": \"potion\", \"name\": \"Potion\"}\n  ],\n  \"nodes\": [{\"item\": \"gold\", \"objects\": [1]}],\n  \"equipmentSlots\": [],\n  \"conditions\": [{\"id\": \"burning\"}],\n  \"quickSlots\": [],\n  \"keys\": []\n}\n";
        const string script = "{\"file\":\"i\",\"by\":\"tools/items.mjs\",\"type\":";
        Func<string, string, ProjectData> game = (text, more) => new ProjectData("{\"name\":\"Firsts\",\"documents\":[{\"document\":\"items\",\"file\":\"i\"},{\"document\":\"tiles\",\"file\":\"t\"}],\"manifest\":\"m\",\"authored\":[\"i\",\"t\"],\"generated\":[" + script + "\"item\",\"keys\":[\"potion\",\"new-item\"]}," + script + "\"condition\"}," + script + "\"inventory-settings\",\"fields\":[\"quickSlots\"]}" + more + "],\"types\":" + Types(description) + "}",
            f => f == "i" ? text : "{\"format\":2,\"definitions\":[{\"id\":1,\"halfX\":1,\"halfZ\":1,\"solidHeight\":1}]}");
        var p = game(was, "");
        Func<string, ResourceType> of = id => p.TypeOf(id);
        // What a script writes, what there is one of and what has its place in another record isn't for anybody to start here.
        Same(string.Join(",", p.Types.Where(p.CanMake).Select(t => t.Id)), "tile,item,equipment-slot,gathering-spot,trader,field-look,key-binding", "what there can be a new one of");
        Same(Refused(() => p.New(of("condition"))), "There can't be another condition here.", "all by a script");
        // The first of an empty list, with what the engine has for it.
        var first = p.New(of("key-binding"));
        Same(p.TextOf("i"), was.Replace("\"keys\": []", "\"keys\": [{\"action\": \"inventory\", \"key\": \"I\"}]"), "the first key");
        That(first.Key == "inventory" && first.File == "i" && p.Problems().Count == 0 && p.CanUndo == "New default key", "right as it is: " + first.Key + " " + first.File + " " + p.CanUndo + " " + string.Join("; ", p.Problems().Select(x => x.Record.Name + "/" + string.Join("/", x.Path) + " " + x.Text)));
        var second = p.New(of("key-binding"));
        That(second.Key == "pickUp" && second.Node["key"].Text == "E" && p.Problems().Count == 0, "the next one is for something else");
        // The engine has X for dropping things until something else is said here, and then until that goes again.
        Func<string> wrong = () => string.Join("; ", p.Problems().Select(x => x.Record.Key + " " + string.Join("/", x.Path) + ": " + x.Text));
        p.Set(p.Find("key-binding", "pickUp"), P("key"), "\"X\"");
        Same(wrong(), "pickUp key: \"Drop\" has this key already. It is the engine's own for it, as long as it has none here.", "a key that the engine gave away");
        while (p.Records(of("key-binding")).All(r => r.Key != "drop")) p.New(of("key-binding"));
        Same(wrong(), "pickUp key: Another action has the same key.; drop key: Another action has the same key.", "both say it");
        p.Set(p.Find("key-binding", "drop"), P("key"), "\"G\"");
        Same(wrong(), "", "each its own");
        p.Delete(p.Find("key-binding", "drop"));
        That(wrong().StartsWith("pickUp key: \"Drop\" has"), "it has the engine's again");
        while (p.Find("key-binding", "pickUp").Node["key"].Text != "E") p.Undo();
        Same(wrong(), "", "as before");
        while (p.CanMake(of("key-binding"))) p.New(of("key-binding"));
        That(p.Records(of("key-binding")).Count == 9 && p.Problems().Count == 0 && Refused(() => p.New(of("key-binding"))) != null, "and there is one for each");
        while (p.CanUndo != null) p.Undo();
        Same(p.TextOf("i"), was, "all taken back");
        That(p.Redo().Key == "inventory", "and it is shown when it comes back");
        // Saved, and the last one goes again.
        p = game(p.TextOf("i"), "");
        p.Delete(p.Records(of("key-binding"))[0]);
        Same(p.TextOf("i"), was, "the last one");
        // Not when there is more to it than anybody can tell.
        p = game(was.Replace("\"keys\": []", "\"keys\": [{\"action\": \"inventory\", \"key\": \"I\", \"mine\": 1}]"), "");
        Same(Refused(() => p.Delete(p.Records(of("key-binding"))[0])), "This has to stay, as nothing can check \"mine\" in it.", "one with more to it");
        // Of a list that isn't there either.
        p = game(was, "");
        p.New(of("field-look"));
        Same(p.TextOf("i"), was.Replace("\"keys\": []", "\"keys\": [],\n  \"fields\": [{\"kind\": \"spot\"}]"), "a list of its own");
        p.Delete(p.Records(of("field-look"))[0]);
        That(p.CanMake(of("field-look")) && p.Records(of("field-look")).Count == 0, "and none again");
        // A name that no script has either. Those of items stay, as the rules may go by them.
        var item = p.New(of("item"));
        That(item.Key == "new-item2" && item.Title == "New item" && p.Locked(item) == null && p.Problems().Count == 0, "an item: " + item.Key);
        That(Refused(() => p.Delete(p.Find("item", "gold"))) != null && Refused(() => p.Delete(p.Find("item", "potion"))).Contains("tools/items.mjs"), "and the others stay");
        // What only its maker can say is asked for.
        var spot = p.New(of("gathering-spot"));
        That(p.Problems().All(x => x.Record.Is(spot)) && Form.Of(p, spot).Single(r => r.Label == "Tiles").Problem != null, "tiles are asked for: " + string.Join("; ", p.Problems().Select(x => string.Join("/", x.Path) + " " + x.Text)));
        // Items by hand and by a script can both be meant, and no others.
        Same(string.Join(",", p.Records(Form.Of(p, spot).Single(r => r.Label == "Item").To).Select(r => r.Key)), "gold,potion,new-item2", "which there are");
        p.AddTo(spot, P("objects"), "1");
        foreach (var key in new[] { "gold", "potion", "scroll" })
        {
            p.Set(p.Again(spot), P("item"), JsonText.Quote(key));
            Same(string.Join("; ", p.Problems().Where(x => x.Path[0] == "item").Select(x => x.Text)), key == "scroll" ? "There is no item scroll." : "", key);
        }
        // Another file that a script writes, or one of another make, gets none.
        That(!game(was, ",{\"file\":\"i\",\"by\":\"x\"}").CanMake(of("key-binding")) && !game(was.Replace("\"keys\": []", "\"keys\": {}"), "").CanMake(of("key-binding")), "not there");
    }
    // A document with this at a place in it, or in place of these keys of its own.
    static string Put(Func<JsonNode, string> raw, JsonNode document, string[] at, string value, string[] keys)
    {
        // In a list, in place of the one with that number.
        if (document?.Kind == JsonKind.Array) return "[" + string.Join(",", document.Members.Select((m, i) => i.ToString() != at[0] ? raw(m.Value) : at.Length == 1 ? value : Put(raw, m.Value, at.Skip(1).ToArray(), value, keys))) + "]";
        var gone = at.Length == 0 ? keys : new[] { at[0] };
        var all = (document?.Members ?? new List<JsonMember>()).Where(m => !gone.Contains(m.Key)).Select(m => JsonText.Quote(m.Key) + ":" + raw(m.Value)).ToList();
        if (at.Length > 0) all.Add(JsonText.Quote(at[0]) + ":" + (at.Length == 1 ? value : Put(raw, document?[at[0]], at.Skip(1).ToArray(), value, keys)));
        else if (value.Trim('{', '}', ' ').Length > 0) all.Add(value.Substring(1, value.Length - 2));
        return "{" + string.Join(",", all) + "}";
    }
    // A game of one file, with these records of a kind and what else is in it.
    static ProjectData Holding(string description, string kind, JsonText from, JsonNode document, IEnumerable<JsonNode> records, JsonText of = null, string[] names = null, string home = null)
    {
        var type = new JsonText(description).Root["types"]["types"].Members.Select(m => m.Value).First(t => t["id"].Text == kind);
        Func<JsonNode, string> raw = (of ?? from).Raw;
        Func<JsonNode, string> plain = o => of != null ? o.Text : from.Raw(o);
        var at = type["at"].Members.Select(m => m.Value.Text == "*" ? home : m.Value.Text).ToArray();
        var keys = type["keys"]?.Members.Select(m => m.Value.Text).ToArray();
        // One that is a part of something else keeps what is beside it there.
        string text = type["shape"].Text != "record" ? Put(plain, document, at, type["shape"].Text == "list" ? "[" + string.Join(",", records.Select(raw)) + "]"
            : "{" + string.Join(",", records.Select((r, i) => JsonText.Quote(names[i]) + ":" + raw(r))) + "}", keys) : Put(plain, document.At(at), new string[0], raw(records.Single()), keys);
        if (type["shape"].Text == "record" && at.Length > 0) text = Put(plain, document, at, text, keys);
        // What else it has: whole files of other kinds, or items, and sounds that can be played.
        var beside = from.Root["beside"]?.Members ?? new List<JsonMember>();
        var items = from.Root["items"];
        return new ProjectData("{\"name\":\"Cases\",\"documents\":[{\"document\":" + JsonText.Quote(type["document"].Text) + ",\"file\":\"t\"}" + (items == null ? "" : ",{\"document\":\"items\",\"file\":\"i\"}") + string.Concat(beside.Select(b => ",{\"document\":" + JsonText.Quote(b.Key) + ",\"file\":" + JsonText.Quote(b.Key) + "}")) + "],\"manifest\":\"m\",\"authored\":[\"t\"],\"generated\":[]," +
            (items == null ? "" : "\"assets\":{\"sound\":" + from.Raw(from.Root["sounds"]) + "},\"unusable\":{\"sound\":" + from.Raw(from.Root["unusable"]) + "},") + "\"types\":" + Types(description) + "}", f => f == "i" ? "{\"items\":" + from.Raw(items) + "}" : f == "t" ? text : from.Raw(beside.Single(b => b.Key == f).Value));
    }
    // Tiles are in their tileset: they have its size and its signs, and their names are their own.
    static void Studies(string description)
    {
        const string was = "{\n  \"format\": 1,\n  \"towns\": {\"buildings\": {\"hall\": {}}, \"towns\": [\n    {\"name\": \"ember\", \"units\": [{\"creature\": \"hand\", \"role\": \"worker\", \"at\": \"hall\", \"cost\": {}, \"seconds\": 1, \"equipment\": \"club\"}], \"called\": [{\"creature\": \"wolf\", \"equipment\": \"mace\", \"stays\": 5}], \"studies\": [\n      {\"name\": \"march\", \"at\": \"hall\", \"cost\": {}, \"seconds\": 1, \"units\": [\"hand\", \"wolf\"]},\n      {\"name\": \"boots\", \"at\": \"hall\", \"after\": \"march\", \"cost\": {}, \"seconds\": 1, \"units\": [\"wolf\"]}\n    ]},\n    {\"name\": \"tide\", \"units\": [{\"creature\": \"oar\", \"role\": \"worker\", \"at\": \"hall\", \"cost\": {}, \"seconds\": 1, \"equipment\": \"club\"}], \"called\": [{\"creature\": \"wolf\", \"equipment\": \"mace\", \"stays\": 5}], \"studies\": [\n      {\"name\": \"march\", \"at\": \"hall\", \"cost\": {}, \"seconds\": 1, \"units\": [\"oar\"]}\n    ]}\n  ]}\n}\n";
        Func<string, ProjectData> game = items => new ProjectData("{\"name\":\"Studies\",\"documents\":[{\"document\":\"world\",\"file\":\"w\"},{\"document\":\"items\",\"file\":\"i\"}],\"manifest\":\"m\",\"authored\":[\"w\",\"i\"],\"generated\":[],\"types\":" + Types(description) + "}", f => f == "w" ? was : items);
        Func<ProjectData, string> told = p => string.Join("; ", p.Problems().Where(x => x.Record.File == "w" && x.Record.Type.Id != "town-building").Select(x => x.Record.HomePath.Last() + " " + x.Record.Key + " " + string.Join("/", x.Path) + ": " + x.Text));
        Func<ProjectData, string, string, string, ResourceRecord> of = (p, kind, home, key) => p.Records(p.TypeOf(kind)).Single(r => r.HomePath.Last() == home && r.Key == key);

        // A game may leave it to its rules what items there are, and then any name will do; with some, only theirs.
        var none = game("{\"items\":[]}");
        Same(told(none), "", "nothing says which items there are");
        none.Set(of(none, "called-unit", "0", "wolf"), P("equipment"), "\"\"");
        That(told(none) != "", "but a name it is");
        That(Form.Of(none, of(none, "called-unit", "0", "wolf")).Single(r => r.Label == "Holds").To == null, "which is typed");
        var q = game("{\"items\":[{\"id\":\"club\",\"name\":\"Club\"}]}");
        That(Form.Of(q, of(q, "called-unit", "0", "wolf")).Single(r => r.Label == "Holds").To?.Id == "item", "and picked");
        That(told(q).StartsWith("0 wolf equipment: There is no item mace.; 1 wolf equipment: There is no item mace."), "of those there are: " + told(q));

        // For units of the one kind or the other, of the same town.
        var u = game("{\"items\":[]}");
        var units = u.TypeOf("study").Fields.Single(f => f.Key == "units").Of;
        Same(string.Join(" ", u.Choices(of(u, "study", "0", "boots"), units, u.TypeOf(units.To)).Select(r => r.HomePath.Last() + r.Key)), "0hand 0wolf", "whom it can be for");
        Same(string.Join(" ", u.UsedBy(of(u, "called-unit", "0", "wolf")).Select(r => r.HomePath.Last() + r.Key)), "0march 0boots", "what is for a wolf");
        That(u.UsedBy(of(u, "called-unit", "1", "wolf")).Count == 0 && u.UsedBy(of(u, "study", "1", "march")).Count == 0 && u.UsedBy(of(u, "study", "0", "march")).Single().Key == "boots", "and nothing for that of the other town");
        u.Set(of(u, "study", "0", "boots"), P("units", "0"), "\"oar\"");
        Same(told(u), "0 boots units/0: There is no town unit or called unit oar.", "one of the other town");
        u.Undo();
        var more = u.Duplicate(of(u, "study", "0", "boots"));
        That(more.Key == "boots-copy" && more.HomePath.Last() == "0" && told(u) == "", "one more in its town: " + told(u));
        u.Undo();
        Same(u.TextOf("w"), was, "all taken back");

        // Each town has its own by a name, as a save has it: that the other has one too doesn't make either free to get another.
        Func<ProjectData, ResourceRecord, bool> stays = (p, r) => p.Locked(r, P("name")) != null;
        Func<ProjectData, string, string, List<ResourceRecord>> those = (p, home, key) => p.Records(p.TypeOf("study")).Where(r => r.HomePath.Last() == home && r.Key == key).ToList();
        That(stays(u, of(u, "study", "0", "march")) && stays(u, of(u, "study", "1", "march")), "one name in two towns");
        That(Refused(() => u.Set(of(u, "study", "1", "march"), P("name"), "\"walk\"")).Contains("nothing here can tell what goes by it"), "and neither gets another");
        // One that was made since gets the name of one that was there: only the new one can be put right, or taken out.
        foreach (string from in new[] { "march", "boots" })
        {
            string to = from == "march" ? "boots" : "march";
            if (from == "march") u.Set(of(u, "study", "0", "boots"), P("seconds"), "7");
            more = u.Duplicate(of(u, "study", "0", from));
            That(!stays(u, more), "a new one can get another name");
            u.Set(more, P("name"), JsonText.Quote(to));
            var two = those(u, "0", to);
            var old = two.Single(r => stays(u, r));
            var made = two.Single(r => !stays(u, r));
            That(two.Count == 2 && old.Node["after"]?.Text == (to == "boots" ? "march" : null) && made.Node["after"]?.Text == (from == "boots" ? "march" : null), "the one that was there stays by its name, beside a new " + to);
            That(Refused(() => u.Delete(old)).Contains("nothing here can tell what still needs it"), "nor can it go");
            That(stays(u, of(u, "study", "1", "march")), "nor is that of the other town any freer");
            u.Set(made, P("name"), "\"walk\"");
            That(told(u) == "" && stays(u, of(u, "study", "0", to)) && !stays(u, of(u, "study", "0", "walk")), "put right: " + told(u));
            while (u.Changed) u.Undo();
        }
        // A town more, before another: each still has its own, and those of the new one are new.
        u.Duplicate(u.Records(u.TypeOf("town"))[0]);
        That(stays(u, of(u, "study", "0", "march")) && stays(u, of(u, "study", "0", "boots")), "the first town's stay");
        That(!stays(u, of(u, "study", "1", "march")) && !stays(u, of(u, "study", "1", "boots")), "those of the new town are free");
        That(stays(u, of(u, "study", "2", "march")) && Refused(() => u.Delete(of(u, "study", "2", "march"))).Contains("nothing here can tell what still needs it"), "that of the town behind it stays, though it is the third now");
        u.Undo();
        Same(u.TextOf("w"), was, "taken back");
        // Two that had one name when they were saved aren't known by it, so either can be put right.
        var twice = new ProjectData("{\"name\":\"Studies\",\"documents\":[{\"document\":\"world\",\"file\":\"w\"}],\"manifest\":\"m\",\"authored\":[\"w\"],\"generated\":[],\"types\":" + Types(description) + "}", f => was.Replace("\"boots\"", "\"march\""));
        That(those(twice, "0", "march").Count == 2 && those(twice, "0", "march").All(r => !stays(twice, r)), "a name that two had");
        twice.Set(those(twice, "0", "march")[1], P("name"), "\"boots\"");
        That(!stays(twice, of(twice, "study", "0", "march")) && !stays(twice, of(twice, "study", "0", "boots")), "until it is saved");
    }
    static void Units(string description)
    {
        const string was = "{\n  \"format\": 1,\n  \"towns\": {\"buildings\": {\"hall\": {}}, \"towns\": [\n    {\"name\": \"ember\", \"units\": [\n      {\"creature\": \"hand\", \"role\": \"worker\", \"at\": \"hall\", \"cost\": {}, \"seconds\": 1, \"equipment\": \"club\", \"gear\": [{\"kit0.mainHand\": \"club\", \"head\": \"cap\"}]}\n    ]}\n  ]}\n}\n";
        const string slots = "{\"equipmentSlots\":[{\"slot\":\"head\",\"label\":\"Helmet\"},{\"slot\":\"feet\",\"column\":1}],\"items\":[{\"id\":\"club\",\"name\":\"Club\"},{\"id\":\"cap\",\"name\":\"Cap\"}]}";
        Func<string, ProjectData> game = items => new ProjectData("{\"name\":\"Units\",\"documents\":[{\"document\":\"world\",\"file\":\"w\"},{\"document\":\"items\",\"file\":\"i\"}],\"manifest\":\"m\",\"authored\":[\"w\",\"i\"],\"generated\":[],\"types\":" + Types(description) + "}", f => f == "w" ? was : items);
        var p = game(slots);
        Func<ProjectData, ResourceRecord> hand = g => g.Records(g.TypeOf("town-unit")).Single();
        Func<ProjectData, string> told = g => string.Join("; ", g.Problems(hand(g)).Select(x => string.Join("/", x.Path) + ": " + x.Text));
        Func<FormRow> gear = () => Form.Of(p, hand(p)).Single(r => r.Label == "Comes with");
        Same(told(p), "", "one set");

        // What it has, by what people call the place, and one row more for each that has nothing.
        Same(string.Join(", ", gear().Rows.Single().Rows.Select(r => r.Label + (r.Value == null ? "?" : " " + r.Value.Text))), "Main hand club, Helmet cap, Off hand?, feet?", "places");
        That(!gear().Rows[0].CanAdd && gear().Rows[0].Rows.All(r => r.To?.Id == "item"), "each picked from the items");
        p.Set(hand(p), P("gear", "0", "feet"), Form.Fresh(p, gear().Rows[0].Rows[3].Field, null, hand(p)));
        That(told(p) == "" && gear().Rows[0].Rows.Count == 4 && gear().Rows[0].Rows[2].Value.Text == "club", "one more put on");
        p.Remove(hand(p), P("gear", "0", "head"));
        Same(string.Join(", ", gear().Rows[0].Rows.Where(r => r.Value == null).Select(r => r.Label)), "Off hand, Helmet", "and one off");
        p.Undo();
        Same(string.Join(" ", p.UsedBy(p.Find("equipment-slot", "head")).Select(r => r.Key)) + " " + string.Join(" ", p.UsedBy(p.Find("item", "cap")).Select(r => r.Key)), "hand hand", "a place and an item that are used");
        Same(Form.Fresh(p, gear().Field, gear().Value, hand(p)), "{\"kit0.mainHand\": \"club\"}", "one more set");

        // Once the rules have said what goes where, one more is something that does, if anything is.
        p.Takes = new Dictionary<string, HashSet<string>> { ["kit0.mainHand"] = new HashSet<string>(), ["head"] = new HashSet<string> { "cap" }, ["feet"] = new HashSet<string>() };
        Func<string, string> another = place => Form.Fresh(p, gear().Field.Of.Of, null, hand(p), null, place);
        Same(another("head") + " " + (another("feet") ?? "nothing") + " " + another("kit0.offHand"), "\"cap\" nothing \"club\"", "something that goes there");
        Same(Form.Fresh(p, gear().Field, gear().Value, hand(p)), "{\"kit0.offHand\": \"club\"}", "a set begins where something goes");
        That(told(p) == "" && p.Choices(hand(p), gear().Field.Of.Of, p.TypeOf("item"), "feet").Count == 2, "and what is there is for the check to judge");
        p.Takes = null;

        // Places are the game's, or as the engine writes those that a player can put things in.
        p.Set(hand(p), P("gear", "0", "tail"), "\"cap\"");
        Same(told(p), "gear/0/tail: The game has no tail to put this in.", "no such place");
        p.Undo();
        p.Set(hand(p), P("gear", "0", "pack:12"), "\"cap\"");
        Same(told(p), "", "the backpack");
        p.Undo();
        p.Set(hand(p), P("gear", "0"), "{}");
        Same(told(p), "gear/0: There must be at least 1.", "a set of nothing");
        p.Undo(); p.Undo();
        Same(p.TextOf("w"), was, "all taken back");
        var none = game("{\"items\":[]}");
        none.Set(hand(none), P("gear", "0", "tail"), "\"cap\"");
        Same(told(none), "", "nothing says which places there are");

        // Somebody new has a town already, and all that anybody needs.
        var more = p.Duplicate(hand(p));
        That(more.Key == "hand-copy" && p.Problems(more).Count == 0, "one more of the same");
        p.Undo();
    }
    // What goes by records of which there can be many: one more is picked, and not offered a place for each.
    static void Folk(string description)
    {
        Func<string, string, string, string> unit = (name, role, at) => "{\"creature\": \"" + name + "\", \"role\": \"" + role + "\", \"at\": \"" + at + "\", \"cost\": {}, \"seconds\": 1, \"equipment\": \"\"}";
        string was = "{\n  \"format\": 1,\n  \"tilesets\": {\"hut\": {\"tileSize\": 1, \"border\": \"o\", \"legend\": {\"#\": {\"id\": 1}}, \"tiles\": [{\"name\": \"a\", \"sockets\": [\"o\", \"o\", \"o\", \"o\"], \"rows\": [\"#\"]}]}},\n  \"towns\": {\"structures\": {\"hut\": {\"tileset\": \"hut\"}}, \"buildings\": {\n    \"hall\": {\"structure\": \"hut\", \"homes\": 2},\n    \"yard\": {\"structure\": \"hut\", \"needs\": [\"hall\"], \"jobs\": {\"ember-guard\": 1}}\n  }, \"deposits\": [], \"towns\": [\n    {\"name\": \"ember\", \"units\": [" + unit("ember-hand", "worker", "hall") + ", " + unit("ember-guard", "guard", "hall") + "]},\n    {\"name\": \"tide\", \"units\": [" + unit("tide-guard", "guard", "hall") + "]}\n  ]}\n}\n";
        Func<string, ProjectData> game = file => new ProjectData("{\"name\":\"Folk\",\"documents\":[{\"document\":\"world\",\"file\":\"w\"},{\"document\":\"tiles\",\"file\":\"t\"},{\"document\":\"items\",\"file\":\"i\"}],\"manifest\":\"m\",\"authored\":[\"w\",\"t\",\"i\"],\"generated\":[],\"types\":" + Types(description) + "}",
            f => f == "w" ? file : f == "i" ? "{\"items\":[{\"id\":\"club\",\"name\":\"Club\"},{\"id\":\"cap\",\"name\":\"Cap\"}]}" : "{\"format\":2,\"definitions\":[{\"id\":1,\"halfX\":0,\"halfZ\":0,\"solidHeight\":1}]}");
        var p = game(was);
        Func<string, ResourceRecord> of = key => p.Find("town-building", key);
        Func<string, string> told = key => string.Join("; ", p.Problems(of(key)).Select(x => string.Join("/", x.Path) + ": " + x.Text));
        Func<FormRow> jobs = () => Form.Of(p, of("yard")).Single(r => r.Path.Last() == "jobs");
        Same(told("hall") + told("yard"), "", "two buildings");
        Same(string.Join(", ", jobs().Rows.Select(r => r.Label + " " + r.Value.Text)), "ember-guard 1", "one job, and none for those who have none");
        That(jobs().CanAdd && jobs().Field.Picks, "one more is picked");
        Same(string.Join(" ", p.KeysLeft(of("yard"), jobs().Field.Keys, jobs().Value)), "ember-hand tide-guard", "from those who have none");
        p.Set(of("yard"), P("jobs", "tide-guard"), Form.Fresh(p, jobs().Field.Of, null, of("yard")));
        That(told("yard") == "" && jobs().Rows.Count == 2, "somebody of another town");
        Same(string.Join(" ", p.UsedBy(p.Records(p.TypeOf("town-unit")).Single(r => r.Key == "tide-guard")).Select(r => r.Key)), "yard", "who works there");
        p.Set(of("yard"), P("jobs", "ember-hand"), "1");
        That(!jobs().CanAdd, "until all have one");
        p.Set(of("yard"), P("jobs", "ghost"), "1");
        Same(told("yard"), "jobs/ghost: There is no town unit ghost.", "nobody by that name");
        p.Undo(); p.Undo(); p.Undo();

        // What a field takes to begin with may be of more than one part, and names what there is.
        var fields = p.TypeOf("town-building").Fields;
        Func<string, string> fresh = key => Form.Fresh(p, fields.Single(f => f.Key == key), null, of("hall"));
        p.Set(of("hall"), P("makes"), fresh("makes"));
        Same(of("hall").Node["makes"]["from"]["wood"].Text + of("hall").Node["makes"]["to"]["metal"].Text + told("hall"), "11", "some goods from others");
        p.Set(of("hall"), P("recipes"), fresh("recipes"));
        p.Set(of("hall"), P("recipes"), "[" + Form.Fresh(p, fields.Single(f => f.Key == "recipes").Of, null, of("hall")) + "]");
        Same(string.Join(" ", of("hall").Node["recipes"].Members[0].Value["items"].Members.Select(m => m.Key + m.Value.Text)) + (of("hall").Node["recipes"].Members[0].Value["to"] == null ? "" : "to"), "club1", "a recipe for the first item there is, and not for goods too");
        p.Undo(); p.Undo(); p.Undo();
        Same(p.TextOf("w"), was, "all taken back");

        // Something new is called what it is to be before anything goes by it.
        var more = p.New(p.TypeOf("town-building"));
        Same(told(more.Key), "", "a new one");
        bool no = false;
        try { p.Rename(more, "road"); } catch (InvalidOperationException x) { no = x.Message.Contains("not road, path or ring"); }
        That(no, "whose name the engine has for something else");
        more = p.Rename(more, "shed");
        That(p.CanMake(p.TypeOf("deposit")) && p.New(p.TypeOf("deposit")).Key == "stone", "and something to dig");
        var none = game("{\n  \"format\": 1\n}\n");
        That(!none.CanMake(none.TypeOf("deposit")) && !none.CanMake(none.TypeOf("town-building")), "neither in a world without towns");
    }
    // What buildings are built from: plans by floors, and what each block costs.
    static void Plans(string description)
    {
        const string was = "{\n  \"format\": 1,\n  \"towns\": {\"tilesets\": {\"brick\": {\"frames\": {\"wall\": {\"solid\": [[1]]}}, \"tiles\": [\n    {\"name\": \"a\", \"group\": \"rooms\", \"room\": \"study\", \"sockets\": [\"in|out\", \"out\", \"in\", \"out\"]}, {\"name\": \"b\", \"group\": \"rooms\"}, {\"name\": \"c\", \"group\": \"yard\"}],\n    \"links\": [{\"kind\": \"stair\"}, {\"kind\": \"stair\"}, {\"kind\": \"ladder\"}]}}, \"structures\": {\"hut\": {\"tileset\": \"brick\", \"width\": 1, \"depth\": 1, \"levels\": [{\"groups\": [\"rooms\"], \"frame\": \"wall\"}],\n    \"openings\": [{\"level\": 0, \"side\": 2, \"socket\": \"in\", \"name\": \"door\"}], \"border\": \"out\"}}, \"blocks\": {\"1\": {\"wood\": 1}}}\n}\n";
        var p = new ProjectData("{\"name\":\"Plans\",\"documents\":[{\"document\":\"world\",\"file\":\"w\"},{\"document\":\"tiles\",\"file\":\"t\"}],\"manifest\":\"m\",\"authored\":[\"w\",\"t\"],\"generated\":[],\"types\":" + Types(description) + "}",
            f => f == "w" ? was : "{\"format\":2,\"definitions\":[{\"id\":1,\"shape\":\"block\"},{\"id\":2,\"shape\":\"block\"},{\"id\":3,\"shape\":\"floor\"},{\"id\":4}]}");
        Func<ResourceRecord> hut = () => p.Find("town-structure", "hut");
        Func<string> told = () => string.Join("; ", p.Problems(hut()).Select(x => string.Join("/", x.Path) + ": " + x.Text));
        Func<string, FormRow> row = key => Form.Of(p, hut()).Single(r => r.Path.Last() == key);
        Same(told(), "", "a plan");

        // Floors are called what people call them, and there can be more and fewer.
        Same(string.Join(" ", row("levels").Rows.Select(r => r.Label + (r.CanRemove ? "-" : ""))), "Ground floor-", "one floor");
        p.AddTo(hut(), P("levels"), "{\"groups\": [\"yard\"], \"frame\": \"wall\"}");
        Same(string.Join(", ", row("levels").Rows.Select(r => r.Label + (r.CanRemove ? "-" : ""))), "Ground floor-, Floor 2-", "another on it");

        // A side is a number in the file, and a word for whoever picks it.
        var side = row("openings").Rows[0].Rows.Single(r => r.Path.Last() == "side").Field;
        Same(side.Say("2") + " " + side.Written("2") + " " + Form.Fresh(p, side, null, hut()), "South 2 2", "the south, which is where a door is to begin with");
        p.Set(hut(), P("openings", "0", "side"), side.Written("3"));
        Same(told(), "", "the west");
        p.Set(hut(), P("openings", "0", "side"), "\"3\"");
        Same(told(), "openings/0/side: This must be North, East, South, West.", "as text it is none");
        p.Undo();

        // Tiles make up a group, and any of them stands for it.
        p.Set(hut(), P("levels", "0", "groups", "0"), "\"attic\"");
        Same(told(), "levels/0/groups/0: There is no group of town tiles attic in brick.", "no such group");
        p.Set(hut(), P("levels", "0", "groups", "0"), "\"yard\"");
        p.Set(hut(), P("links"), "[\"ladder\", \"lift\"]");
        Same(told(), "links/1: There is no kind of stairs lift in brick.", "nor such stairs");
        while (p.CanUndo != null) p.Undo();
        Same(p.TextOf("w"), was, "all taken back");

        // A price goes by the tile that it is for, and there is one for each.
        var block = p.TypeOf("town-block");
        That(p.CanMake(block), "one more price");
        Same(string.Join(" ", p.Unmade(block).Select(r => r.Key)), "2 3", "for a tile with a shape, and without a price");
        var made = p.New(block, p.Find("tile", "2"));
        Same(made.Key + " " + p.Problems(made).Count, "2 0", "it goes by the tile's");
        int no = 0;
        foreach (Action a in new Action[] { () => p.New(block), () => p.New(block, p.Find("tile", "1")), () => p.Duplicate(made) }) try { a(); } catch (InvalidOperationException) { no++; }
        Same(no.ToString(), "3", "not without a tile, twice for one, or as a copy");
        p.New(block, p.Find("tile", "3"));
        That(!p.CanMake(block), "until each has one");
        while (p.CanUndo != null) p.Undo();
        Same(p.TextOf("w"), was, "and those taken back");
    }
    static void Buildings(string description)
    {
        const string was = "{\n  \"format\": 1,\n  \"tilesets\": {\n    \"hut\": {\"tileSize\": 2, \"border\": \"out\", \"legend\": {\"#\": {\"id\": 1}, \"-\": null}, \"tiles\": [\n      {\"name\": \"wall\", \"sockets\": [\"out\", \"out\", \"out\", \"out\"], \"rows\": [\"#.\", \"..\"]}\n    ]},\n    \"keep\": {\"tileSize\": 3, \"storeyHeight\": 2, \"floor\": 1, \"border\": \"out\", \"entrance\": \"in\", \"stairs\": {\"foot\": \"up\", \"head\": \"wall\"}, \"tiles\": [\n      {\"name\": \"wall\", \"sockets\": [\"out\", \"out\", \"out\", \"out\"]},\n      {\"name\": \"up\", \"sockets\": [\"in\", \"in\", \"in\", \"in\"]}\n    ]}\n  },\n  \"structures\": []\n}\n";
        Func<string, ProjectData> game = text => new ProjectData("{\"name\":\"Buildings\",\"documents\":[{\"document\":\"world\",\"file\":\"w\"},{\"document\":\"tiles\",\"file\":\"t\"}],\"manifest\":\"m\",\"authored\":[\"w\",\"t\"],\"generated\":[],\"types\":" + Types(description) + "}",
            f => f == "w" ? text : "{\"format\":2,\"definitions\":[{\"id\":1,\"halfX\":1,\"halfZ\":1,\"solidHeight\":1}]}");
        var p = game(was);
        Func<ResourceType> tile = () => p.TypeOf("tileset-tile");
        Func<string, ResourceRecord> set = key => p.Find("tileset", key);
        Func<string, string, ResourceRecord> of = (home, name) => p.In(set(home), tile()).Single(r => r.Key == name);
        Func<IEnumerable<Problem>, string> told = all => string.Join("; ", all.Select(x => x.Record.HomePath.Last() + " " + x.Record.Key + " " + string.Join("/", x.Path) + ": " + x.Text));
        Same(told(p.Problems()), "", "two tilesets with a wall each");
        That(p.HomeOf(of("keep", "up")).Key == "keep" && p.HomeOf(set("hut")) == null, "each in its own");
        That(Refused(() => p.Delete(of("hut", "wall"))) != null, "the last one stays");

        // Only what goes by a name in the same tileset counts.
        That(p.UsedBy(of("hut", "wall")).Count == 0 && p.UsedBy(of("keep", "wall")).Single().Key == "keep", "the stairs of one are not of the other");
        That(Refused(() => p.Delete(of("keep", "up"))).Contains("used by"), "a stair that is used");
        p.Set(set("keep"), P("stairs", "head"), "\"loft\"");
        Same(told(p.Problems()), "keep keep stairs/head: There is no tileset tile loft.", "a stair to nothing");
        p.Undo();

        // A name that the stairs go by, changed on the tile: only the tileset is wrong now, and it wasn't changed.
        p.Set(of("keep", "up"), P("name"), "\"steps\"");
        That(string.Join(", ", p.Changes().Select(c => c.Type.Id + " " + c.Name + " " + c.What)) == "tileset-tile steps new, tileset-tile up gone", "one tile, and not the tileset: " + string.Join(", ", p.Changes().Select(c => c.Type.Id + " " + c.Name + " " + c.What)));
        Same(told(p.Beside()), "keep keep stairs/foot: There is no tileset tile up.", "found beside it");
        p.Undo();
        That(!p.Beside().Any(), "and gone with it");

        // One more: a name nobody has there, and as large as the others.
        var more = p.AddIn(set("keep"), P("tiles"), tile());
        That(more.Key == "new-building-tile" && more.HomePath.Last() == "keep" && told(p.Problems()) == "", "one more: " + more.Key + " " + told(p.Problems()));
        Same(string.Join(" ", more.Node["sockets"].Members.Select(m => m.Value.Text)), "wall wall wall wall", "four sides");
        var rows = tile().Fields.Single(f => f.Key == "rows");
        Same(Form.Fresh(p, rows, null, more), "[\"...\", \"...\", \"...\"]", "a drawing of its size");
        That(Form.Fresh(p, rows) == null, "and none where nothing says how large");
        var copy = p.Duplicate(of("hut", "wall"));
        That(copy.HomePath.Last() == "hut" && copy.Key == "wall-copy" && told(p.Problems()) == "", "a copy stays in its tileset: " + copy.Key + " " + told(p.Problems()));
        p.Delete(of("hut", "wall"));
        That(p.In(set("hut"), tile()).Single().Key == "wall-copy", "now the first can go");
        while (p.CanUndo != null) p.Undo();
        Same(p.TextOf("w"), was, "all taken back");

        // What is only for towers isn't offered to a hut.
        Func<ResourceRecord, string> offered = r => string.Join(",", Form.Of(p, r).Where(x => x.Value == null).Select(x => x.Field.Key));
        That(!offered(of("hut", "wall")).Contains("over") && offered(of("keep", "wall")).Contains("over"), "only in a tower: " + offered(of("hut", "wall")) + " and " + offered(of("keep", "wall")));
        var sides = Form.Of(p, of("hut", "wall")).Single(x => x.Field.Key == "sockets");
        That(string.Join(" ", sides.Rows.Select(x => x.Label)) == "North East South West" && !sides.CanAdd && sides.Rows.All(x => !x.CanRemove), "always four sides: " + string.Join(" ", sides.Rows.Select(x => x.Label)));

        // Signs: one that is drawn stays, and a new one is one that no drawing has.
        var signs = Form.Of(p, set("hut")).Single(x => x.Field.Key == "legend");
        That(signs.Rows[0].Label == "#" && !signs.Rows[0].CanRemove && signs.Rows[0].Stays == "It is drawn in 1 tile, so it can't be taken out.", "a sign that is drawn: " + signs.Rows[0].Stays);
        That(signs.Rows[1].CanRemove && signs.CanAdd, "one that isn't can go");
        Same(Form.FreeSign(p, set("hut"), signs.Field, signs.Value), "a", "a free one");
        // However it goes, the tile that is wrong for it is named.
        p.Remove(set("hut"), P("legend", "#"));
        That(p.Beside().Single().Record.Key == "wall", "the tile beside it: " + told(p.Beside()));
        p.Undo();
        // What was wrong before is not of this change.
        p = game(was.Replace("\"..\"]", "\".?\"]"));
        p.Set(set("hut"), P("border"), "\"edge\"");
        That(p.Problems().Count == 1 && !p.Beside().Any(), "wrong already: " + told(p.Problems()));
        p.Set(set("hut"), P("tileSize"), "3");
        That(p.Beside().Any(x => x.Text.Contains("3")), "and a new one: " + told(p.Beside()));

        // The first tileset of a game has a tile, and is right as it is.
        const string none = "{\n  \"format\": 1,\n  \"structures\": []\n}\n";
        p = game(none);
        var first = p.New(p.TypeOf("tileset"));
        That(p.In(first, tile()).Count == 1 && told(p.Problems()) == "" && p.CanRename(first), "a first one: " + p.TextOf("w") + told(p.Problems()));
        first = p.Rename(first, "barn");
        That(p.In(first, tile()).Single().HomePath.Last() == "barn", "its tile goes along");
        p.Delete(first);
        Same(p.TextOf("w"), none, "and out with all of it");
    }
    // Records that are called what they stand under, the first of a kind that the
    // file had no place for, and what is named by something else than its number.
    static void Worlds(string description)
    {
        const string was = "{\n  \"format\": 1,\n  \"seeds\": [7, 9],\n  \"formerSeeds\": [7],\n  \"terrain\": {\"amplitude\": 2, \"scale\": 30},\n  \"tilesets\": {},\n  \"structures\": [\n    {\"id\": 4, \"name\": \"yard\", \"root\": true, \"radius\": 4, \"children\": [{\"structure\": \"post\", \"x\": 1, \"z\": 1}]},\n    {\"id\": 2, \"name\": \"post\", \"radius\": 1, \"object\": 1}\n  ]\n}\n";
        Func<string, string, ProjectData> game = (text, more) => new ProjectData("{\"name\":\"Worlds\",\"documents\":[{\"document\":\"world\",\"file\":\"w\"},{\"document\":\"tiles\",\"file\":\"t\"}],\"manifest\":\"m\",\"authored\":[\"w\",\"t\"],\"generated\":[" + more + "],\"types\":" + Types(description) + "}",
            f => f == "w" ? text : "{\"format\":2,\"definitions\":[{\"id\":1,\"halfX\":1,\"halfZ\":1,\"solidHeight\":1}]}");
        var p = game(was, "");
        Func<string, ResourceType> of = id => p.TypeOf(id);
        Func<string> wrong = () => string.Join("; ", p.Problems().Select(x => x.Record.Name + " " + string.Join("/", x.Path) + ": " + x.Text));
        Same(string.Join(",", p.Types.Where(p.CanMake).Select(t => t.Id)), "tile,tileset,spawn-list,structure,ridable", "there is nothing yet to place, and no town to lay anything round");
        Same(p.Locked(p.Find("world-settings", ""), P("formerSeeds")), of("world-settings").Fields.Single(f => f.Key == "formerSeeds").Fixed, "one field is only shown");
        That(p.Locked(p.Find("world-settings", ""), P("seeds")) == null, "and not the others");

        // The first, in places that weren't there.
        var mount = p.New(of("ridable"));
        That(p.TextOf("w").StartsWith(was.Substring(0, was.Length - 3)) && p.TextOf("w").Contains("\"ridables\": {\"kinds\": {\"new-mount\": {"), "in a place of its own: " + p.TextOf("w"));
        Same(wrong(), "", "right as it is");
        That(p.CanRename(mount) && !p.CanRename(p.Find("structure", "2")), "a name to change");
        Same(Refused(() => p.Rename(mount, "Horse")), of("ridable").Name.Says, "a name that it can't have");
        mount = p.Rename(mount, "horse");
        That(mount.Key == "horse" && p.Records(of("ridable")).Count == 1, "it has that name");
        var stands = p.New(of("placed-ridable"));
        That(stands.Node["kind"].Text == "horse" && wrong() == "", "one that stands somewhere: " + wrong());
        That(Refused(() => p.Rename(mount, "mule")).Contains("used as horse by") && Refused(() => p.Delete(mount)).Contains("used by"), "while something goes by it");
        var other = p.Duplicate(p.Find("ridable", "horse"));
        That(other.Key == "horse-copy" && Refused(() => p.Rename(other, "horse")) != null, "two can't have one name");
        // Typed letter by letter it is one step.
        other = p.Rename(p.Rename(p.Rename(other, "m"), "mu"), "mule");
        That(other.Key == "mule" && p.Undo() != null && p.Find("ridable", "horse-copy") != null, "taken back at once");
        p.Undo();
        p.Delete(p.Again(stands));
        p.Delete(p.Find("ridable", "horse"));
        Same(p.TextOf("w"), was, "with the last goes what was made for it");
        while (p.CanUndo != null) p.Undo();
        Same(p.TextOf("w"), was, "all taken back");
        // Once saved it can't be called something else: a game's code may go by it.
        var list = p.New(of("spawn-list"));
        list = p.Rename(list, "meadow");
        Same(wrong(), "meadow entries/0/creature: " + "This must be small letters, digits, - and _, and 32 of them at most.", "who comes is asked for");
        p.Set(list, P("entries", "0", "creature"), "\"hare\"");
        Same(wrong(), "", "a hare");
        p.MarkSaved();
        That(!p.CanRename(p.Find("spawn-list", "meadow")), "saved with its name");

        // A structure is a part of another by its name.
        var post = p.Duplicate(p.Find("structure", "2"));
        That(post.Key == "3" && post.Title == "post 2" && wrong() == "", "a number and a name of its own: " + post.Name + " " + wrong());
        p.Set(p.Find("structure", "2"), P("name"), "\"pole\"");
        That(wrong() == "yard (4) children/0/structure: There is no structure post.", wrong());
        That(p.UsedBy(p.Find("structure", "3")).Count == 0, "nothing goes by the copy");
        p.Set(p.Find("structure", "4"), P("children", "0", "structure"), "\"post 2\"");
        That(wrong() == "" && p.UsedBy(p.Find("structure", "3")).Single().Key == "4", "now something does");
        p.Set(p.Find("structure", "2"), P("name"), "\"post 2\"");
        That(p.Problems().Count == 2 && p.Problems().All(x => x.Text == of("structure").OnceSays), "two of one name: " + wrong());
        // Nothing for a file that a script writes.
        p = game(was, "{\"file\":\"w\",\"by\":\"tools/world.mjs\"}");
        Same(string.Join(",", p.Types.Where(p.CanMake).Select(t => t.Id)), "tile", "only tiles then");
    }
    // Records with no name of their own: any of them can go, and which was changed is told by what is in them.
    static void Sounds(string description, JsonText from)
    {
        const string sound = "{\"event\": \"EVENT\", \"weapon\": \"ITEM\", \"clips\": [\"sounds/hit\"], \"volume\": 1, \"near\": 1, \"far\": 9}";
        Func<string, string, string> one = (what, item) => sound.Replace("EVENT", what).Replace("ITEM", item);
        Func<string[], ProjectData> game = some => { var d = new JsonText("{\"format\":1,\"sounds\":[" + string.Join(",", some) + "]}"); return Holding(description, "combat-sound", from, new JsonText("{\"format\":1}").Root, d.Root["sounds"].Members.Select(m => m.Value), d); };
        var p = game(new[] { one("swing", ""), one("swing", "sword"), one("flesh", "").Replace("9}", "9, \"mine\": 1.5}") });
        Func<int, ResourceRecord> at = i => p.Records(p.TypeOf("combat-sound"))[i];
        Func<string> told = () => string.Join("; ", p.Changes().Select(c => c.Name + ": " + c.What + (c.Record == null ? "" : " " + c.Record.Path[1])));
        string was = p.TextOf("t");
        Same(at(0).Name + ", " + at(1).Name, "swing, sword (swing)", "by event, and what it is for");
        // Another like it is one too many until it is for something else.
        var more = p.Duplicate(at(0));
        That(more.Path[1] == "1" && p.Problems().Count == 2 && p.Problems().All(x => x.Path.Single() == "event" && x.Text.StartsWith("Another combat sound")), "two alike, and both say so");
        Same(told(), "swing: new 1", "that one is new, and the ones after it only moved");
        var weapon = Form.Of(p, at(1)).Single(r => r.Label == "Weapon");
        Same(string.Join(",", weapon.Others) + " " + weapon.To.Id, ",fists,kick item", "what it can be for");
        p.Set(at(1), P("weapon"), "\"kick\"");
        That(p.Problems().Count == 0, "now it is for something else");
        Same(told(), "kick (swing): new 1", "and still new");
        p.Set(at(2), P("volume"), "0.5");
        Same(told(), "sword (swing): Volume 2; kick (swing): new 1", "one changed further down");
        // Out with one that was there.
        p.Delete(at(0));
        Same(told(), "sword (swing): Volume 1; kick (swing): Weapon 0", "as if it had become the new one");
        p.Delete(at(0));
        Same(told(), "sword (swing): Volume 0; swing: gone", "and gone with that one");
        p.Undo();
        That(p.Problems().Count == 0, "nothing goes by it");
        Same(Refused(() => p.Delete(at(2))), "This has to stay, as nothing can check \"mine\" in it.", "but what nobody described stays");
        while (p.CanUndo != null) p.Undo();
        Same(p.TextOf("t"), was, "all taken back");
        p = game(new[] { one("wall", "") });
        Same(Refused(() => p.Delete(at(0))), "There must be at least 1 of these.", "the last one");
        // Clips are those that the game has.
        var clips = Form.Of(p, at(0)).Single(r => r.Label == "Clips");
        That(!clips.CanAdd && string.Join(",", p.Assets("sound")) == "sounds/hit" && p.Assets("picture") == null && p.Unusable("sound").Count == 4 && p.Unusable("picture").Count == 0, "each is offered once");
        p.Remove(at(0), P("clips", "0"));
        clips = Form.Of(p, at(0)).Single(r => r.Label == "Clips");
        That(clips.CanAdd && clips.Nothing == null && p.Problems().Count == 0, "silent, and can have one");
        Same(Form.Fresh(p, clips.Field, clips.Value), "\"sounds/hit\"", "the first there is");
        // Unity finds it by other capitals too, so it is the same one then, and right as it is.
        p.AddTo(at(0), P("clips"), "\"SOUNDS/Hit\"");
        That(!Form.Of(p, at(0)).Single(r => r.Label == "Clips").CanAdd && p.Problems().Count == 0, "the same in other capitals");
        // A game without any that can be played: silent as well, and why there is nothing to pick.
        var silent = new JsonText(one("wall", "").Replace("\"sounds/hit\"", ""));
        p = Holding(description, "combat-sound", new JsonText(from.Text.Replace("\"sounds\": [\"sounds/hit\"]", "\"sounds\": []")), new JsonText("{\"format\":1}").Root, new[] { silent.Root }, silent);
        clips = Form.Of(p, at(0)).Single(r => r.Label == "Clips");
        That(!clips.CanAdd && p.Problems().Count == 0 && clips.Nothing.StartsWith("The game has no sound that could be used here. The game has 2 sounds called "), "none to pick: " + clips.Nothing);
        // By the item, its cue or its kind.
        var use = Holding(description, "use-sound", from, new JsonText("{\"format\":1}").Root, new[] { new JsonText(one("use", "").Replace("weapon", "of")).Root }, new JsonText(one("use", "").Replace("weapon", "of")));
        Same(string.Join(",", Form.Of(use, use.Records(use.TypeOf("use-sound"))[0]).Single(r => r.Field.Key == "of").Others), ",blades,slash", "cues and kinds");
    }
    // And what nobody described stays, by the same cases as in the save.
    static void Kept(string description, string cases)
    {
        var all = new JsonText(cases);
        Func<JsonNode, string> tile = fields => "{" + string.Join(",", all.Root["tile"].Members.Concat(fields.Members).Select(m => JsonText.Quote(m.Key) + ":" + all.Raw(m.Value))) + "}";
        foreach (var c in all.Root["cases"].Members.Select(m => m.Value))
        {
            string before = "{\"format\":2,\"definitions\":[" + tile(c["before"]) + "]}", what = c["it"].Text;
            var p = new ProjectData("{\"name\":\"Cases\",\"documents\":[{\"document\":\"tiles\",\"file\":\"t\"}],\"manifest\":\"m\",\"authored\":[\"t\"],\"generated\":[],\"types\":" + Types(description) + "}", f => before);
            var says = c["says"] == null ? new List<string>() : c["says"].Members.Select(m => m.Value.Text).ToList();
            Same(string.Join("; ", Untouched.Look(p.TypeOf("tile"), new JsonText(tile(c["before"])).Root, new JsonText(tile(c["after"])).Root).Select(x => string.Join("/", x.path) + ": " + x.text)), string.Join("; ", says), what);
            // The same by hand.
            int refused = 0;
            foreach (var key in c["before"].Members.Concat(c["after"].Members).Select(m => m.Key).Distinct())
            {
                if (c["before"][key] != null && c["after"][key] != null && all.Raw(c["before"][key]) == all.Raw(c["after"][key])) continue;
                try
                {
                    var now = p.Find("tile", all.Root["tile"]["id"].Text);
                    if (c["after"][key] == null) { bool can = Form.Of(p, now).Single(r => r.Path[0] == key).CanRemove; if (!can) refused++; p.Remove(now, P(key)); That(can, "a button for " + what); }
                    else p.Set(now, P(key), all.Raw(c["after"][key]));
                }
                catch (InvalidOperationException) { refused++; }
            }
            That(refused > 0 == says.Count > 0, what + ", by hand");
            if (says.Count > 0) Same(p.TextOf("t"), before, what + ", nothing changed");
        }
    }
    static string Types(string description) { var d = new JsonText(description); return d.Raw(d.Root["types"]); }

    // One edit of the first tile, left for another reader to compare.
    static void Edited(string root, string description, string to)
    {
        var p = Open(root, description);
        var tile = p.Records(p.TypeOf("tile")).First(r => p.Locked(r) == null && r.Node["boxes"] != null && r.Node["boxes"].Members.Count > 0);
        p.Set(tile, P("boxes", "0", "rgb"), "16711935");
        p.Set(p.Again(tile), P("boxes", "0", "height"), "1.25");
        var one = p.Unsaved().Single();
        File.WriteAllText(Path.Combine(to, "tile.txt"), one.file + "\n" + tile.Path[1]);
        File.WriteAllText(Path.Combine(to, "tiles.json"), one.text, new UTF8Encoding(false));
    }
}
