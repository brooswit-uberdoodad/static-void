// The editor's whole window without Unity, on a copy of a game that the real
// host (project/host.cjs) makes, by somebody who sees only what is drawn: they
// press words, drag a box and type. The engine takes the game after it, and the
// game that the copy was made from is as it was. Run by check.sh with
//   EditorCheck GAME_DIRECTORY NEW_FOLDER [PICTURES_FOLDER]
// It RUNS THE RULES of the game, as a save does.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Text;
using StaticVoid.Authoring;

/// The host over HTTP. Its answers come a few passes later, as they may in a window.
sealed class Link : IHost, IDisposable
{
    readonly Process host;
    readonly string address, key;
    readonly Queue<Action> later = new Queue<Action>();
    /// What it was started with, or "".
    public readonly string Root;
    public int Saves;
    /// home: where it keeps what it remembers. what: the game, and what to do with it, for project/host.cjs or the script that it begins with.
    public Link(string home, params string[] what)
    {
        var start = new ProcessStartInfo("node", (what.Length > 0 && what[0].EndsWith(".cjs") ? "" : "project/host.cjs ") + string.Join(" ", what.Select(w => "\"" + w + "\""))) { UseShellExecute = false, RedirectStandardInput = true, RedirectStandardOutput = true };
        start.EnvironmentVariables["STATIC_VOID_HOME"] = home;
        host = Process.Start(start);
        string line = host.StandardOutput.ReadLine();
        if (line == null) throw new Exception("FAIL the host didn't start");
        var said = new JsonText(line).Root;
        address = said["address"].Text; key = said["key"].Text; Root = said["root"].Kind == JsonKind.String ? said["root"].Text : "";
    }
    public string Ask(string path, string body, string with = null)
    {
        var ask = (HttpWebRequest)WebRequest.Create(address + path);
        ask.Proxy = null;
        ask.KeepAlive = false; // The host drops a connection that nobody used for some seconds.
        ask.Headers["X-Static-Void-Key"] = with ?? key;
        if (body != null)
        {
            ask.Method = "POST";
            ask.ServicePoint.Expect100Continue = false;
            var bytes = Encoding.UTF8.GetBytes(body);
            using (var to = ask.GetRequestStream()) to.Write(bytes, 0, bytes.Length);
        }
        WebResponse answer;
        try { answer = ask.GetResponse(); } catch (WebException e) when (e.Response != null) { answer = e.Response; }
        using (answer) using (var from = new StreamReader(answer.GetResponseStream(), Encoding.UTF8)) return from.ReadToEnd();
    }
    void Get<T>(string path, string body, Func<string, T> read, Action<T> answer, Action<string> failed)
    {
        string said = Ask(path, body), problem = HostMessages.Problem(said);
        later.Enqueue(() => { if (problem != null) failed(problem); else answer(read(said)); });
    }
    public void Open(string root, Action<OpenedGame> opened, Action<string> failed) => Get("/game", root == null ? null : HostMessages.At(root), HostMessages.Opened, opened, failed);
    public void Take(string path, bool copy, Action<OpenedGame> opened, Action<string> failed) => Get("/open", HostMessages.Taking(path, copy), HostMessages.Opened, opened, failed);
    public void Recents(Action<KnownGames> answer, Action<string> failed) => Get("/recents", null, HostMessages.Recents, answer, failed);
    public void Forget(string path, Action<KnownGames> answer, Action<string> failed) => Get("/forget", HostMessages.Path(path), HostMessages.Recents, answer, failed);
    public void Folder(string path, Action<GameFolder> answer, Action<string> failed) => Get("/folder", HostMessages.Path(path), HostMessages.Folder, answer, failed);
    public void Pick(Action<string> answer, Action<string> failed) => Get("/pick", "{}", HostMessages.Picked, answer, failed);
    public void Load(string path, Action done, Action<string> failed) => Get("/load", HostMessages.Path(path), text => true, ok => done(), failed);
    public void Save(string root, IList<(string file, string was, string text)> changes, string trust, string agree, Action<SaveAnswer> answer)
    {
        Saves++;
        string said = Ask("/save", HostMessages.Saving(root, changes, trust, agree));
        later.Enqueue(() => answer(HostMessages.Saved(said)));
    }
    int passes;
    /// Whether what it answers is kept back, as where a check takes long.
    public bool Slow;
    public void Pass() { if (!Slow && later.Count > 0 && ++passes % 3 == 0) later.Dequeue()(); }
    public void Dispose() { host.StandardInput.Close(); if (!host.WaitForExit(5000)) host.Kill(); }
}

static class EditorCheck
{
    static int checks;
    static string pictures;
    static void That(bool ok, string what) { checks++; if (!ok) throw new Exception("FAIL " + what); }
    static void Same(string a, string b, string what) => That(a == b, what + ": \"" + a + "\" is not \"" + b + "\"");
    static void Picture(Page p, string game, string name) { if (pictures != null) p.Save(Path.Combine(pictures, game + "-" + name + ".page.json")); }
    static string Of(EditorScreen e, params string[] path) => e.Record.Node.At(path)?.Text;
    static double Number(EditorScreen e, params string[] path) { double v = 0; e.Record.Node.At(path)?.TryNumber(out v); return v; }
    static Dictionary<string, string> Files(string root) => Directory.GetFiles(root, "*", SearchOption.AllDirectories)
        .Where(f => !f.Substring(root.Length).Contains("/.git/")).ToDictionary(f => f.Substring(root.Length), f => new FileInfo(f).Length < 4 << 20 ? Convert.ToBase64String(File.ReadAllBytes(f)) : new FileInfo(f).Length + " " + File.GetLastWriteTimeUtc(f).Ticks);

    static int Main(string[] args)
    {
        string root = Path.GetFullPath(args[0]).TrimEnd('/'), game = Path.GetFileName(root);
        if (args.Length > 2) pictures = args[2];
        var original = Files(root);
        string home = args[1] + " home";
        using (var link = new Link(home, root, "--copy", args[1]))
        {
            That(HostMessages.Problem(link.Ask("/game", null, "nobody")) != null, "it answers without the key");
            var before = Files(link.Root);
            var e = new EditorScreen(link);
            var p = new Page(e);
            p.Pass();
            That(p.Sees("Opening the game…"), "it says that it opens");
            string tile = Work(e, Window(e, link), link, game, before);
            Look(e, Window(e, link), game);
            string another = Wrong(e, Window(e, link), link, game, tile);
            Again(link, game, tile, another);
            Names(link, game);
            Goals(link, game);
            Sounds(link, game);
            Items(link, game);
            Worlds(link, game);
            Camps(link, game);
            Buildings(link, game);
            Studies(link, game);
            Units(link, game);
            Folk(link, game);
            Plans(link, game);
            TownTiles(link, game);
            Walls(link, game);
            Towns(link, game);
            TownRules(link, game);
            Elsewhere(link, game);
            Together(link, game);
            Meanwhile(link, game, tile);
        }
        using (var link = new Link(home)) Choosing(link, game, root, Path.GetFullPath(args[1]), home);
        using (var link = new Link(home, "tools/authoring/picks.cjs", root)) Picking(link, game, root);
        using (var link = new Link(home, "tools/authoring/picks.cjs", root, "only")) Placed(link, game, root);
        That(ugly.Count == 0, "how it looks:\n" + string.Join("\n", ugly));
        var now = Files(root);
        That(original.Count == now.Count && original.All(f => now[f.Key] == f.Value), "the game itself was changed");
        Console.WriteLine("PASS editor window: " + checks + " checks on a copy of " + game);
        return 0;
    }

    static readonly SortedSet<string> ugly = new SortedSet<string>();
    static Page Window(EditorScreen e, Link link, float width = 1400, float height = 860)
    {
        var p = new Page(e, ugly) { Between = link.Pass, Width = width, Height = height };
        Wait(p);
        return p;
    }
    static void Wait(Page p) { for (int i = 0; i < 8; i++) p.Pass(); }
    static string S(int i) => i.ToString(CultureInfo.InvariantCulture);
    static int Boxes(ResourceRecord r) => r.Node["boxes"]?.Members.Count ?? 0;
    static string Now(Link link, string file) => File.ReadAllText(link.Root + "/" + file);
    static void Find(EditorScreen e, Page p, ResourceRecord r)
    {
        p.Hit(EditorKey.Find);
        p.Type(e.NameOf(r));
        p.Hit(EditorKey.Enter);
        Same(e.Record.Key, r.Key, "found by its name");
    }

    /// Finds a tile, changes it by hand, saves it. Its key.
    static string Work(EditorScreen e, Page p, Link link, string game, Dictionary<string, string> before)
    {
        var data = e.Data;
        That(p.Sees(data.Name) && p.Sees("No changes") && p.Sees("You're working on a copy.*"), "where one is");
        Picture(p, game, "1-opened");

        // One of a few boxes, made by hand; a shape where there is one, as the engine draws those.
        var tile = data.Records(data.TypeOf("tile")).Where(r => data.Locked(r) == null && Boxes(r) >= 2).OrderBy(r => r.Node["shape"] == null ? 1 : 0).ThenBy(Boxes).First();
        string key = tile.Key, was = Now(link, tile.File);
        Find(e, p, tile);
        That(p.Sees("From above, north is up") && p.Sees("From the south") && p.Sees("Boxes (" + Boxes(tile) + ")"), "its form and pictures");
        Picture(p, game, "2-tile");

        // A box, by its picture: marked, moved, made wider.
        var list = new[] { "boxes" };
        var form = p.Find("Number");
        var at = default(Box);
        int box = -1;
        foreach (int b in Enumerable.Range(0, Boxes(tile)).OrderByDescending(i => Number(e, "boxes", S(i), "base") + Number(e, "boxes", S(i), "height")).ToList())
        {
            if (box >= 0) break;
            foreach (var f in p.Fills((int)Number(e, "boxes", S(b), "rgb"), "From above, north is up", "From the south"))
            {
                if (f.W < 30 || f.H < 12) continue;
                p.Press(f);
                if (e.PickedIn(list) != b) continue;
                at = f; box = b;
                break;
            }
        }
        That(box >= 0, "a press on a box marks it");
        string B = S(box);
        That(p.Sees("Bottom") && p.Sees("Width"), "its fields are shown");
        That(!data.Changed, "a press changes nothing");
        double x = Number(e, "boxes", B, "x"), width = Number(e, "boxes", B, "width"), depth = Number(e, "boxes", B, "depth"), one = at.W / width;
        Picture(p, game, "3-box");
        p.Drag(at.X + at.W / 2, at.Y + at.H / 2, (float)one * .2f, 0);
        That(Math.Abs(Number(e, "boxes", B, "x") - x - .2) < 1e-6 && Number(e, "boxes", B, "width") == width && Number(e, "boxes", B, "depth") == depth, "a drag of a fifth of a block east: " + Of(e, "boxes", B, "x"));
        That(p.Sees("1 change"), "and that is said");
        p.Press("Undo");
        That(!data.Changed && data.TextOf(tile.File) == was, "the whole drag is taken back at once");
        p.Press("Redo");
        That(data.Changed, "and done again");
        p.Hit(EditorKey.Undo);
        That(!data.Changed, "by the keys too");
        p.Drag(at.Right - 1, at.Y + at.H / 2, (float)one * .1f, 0);
        That(Math.Abs(Number(e, "boxes", B, "width") - width - .1) < 1e-6 && Math.Abs(Number(e, "boxes", B, "x") - x - .05) < 1e-6, "its east side alone: " + Of(e, "boxes", B, "width") + " at " + Of(e, "boxes", B, "x"));
        p.Press("Undo");
        That(!data.Changed, "taken back");

        // By typing, by the buttons, and what can't be.
        p.Press(p.Beside("Width")[0]);
        p.Type("0.65");
        That(Number(e, "boxes", B, "width") == .65, "it is typed");
        p.Type("wide");
        That(p.Sees("*Until then it stays*") && Number(e, "boxes", B, "width") == .65, "what isn't a number is said, and isn't taken: " + p.All());
        Picture(p, game, "4-wrong");
        p.Type("0.65");
        p.Hit(EditorKey.Next);
        p.Type("0.75");
        That(Number(e, "boxes", B, "depth") == .75, "on to the next field by the keys");
        p.Hit(EditorKey.Enter);
        p.Press(p.Beside("Width", "−")[0]);
        That(Math.Abs(Number(e, "boxes", B, "width") - .55) < 1e-6, "less, by a button: " + Of(e, "boxes", B, "width"));
        p.Press("Undo"); p.Press("Undo"); p.Press("Undo");
        That(!data.Changed, "each is taken back by itself");

        // Another box and out again: nothing is left of it.
        int n = Boxes(e.Record);
        p.Press(p.Reach("+ Add", form));
        That(Boxes(e.Record) == n + 1 && e.PickedIn(list) == n && p.Sees("#" + (n + 1)), "another box, and it is marked");
        p.Press(p.Beside("#" + (n + 1), "×")[0]);
        That(Boxes(e.Record) == n && data.TextOf(tile.File) == was, "and out again");

        // Its colour, by the picker. It is what is saved.
        p.Press(p.Reach("#" + (box + 1), form));
        if (!p.Sees("Width")) p.Press("#" + (box + 1));
        p.Press(p.Swatch("Width", "Colour"));
        That(p.Sees("Used most"), "colours to pick from");
        Picture(p, game, "5-colour");
        p.Press(p.Left("Done"));
        p.Type("#ff00ff");
        p.Press("Done");
        That(!p.Sees("Used most") && Of(e, "boxes", B, "rgb") == "16711935", "the colour: " + Of(e, "boxes", B, "rgb"));
        string made = data.TextOf(tile.File);
        That(made.Split('\n').Length == was.Split('\n').Length && made != was, "a colour and no more");

        // What was changed, to look at.
        p.Press("1 change");
        That(p.Sees("Changed since the last save") && p.Sees("Tile *"), "what was changed");
        Picture(p, game, "6-changes");
        p.Press("Close");

        // Saved: only after the rules were seen.
        p.Press("Save");
        Wait(p);
        That(p.Sees("Run this game's rules?"), "it asks before it runs the rules: " + p.All());
        Picture(p, game, "7-trust");
        Same(Now(link, tile.File), was, "nothing is saved until then");
        p.Press("Don't save");
        That(p.Sees("Not saved. The rules weren't run.") && data.Changed, "no means no");
        p.Hit(EditorKey.Save);
        Wait(p);
        link.Slow = true;
        p.Press("Trust them and save");
        Wait(p);
        const string under = "Saving: the engine checks the whole game with your changes";
        // The host here only gives its answer once it has it, so some seconds may have gone by already.
        That(p.Sees(under + "*") && p.Sees("Saving…"), "it says that it is saving: " + p.All());
        System.Threading.Thread.Sleep(1050);
        p.Pass();
        var sofar = System.Text.RegularExpressions.Regex.Match(p.All(), under + @", (\d+) s so far\. Your files stay as they are until it agrees\.");
        That(sofar.Success, "and for how long: " + p.All());
        System.Threading.Thread.Sleep(1050);
        p.Pass();
        That(!p.Sees(sofar.Value) && p.Sees(under + "*"), "which goes on: " + p.All());
        int asked = link.Saves;
        p.Hit(EditorKey.Save);
        p.Hit(EditorKey.Undo);
        Wait(p);
        That(link.Saves == asked && data.Changed, "nothing else happens until it is done");
        Picture(p, game, "7-saving");
        link.Slow = false;
        Wait(p);
        That(p.Sees("Saved *") && p.Sees("No changes"), "it is saved: " + p.All());
        Picture(p, game, "8-saved");
        var after = Files(link.Root);
        Same(string.Join(" ", after.Where(f => !before.ContainsKey(f.Key) || before[f.Key] != f.Value).Select(f => f.Key)), "/" + tile.File, "the one file that changed");
        Same(Now(link, tile.File), made, "what is in it");
        return key + " " + B;
    }

    /// One that can only be looked at.
    static void Only(Page p, EditorScreen e, ResourceType other, string game)
    {
        var data = e.Data;
        // It may be further down than the list is high, and cuts a long name short.
        var kinds = p.Find("Can be changed");
        p.Roll(kinds.X, kinds.Y, 3000);
        p.Press(p.Sees(other.Label) ? other.Label : other.Label.Substring(0, 12) + "*");
        That(e.Record != null, "something is open");
        var first = e.Record;
        p.Press(p.Row(0));
        That(e.Record.Type == other && data.Locked(e.Record) != null, "one of another kind is open");
        That(p.Sees(data.Locked(e.Record)), "why it can't be changed: " + p.All());
        That(!p.Sees("−") && !p.Sees("+ Add") && !p.Sees("Shape  ▼"), "nothing to change it with");
        Picture(p, game, "9-to-look-at");
        p.Roll(kinds.X, kinds.Y, -3000);
        p.Press("Back");
        That(e.Record.Is(first), "back");
    }
    /// Going from one thing to another, and less room.
    static void Look(EditorScreen e, Page p, string game)
    {
        var data = e.Data;
        // A small game may have nothing but what can be changed.
        var other = data.Types.FirstOrDefault(t => !t.Saves && data.Records(t).Count > 0);
        if (other != null) Only(p, e, other, game);
        // Every kind has a page that can be read, whatever is in it.
        foreach (var t in data.Types)
            foreach (var r in data.Records(t).Take(3).Concat(data.Records(t).Skip(Math.Max(3, data.Records(t).Count - 1))))
            {
                e.Go(r);
                p.Hit(EditorKey.None);
                That(e.Record.Is(r) && p.Sees("*" + e.NameOf(r).Substring(0, Math.Min(8, e.NameOf(r).Length)) + "*"), "the page of " + t.Label + " " + r.Name);
                p.Roll(700, 500, 400);
            }
        // Up and down the list, and to what uses a tile.
        p.Press("Tile");
        p.Press(p.Row(1));
        p.Press(p.Row(2));
        string second = e.Record.Key;
        p.Hit(EditorKey.Up);
        That(e.Record.Key != second, "up the list");
        p.Hit(EditorKey.Down);
        Same(e.Record.Key, second, "and down");
        var used = data.Records(data.TypeOf("tile")).First(r => data.UsedBy(r).Count > 0);
        Find(e, p, used);
        var user = data.UsedBy(used)[0];
        p.Press(user.Type.Label + ": " + e.NameOf(user));
        That(e.Record.Is(user), "to what uses it");
        p.Press("Back");
        That(!data.Changed, "looking changes nothing");
        foreach (var size in new[] { (w: 1000f, h: 700f), (w: 1920f, h: 1080f) })
        {
            float w = size.w, h = size.h;
            p.Width = w; p.Height = h;
            Wait(p);
            p.Move(10, 300);
            p.Hit(EditorKey.None);
            That(p.Sees("Save") && p.Sees("Number"), "at " + w + " by " + h);
            Picture(p, game, "9-" + w);
            if (w > 1080) continue;
            p.Press("Tile");
            That(p.Sees("What to show"), "the kinds, where there is no room for them");
            Picture(p, game, "9-kinds");
            p.Hit(EditorKey.Escape);
            That(!p.Sees("What to show"), "and away");
        }
        p.Width = 1400; p.Height = 860;
        Wait(p);
    }

    /// Another tile: with a number that is taken, which isn't saved; with its own, which is. Its number.
    static string Wrong(EditorScreen e, Page p, Link link, string game, string tile)
    {
        var data = e.Data;
        var from = data.Records(data.TypeOf("tile")).First(r => r.Key == tile.Split(' ')[0]);
        string was = Now(link, from.File);
        int saves = link.Saves;
        Find(e, p, from);
        That(!p.Sees("Delete"), "one that is saved can't be deleted");
        p.Press("Duplicate");
        string key = e.Record.Key;
        That(key != from.Key && data.Changed && p.Sees("Delete"), "another like it, " + key);
        p.Press(p.Beside("Number")[0]);
        p.Type(from.Key);
        That(p.Sees("Another tile has this too."), "its number is taken: " + p.All());
        p.Press("Save");
        Wait(p);
        That(p.Sees("Not saved. *") && link.Saves == saves, "it isn't even sent: " + p.All());
        Picture(p, game, "9-taken");
        p.Press("Undo");
        Same(e.Record.Key, key, "its own number again");
        That(!p.Sees("Not saved. *"), "and what was wrong is no longer said");
        // A reference, picked by name.
        var corner = data.Records(data.TypeOf("tile")).FirstOrDefault(r => r.Node.At(new[] { "ledge", "corner" }) != null && data.Locked(r) == null);
        if (corner != null)
        {
            Find(e, p, corner);
            string before = Of(e, "ledge", "corner");
            var to = data.Records(data.TypeOf("tile")).First(r => r.Key != before && r.Key != corner.Key && r.Node["shape"]?.Text == "block");
            p.Press(p.Beside("Corner piece")[0]);
            That(p.Sees("Search"), "a list to pick from");
            p.Type(to.Key);
            Picture(p, game, "9-pick");
            p.Hit(EditorKey.Enter);
            Same(Of(e, "ledge", "corner"), to.Key, "picked");
            p.Press("Undo");
            Same(Of(e, "ledge", "corner"), before, "and back");
        }
        // All of it dropped, then the same again and saved.
        p.Press("1 change");
        p.Press("Drop them all");
        That(p.Sees("Drop all changes?") && e.Data.Changed, "it asks first");
        p.Press("Drop them");
        Wait(p);
        That(!e.Data.Changed && e.Data != data && Now(link, from.File) == was, "opened again as it is saved");
        Find(e, p, e.Data.Find("tile", from.Key));
        p.Press("Duplicate");
        Same(e.Record.Key, key, "the same number again");
        p.Hit(EditorKey.Save);
        Wait(p);
        That(p.Sees("Saved *") && !p.Sees("Run this game's rules?"), "saved, and the rules it trusts aren't asked about again: " + p.All());
        That(!p.Sees("Delete"), "now it is the game's");
        return key;
    }

    /// Another window on the same copy: what was saved is there, and the engine takes it.
    static void Again(Link link, string game, string tile, string another)
    {
        var e = new EditorScreen(link);
        var p = Window(e, link);
        That(e.Data != null && !e.Data.Changed && e.Data.Problems().Count == 0, "it opens again, and nothing is wrong with it");
        Find(e, p, e.Data.Find("tile", tile.Split(' ')[0]));
        Same(Of(e, "boxes", tile.Split(' ')[1], "rgb"), "16711935", "what was saved");
        var form = p.Find("Number");
        p.Press(p.Reach("#" + (int.Parse(tile.Split(' ')[1]) + 1), form));
        p.Reach("#ff00ff", form);
        That(e.Data.Find("tile", another) != null, "so is the other one");
        Picture(p, game, "9-again");
    }

    /// A goal for playtesters, where a game has any: written anew, saved, and there again.
    /** Picks a kind of data, wherever in their list it is. */
    static void Kind(Page p, string name) { p.Press(p.Reach(name, new Box(100, 500, 1, 1))); }

    // What the game has a record by is shown and stays. That of a new one is typed, until it is saved.
    static void Names(Link link, string game)
    {
        const string stays = "This stays: nothing here can tell what goes by it.";
        var e = new EditorScreen(link);
        var p = Window(e, link);
        var kind = e.Data.TypeOf("tile");
        var r = e.Data.Records(kind).First(x => e.Data.Locked(x) == null);
        string label = kind.Fields.First(f => f.Key == kind.Key).Label, was = Now(link, r.File);
        Find(e, p, r);
        That(p.Sees(stays) && p.Sees(r.Key), "the number of a tile that the game has: " + p.All());
        var at = p.Find(label);
        p.Press(at.X + 200, at.Y + at.H / 2);
        p.Type("4321"); p.Hit(EditorKey.Enter);
        That(!e.Data.Changed && e.Data.Find("tile", r.Key, r.File) != null, "typing there changes nothing");
        Picture(p, game, "19-name-kept");
        Find(e, p, r);
        p.Press("Duplicate"); Wait(p);
        That(!p.Sees(stays), "the number of a new tile can be another: " + p.All());
        p.Press(p.Beside(label)[0]);
        p.Type("4321"); p.Hit(EditorKey.Enter); Wait(p);
        That(e.Record.Key == "4321", "and is: " + e.Record.Key);
        Picture(p, game, "19-name-new");
        // The one that the game has is changed, and the new one gets its number: the first is still the one that stays.
        Func<string, ResourceRecord[]> those = key => e.Data.Records(kind).Where(x => x.File == r.File && x.Key == key).ToArray();
        Action<string> type = key => { p.Press(p.Beside(label)[0]); p.Type(key); p.Hit(EditorKey.Enter); Wait(p); };
        e.Data.Set(those(r.Key)[0], new[] { "rgb" }, "1193046");
        type(r.Key);
        That(those(r.Key).Length == 2 && !p.Sees(stays), "a new tile with the number of one that the game has: " + p.All());
        e.Go(those(r.Key)[0]); Wait(p);
        That(p.Sees(stays) && e.Record.Node["rgb"].Text == "1193046", "which was changed, and stays: " + p.All());
        e.Go(those(r.Key)[1]); Wait(p);
        That(!p.Sees(stays), "so the new one is put right: " + p.All());
        type("4321");
        p.Hit(EditorKey.Save); Wait(p);
        if (p.Sees("Run this game's rules?")) { p.Press("Trust them and save"); Wait(p); }
        That(p.Sees("Saved *") && Now(link, r.File) != was, "a new tile is saved: " + p.All());
        That(p.Sees(stays), "and from then on it stays: " + p.All());
        // Opened again, both are there, each by its own number.
        e = new EditorScreen(link);
        p = Window(e, link);
        kind = e.Data.TypeOf("tile");
        That(those(r.Key).Length == 1 && those(r.Key)[0].Node["rgb"].Text == "1193046" && those("4321").Length == 1 && those("4321")[0].Node["rgb"]?.Text != "1193046", "saved as they were meant");
        foreach (string key in new[] { r.Key, "4321" }) { e.Go(those(key)[0]); Wait(p); That(p.Sees(stays), "and " + key + " stays: " + p.All()); }
        File.WriteAllText(Path.Combine(link.Root, r.File), was);
    }
    static void Goals(Link link, string game)
    {
        var e = new EditorScreen(link);
        var p = Window(e, link);
        var r = e.Data.Records(e.Data.TypeOf("goal")).FirstOrDefault(x => e.Data.Locked(x) == null && x.Node["prompt"]?.Text.Length > 60);
        if (r == null) return;
        string was = Now(link, r.File), title = r.Node["title"].Text;
        Kind(p, "Goal list"); p.Press(p.Row(0));
        That(p.Sees("Milestone") && p.Sees("Version") && !p.Sees("Delete") && !p.Sees("Duplicate"), "a list of goals: " + p.All());
        Picture(p, game, "9-goals");
        Kind(p, "Playtest goal");
        Find(e, p, r);
        That(p.Sees("How it is met") && p.Sees("What to do") && !p.Sees("Delete"), "a goal's form: " + p.All());
        That(p.Sees(r.Node["prompt"].Text), "what is too long for its field is shown whole: " + p.All());
        Picture(p, game, "9-goal");
        p.Press(p.Beside("Title")[0]);
        p.Type("");
        That(p.Sees("This can't be empty.*"), "a goal has a title: " + p.All());
        p.Type("Look around");
        p.Hit(EditorKey.Save);
        Wait(p);
        if (p.Sees("Run this game's rules?")) { p.Press("Trust them and save"); Wait(p); }
        That(p.Sees("Saved *"), "saved: " + p.All());
        Same(Now(link, r.File), was.Replace(JsonText.Quote(title), "\"Look around\""), "its title, and nothing else in the file");
        e = new EditorScreen(link);
        p = Window(e, link);
        That(e.Data.Find("goal", r.Key, r.File).Node["title"].Text == "Look around" && e.Data.Problems().Count == 0, "it is there again");

        // Another in the same list was wrong before: nothing is saved, and it is shown and can be put right.
        var bad = e.Data.Records(r.Type).First(x => x.File == r.File && x.Key != r.Key);
        string file = Path.Combine(link.Root, r.File), text = File.ReadAllText(file), broken = text.Replace(JsonText.Quote(bad.Node["title"].Text), "\"\"");
        File.WriteAllText(file, broken);
        e = new EditorScreen(link);
        p = Window(e, link);
        Kind(p, "Goal list"); Kind(p, "Playtest goal");
        Find(e, p, e.Data.Find("goal", r.Key, r.File));
        p.Press(p.Beside("Title")[0]);
        p.Type(title);
        p.Hit(EditorKey.Save);
        Wait(p);
        That(p.Sees("Not saved. Playtest goal *, which was there already: This can't be empty. The game takes all of " + r.File + " or nothing.") && e.Record.Key == bad.Key, "the one that was wrong: " + p.All());
        Same(File.ReadAllText(file), broken, "nothing is saved");
        Picture(p, game, "9-goal-wrong");
        var field = p.Find("Title");
        p.Press(field.X + 200, field.Y + field.H / 2);
        p.Type(bad.Node["title"].Text);
        p.Hit(EditorKey.Save);
        Wait(p);
        if (p.Sees("Run this game's rules?")) { p.Press("Trust them and save"); Wait(p); }
        That(p.Sees("Saved *"), "both are right now: " + p.All());
        Same(File.ReadAllText(file), was, "as it was at first");
    }

    /// A sound for a weapon: made of another, given a clip that the game has, saved, and taken out again.
    static void Sounds(Link link, string game)
    {
        // Two that nothing should name: one that can't be played, and one that could be either of two files.
        string odd = Directory.CreateDirectory(link.Root + "/Odd/Resources/odd").FullName;
        foreach (var f in new[] { "rusty.aiff", "torn.wav", "torn.ogg" }) File.WriteAllText(odd + "/" + f, "");
        var e = new EditorScreen(link);
        var p = Window(e, link);
        if (!e.Data.Records(e.Data.TypeOf("combat-sound")).Any(x => e.Data.Locked(x) == null))
        {
            // The small game makes no sound, so its copy gets some.
            string to = Directory.CreateDirectory(link.Root + "/Assets/Resources/sounds").FullName, own = link.Root + "/static-void.json";
            foreach (var clip in new[] { "swish", "thud" }) File.WriteAllText(to + "/" + clip + ".wav", "");
            File.WriteAllText(link.Root + "/data/sounds.json", "{\n \"format\": 1,\n \"sounds\": [\n  {\"event\": \"swing\", \"weapon\": \"\", \"clips\": [\"sounds/swish\"], \"volume\": 0.5, \"near\": 2, \"far\": 20},\n  {\"event\": \"flesh\", \"weapon\": \"fists\", \"clips\": [\"sounds/thud\"], \"volume\": 1, \"near\": 2, \"far\": 30}\n ]\n}\n");
            File.WriteAllText(own, File.ReadAllText(own).Replace("\"data/world.json\"]", "\"data/world.json\", \"data/sounds.json\"]"));
            e = new EditorScreen(link);
            p = Window(e, link);
        }
        var kind = e.Data.TypeOf("combat-sound");
        Kind(p, "Combat sound"); p.Press(p.Row(0));
        string file = e.Record.File, was = Now(link, file), happens = e.Record.Key;
        int n = e.Data.Records(kind).Count;
        That(p.Sees("Weapon") && p.Sees("Clips (*") && p.Sees("Full volume within") && p.Sees("Duplicate") && p.Sees("Delete"), "a sound's form: " + p.All());
        Picture(p, game, "9-sound");
        p.Press(p.Beside("Silent beyond")[0]);
        p.Type("0.5");
        That(p.Sees("This must be more than \"Full volume within\", which is *"), "it ends further away than it fades: " + p.All());
        p.Press("Undo");
        That(!e.Data.Changed, "as it was");

        p.Press("Duplicate");
        That(e.Data.Records(kind).Count == n + 1 && e.Record.Path[1] == "1" && p.Sees("1 change") && p.Sees("Another combat sound is for the same event and weapon. *"), "one more, that nobody would hear: " + p.All());
        p.Hit(EditorKey.Save);
        Wait(p);
        That(p.Sees("Not saved. Combat sound *: Another combat sound is for the same event and weapon. *") && Now(link, file) == was && e.Record.Path[1] == "1", "so it isn't saved: " + p.All());
        // For a weapon that has none for this.
        string weapon = new[] { "kick", "fists" }.Concat(e.Data.Records(e.Data.TypeOf("item")).Select(r => r.Key)).First(k => e.Data.Records(kind).All(r => r.Key != happens || r.Title != k));
        p.Press(p.Beside("Weapon")[0]);
        That(p.Sees("Any other") && p.Sees("Fists"), "what it can be for: " + p.All());
        p.Type(weapon);
        p.Hit(EditorKey.Enter);
        Same(Of(e, "weapon"), weapon, "picked");
        // Another clip, by a word of its name.
        string first = Of(e, "clips", "0"), other = e.Data.Assets("sound").First(a => a != first && e.Data.Assets("sound").Count(b => b.Contains(a)) == 1), wav = other.Substring(other.LastIndexOf('/') + 1);
        p.Press(p.Beside("#1")[0]);
        That(p.Sees("Which sound") && p.Sees("Search"), "the clips there are: " + p.All());
        p.Type("odd/rusty");
        That(p.Sees("rusty") && p.Sees("can't be used") && p.Sees("Static Void can't play Odd/Resources/odd/rusty.aiff. Make it a .wav, .ogg or .mp3 file."), "one that can't be played says so: " + p.All());
        Picture(p, game, "9-sound-unusable");
        p.Hit(EditorKey.Enter);
        That(p.Sees("Which sound") && Of(e, "clips", "0") == first, "and can't be picked");
        p.Type("odd/torn");
        That(p.Sees("The game has 2 sounds called odd/torn, *Odd/Resources/odd/torn.ogg, Odd/Resources/odd/torn.wav. *"), "nor one that is two: " + p.All());
        p.Type(wav);
        Picture(p, game, "9-sound-clip");
        p.Type(other);
        p.Hit(EditorKey.Enter);
        Same(Of(e, "clips", "0"), other, "picked");
        That(e.Data.Problems(e.Record).Count == 0, "now it is right");
        // The clip goes while the editor is open: only the save can tell, and says which sound it is.
        string at = Directory.GetFiles(link.Root, wav + ".*", SearchOption.AllDirectories).First(f => !f.EndsWith(".meta") && f.Replace('\\', '/').Contains("/Resources/" + other + ".")), away = Path.Combine(Path.GetDirectoryName(link.Root), "away");
        File.Move(at, away);
        var made = e.Record;
        e.Go(e.Data.Find("tile", e.Data.Records(e.Data.TypeOf("tile"))[0].Key));
        p.Hit(EditorKey.Save);
        Wait(p);
        That(p.Sees("Not saved. *The game has no sound " + other + " in a folder called Resources.") && e.Record.Is(made) && Now(link, file) == was, "a clip that is gone: " + p.All());
        File.Move(away, at);
        p.Hit(EditorKey.Save);
        Wait(p);
        if (p.Sees("Run this game's rules?")) { p.Press("Trust them and save"); Wait(p); }
        That(p.Sees("Saved *"), "saved: " + p.All());
        string saved = Now(link, file);
        That(saved.Length > was.Length && saved.Split('\n').Length >= was.Split('\n').Length, "one more in the file");

        // There again, and it can go, though it was saved.
        e = new EditorScreen(link);
        p = Window(e, link);
        Kind(p, "Combat sound"); p.Press(p.Row(1));
        That(Of(e, "weapon") == weapon && Of(e, "clips", "0") == other && e.Data.Problems().Count == 0, "it is there again");
        Picture(p, game, "9-sound-new");
        p.Press("Delete");
        That(e.Data.Records(kind).Count == n && p.Sees("1 change"), "taken out: " + p.All());
        p.Press("1 change");
        That(p.Sees("Taken out, in " + file), "and that is said: " + p.All());
        p.Press("Close");
        p.Hit(EditorKey.Save);
        Wait(p);
        if (p.Sees("Run this game's rules?")) { p.Press("Trust them and save"); Wait(p); }
        That(p.Sees("Saved *"), "saved without it: " + p.All());
        Same(Now(link, file), was, "as it was at first");
        Directory.Delete(link.Root + "/Odd", true);
    }

    /// What players see of items: a colour that is written as text, and names for what the data calls by number.
    static void Items(Link link, string game)
    {
        var e = new EditorScreen(link);
        var p = Window(e, link);
        var kind = e.Data.TypeOf("item");
        bool small = e.Data.Records(kind).Count == 0;
        if (small)
        {
            string own = link.Root + "/static-void.json";
            File.WriteAllText(link.Root + "/data/items.json", @"{
 ""format"": 1,
 ""items"": [
  {""id"": ""berry"", ""name"": ""Berry"", ""kind"": ""food"", ""text"": ""Sweet."", ""color"": ""#a03060"", ""length"": 0.2, ""width"": 0.2, ""mine"": [1]},
  {""id"": ""staff"", ""name"": ""Old staff"", ""color"": ""#806040""}
 ],
 ""equipmentSlots"": [
  {""slot"": ""head"", ""label"": ""Head"", ""column"": 0, ""row"": 0},
  {""slot"": ""feet"", ""label"": ""Feet"", ""column"": 0, ""row"": 1}
 ],
 ""keys"": [
  {""action"": ""inventory"", ""key"": ""I""},
  {""action"": ""quick1"", ""key"": ""Alpha1""}
 ],
 ""backpackSize"": 24, ""backpackColumns"": 6, ""quickSlots"": [""quick:0""]
}
");
            File.WriteAllText(own, File.ReadAllText(own).Replace("\"data/sounds.json\"]", "\"data/sounds.json\", \"data/items.json\"]"));
            e = new EditorScreen(link);
            p = Window(e, link);
            That(e.Data != null, "items for a game without: " + p.All());
        }
        kind = e.Data.TypeOf("item");
        var item = e.Data.Records(kind).Where(r => e.Data.Locked(r) == null && r.Node["color"] != null).OrderByDescending(r => r.Key == "gold").First();
        string file = item.File, was = Now(link, file), old = item.Node["color"].Text;
        e.Go(item); Wait(p);
        That(p.Sees("Name in the rules") && p.Sees("Colour") && p.Sees(old) && p.Sees("Length of that block") && p.Sees("What players see. *game's rules on the server*") && (!small || p.Sees("Mine (*")), "an item's form: " + p.All());
        Picture(p, game, "10-item");
        // A colour, typed with and without its sign, and picked.
        p.Press(p.Beside("Colour")[0]);
        p.Type("a0c04");
        That(p.Sees("*#a0c040*"), "what a colour looks like: " + p.All());
        p.Type("12ab9f");
        p.Hit(EditorKey.Enter);
        Same(Of(e, "color"), "#12ab9f", "typed");
        p.Press(p.Swatch("Name", "Colour"));
        That(p.Sees("Used most"), "colours to pick from: " + p.All());
        Picture(p, game, "10-item-colour");
        p.Hit(EditorKey.Escape);
        That(e.Data.Problems(e.Record).Count == 0 && p.Sees("1 change"), "a colour");
        p.Press(p.Beside("Name")[0]);
        p.Type("");
        That(p.Sees("This can't be empty. Until then it stays *"), "it has to be called something: " + p.All());
        p.Type("Something else");
        p.Hit(EditorKey.Save);
        Wait(p);
        if (p.Sees("Run this game's rules?")) { p.Press("Trust them and save"); Wait(p); }
        That(p.Sees("Saved *"), "saved: " + p.All());
        string saved = Now(link, file), key = item.Key;
        string[] a = was.Split('\n'), b = saved.Split('\n');
        That(a.Length == b.Length && Enumerable.Range(0, a.Length).Count(i => a[i] != b[i]) <= 2, "and no other line of the file");
        e = new EditorScreen(link);
        p = Window(e, link);
        item = e.Data.Find("item", key, file);
        That(item.Node["color"].Text == "#12ab9f" && item.Title == "Something else" && e.Data.Problems(item).Count == 0, "it is there again");

        // Where a slot is: not where another is.
        var slots = e.Data.Records(e.Data.TypeOf("equipment-slot"));
        e.Go(slots[1]); Wait(p);
        string column = Of(slots[0], "column"), row = Of(slots[0], "row");
        p.Press(p.Beside("Column")[0]); p.Type(column); p.Hit(EditorKey.Enter);
        p.Press(p.Beside("Row")[0]); p.Type(row); p.Hit(EditorKey.Enter);
        That(p.Sees("Another equipment slot is in the same place. *"), "two in one place: " + p.All());
        p.Hit(EditorKey.Save);
        Wait(p);
        That(p.Sees("Not saved. Equipment slot *: Another equipment slot is in the same place. *") && Now(link, file) == saved, "aren't saved: " + p.All());
        while (e.Data.CanUndo != null) e.Data.Undo();
        // One that a script writes says so, and nothing in it can be typed into.
        var theirs = e.Data.Records(kind).FirstOrDefault(r => e.Data.Locked(r) != null);
        if (theirs != null)
        {
            e.Go(theirs); Wait(p);
            string name = theirs.Title;
            That(p.Sees("*usables.mjs*") && !p.Sees("What players see. *"), "a script's: " + p.All());
            p.Press(p.Beside("Name")[0]); p.Type("Mine"); p.Hit(EditorKey.Enter);
            That(!e.Data.Changed && e.Record.Title == name, "is only looked at");
        }
        FirstAndLast(link, game, file, small);
        if (!small) return;

        // Keys, by the names that people have for what they do.
        e.Go(e.Data.Records(e.Data.TypeOf("key-binding"))[1]); Wait(p);
        That(p.Sees("Quick slot 1") && p.Sees("Search default keys"), "what it does: " + p.All());
        Picture(p, game, "10-key");
        p.Press(p.Beside("Key")[0]);
        p.Type("I");
        p.Hit(EditorKey.Enter);
        That(Of(e, "key") == "I" && p.Sees("Another action has the same key."), "one key for two: " + p.All());
        p.Press("Undo");
        That(!e.Data.Changed, "as it was");
        p.Press("Duplicate");
        That(Of(e, "action") == "pickUp" && p.Sees("Pick up"), "another is for what has none yet: " + p.All());
        p.Press("Undo");
        That(!e.Data.Changed, "and gone");
    }
    /// The first record of a list with nothing in it, and the last one out again, with nothing but the mouse.
    static void FirstAndLast(Link link, string game, string file, bool some)
    {
        string was = Now(link, file);
        var e = new EditorScreen(link);
        var p = Window(e, link);
        Kind(p, "Default key");
        foreach (var one in some ? new[] { "Quick slot 1", "Inventory" } : new string[0]) { p.Press(one); Wait(p); p.Press("Delete"); Wait(p); }
        That(e.Record == null && p.Sees("There are none yet.") && p.Sees("Nothing here yet"), "none: " + p.All());
        Picture(p, game, "10-none-yet");
        p.Press("New default key", 1);
        Wait(p);
        That(e.Record != null && Of(e, "action") == "inventory" && Of(e, "key") == "I" && p.Sees("Open and close the inventory") | p.Sees("*nventory*") && e.Data.Problems(e.Record).Count == 0, "the first: " + p.All());
        Picture(p, game, "10-first");
        p.Press("Undo");
        That(e.Record == null && p.Sees("There are none yet."), "taken back: " + p.All());
        p.Press("Redo");
        That(e.Record != null && Of(e, "key") == "I", "and there again");
        // Free ones come first, then those of other actions, and those that nothing here can change are not to be had.
        p.Press(p.Beside("Key")[0]);
        That(p.Sees("B") && p.Sees("F") && !p.Sees("Walking forward"), "free ones: " + p.All());
        Picture(p, game, "10-keys-free");
        p.Type("W");
        That(p.Sees("Walking forward"), "whose it is: " + p.All());
        Picture(p, game, "10-keys-engine");
        p.Hit(EditorKey.Enter);
        That(Of(e, "key") == "I" && p.Sees("\"Walking forward\" has this key already, and can't get another. Free are B, F, *"), "not to be picked: " + p.All());
        p.Hit(EditorKey.Escape);
        bool goals = e.Data.Records(e.Data.TypeOf("goal")).Count > 0;
        p.Press(p.Beside("Key")[0]); p.Type("G"); p.Hit(EditorKey.Enter);
        That(Of(e, "key") == (goals ? "I" : "G") && goals == p.Sees("\"Opening the playtest goals\" has this key already*"), "G is for goals where there are some: " + p.All());
        if (goals) p.Hit(EditorKey.Escape); else p.Press("Undo");
        That(Of(e, "key") == "I", "as before");
        // The engine's own for dropping things, which nothing in this list says.
        p.Press(p.Beside("Key")[0]); p.Type("X"); p.Hit(EditorKey.Enter);
        That(Of(e, "key") == "X" && p.Sees("\"Drop\" has this key already.*"), "one that the engine gave away: " + p.All());
        Picture(p, game, "10-taken");
        p.Hit(EditorKey.Save); Wait(p);
        if (p.Sees("Run this game's rules?")) { p.Press("Trust them and save"); Wait(p); }
        That(!p.Sees("Saved *") && e.Data.Changed && Now(link, file).Contains("\"keys\": []") | some, "not saved: " + p.All());
        p.Press(p.Beside("Key")[0]); p.Type("Tab"); p.Hit(EditorKey.Enter);
        p.Hit(EditorKey.Save); Wait(p);
        if (p.Sees("Run this game's rules?")) { p.Press("Trust them and save"); Wait(p); }
        That(p.Sees("Saved *"), "saved: " + p.All());
        // Opened again, it is there, and it can go though it was there.
        e = new EditorScreen(link);
        p = Window(e, link);
        Kind(p, "Default key"); p.Press("Inventory", 0); Wait(p);
        That(Of(e, "key") == "Tab", "as it was saved: " + p.All());
        p.Press("Delete"); Wait(p);
        That(e.Data.Records(e.Data.TypeOf("key-binding")).Count == 0 && p.Sees("There are none yet."), "none again: " + p.All());
        p.Hit(EditorKey.Save); Wait(p);
        if (p.Sees("Run this game's rules?")) { p.Press("Trust them and save"); Wait(p); }
        That(p.Sees("Saved *") && Now(link, file).Contains("\"keys\": []"), "and saved: " + p.All());
        if (!some) Same(Now(link, file), was, "the file as it was");
        File.WriteAllText(link.Root + "/" + file, was);
    }
    /// What a world is made of: a number of it, a part that is called by its name,
    /// and something new that gets the name it will always have.
    static void Worlds(Link link, string game)
    {
        var e = new EditorScreen(link);
        var p = Window(e, link);
        Func<string, List<ResourceRecord>> all = id => e.Data.Records(e.Data.TypeOf(id)).ToList();
        var world = all("world-settings")[0];
        string file = world.File, was = Now(link, file);
        Action save = () =>
        {
            p.Hit(EditorKey.Save); Wait(p);
            if (p.Sees("Run this game's rules?")) { p.Press("Trust them and save"); Wait(p); }
            // Other hills may move a town of some room, whatever becomes of those that the game has now.
            if (p.Sees("Saved rooms may lose their towns")) { p.Press("Save anyway"); Wait(p); }
        };
        e.Go(world); Wait(p);
        That(p.Sees("Worlds (*") && p.Sees("Worlds that people already play in *"), "a world: " + p.All());
        Picture(p, game, "11-world");
        var form = p.Find("#1");
        p.Reach("Height of its hills", form);
        Picture(p, game, "11-world-ground");
        p.Press(p.Beside("Height of its hills")[0]);
        p.Type("2.4"); p.Hit(EditorKey.Enter);
        Same(Of(e, "terrain", "amplitude"), "2.4", "a hill");
        save();
        That(p.Sees("Saved *"), "saved: " + p.All());
        string[] a = was.Split('\n'), b = Now(link, file).Split('\n');
        That(a.Length == b.Length && Enumerable.Range(0, a.Length).Count(i => a[i] != b[i]) == 1, "one line of the file");

        // A structure: its parts go by their names, and one that isn't there can't be typed.
        var whole = all("structure").First(r => e.Data.Locked(r) == null && r.Node["children"] != null);
        e.Go(whole); Wait(p);
        That(p.Sees("Parts (*") && p.Sees("Cells it takes, from its middle"), "a structure: " + p.All());
        Picture(p, game, "11-structure");
        // Its parts are in the picture as large as they are, and stay within it.
        var first = whole.Node["children"].Members[0].Value;
        int px = int.Parse(first["x"].Text), pz = int.Parse(first["z"].Text), wide = int.Parse(whole.Node["radius"].Text);
        Func<string> stands = () => Spots(e.Record.Node["children"]);
        string stood = stands();
        That(p.Sees("Drag a part to where it should stand.*"), "its parts: " + p.All());
        var spot = Spot(p, wide.ToString(), px, pz);
        p.Press(spot.X, spot.Y); Wait(p);
        That(p.Sees("#1: *") && stands() == stood, "one is marked: " + p.All());
        // One cell that way where there is room for it, and as it is where there is none.
        int part0 = int.Parse(all("structure").First(r => r.Title == first["structure"].Text).Node["radius"].Text), to = pz > 0 ? 1 : -1;
        p.Drag(spot.X, spot.Y, 0, -to * spot.W); Wait(p);
        Same(stands(), px + "," + (Math.Abs(pz) + 1 + part0 > wide ? pz : pz + to) + stood.Substring((px + "," + pz).Length), "one cell further out, or none");
        spot = Spot(p, wide.ToString(), int.Parse(e.Record.Node.At(new[] { "children", "0", "x" }).Text), int.Parse(e.Record.Node.At(new[] { "children", "0", "z" }).Text));
        p.Drag(spot.X, spot.Y, 0, 2 * to * spot.W); Wait(p);
        That(stands() != stood && p.Sees("#1: *"), "and two back in: " + stands());
        Picture(p, game, "11-structure-moved");
        while (stands() != stood) { p.Press("Undo"); Wait(p); }
        That(!e.Data.Changed, "and back");
        // A press beside one makes none.
        for (int x = -wide; x <= wide; x++) { spot = Spot(p, wide.ToString(), x, wide); p.Press(spot.X, spot.Y); }
        Wait(p);
        That(!e.Data.Changed, "no part comes of a press");
        string part = whole.Node.At(new[] { "children", "0", "structure" }).Text;
        That(e.Data.UsedBy(all("structure").First(r => r.Node["name"].Text == part)).Any(r => r.Is(whole)), "what it is a part of");
        if (!p.Sees("Which")) p.Press("#1");
        Wait(p);
        Picture(p, game, "11-structure-part");

        // Something new, in a file that may have had no place for it.
        var kind = e.Data.TypeOf("ridable");
        int had = all("ridable").Count;
        p.Press(kind.Label);
        p.Press("New " + kind.Label.ToLowerInvariant(), had == 0 ? 1 : 0); Wait(p);
        Same(e.Record.Key, "new-mount", "it has a name to begin with");
        That(p.Sees("What places it stands at *"), "which can be changed: " + p.All());
        Picture(p, game, "11-new-mount");
        p.Press(p.Beside("Name")[0]);
        p.Type("Pony");
        That(p.Sees("This must begin with a small letter, *Until then it stays *"), "not to that: " + p.All());
        Picture(p, game, "11-new-mount-wrong");
        p.Type("pony"); p.Hit(EditorKey.Enter);
        Same(e.Record.Key, "pony", "its name");
        p.Press("Undo");
        Same(e.Record.Key, "new-mount", "taken back");
        p.Press("Redo");
        Same(e.Record.Key, "pony", "and there again");
        save();
        That(p.Sees("Saved *"), "saved: " + p.All());
        That(!p.Sees("What places it stands at *"), "and now it keeps it: " + p.All());
        e = new EditorScreen(link);
        p = Window(e, link);
        That(e.Data.Find("ridable", "pony") != null && all("ridable").Count == had + 1, "it is there when it is opened again");
        // Where one stands, picked from those that there are.
        Kind(p, "Placed mount");
        p.Press("New placed mount", all("placed-ridable").Count == 0 ? 1 : 0); Wait(p);
        That(e.Record.Type.Id == "placed-ridable", "one that stands somewhere: " + p.All());
        Picture(p, game, "11-placed");
        while (e.Data.CanUndo != null) e.Data.Undo();
        File.WriteAllText(link.Root + "/" + file, was);
    }
    /// What a town's people learn, and those that they call: whom it can be for, and what only the server finds.
    /// Who lives in a town: what somebody comes with, piece by piece.
    static void Folk(Link link, string game)
    {
        var e = new EditorScreen(link);
        var p = Window(e, link);
        var hall = e.Data.Records(e.Data.TypeOf("town-building")).FirstOrDefault(r => e.Data.Locked(r, new[] { "jobs" }) == null && r.Node["jobs"]?.Members.Count > 1);
        if (hall == null) return;
        string file = hall.File, was = Now(link, file);
        Action save = () =>
        {
            p.Hit(EditorKey.Save); Wait(p);
            if (p.Sees("Run this game's rules?")) { p.Press("Trust them and save"); Wait(p); }
        };
        e.Go(hall); Wait(p);
        That(p.Sees("Homes") && p.Sees("Built as") && p.Sees("Work for those trained elsewhere") && p.Sees("+ Add"), "a building of a town: " + p.All());
        Picture(p, game, "15-building");

        // Work goes by who does it, and there are too many of those to offer a place for each.
        string who = hall.Node["jobs"].Members[0].Key, other = e.Data.Records(e.Data.TypeOf("town-unit")).First(r => r.Node["role"].Text == "worker").Key;
        e.Data.Remove(e.Record, new[] { "jobs", who }); Wait(p);
        That(!p.Sees("+ " + other), "none of them on a button: " + p.All());
        p.Press("+ Add");
        p.Type(other); Wait(p);
        Picture(p, game, "15-pick");
        p.Hit(EditorKey.Enter); Wait(p);
        Same(Of(e, "jobs", other), "1", "one of those that have none");
        That(e.Data.Problems(e.Record).Count == 0, "which only the rules can tell");
        save();
        That(p.Sees("*jobs name " + other + ", who has no job trained at some other building*") && Now(link, file) == was, "so nothing is saved: " + p.All());
        Picture(p, game, "15-no-job");
        while (e.Data.CanUndo != null) e.Data.Undo();
        Wait(p);
        Same(Of(e, "jobs", who), hall.Node["jobs"].Members[0].Value.Text, "all as it was");

        // More of them live there, saved.
        long homes = long.Parse(Of(e, "homes")) + 1;
        e.Data.Set(e.Record, new[] { "homes" }, homes.ToString()); Wait(p);
        save();
        That(p.Sees("Saved *"), "saved: " + p.All());
        string[] a = was.Split('\n'), b = Now(link, file).Split('\n');
        That(a.Length == b.Length && Enumerable.Range(0, a.Length).Count(i => a[i] != b[i]) == 1, "one line of the file");
        File.WriteAllText(link.Root + "/" + file, was);

        // What makes things, and what lies round a town.
        e.Go(e.Data.Records(e.Data.TypeOf("town-building")).First(r => r.Node["forges"] != null)); Wait(p);
        p.Reach("Betters gear (*", p.Find("Built as"));
        Picture(p, game, "15-makes");
        e.Go(e.Data.Records(e.Data.TypeOf("deposit")).First(r => r.Node["again"] != null)); Wait(p);
        That(p.Sees("Looks like") && p.Sees("Grows back after"), "something to dig: " + p.All());
        Picture(p, game, "15-deposit");
    }
    /// What a town's buildings are built from: a plan by its floors, and the price of a block.
    static void Plans(Link link, string game)
    {
        var e = new EditorScreen(link);
        var p = Window(e, link);
        var plan = e.Data.Records(e.Data.TypeOf("town-structure")).FirstOrDefault(r => e.Data.Locked(r) == null && r.Node["levels"].Members.Count > 1);
        if (plan == null) return;
        string file = plan.File, was = Now(link, file);
        Action save = () =>
        {
            p.Hit(EditorKey.Save); Wait(p);
            if (p.Sees("Run this game's rules?")) { p.Press("Trust them and save"); Wait(p); }
        };
        Func<int> changed = () => { string[] a = was.Split('\n'), b = Now(link, file).Split('\n'); return a.Length != b.Length ? -1 : Enumerable.Range(0, a.Length).Count(i => a[i] != b[i]); };
        e.Go(plan); Wait(p);
        That(p.Sees("Tileset") && p.Sees("Width") && p.Sees("Ground floor") && p.Sees("Floor 2"), "a plan: " + p.All());
        Picture(p, game, "16-plan");

        // Groups are picked by name, each of them once.
        p.Press("Ground floor"); Wait(p);
        p.Reach("Walls", p.Find("Tileset"));
        string group = plan.Node["levels"].Members[0].Value["groups"].Members[0].Value.Text;
        p.Press(group + "*"); Wait(p);
        int of = e.Data.Records(e.Data.TypeOf("town-tile")).Count(r => r.Node["group"]?.Text == group);
        That(of < 2 || p.Sees(of + " town tiles"), "which tiles it is: " + p.All());
        Picture(p, game, "16-groups");
        p.Hit(EditorKey.Escape); Wait(p);

        // With a second tileset in the game, only what is in the plan's own is offered, and what isn't is said.
        var json = new JsonText(was);
        string its = plan.Node["tileset"].Text, raw = json.Raw(json.Root["towns"]["tilesets"][its]);
        File.WriteAllText(link.Root + "/" + file, was.Replace(raw, raw + ", \"other\": {\"tileSize\": 4, \"frames\": {\"palisade\": {}}, \"links\": [], \"tiles\": [{\"name\": \"crypt\", \"group\": \"warehouse\", \"room\": \"crypt\"}, {\"name\": \"more\", \"group\": \"" + group + "\"}]}"));
        var two = new EditorScreen(link);
        var q = Window(two, link);
        two.Go(two.Data.Again(plan)); Wait(q);
        q.Press("Ground floor"); Wait(q);
        q.Reach("Walls", q.Find("Tileset"));
        q.Press(group + "*"); Wait(q);
        That(!q.Sees("warehouse") && (of < 2 || q.Sees(of + " town tiles")), "only its own tileset's groups: " + q.All());
        Picture(q, game, "16-own-groups");
        q.Hit(EditorKey.Escape); Wait(q);
        two.Data.Set(two.Record, new[] { "levels", "0", "groups", "0" }, "\"warehouse\""); Wait(q);
        That(q.Sees("*There is no group of town tiles warehouse in " + its + ".*"), "a group of the other: " + q.All());
        Picture(q, game, "16-not-its-group");
        File.WriteAllText(link.Root + "/" + file, was);

        // A door that nothing fits is found by laying the plan out, before anything is saved.
        var ground = plan.Node["levels"].Members[0].Value["groups"].Members.Select(m => m.Value.Text).ToList();
        Func<ResourceRecord, IEnumerable<string>> words = r => r.Node["sockets"].Members.SelectMany(m => m.Value.Text.Split('|'));
        var tiles = e.Data.Records(e.Data.TypeOf("town-tile")).Where(r => r.HomePath.Last() == its).ToList();
        string never = tiles.SelectMany(words).First(w => !tiles.Any(r => ground.Contains(r.Node["group"].Text) && words(r).Contains(w)));
        e.Data.Set(e.Record, new[] { "openings", "0", "socket" }, "\"" + never + "\""); Wait(p);
        That(e.Data.Problems(e.Record).Count == 0, "which only the rules can tell");
        save();
        That(p.Sees("*Town structure " + plan.Key + "*can't be laid out*") && changed() == 0, "so nothing is saved: " + p.All());
        Picture(p, game, "16-no-layout");
        while (e.Data.CanUndo != null) e.Data.Undo();
        Wait(p);

        // The price of a block, beside the block.
        var block = e.Data.Records(e.Data.TypeOf("town-block")).First();
        e.Go(block); Wait(p);
        That(p.Sees("What it is for") && p.Sees("Tile: *") && p.Sees("Hits it takes") && !p.Sees("Duplicate"), "a price and what it is for: " + p.All());
        Picture(p, game, "16-block");
        e.Data.Set(e.Record, new[] { "hits" }, (int.Parse(Of(e, "hits") ?? "1") + 1).ToString()); Wait(p);
        save();
        That(p.Sees("Saved *") && changed() == 1, "one line of the file: " + p.All());
        File.WriteAllText(link.Root + "/" + file, was);
        e = new EditorScreen(link);
        p = Window(e, link);
        e.Go(e.Data.Records(e.Data.TypeOf("town-block")).First()); Wait(p);
        p.Press("New building block"); Wait(p);
        Picture(p, game, "16-new-block");
        int had = e.Data.Records(e.Data.TypeOf("town-block")).Count;
        p.Hit(EditorKey.Enter); Wait(p);
        That(e.Record.Type.Id == "town-block" && e.Data.Records(e.Data.TypeOf("town-block")).Count == had + 1 && p.Sees("What it is for"), "one more, for a tile that had none: " + p.All());
        Picture(p, game, "16-made-block");
    }
    /// A town by itself: whom it is at war with, and what it is built of in place of what the plans say.
    static void Towns(Link link, string game)
    {
        var e = new EditorScreen(link);
        var p = Window(e, link);
        var type = e.Data.TypeOf("town");
        var town = e.Data.Records(type).FirstOrDefault(r => e.Data.Locked(r) == null && r.Node["paint"]?.Members.Count > 1);
        if (town == null) return;
        string file = town.File, was = Now(link, file);
        Action save = () =>
        {
            p.Hit(EditorKey.Save); Wait(p);
            if (p.Sees("Run this game's rules?")) { p.Press("Trust them and save"); Wait(p); }
        };
        e.Go(town); Wait(p);
        That(p.Sees("Its own look") && p.Sees("Tile " + town.Node["paint"].Members[0].Key) && p.Sees("Units*"), "a town: " + p.All());
        Picture(p, game, "19-town");

        // Only a tile that is the same to touch can stand for another.
        string from = town.Node["paint"].Members[0].Key, to = town.Node["paint"].Members[0].Value.Text;
        var others = e.Data.Records(e.Data.TypeOf("tile")).Where(r => r.Key != to).ToList();
        var alike = others.Last(r => e.Data.Choices(town, type.Fields.First(f => f.Key == "paint").Of, r.Type, from).Any(o => o.Is(r)));
        var not = others.First(r => r.Node["shape"] != null && r.Node["shape"].Text != alike.Node["shape"].Text);
        p.Press("Tile " + to + "*"); Wait(p);
        Picture(p, game, "19-look");
        p.Type(not.Key); Wait(p);
        That(p.Every(not.Key).Count() == 1, "only what was typed, and not " + not.Key + ": " + p.All());
        p.Type(alike.Key); p.Hit(EditorKey.Enter); Wait(p);
        Same(Of(e, "paint", from), alike.Key, "but " + alike.Key);
        save();
        string[] had = was.Split('\n'), now = Now(link, file).Split('\n');
        That(p.Sees("Saved *") && now.Length == had.Length && now.Except(had).Single().Contains(alike.Key), "one line of the file is different: " + p.All());

        // One more goes by a tile, and is that one until another is picked.
        p.Reach("+ Add", p.Find("Its own look"));
        p.Press("+ Add"); Wait(p);
        var some = e.Data.Records(e.Data.TypeOf("tile")).First(r => r.Node["shape"]?.Text == "block" && e.Record.Node["paint"][r.Key] == null);
        var none = e.Data.Records(e.Data.TypeOf("tile")).First(r => r.Node["shape"] == null);
        p.Type(none.Key); Wait(p);
        That(p.Every(none.Key).Count() == 1, "none for what nobody can stand on: " + p.All());
        p.Type(some.Key); p.Hit(EditorKey.Enter); Wait(p);
        Same(Of(e, "paint", some.Key), some.Key, "itself at first");
        Picture(p, game, "19-one-more");
        p.Press("Undo"); Wait(p);

        // At war with every other town, until it says with whom.
        p.Reach("+ At war with", p.Find("Units (*"));
        p.Press("+ At war with"); Wait(p);
        That(e.Record.Node["enemies"].Members.Count == 0, "with none now: " + p.All());
        Picture(p, game, "19-at-peace");
    }

    /// What all towns go by: saved ones find what was asked for before, so that stays.
    static void TownRules(Link link, string game)
    {
        var e = new EditorScreen(link);
        var p = Window(e, link);
        var type = e.Data.TypeOf("town-rules");
        var rules = e.Data.Records(type).FirstOrDefault(r => e.Data.Locked(r) == null && r.Node["former"]?.Members.Count > 0 && r.Node["order"].Members.Count > 2);
        if (rules == null) return;
        string file = rules.File, was = Now(link, file);
        int olds = rules.Node["former"].Members.Count, last = rules.Node["order"].Members.Count - 1;
        Func<JsonNode, string> row = list => string.Join(" ", list.Members.Select(m => m.Value.Text));
        string order = row(rules.Node["order"]);
        e.Go(rules); Wait(p);
        That(p.Sees("What a town builds, in turn (" + (last + 1) + ")"), "the rules of towns: " + p.All());
        Picture(p, game, "20-town-rules");
        var form = p.Find("Hall");
        p.Reach("Orders from before (" + olds + ")", form);
        p.Press("+ Add"); Wait(p);
        Same(row(e.Record.Node["order"]), order + " hall", "one more at the end");
        p.Reach("Orders from before (" + olds + ")", form);
        p.Press(p.Beside("#" + (last + 2), "* ▼")[0]); Wait(p);
        p.Type("farm"); p.Hit(EditorKey.Enter); Wait(p);
        Same(row(e.Record.Node["order"]), order + " farm", "of what was picked");

        // The old one has to go to the others, and one press puts it there.
        string put = "Add it as it was to \"Orders from before\"";
        That(e.Data.Problems().Single().Path.Single() == "order", "one thing is wrong: " + string.Join("; ", e.Data.Problems().Select(x => string.Join("/", x.Path) + " " + x.Text)));
        p.Reach(put, form);
        Picture(p, game, "20-order-owed");
        p.Press(put); Wait(p);
        That(!p.Sees(put) && !e.Data.Problems().Any() && e.Record.Node["former"].Members.Count == olds + 1, "it is there");
        Same(row(e.Record.Node["former"].Members[olds].Value), order, "as it was");
        // Those before it can't be changed or taken out, and the new one can.
        That(e.Data.Locked(e.Record, new[] { "former", "0", "0" }) != null && e.Data.Locked(e.Record, new[] { "former", olds.ToString(), "0" }) == null, "what is held");
        p.Reach("Orders from before (" + (olds + 1) + ")", form); p.Roll(form.X, form.Y, 500); Wait(p);
        Picture(p, game, "20-former");
        p.Hit(EditorKey.Save); Wait(p);
        if (p.Sees("Run this game's rules?")) { p.Press("Trust them and save"); Wait(p); }
        That(p.Sees("Saved *"), "it is saved: " + p.All());
        var now = new JsonText(Now(link, file)).Root["towns"];
        Same(row(now["order"]) + ", " + row(now["former"].Members[olds].Value), order + " farm, " + order, "in the file");
        string[] had = was.Split('\n'), has = Now(link, file).Split('\n');
        That(has.Except(had).Count() <= 3 && had.Except(has).Count() <= 2, "and little else is different: " + string.Join("\n", has.Except(had)));
        // From then on that one stays, too.
        That(e.Data.Locked(e.Record, new[] { "former", olds.ToString(), "0" }) != null, "what was saved is held");

        // Farther apart, no town is where it was. That is saved only by who says that they may go.
        string max = Of(e, "distance", "max"), further = (double.Parse(max, System.Globalization.CultureInfo.InvariantCulture) + 1).ToString(System.Globalization.CultureInfo.InvariantCulture);
        was = Now(link, file);
        e.Data.Set(e.Record, new[] { "distance", "max" }, further); Wait(p);
        p.Hit(EditorKey.Save); Wait(p);
        That(p.Sees("Saved rooms may lose their towns") && p.Sees("With this, * founded anew, and lose* Nothing is saved until you say so."), "it asks first: " + p.All());
        Picture(p, game, "20-towns-lost");
        p.Press("Cancel"); Wait(p);
        That(!p.Sees("Saved rooms may*") && p.Sees("Not saved.") && Now(link, file) == was && e.Data.Changed, "and leaves the file as it was");
        p.Hit(EditorKey.Save); Wait(p);
        p.Press("Save anyway"); Wait(p);
        That(p.Sees("Saved *") && Now(link, file).Split('\n').Except(was.Split('\n')).Single().Contains(further), "it is saved: " + p.All());
    }

    /// A first camp, in a game that has none, and a first creature that an item can call.
    static string Spots(JsonNode list) => string.Join(" ", list.Members.Select(m => m.Value["x"].Text + "," + m.Value["z"].Text));
    /// The middle of a cell in the picture of a structure, by its cells from its middle, and how large one is.
    static Box Spot(Page p, string radius, int x, int z)
    {
        var land = p.Fills(StaticVoid.Authoring.Look.Raised, "From above, north is up*", p.Sees("Used by *") ? "Used by *" : "Nothing in the data uses it").Where(b => Math.Abs(b.W - b.H) < 1 && b.W > 60).OrderBy(b => b.Y).First();
        float k = land.W / (2 * int.Parse(radius) + 1);
        return new Box(land.X + land.W / 2 + x * k, land.Y + land.H / 2 - z * k, k, k);
    }
    // Where a camp's creatures come, picked on a picture of what it stands on.
    static void Mustered(Page p, EditorScreen e, string game)
    {
        string radius = e.Data.Records(e.Data.TypeOf("structure")).First(s => s.Title == Of(e, "structure")).Node["radius"].Text;
        int most = int.Parse(radius);
        That(most >= 1, "there is room for more than one");
        Func<string> spots = () => Spots(e.Record.Node["muster"]);
        Func<int, int, Box> at = (x, z) => Spot(p, radius, x, z);
        Action<int, int> press = (x, z) => { p.Press(at(x, z).X, at(x, z).Y); Wait(p); };
        Action<int, int, float, float> drag = (x, z, dx, dz) => { var c = at(x, z); p.Drag(c.X, c.Y, dx * c.W, -dz * c.W); Wait(p); };
        Same(spots(), "0,0", "one to begin with");
        That(p.Sees("Press a cell for one more, or drag one to another.*"), "how: " + p.All());
        press(most, 1);
        Same(spots(), "0,0 " + most + ",1", "one more, where it was pressed");
        That(p.Sees("#2: " + most + " east, 1 north"), "and marked: " + p.All());
        press(0, 0);
        That(spots() == "0,0 " + most + ",1" && p.Sees("#1: 0 east, 0 north"), "one that is there is marked: " + p.All());
        drag(most, 1, -most - 1, -2);
        Same(spots(), "0,0 -1,-1", "dragged to another cell");
        That(p.Sees("#2: 1 west, 1 south"), "where that is: " + p.All());
        p.Press("Undo"); Wait(p);
        Same(spots(), "0,0 " + most + ",1", "which is one change");
        p.Press("Redo"); Wait(p);
        drag(-1, -1, 1, 1);
        That(spots() != "0,0 0,0", "none on another: " + spots());
        while (spots() != "0,0 -1,-1") { p.Press("Undo"); Wait(p); }
        drag(-1, -1, 40, -40);
        Same(spots(), "0,0 " + most + ",-" + most, "as far as it goes, and no further");
        p.Press("Undo"); Wait(p);
        press(-1, 1);
        Same(spots(), "0,0 -1,-1 -1,1", "a third");
        Picture(p, game, "21-muster");
        p.Press("Take out"); Wait(p);
        Same(spots(), "0,0 -1,-1", "and out again");
        // The last one stays, as one is needed.
        e.TakeOut(new[] { "muster", "1" }); Wait(p);
        press(0, 0);
        p.Press("Take out"); Wait(p);
        Same(spots(), "0,0", "one is needed");
        p.Press("Undo"); Wait(p);
        Same(spots(), "0,0 -1,-1", "both again");
    }
    static void Camps(Link link, string game)
    {
        var e = new EditorScreen(link);
        var p = Window(e, link);
        var camp = e.Data.TypeOf("camp");
        var all = e.Data.Records(camp);
        Action save = () => { p.Hit(EditorKey.Save); Wait(p); if (p.Sees("Run this game's rules?")) { p.Press("Trust them and save"); Wait(p); } };
        if (all.Count > 0 || !e.Data.CanMake(camp)) return;
        string file = e.Data.Records(e.Data.TypeOf("world-settings"))[0].File, was = Now(link, file);
        p.Press(camp.Label);
        p.Press("New camp", 1); Wait(p);
        var form = p.Find("Stands on");
        // It stands where one can, and only who comes is left to say, and what they hold in a game without items.
        bool unarmed = !e.Data.Records(e.Data.TypeOf("item")).Any();
        Same(string.Join(" ", e.Data.Problems().Select(x => string.Join("/", x.Path))), "wave/0/creature" + (unarmed ? " wave/0/equipment" : ""), "what a new camp has yet to be told");
        That(Of(e, "every") == "60" && Of(e, "cap") == "4", "how often and how many, to begin with");
        Picture(p, game, "21-new-camp");
        Mustered(p, e, game);
        p.Reach("Who comes (1)", form); p.Press("#1", 1); Wait(p);
        Picture(p, game, "21-wave");
        Action<string> creature = name => { var at = p.Reach("Creature", form); p.Press(at.X + 200, at.Y + at.H / 2); p.Type(name); Wait(p); };
        creature("Wolf");
        That(p.Sees("This must be small letters*"), "not that: " + p.All());
        creature("wolf"); p.Hit(EditorKey.Enter); Wait(p);
        if (unarmed) { var at = p.Reach("Holds", form); p.Press(at.X + 200, at.Y + at.H / 2); p.Type("claws"); p.Hit(EditorKey.Enter); Wait(p); }
        Same(Of(e, "wave", "0", "creature") + " " + e.Data.Problems().Count(), "wolf 0", "who comes");
        save();
        if (!p.Sees("Saved *"))
        {
            // Nobody can fight in a game whose rules have nothing for it: the server says so, and nothing is written.
            That(p.Sees("*Camp new-camp: wolf needs the game's sweepHit, or equipment that shoots*"), "why not: " + p.All());
            Same(Now(link, file), was, "the file is as it was");
            Picture(p, game, "21-camp-refused");
            return;
        }
        var root = new JsonText(Now(link, file)).Root;
        Same(Spots(root["camps"].Members[0].Value["muster"]), "0,0 -1,-1", "where they come, in the file");
        Same(root["camps"].Members.Count + root["camps"].Members[0].Value["wave"].Members[0].Value["creature"].Text, "1wolf", "in the file");
        // Nothing that was there is gone or moved.
        string[] had = was.Split('\n'), has = Now(link, file).Split('\n');
        That(had.Except(has).Count() <= 1, "the rest stays: " + string.Join("\n", had.Except(has)));

        // Another stands elsewhere, and of the structures only those are offered that one can stand on.
        p.Press("New camp"); Wait(p);
        string first = root["camps"].Members[0].Value["structure"].Text, second = Of(e, "structure");
        That(second != first, "not on the same");
        p.Reach("Stands on", form); p.Press(p.Beside("Stands on")[0]); Wait(p);
        That(p.Sees("clearing-b (*") && p.Sees("lodge (*") && !p.Sees("tree (*"), "where one can stand: " + p.All());
        Picture(p, game, "21-structures");
        p.Press(first + " (*"); Wait(p);
        That(p.Sees("Another camp stands on the same structure."), "one camp to a structure: " + p.All());
        p.Press("Undo"); Wait(p);
        p.Reach("#1", form); if (!p.Sees("How many")) { p.Press("#1", p.Every("#1").Count - 1); Wait(p); }
        creature("raider"); p.Hit(EditorKey.Enter); Wait(p);
        p.Reach("+ Fights", form); p.Press("+ Fights"); Wait(p);
        p.Reach("Fights (0)", form); p.Press("+ Add"); Wait(p);
        Same(Of(e, "enemies", "0"), "new-camp", "whom it fights: the other, not itself");
        Picture(p, game, "21-enemies");

        // It has to come within what it stands on. That only the server says, and nothing is written.
        was = Now(link, file);
        That(p.Sees("*Brown is a building."), "what stands there: " + p.All());
        e.Data.Set(e.Record, new[] { "muster", "0", "x" }, "12"); Wait(p);
        That(p.Sees("One is not within the structure, and can't be saved like that.*"), "it says so before: " + p.All());
        Picture(p, game, "21-muster-outside");
        save();
        That(p.Sees("*new-camp2 has a muster cell outside its structure*") && Now(link, file) == was, "what the server says: " + p.All());
        p.Press("Undo"); Wait(p);
        save();
        That(p.Sees("Saved *"), "two camps: " + p.All());

        Same(new JsonText(Now(link, file)).Root["camps"].Members[1].Value["enemies"].Members[0].Value.Text, "new-camp", "and is so in the file");

        // Whom an item can call.
        p.Press("Called creature"); p.Press("New called creature", 1); Wait(p);
        Same(e.Record.Key, "new-called-creature", "a first one");
        creature("bear"); p.Hit(EditorKey.Enter); Wait(p);
        p.Press("+ Stays where it was put"); Wait(p);
        Picture(p, game, "21-called-creature");
        save();
        var called = new JsonText(Now(link, file)).Root["callings"].Members.Single().Value;
        Same(p.Sees("Saved *") + " " + called["creature"].Text, "True bear", "in the file: " + p.All());
    }

    /// The pieces of towns: what a tileset says of them, one of them drawn, and a way up.
    static void TownTiles(Link link, string game)
    {
        var e = new EditorScreen(link);
        var p = Window(e, link);
        Func<string, IReadOnlyList<ResourceRecord>> all = kind => e.Data.Records(e.Data.TypeOf(kind));
        var set = all("town-tileset").FirstOrDefault(r => e.Data.Locked(r) == null);
        if (set == null) return;
        string file = set.File, was = Now(link, file);
        e.Go(set); Wait(p);
        That(p.Sees("Ways through*") && p.Sees("Height of a storey") && p.Sees("Floor"), "a town tileset: " + p.All());
        Picture(p, game, "17-town-tileset");
        p.Press(set.Node["passable"].Members[0].Value.Text + "  *"); Wait(p);
        Picture(p, game, "17-ways-through");
        p.Hit(EditorKey.Escape); Wait(p);

        // One with somebody's place in it: drawn with it, and with all that its sides may meet.
        var tile = all("town-tile").Where(r => r.Node["rows"] != null).OrderByDescending(r => r.Node["sockets"].Members.Max(m => m.Value.Text.Length)).FirstOrDefault(r => r.Node["stations"] != null);
        if (tile != null)
        {
            e.Go(tile); Wait(p);
            string place = tile.Node["stations"].Members[0].Value["kind"].Text, side = tile.Node["sockets"].Members.Select(m => m.Value.Text).OrderByDescending(t => t.Length).First();
            That(p.Sees("From above, north is up") && p.Sees(place) && p.Sees(side.Split('|').Last()), "a town tile: " + p.All());
            Picture(p, game, "17-town-tile");
            e.Data.Set(e.Record, new[] { "weight" }, "3"); Wait(p);
            p.Hit(EditorKey.Save); Wait(p);
            if (p.Sees("Run this game's rules?")) { p.Press("Trust them and save"); Wait(p); }
            string[] had = was.Split('\n'), now = Now(link, file).Split('\n');
            That(p.Sees("Saved *") && now.Except(had).Single().Trim() == "\"weight\": 3," && now.Length == had.Length + 1, "one more line in the file: " + p.All());
            File.WriteAllText(link.Root + "/" + file, was);
            e = new EditorScreen(link);
            p = Window(e, link);
        }

        // Up from what can be turned only.
        e.Go(all("town-link").First()); Wait(p);
        That(p.Sees("Lower end") && p.Sees("Upper end"), "a way up: " + p.All());
        Picture(p, game, "17-town-link");
        p.Press("Town tile " + Of(e, "foot") + "*"); Wait(p);
        var not = all("town-tile").First(r => r.Node["rotate"] == null || r.Node["rotate"].Text != "true");
        var from = p.Find("Search *");
        That(!p.Every(not.Key).Any(b => b.X >= from.X), "without " + not.Key + ": " + p.All());
        Picture(p, game, "17-lower-end");
        p.Hit(EditorKey.Escape); Wait(p);
        string flat = not.HomePath.SequenceEqual(e.Record.HomePath) ? not.Key : null;
        if (flat != null)
        {
            e.Data.Set(e.Record, new[] { "foot" }, "\"" + flat + "\""); Wait(p);
            That(p.Sees("*This must be a tile that can be turned.*"), "or it is said: " + p.All());
            Picture(p, game, "17-not-turned");
            e.Data.Undo(); Wait(p);
        }
    }
    /// What stands along the sides of those: painted a side at a time, over what is there, above it and where nothing was.
    static void Walls(Link link, string game)
    {
        var e = new EditorScreen(link);
        var p = Window(e, link);
        Func<ResourceRecord> pattern = () => e.Data.Records(e.Data.TypeOf("town-wall-pattern")).FirstOrDefault(r => e.Data.Locked(r) == null && r.Node.Members.Count > 1);
        var wall = pattern();
        if (wall == null) return;
        string file = wall.File, was = Now(link, file), side = wall.Node.Members[0].Key;
        int size = int.Parse(wall.Home["tileSize"].Text), storey = int.Parse(wall.Home["storeyHeight"].Text);
        Func<int, int, string> at = (i, j) => { var column = e.Record.Node[side].Members[i].Value; return j < column.Members.Count ? column.Members[j].Value.Text : ""; };
        e.Go(wall); Wait(p);
        That(p.Sees("One side of a tile from outside*") && p.Sees(side) && p.Sees("*Pick a block*next storey begins.") && p.Every(size + " columns, painted in the picture").Count > 0, "a wall: " + p.All());
        Picture(p, game, "18-wall");

        // What there is to paint with is in one line, just above the button for another.
        string low = at(0, 0), other = wall.Node.Members.SelectMany(m => m.Value.Members).SelectMany(c => c.Value.Members).Select(v => v.Value.Text).First(t => t != low && t != "0");
        Func<string, List<Box>> pots = key => p.Every(key).Where(b => Math.Abs(p.Find("Another block…").Y - b.Y - 32) < 12 && b.X >= p.Find("One side of a tile*").X).ToList();
        Func<Box> corner = () => p.Every(at(0, 0)).Except(pots(at(0, 0))).Where(b => b.X > p.Find("One side of a tile*").X).OrderBy(b => b.X).ThenByDescending(b => b.Y).First();
        Box first = corner();
        p.Press(pots(other).Last()); Wait(p);
        p.Press(first); Wait(p);
        Same(at(0, 0), other, "one block of it");
        p.Hit(EditorKey.Save); Wait(p);
        if (p.Sees("Run this game's rules?")) { p.Press("Trust them and save"); Wait(p); }
        string[] had = was.Split('\n'), now = Now(link, file).Split('\n');
        That(p.Sees("Saved *") && now.Length == had.Length && now.Where((l, i) => l != had[i]).Count() == 1, "one line of the file: " + p.All());
        File.WriteAllText(link.Root + "/" + file, was);
        e = new EditorScreen(link);
        p = Window(e, link);
        e.Go(pattern()); Wait(p);
        first = corner();

        // Along the top of it in one go, which one undo takes back.
        string whole = e.Data.TextOf(file);
        float cell = first.Y - p.Every(at(0, 1)).Except(pots(at(0, 1))).Where(b => Math.Abs(b.X + b.W / 2 - first.X - first.W / 2) < 9 && b.Y < first.Y).Max(b => b.Y), x = first.X + first.W / 2, y = first.Y + first.H / 2;
        p.Press(pots(other).Last()); Wait(p);
        p.Drag(x, y - storey * cell, (size - 1) * cell, 0); Wait(p);
        Same(string.Join(" ", Enumerable.Range(0, size).Select(i => at(i, storey))), string.Join(" ", Enumerable.Repeat(other, size)), "one row more, above the next storey's floor");
        That(e.Data.Problems(e.Record).Count == 0, "which is right");
        Picture(p, game, "18-higher");
        p.Press(pots("×").Last()); Wait(p);
        p.Press(x, y - storey * cell); Wait(p);
        Same(e.Record.Node[side].Members[0].Value.Members.Count.ToString(), storey.ToString(), "nothing on top is no part of it");
        p.Press(x, y - cell); Wait(p);
        Same(at(0, 1) + " of " + e.Record.Node[side].Members[0].Value.Members.Count, "0 of " + storey, "a hole in it is");
        Picture(p, game, "18-hole");
        // Up to the top of the drawing: it is higher from then on, and not while it is painted.
        p.Press(pots(other).Last()); Wait(p);
        p.Drag(x, y - (storey + 1) * cell, 2 * cell, 0); Wait(p);
        Same(string.Join(" ", Enumerable.Range(0, 3).Select(i => e.Record.Node[side].Members[i].Value.Members.Count)), string.Join(" ", Enumerable.Repeat(storey + 2, 3)), "as high as the drawing was");
        Picture(p, game, "18-highest");
        for (int i = 0; i < 4; i++) e.Data.Undo();
        Wait(p);
        Same(e.Data.TextOf(file), whole, "four times back");

        // Along a side that has nothing yet.
        string free = p.All().Split(new[] { " | " }, StringSplitOptions.None).FirstOrDefault(t => t.StartsWith("+ ") && e.Data.KeysLeft(e.Record, e.Record.Type.Body.Keys, e.Record.Node).Contains(t.Substring(2)));
        if (free != null)
        {
            p.Press(free); Wait(p);
            That(p.Sees("Nothing stands there yet.*"), "nothing there: " + p.All());
            p.Press(pots(other).Last()); Wait(p);
            p.Press(x, y - cell); Wait(p);
            var made = e.Record.Node[free.Substring(2)];
            That(made != null && made.Members.Count == size && e.Data.Problems(e.Record).Count == 0, "a new side: " + p.All());
            Picture(p, game, "18-new-side");
            e.Data.Undo(); Wait(p);
            p.Press(side); Wait(p);
        }

        // With any block there is, and with none that isn't one.
        p.Press("Another block…"); Wait(p);
        var blocks = e.Data.Choices(e.Record, e.Record.Type.Body.Of.Of.Of, e.Data.TypeOf("tile"));
        Picture(p, game, "18-another");
        var one = blocks.First(b => b.Key != low && b.Key != other);
        p.Type(one.Key); p.Hit(EditorKey.Enter); Wait(p);
        p.Press(x, y); Wait(p);
        That(blocks.Any(b => b.Key == at(0, 0)) && at(0, 0) != low, "another block: " + at(0, 0));
        e.Data.Undo(); Wait(p);
        // What is wrong in it is said beside its name, with where.
        e.Data.Set(e.Record, new[] { side, "1", "0" }, "987654"); Wait(p);
        That(p.Sees("Column 2: There is no tile 987654."), "a block that isn't there: " + p.All());
        Picture(p, game, "18-no-such-block");
        e.Data.Undo(); Wait(p);
        Same(Now(link, file), was, "and nothing is saved by looking");
    }
    static void Units(Link link, string game)
    {
        var e = new EditorScreen(link);
        var p = Window(e, link);
        var unit = e.Data.Records(e.Data.TypeOf("town-unit")).FirstOrDefault(r => e.Data.Locked(r) == null && r.Node["gear"]?.Members[0].Value["head"] != null && r.Node["role"].Text == "soldier");
        if (unit == null) return;
        int nth = e.Data.Records(unit.Type).ToList().FindIndex(r => r.Is(unit));
        string file = unit.File, was = Now(link, file);
        Action save = () =>
        {
            p.Hit(EditorKey.Save); Wait(p);
            if (p.Sees("Run this game's rules?")) { p.Press("Trust them and save"); Wait(p); }
        };
        e.Go(unit); Wait(p);
        That(p.Sees("What it does") && p.Sees("Trained at") && p.Sees("Defends and raids*") && p.Sees("Comes with (*"), "somebody of a town: " + p.All());
        Picture(p, game, "14-unit");

        // A set of gear goes by the places it is in, and what is free is there to add.
        p.Press("#1"); Wait(p);
        p.Reach("+ Ring (*Right)", p.Find("#1"));
        Picture(p, game, "14-gear");
        string slot = e.Data.Records(e.Data.TypeOf("equipment-slot")).First(s => unit.Node["gear"].Members[0].Value[s.Key] != null && s.Key == "head").Title;
        That(p.Sees("Main hand") && p.Sees(slot) && p.Sees("+ Ring (*Left)") && p.Sees("+ Ring (*Right)"), "the places: " + p.All());
        Picture(p, game, "14-gear");
        string hat = Of(e, "gear", "0", "head"), club = e.Data.Records(e.Data.TypeOf("item")).First(i => i.Key == "sword").Key;
        // Until the rules have run, nobody knows that a sword doesn't go there.
        e.Data.Takes = null;
        p.Press(p.Beside(slot)[0]);
        p.Type("sword"); p.Hit(EditorKey.Enter);
        Same(Of(e, "gear", "0", "head"), club, "a sword on a head");
        That(e.Data.Problems(e.Record).Count == 0, "which only the rules can tell");
        save();
        That(p.Sees("*has gear that doesn't fit: sword in head") && Now(link, file) == was, "so nothing is saved: " + p.All());
        Picture(p, game, "14-misfit");
        while (e.Data.CanUndo != null) e.Data.Undo();
        Wait(p);
        Same(Of(e, "gear", "0", "head"), hat, "its own hat again");

        // Taken off, and put on again from the chip for it.
        e.Data.Remove(e.Record, new[] { "gear", "0", "head" }); Wait(p);
        That(p.Sees("+ " + slot), "a place that is free: " + p.All());
        p.Press("+ " + slot);
        That(Of(e, "gear", "0", "head") != null, "something in it again");
        while (e.Data.CanUndo != null) e.Data.Undo();
        Wait(p);

        // One less of the gear, saved.
        e.Data.Remove(e.Record, new[] { "gear", "0", "head" }); Wait(p);
        save();
        That(p.Sees("Saved *"), "saved: " + p.All());
        string[] a = was.Split('\n'), b = Now(link, file).Split('\n');
        That(a.Length == b.Length && Enumerable.Range(0, a.Length).Count(i => a[i] != b[i]) == 1, "one line of the file");
        File.WriteAllText(link.Root + "/" + file, was);

        // From that check on it is known what goes where, and also the next time that the game is opened.
        That(e.Data.Takes != null && e.Data.Takes["head"].Contains(hat) && !e.Data.Takes["head"].Contains(club), "what goes on a head");
        e = new EditorScreen(link);
        p = Window(e, link);
        That(e.Data.Takes != null && e.Data.Takes["head"].Contains(hat) && !e.Data.Takes["head"].Contains(club), "and still when it is opened again");
        unit = e.Data.Records(e.Data.TypeOf("town-unit"))[nth];
        e.Go(unit); Wait(p);
        p.Press("#1"); Wait(p);
        p.Reach("+ Off hand", p.Find("#1"));
        p.Press(p.Beside(slot)[0]);
        p.Type("sword"); Wait(p);
        Picture(p, game, "14-goes");
        That(p.Sees("doesn't go there") && p.Sees("The game's rules don't let this item go there."), "a sword doesn't, and it says why: " + p.All());
        p.Hit(EditorKey.Enter); Wait(p);
        Same(Of(e, "gear", "0", "head"), hat, "so it can't be had");
        p.Hit(EditorKey.Escape); Wait(p);
        p.Press(p.Beside(slot)[0]); Wait(p);
        That(e.Data.Takes["head"].Where(i => e.Data.Find("item", i) != null).All(i => p.Sees("*(" + i + ")") || p.Sees(i)), "those that go there come first: " + p.All());
        Picture(p, game, "14-first");
        p.Hit(EditorKey.Escape); Wait(p);
        e.Data.Remove(e.Record, new[] { "gear", "0", "head" }); Wait(p);
        p.Press("+ " + slot);
        That(e.Data.Takes["head"].Contains(Of(e, "gear", "0", "head")), "one more is something that goes there");
        while (e.Data.CanUndo != null) e.Data.Undo();
        Wait(p);

        // What somebody can't start without, by the names of the same places. No game here says so yet.
        e.Go(e.Data.Again(unit)); Wait(p);
        e.Data.Set(e.Record, new[] { "kit" }, "[{\"kit0.mainHand\": \"" + club + "\", \"head\": \"" + hat + "\"}]"); Wait(p);
        e.Data.Set(e.Record, new[] { "least" }, "[\"kit0.mainHand\"]"); Wait(p);
        p.Reach("Main hand  ▼", p.Find("What it does"));
        That(!p.Sees("*Kit0*"), "hands by their names: " + p.All());
        Picture(p, game, "14-least");
    }
    static void Studies(Link link, string game)
    {
        var e = new EditorScreen(link);
        var p = Window(e, link);
        var all = e.Data.Records(e.Data.TypeOf("study")).Where(r => e.Data.Locked(r) == null).ToList();
        if (all.Count == 0) return;
        string file = all[0].File, was = Now(link, file);
        Action save = () =>
        {
            p.Hit(EditorKey.Save); Wait(p);
            if (p.Sees("Run this game's rules?")) { p.Press("Trust them and save"); Wait(p); }
        };
        var study = all[0];
        var town = e.Data.HomeOf(study);
        e.Go(study); Wait(p);
        That(p.Sees("Studied at") && p.Sees("For whom (*") && p.Sees("Cost") && p.Sees(file + ", in " + town.Name), "a study of a town: " + p.All());
        Picture(p, game, "13-study");
        // Its name stays, also where another town has a study of that name, and one that is made since doesn't free it.
        const string stays = "This stays: nothing here can tell what goes by it.";
        var shared = all.FirstOrDefault(r => all.Count(o => o.Key == r.Key) > 1) ?? study;
        e.Go(shared); Wait(p);
        That(p.Sees(stays), "the name of a study that the game has: " + p.All());
        Picture(p, game, "13-study-name");
        p.Press("Duplicate"); Wait(p);
        That(!p.Sees(stays), "that of a new one can be another: " + p.All());
        p.Press(p.Beside("Name")[0]);
        p.Type(shared.Key); p.Hit(EditorKey.Enter); Wait(p);
        That(e.Record.Key == shared.Key && !p.Sees(stays), "also once it is that of one that was there: " + p.All());
        e.Go(e.Data.Records(shared.Type).First(r => r.Is(shared))); Wait(p);
        That(p.Sees(stays), "which stays: " + p.All());
        while (e.Data.Changed) e.Data.Undo();
        e.Go(study); Wait(p);
        // Those of its own town: that it trains, and that they call.
        var called = e.Data.In(town, e.Data.TypeOf("called-unit"));
        var other = e.Data.Records(e.Data.TypeOf("called-unit")).First(r => !called.Any(c => c.Is(r)));
        p.Press(p.Beside("#1")[0]);
        p.Type(called[0].Name);
        That(p.Sees(called[0].Name), "one that is called: " + p.All());
        Picture(p, game, "13-whom");
        p.Type(other.Name);
        That(p.Sees("Nothing has *"), "not that of another town: " + p.All());
        p.Type(called[0].Name); p.Hit(EditorKey.Enter);
        Same(Of(e, "units", "0"), called[0].Key, "for that one now");
        p.Press("Undo");
        That(!e.Data.Changed, "as it was");
        p.Reach("Takes", p.Find("#1"));
        p.Press(p.Beside("Takes")[0]);
        p.Type("47"); p.Hit(EditorKey.Enter);
        Same(Of(e, "seconds"), "47", "how long it takes");
        save();
        That(p.Sees("Saved *"), "saved: " + p.All());
        string[] a = was.Split('\n'), b = Now(link, file).Split('\n');
        That(a.Length == b.Length && Enumerable.Range(0, a.Length).Count(i => a[i] != b[i]) == 1, "one line of the file");

        // One more that nobody calls: only the server knows, and nothing is saved.
        string then = Now(link, file);
        e.Go(called[0]); Wait(p);
        That(p.Sees("Stays for") && p.Sees("Holds"), "one that is called: " + p.All());
        Picture(p, game, "13-called");
        p.Press("Duplicate"); Wait(p);
        Same(e.Record.Key, called[0].Key + "-copy", "another");
        save();
        That(p.Sees("*is called by nobody*") && Now(link, file) == then, "what the server says of it: " + p.All());
        Picture(p, game, "13-called-by-nobody");
        while (e.Data.CanUndo != null) e.Data.Undo();
        File.WriteAllText(link.Root + "/" + file, was);
    }
    /// Tiles for buildings: a first tileset, a sign of its own, and drawing with it.
    static void Buildings(Link link, string game)
    {
        var e = new EditorScreen(link);
        var p = Window(e, link);
        var set = e.Data.TypeOf("tileset");
        Func<List<ResourceRecord>> sets = () => e.Data.Records(set).ToList();
        int had = sets().Count;
        string file = e.Data.Records(e.Data.TypeOf("world-settings"))[0].File, was = Now(link, file);
        // What a game has already: a drawing over another, and what is placed by itself.
        var its = e.Data.Records(e.Data.TypeOf("tileset-tile")).Where(r => r.Node["over"] != null).ToList();
        if (its.Count > 0)
        {
            var tile = its.FirstOrDefault(r => r.Node["objects"] != null) ?? its[0];
            e.Go(tile); Wait(p);
            That(p.Sees("What hangs over that") && p.Sees("Part of"), "two drawings: " + p.All());
            Picture(p, game, "12-both");
            float side = p.Find("From above, north is up").X;
            p.Press(p.Every("What hangs over that").Last(b => b.X >= side)); Wait(p);
            Picture(p, game, "12-both-over");
            p.Press("Building tileset: *"); Wait(p);
            Picture(p, game, "12-lodge");
            That(!e.Data.Changed, "looking changes nothing");
        }
        p.Press(set.Label);
        p.Press("New " + set.Label.ToLowerInvariant(), had == 0 ? 1 : 0); Wait(p);
        That(e.Record.Type == set && p.Sees("Tiles (1)"), "a tileset with a tile: " + p.All());
        Picture(p, game, "12-tileset");
        // What its drawings are made of: a tile of the game by a letter.
        p.Press("+ What each sign stands for"); Wait(p);
        p.Press("+ Add", 0); Wait(p);
        That(e.Record.Node.At(new[] { "legend", "a" }) != null, "a sign: " + p.All());
        Picture(p, game, "12-tileset-sign");
        That(!e.Data.Problems(e.Record).Any(), "right as it is");

        // Its tile, and a drawing for that to begin with.
        p.Press("new-building-tile"); Wait(p);
        That(e.Record.Type.Id == "tileset-tile" && p.Sees("Part of") && p.Sees("North"), "its tile: " + p.All());
        Picture(p, game, "12-tile");
        p.Press("+ What stands on it"); Wait(p);
        That(p.Sees("4 by 4 cells, drawn in the picture") && p.Sees("From above, north is up"), "a drawing: " + p.All());
        var pots = p.Beside("×");
        That(pots.Count == 1, "its one sign beside nothing");
        // The drawing is between what each side shows, 16 cells.
        float from = p.Find("From above, north is up").X;
        int across = 4;
        Func<Func<int, int, Box>> cells = () =>
        {
            var sides = p.Every("wall").Where(b => b.X >= from).ToList();
            float top = sides.Min(b => b.Bottom), size = (sides.Max(b => b.Y) - top) / across, left = sides.Min(b => b.Right) + 6;
            return (x, row) => new Box(left + x * size, top + row * size, size, size);
        };
        var cell = cells();
        Func<string> drawing = () => string.Join("/", e.Record.Node["rows"].Members.Select(m => m.Value.Text));
        Same(drawing(), "..../..../..../....", "nothing yet");
        p.Press(p.Every("a").Last());
        That(p.Sees("a  *"), "what it is painted with: " + p.All());
        var one = cell(0, 0);
        // Along the north side, and then down the west.
        p.Drag(one.X + one.W / 2, one.Y + one.H / 2, one.W * 3, 0);
        Same(drawing(), "aaaa/..../..../....", "a wall in the north");
        p.Drag(one.X + one.W / 2, one.Y + one.H / 2, 0, one.H * 3);
        Same(drawing(), "aaaa/a.../a.../a...", "and in the west");
        p.Press("Undo");
        Same(drawing(), "aaaa/..../..../....", "one step each");
        p.Press("Redo");
        p.Press("×", p.Every("×").FindIndex(b => b.X >= from)); p.Press(cell(1, 0));
        Same(drawing(), "a.aa/a.../a.../a...", "and one cell taken out again");
        Picture(p, game, "12-tile-drawn");
        // The sign it is drawn with can't be taken away under it.
        p.Press("Building tileset: new-building-tileset"); Wait(p);
        That(e.Record.Type == set, "where it is a part of");
        Picture(p, game, "12-tileset-drawn");
        p.Hit(EditorKey.Save); Wait(p);
        if (p.Sees("Run this game's rules?")) { p.Press("Trust them and save"); Wait(p); }
        That(p.Sees("Saved *"), "saved: " + p.All());
        string then = Now(link, file);
        e = new EditorScreen(link);
        p = Window(e, link);
        That(sets().Count == had + 1, "it is there when it is opened again");
        var drawn = e.Data.In(sets().Last(), e.Data.TypeOf("tileset-tile")).Single();
        Same(string.Join("/", drawn.Node["rows"].Members.Select(m => m.Value.Text)), "a.aa/a.../a.../a...", "as it was drawn");
        // Larger tiles: what is wrong now is a drawing, which nobody touched.
        e.Go(sets().Last()); Wait(p);
        p.Press(p.Beside("Cells along each side*", "+")[0]);
        Same(Of(e, "tileSize"), "5", "larger");
        That(!e.Data.Problems(e.Record).Any(), "nothing wrong with the tileset itself");
        p.Hit(EditorKey.Save); Wait(p);
        That(e.Record.Key == "new-building-tile" && p.Sees("Not saved. Building tile new-building-tile: *"), "not saved, and there it is: " + p.All());
        Same(Now(link, file), then, "the file is as it was");
        Picture(p, game, "12-tile-larger");
        // One press in the drawing has it at the new size.
        across = 5;
        cell = cells();
        p.Press(p.Every("a").Last());
        p.Press(cell(4, 4));
        Same(string.Join("/", e.Record.Node["rows"].Members.Select(m => m.Value.Text)), "a.aa./a..../a..../a..../....a", "as large as it has to be");
        p.Hit(EditorKey.Save); Wait(p);
        if (p.Sees("Run this game's rules?")) { p.Press("Trust them and save"); Wait(p); }
        That(p.Sees("Saved *"), "saved now: " + p.All());
        File.WriteAllText(link.Root + "/" + file, was);
    }
    /// A key that was free until the world got a use for it: the save says so at
    /// the key, and takes both once there is another.
    static void Elsewhere(Link link, string game)
    {
        var e = new EditorScreen(link);
        var p = Window(e, link);
        var kind = e.Data.TypeOf("key-binding");
        var world = e.Data.Records(e.Data.TypeOf("world-settings"))[0];
        if (e.Data.Records(kind).Count == 0 || world.Node.At(new[] { "terrain", "profile" }) != null) return;
        var key = e.Data.Records(kind).FirstOrDefault(r => r.Key == "inventory") ?? e.Data.Records(kind)[0];
        string[] files = { key.File, world.File }, was = files.Select(f => Now(link, f)).ToArray();
        Action save = () =>
        {
            p.Hit(EditorKey.Save); Wait(p);
            if (p.Sees("Run this game's rules?")) { p.Press("Trust them and save"); Wait(p); }
        };
        e.Data.Set(key, new[] { "key" }, "\"O\"");
        save();
        That(p.Sees("Saved *"), "O is free: " + p.All());
        e.Go(e.Data.Again(world));
        e.Data.Set(e.Data.Again(world), new[] { "terrain", "profile" }, "{\"name\": \"coast-to-summit\", \"version\": 1, \"view\": {\"default\": 0, \"max\": 256}}");
        save();
        That(p.Sees("Not saved. *\"Showing the view distance\" has this key already*") && e.Record != null && e.Record.Is(key), "not any more, and here is the key: " + p.All());
        Same(Now(link, world.File), was[1], "nothing was saved");
        Picture(p, game, "11-key-from-elsewhere");
        e.Data.Set(e.Record, new[] { "key" }, "\"I\"");
        save();
        That(p.Sees("Saved *") && Now(link, world.File) != was[1], "both together: " + p.All());
        for (int i = 0; i < files.Length; i++) File.WriteAllText(link.Root + "/" + files[i], was[i]);
    }
    /// A new tile and a structure that shows it, in one save: neither file has
    /// what the other needs until both are written.
    static void Together(Link link, string game)
    {
        var e = new EditorScreen(link);
        var p = Window(e, link);
        var shows = e.Data.Records(e.Data.TypeOf("structure")).FirstOrDefault(r => e.Data.Locked(r) == null && r.Node["object"] != null && e.Data.Locked(e.Data.Find("tile", r.Node["object"].Text)) == null);
        if (shows == null) return;
        var tile = e.Data.Find("tile", shows.Node["object"].Text);
        string[] files = { tile.File, shows.File }, was = files.Select(f => Now(link, f)).ToArray();
        Find(e, p, tile);
        p.Press("Duplicate");
        string key = e.Record.Key;
        That(e.Record.Type.Id == "tile" && key != tile.Key, "a tile of its own: " + p.All());
        e.Data.Set(shows, new[] { "object" }, key);
        p.Hit(EditorKey.Save); Wait(p);
        if (p.Sees("Run this game's rules?")) { p.Press("Trust them and save"); Wait(p); }
        That(p.Sees("Saved *") && !e.Data.Changed, "both are saved together: " + p.All());
        That(files.Select((f, i) => Now(link, f) != was[i]).All(x => x), "both files have it");
        e = new EditorScreen(link); Window(e, link);
        That(e.Data.Find("tile", key) != null && e.Data.Find("structure", shows.Key).Node["object"].Text == key && e.Data.Problems().Count == 0, "and are there when it is opened again");
        for (int i = 0; i < files.Length; i++) File.WriteAllText(link.Root + "/" + files[i], was[i]);
    }
    static string Of(ResourceRecord r, params string[] path) => r.Node.At(path)?.Text ?? "0";

    /// Something else writes the file while it is open here.
    static void Meanwhile(Link link, string game, string tile)
    {
        var e = new EditorScreen(link);
        var p = Window(e, link);
        var r = e.Data.Find("tile", tile.Split(' ')[0]);
        Find(e, p, r);
        p.Press(p.Beside("How high it is*", "+")[0]);
        That(e.Data.Changed, "changed here");
        string theirs = Now(link, r.File) + "\n";
        File.WriteAllText(link.Root + "/" + r.File, theirs);
        p.Press("Save");
        Wait(p);
        if (p.Sees("Run this game's rules?")) { p.Press("Trust them and save"); Wait(p); }
        That(p.Sees("The files were changed by something else"), "it says so: " + p.All());
        Picture(p, game, "9-meanwhile");
        Same(Now(link, r.File), theirs, "theirs stays");
        p.Press("Open again");
        Wait(p);
        That(!e.Data.Changed && e.Data.TextOf(r.File) == theirs, "and is what is open now");
    }

    /// Started without a game: it asks which. One that was opened lately, one
    /// that is found by its path or by going to it, and what is no game.
    static void Choosing(Link link, string game, string root, string copy, string home)
    {
        var e = new EditorScreen(link);
        var p = Window(e, link);
        Wait(p); Wait(p);
        That(e.Data == null && p.Sees("Static Void") && p.Sees("Load") && p.Sees("Edit") && !p.Sees("Back to *"), "it asks for a game, and what to do with it: " + p.All());
        That(p.Sees("today") && p.Sees("A copy that was made to work on") && p.Sees("Goes on with this copy.*"), "the copy that was open last is there, and picked: " + p.All());
        That(p.Sees("Games can't be loaded from here."), "started for a browser, it only edits");
        p.Press("Load");
        That(!p.Sees("Loading…"), "and doesn't try to: " + p.All());
        Picture(p, game, "a-start");
        // Where the games are can be said by hand. What isn't there is said too.
        Action<string> go = path => { p.Hit(EditorKey.Find); p.Type(path); p.Hit(EditorKey.Enter); Wait(p); Wait(p); };
        foreach (var wrong in new[] {
            (path: root + "/nowhere", says: "There is no folder at *"), ("games/mine", "Give the whole path of the folder, such as *"),
            (root + "/" + Directory.GetFiles(root, "*.json", SearchOption.AllDirectories)[0].Substring(root.Length + 1), "* is a file. *"),
            (Path.GetDirectoryName(root), "There is no game in this folder.") })
        {
            go(wrong.path);
            That(p.Sees(wrong.says), wrong.path + ": " + p.All());
            p.Press("Edit"); Wait(p);
            That(e.Data == null && p.Sees(wrong.says), wrong.path + " isn't opened: " + p.All());
        }
        go(root + "/nowhere");
        Picture(p, game, "a-missing");
        // By going through the folders, where the computer has no window for that.
        string above = Path.GetDirectoryName(root);
        go(above);
        That(!p.Sees("There is no folder at *"), "a right path after a wrong one: " + p.All());
        p.Press("Look for a folder…");
        That(p.Sees("Folders") && !p.Sees("Opened lately"), "the folders there: " + p.All());
        p.Press("Up"); Wait(p);
        for (int i = 0; i < 40 && !p.Sees(Path.GetFileName(above)); i++) p.Roll(p.Width * .5f, 500, 90);
        p.Press(Path.GetFileName(above)); Wait(p);
        var list = p.Find("Folders");
        p.Press(p.Reach(game, new Box(list.X + 200, 500, 1, 1))); Wait(p);
        string name = File.Exists(root + "/static-void.json") && new JsonText(File.ReadAllText(root + "/static-void.json")).Root["name"] is JsonNode n ? n.Text : null;
        That((name == null || p.Sees(name)) && p.Sees("Work on a copy") && p.Sees("Change the game itself"), "it is a game, and picked: " + p.All());
        That(p.Sees("The copy gets a folder of its own, and the game stays as it is."), "a copy, unless said otherwise");
        p.Press("Change the game itself");
        That(p.Sees("Saves go to the game's own files. What they were before is kept."), "it says what that means: " + p.All());
        Picture(p, game, "a-found");
        p.Press("Close the folders");
        That(p.Sees("Opened lately"), "the list again");
        // Pasted, and pressed at once: it is looked at first, and then a copy, as nothing else was said of this one.
        p.Hit(EditorKey.Find); p.Type("\"" + root + "\"");
        That(e.Data == null && link.Ask("/game", null).Contains("none"), "nothing is open until it is said how");
        p.Press("Edit");
        That(p.Sees("Looking…"), "it says what it does: " + p.All());
        Wait(p); Wait(p);
        That(e.Data != null && p.Sees("You're working on a copy.*") && p.Sees("Copy in *"), "a copy of it is open: " + p.All());
        string made = Directory.GetDirectories(Path.Combine(home, "copies")).Single();
        That(File.Exists(Path.Combine(made, e.Data.Records(e.Data.TypeOf("tile"))[0].File)), "in a folder of its own");
        // Something is changed, and another game picked after all: the one that was given by its path at first.
        var tile = e.Data.Records(e.Data.TypeOf("tile")).First(r => e.Data.Locked(r) == null);
        Find(e, p, tile);
        p.Press("Duplicate");
        That(e.Data.Changed, "changed");
        var data = e.Data;
        p.Press("Games");
        That(p.Sees("Choose another game?"), "it asks first");
        p.Press("Cancel");
        p.Press("Games");
        p.Press("Choose another"); Wait(p); Wait(p);
        That(p.Sees("Back to *") && p.Sees("Opened lately"), "to pick from again: " + p.All());
        p.Press(p.Find("Back to *"));
        That(e.Data == data && data.Changed && p.Sees("1 change"), "and back to what was being done");
        p.Press("Games"); p.Press("Choose another"); Wait(p); Wait(p);
        p.Hit(EditorKey.Down); p.Hit(EditorKey.Down); Wait(p);
        That(p.Sees("Goes on with this copy.*"), "the older copy, by the keys: " + p.All());
        Picture(p, game, "a-again");
        p.Press("Edit");
        Wait(p); Wait(p);
        That(e.Data != data && !e.Data.Changed && p.Sees("No changes"), "the other game is open: " + p.All());
        // What is saved goes to the game that is shown, though another window has another one open.
        link.Ask("/open", HostMessages.Taking(made, false));
        tile = e.Data.Records(e.Data.TypeOf("tile")).First(r => e.Data.Locked(r) == null);
        Find(e, p, tile);
        p.Press("Duplicate");
        string there = File.ReadAllText(made + "/" + tile.File);
        p.Hit(EditorKey.Save); Wait(p);
        That(p.Sees("Run this game's rules?"), "the rules of a game are asked about again when it is opened again: " + p.All());
        p.Press("Trust them and save"); Wait(p);
        That(p.Sees("Saved *") && File.ReadAllText(copy + "/" + tile.File) == e.Data.TextOf(tile.File) && File.ReadAllText(made + "/" + tile.File) == there, "saved where it belongs: " + p.All());
        // One is taken off the list, and its folder stays.
        p.Press("Games"); Wait(p); Wait(p);
        int before = Recent(link);
        p.Press("Take off the list"); Wait(p);
        That(Recent(link) == before - 1 && Directory.Exists(made) && Directory.Exists(copy), "off the list, and nothing else");
        foreach (var size in new[] { (w: 1000f, h: 700f), (w: 1920f, h: 1080f) })
        {
            p.Width = size.w; p.Height = size.h;
            Wait(p); p.Hit(EditorKey.None);
            That(p.Sees("Load") && p.Sees("Edit") && p.Sees("Opened lately"), "at " + size.w);
            Picture(p, game, "a-" + size.w);
        }
    }
    /// Started with a game's folder, and not with what to do with it.
    static void Placed(Link link, string game, string root)
    {
        var e = new EditorScreen(link);
        var p = Window(e, link);
        Wait(p); Wait(p); Wait(p);
        That(e.Data == null && p.Sees("Work on a copy") && p.Sees("*" + Path.GetFileName(root)) && !p.Sees("Looking…"), "that game is in place, and not open: " + p.All());
        Picture(p, game, "a-placed");
        p.Press("Edit"); Wait(p);
        That(e.Data != null && p.Sees("You're working on a copy.*"), "a copy of it is open: " + p.All());
        p.Press("Games"); Wait(p); Wait(p);
        That(p.Sees("Copy in *") && p.Sees("Goes on with this copy.*"), "after that it is the one opened last: " + p.All());
    }
    /// As in a desktop app: with the computer's own window to pick a folder in, and started with a game that isn't there.
    static void Picking(Link link, string game, string root)
    {
        var e = new EditorScreen(link);
        var p = Window(e, link);
        Wait(p); Wait(p);
        That(p.Sees("There is no folder at *that was moved.") && p.Sees("Opened lately"), "it says what it couldn't open, and asks: " + p.All());
        Picture(p, game, "a-moved");
        string all = p.All();
        p.Press("Choose a folder…");
        That(p.Sees("Pick a folder in the window that opened."), "while the other window is open: " + p.All());
        Wait(p);
        That(p.All() == all, "none was picked: " + p.All());
        p.Press("Choose a folder…"); Wait(p); Wait(p);
        That(p.Sees("Work on a copy") && p.Sees("Change the game itself"), "the game there is picked: " + p.All());
        That(e.Data == null && link.Ask("/game", null).Contains("none"), "and not open yet");
        Picture(p, game, "a-picked");
        // Whoever started this can play games too: this one can't the first time.
        p.Press("Load");
        That(p.Sees("Loading…"), "it says what it does: " + p.All());
        Wait(p);
        That(p.Sees("It can't be played today."), "why not: " + p.All());
        p.Press("Choose a folder…"); Wait(p); Wait(p);
        That(!p.Sees("It can't be played today."), "to be tried again: " + p.All());
        p.Press("Load"); Wait(p);
        That(e.Data == null && !p.Sees("*can't be played*") && link.Ask("/recents", null).Contains(JsonText.Quote(root)), "loaded, and listed: " + p.All());
        p.Press("Edit"); Wait(p);
        That(e.Data != null && p.Sees("You're working on a copy.*"), "a copy of it is open: " + p.All());
        p.Press("Games"); Wait(p); Wait(p);
        That(p.Sees("Back to *") && !p.Sees("There is no folder at *"), "what is over isn't said again: " + p.All());
    }
    static int Recent(Link link) => HostMessages.Recents(link.Ask("/recents", null)).Recent.Count;
}
