// The Static Void Editor's app itself, without Unity: everything of it (the
// surface, the host over HTTP, the tile's picture) and the engine's own
// StreamedWorld run as they are on the stand-ins in AppStubs.cs, with the real
// host. On a copy of a game: every tile that the engine draws is drawn, one is
// changed and its picture with it, and it is saved and opened again.
//   AppCheck.exe GAME COPY [PICTURES]
// That Unity compiles, draws and builds it as well isn't shown here.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using StaticVoid;
using StaticVoid.Authoring;
using StaticVoid.EditorApp;
using UnityEngine;

/// A window that Unity would draw: what is done to it comes as Unity's events, and it is what a repaint shows.
sealed class AppPage : Page, IDraws
{
    static readonly Dictionary<EditorKey, Event> keys = new Dictionary<EditorKey, Event>
    {
        { EditorKey.Enter, new Event { keyCode = KeyCode.Return } }, { EditorKey.Escape, new Event { keyCode = KeyCode.Escape } },
        { EditorKey.Next, new Event { keyCode = KeyCode.Tab } }, { EditorKey.Before, new Event { keyCode = KeyCode.Tab, shift = true } },
        { EditorKey.Up, new Event { keyCode = KeyCode.UpArrow } }, { EditorKey.Down, new Event { keyCode = KeyCode.DownArrow } },
        { EditorKey.PageUp, new Event { keyCode = KeyCode.PageUp } }, { EditorKey.PageDown, new Event { keyCode = KeyCode.PageDown } },
        { EditorKey.Undo, new Event { keyCode = KeyCode.Z, control = true } }, { EditorKey.Redo, new Event { keyCode = KeyCode.Z, command = true, shift = true } },
        { EditorKey.Save, new Event { keyCode = KeyCode.S, command = true } }, { EditorKey.Find, new Event { keyCode = KeyCode.F, control = true } },
    };
    readonly EditorApp app;
    readonly float scale;
    public RenderTexture Picture;
    public Box Pane;
    public AppPage(EditorApp app, SortedSet<string> ugly, float scale = 1) : base(null, ugly) { this.app = app; this.scale = scale; }

    protected override void Draw()
    {
        UnityEngine.Screen.width = (int)Math.Round(Width * scale);
        UnityEngine.Screen.height = (int)Math.Round(Height * scale);
        UnityEngine.Screen.dpi = 96 * scale;
        Input.Held = Pointer.Held;
        if (Pointer.Down) Send(new Event { rawType = EventType.MouseDown });
        else if (Pointer.Up) Send(new Event { rawType = EventType.MouseUp });
        else if (Pointer.Held) Send(new Event { rawType = EventType.MouseDrag });
        if (Pointer.Wheel != 0) Send(new Event { rawType = EventType.ScrollWheel, delta = new Vector2(0, Pointer.Wheel / 20) });
        if (Key != EditorKey.None)
        {
            var k = keys[Key];
            Send(new Event { rawType = EventType.KeyDown, keyCode = k.keyCode, control = k.control, command = k.command, shift = k.shift });
            // Unity sends what these keys would write as well.
            if (Key == EditorKey.Enter || Key == EditorKey.Next) Send(new Event { rawType = EventType.KeyDown, character = Key == EditorKey.Enter ? '\n' : '\t' });
        }
        // The new text of the field, for its last letter.
        if (typing != null) Send(new Event { rawType = EventType.KeyDown, character = typing[typing.Length - 1] });
        Picture = null;
        Send(new Event { rawType = EventType.Repaint });
        GameObject.Frame();
    }
    void Send(Event e)
    {
        e.mousePosition = new Vector2(Pointer.X * scale, Pointer.Y * scale);
        GUI.Pass(this, e, () => app.Tell("OnGUI"));
    }

    Box In(Rect r) => new Box(r.x / scale, r.y / scale, r.width / scale, r.height / scale);
    void IDraws.Fill(Rect at, int rgb) => Fill(In(at), rgb);
    void IDraws.Shows(Rect at, RenderTexture picture)
    {
        Picture = picture; Pane = In(at);
        Shown(In(at), file => Save(picture, file));
    }
    void IDraws.Text(Rect at, string text, GUIStyle style)
    {
        int a = (int)style.alignment;
        // The field that is typed in, which cuts off what is too long.
        if (style.clipping == TextClipping.Clip) edited = In(at);
        Text(In(at), text, style.fontSize / scale, style.normal.textColor.Rgb, (Align)(a % 3), style.fontStyle == FontStyle.Bold, style.wordWrap);
        if (style.wordWrap != a < 3) throw new Exception("one line is in the middle of its box, more start at its top: " + text);
    }
    void IDraws.Label(string text) => throw new Exception("the editor has its own look: " + text);
    void IDraws.Clip(Rect at) => Clip(In(at));
    string IDraws.Typed => typing;

    static void Save(RenderTexture t, string file)
    {
        using (var to = File.Create(file))
        {
            var head = System.Text.Encoding.ASCII.GetBytes("P6 " + t.width + " " + t.height + " 255\n");
            to.Write(head, 0, head.Length);
            foreach (int rgb in t.seen) { to.WriteByte((byte)(rgb >> 16)); to.WriteByte((byte)(rgb >> 8)); to.WriteByte((byte)rgb); }
        }
    }
}

static class AppCheck
{
    static int checks;
    static string pictures;
    static readonly SortedSet<string> ugly = new SortedSet<string>();
    static void That(bool ok, string what) { checks++; if (!ok) throw new Exception("FAIL " + what + "\n" + string.Join("\n", UnityEngine.Debug.Said)); }
    static void Keep(Page p, string game, string name) { if (pictures != null) p.Save(Path.Combine(pictures, game + "-app-" + name + ".page.json")); }
    static void Wait(Page p) { for (int i = 0; i < 6; i++) p.Pass(); }

    static EditorApp Start(string link)
    {
        Environment.SetEnvironmentVariable(EditorApp.Link, link);
        return new GameObject("Static Void Editor").AddComponent<EditorApp>();
    }
    static void End(EditorApp app)
    {
        UnityEngine.Object.Destroy(app.gameObject);
        GameObject.Frame();
        That(GameObject.All.Count == 0 && RenderTexture.Made == RenderTexture.Released, "nothing is left of it: " + string.Join(", ", GameObject.All.Select(o => o.name)));
    }
    static string Shape(ResourceRecord r) => r.Node["shape"]?.Text ?? "";
    // Dots of a tile's picture that show it, and not the ground or the sky.
    static int[] Of(AppPage p) => p.Picture.seen;
    static int Count(AppPage p, int rgb) => Of(p).Count(c => c == rgb);

    static int Main(string[] args)
    {
        string root = Path.GetFullPath(args[0]).TrimEnd('/'), game = Path.GetFileName(root);
        if (args.Length > 2) pictures = args[2];
        string home = args[1] + " home", key = null;
        Hosted(home, "\"" + root + "\" --copy \"" + args[1] + "\"", (host, said, link) =>
        {
            Strangers(said["address"].Text);
            key = Work(link, game, said["root"].Text);
        });
        Hosted(home, "", (host, said, link) => Again(link, game, key, host));
        That(ugly.Count == 0, "how it looks:\n" + string.Join("\n", ugly));
        Console.WriteLine("PASS editor app: " + checks + " checks on a copy of " + game);
        return 0;
    }

    /// home: where the host keeps what it remembers, which is not the user's own here.
    static void Hosted(string home, string what, Action<Process, JsonNode, string> use)
    {
        var start = new ProcessStartInfo("node", "project/host.cjs " + what) { UseShellExecute = false, RedirectStandardInput = true, RedirectStandardOutput = true };
        start.EnvironmentVariables["STATIC_VOID_HOME"] = home;
        var host = Process.Start(start);
        try
        {
            var said = new JsonText(host.StandardOutput.ReadLine() ?? throw new Exception("FAIL the host didn't start")).Root;
            use(host, said, said["address"].Text + "/#" + said["key"].Text);
        }
        finally { host.StandardInput.Close(); if (!host.WaitForExit(5000)) host.Kill(); }
    }

    /// Without the right link there is no game, and that is said.
    static void Strangers(string address)
    {
        foreach (var one in new (string link, string says)[] {
            ("", "This window wasn't told where the program is that has the games' files.*"), (address + "/", "This window wasn't told where the program is that has the games' files.*"),
            ("http://game.example:80/#key", "This window wasn't told where the program is that has the games' files.*"), ("https://127.0.0.1/#key", "This window wasn't told where the program is that has the games' files.*"),
            (address + "/#nobody", "This is for the editor that was started with it."), ("http://127.0.0.1:9/#key", "The program that has the game's files doesn't answer.*") })
        {
            var app = Start(one.link);
            var p = new AppPage(app, ugly);
            Wait(p);
            That(app.Screen.Data == null && p.Sees(one.says), "\"" + one.link + "\" says: " + p.All());
            End(app);
        }
    }

    static string Work(string link, string game, string copy)
    {
        var app = Start(link);
        var p = new AppPage(app, ugly);
        p.Pass();
        That(p.Sees("Opening the game…"), "it says that it opens: " + p.All());
        Wait(p);
        var e = app.Screen;
        That(e.Data != null && p.Sees(e.Data.Name) && p.Sees("No changes"), "it opens: " + p.All());

        // Each tile that the engine draws is there, and changes the picture. No others have one.
        var tiles = e.Data.Records(e.Data.TypeOf("tile")).ToList();
        var pictured = new HashSet<string>();
        int solid = 0;
        foreach (var t in tiles)
        {
            e.Go(t);
            p.Pass(); p.Pass();
            That(p.Sees("In the game") == (Shape(t) != "") && (p.Picture == null) == (Shape(t) == ""), "a picture where the engine draws it: " + e.NameOf(t) + ": " + p.All());
            if (p.Picture == null) continue;
            solid++;
            // The corner is ground or sky. A tile covers a good part of it.
            var all = Of(p);
            int plain = all.GroupBy(c => c).OrderByDescending(g => g.Count()).First().Count();
            That(all.Distinct().Count() >= 3 && plain < all.Length * .97, "it can be seen: " + e.NameOf(t));
            pictured.Add(string.Join(",", all.Where((c, i) => i % 7 == 0)));
        }
        That(solid > 0 && pictured.Count > solid / 2, "they look different: " + pictured.Count + " of " + solid);
        Looks(p, e, game);
        That(!e.Data.Changed, "looking changes nothing");

        // One of them, in another colour.
        var tile = tiles.Where(t => Shape(t) == "block" && e.Data.Locked(t) == null && t.Node["rgb"] != null && (t.Node["boxes"] == null || t.Node["boxes"].Members.Count == 0)).First();
        string key = tile.Key;
        e.Go(tile);
        Wait(p);
        const int Pink = 0xff00ff;
        That(Count(p, Pink) == 0, "it isn't pink");
        var was = Of(p);
        Keep(p, game, "1-tile");
        p.Press(p.Swatch("Number", "Colour"));
        That(p.Sees("Used most"), "colours to pick from");
        p.Press(p.Left("Done"));
        p.Type("#ff00ff");
        p.Press("Done");
        Wait(p);
        // Its top, or its sides where that has a colour of its own.
        That(Of(p).Any(c => (c >> 8 & 255) == 0 && (c >> 16) > 100 && (c & 255) == c >> 16), "it is pink in the picture");
        Keep(p, game, "2-pink");
        p.Hit(EditorKey.Undo);
        That(Of(p).SequenceEqual(was), "and as it was, undone");
        p.Hit(EditorKey.Redo);
        That(!Of(p).SequenceEqual(was) && e.Data.Changed, "and again");

        // Turned by hand.
        var before = Of(p);
        p.Drag(p.Pane.X + 20, p.Pane.Y + 20, 60, 30);
        That(!Of(p).SequenceEqual(before) && e.Data.Changes().Count == 1, "a drag turns it, and changes nothing else");
        Keep(p, game, "3-turned");

        // Something that the engine doesn't know: said, and gone again with it.
        e.Data.Set(tile = e.Data.Find("tile", key), new[] { "shape" }, "\"sphere\"");
        Wait(p);
        That(p.Sees("The engine can't draw it as it is now.") && p.Picture == null, "what the engine can't draw: " + p.All());
        p.Hit(EditorKey.Undo);
        Wait(p);
        That(p.Picture != null, "it can again");

        p.Press("Save");
        Wait(p);
        p.Press("Trust them and save");
        for (int i = 0; i < 40 && !p.Sees("Saved *"); i++) p.Pass();
        That(p.Sees("Saved *") && p.Sees("No changes"), "it is saved: " + p.All());
        That(File.ReadAllText(copy + "/" + tile.File) == e.Data.TextOf(tile.File), "in the copy");
        End(app);
        return key;
    }

    /// Another day, started without a game: it is picked from the ones opened
    /// lately. On a screen with more dots, and the host going away.
    // The art of characters and items: every kind of character and what it is made of, and an item by what it looks like.
    static void Looks(AppPage p, EditorScreen e, string game)
    {
        Func<string, List<ResourceRecord>> of = id => e.Data.Records(e.Data.TypeOf(id)).ToList();
        var looks = new HashSet<string>(of("item-look").Select(r => r.Key));
        bool moved = looks.Count == 0;
        foreach (string id in new[] { "model", "rig", "item-look", "character-kind", "item" })
        {
            var all = of(id);
            var pictured = new HashSet<string>();
            // Some of each, as this draws them far slower than the engine does.
            var some = all.Where((r, i) => i % Math.Max(1, all.Count / 24) == 0).ToList();
            foreach (var r in some)
            {
                e.Go(r);
                p.Pass(); p.Pass();
                bool art = id != "item" || looks.Contains(r.Key);
                That((p.Picture != null) == art && p.Sees("In the game") == art, (art ? "a picture of " : "no picture of ") + e.NameOf(r) + ": " + p.All());
                if (!art) continue;
                var dots = Of(p);
                int back = dots[0];
                That(dots.Count(c => c != back) > dots.Length * .01, "it can be seen: " + e.NameOf(r));
                // All of it is in the picture.
                int w = p.Picture.width, h = p.Picture.height;
                That(Enumerable.Range(0, w).All(x => dots[x] == back && dots[(h - 1) * w + x] == back) && Enumerable.Range(0, h).All(y => dots[y * w] == back && dots[y * w + w - 1] == back), "it is whole: " + e.NameOf(r));
                pictured.Add(string.Join(",", dots.Where((c, i) => i % 7 == 0)));
                if (pictured.Count == 1 || r == some.Last()) Keep(p, game, "5-" + id + (pictured.Count == 1 ? "" : "-other"));
            }
            if (some.Count == 0) continue;
            // Turned by hand, and as it was at first with the next one.
            bool alive = id == "rig" || id == "character-kind";
            var one = some.First(r => id != "item" || looks.Contains(r.Key));
            e.Go(one); Wait(p);
            var before = Of(p);
            p.Drag(p.Pane.X + 20, p.Pane.Y + 20, 60, 30);
            That(!Of(p).SequenceEqual(before), id + ": a drag turns it");
            // A character stands there as it does in the game, which is never quite still. Anything else is, and isn't drawn again.
            var after = Of(p);
            Wait(p);
            That(ReferenceEquals(Of(p), after) != alive, id + (alive ? ": it moves" : ": it is still"));
            for (int i = 0; alive && !moved && i < 90; i++) { p.Pass(); moved = !Of(p).SequenceEqual(after); }
            if (alive) Rests(p, e, one);
            That(pictured.Count >= some.Count(r => id != "item" || looks.Contains(r.Key)) / 2, id + ": they look different: " + pictured.Count + " of " + some.Count);
        }
        That(moved, "they stand as in the game, and breathe");
    }

    // A character that nobody looks at does nothing, whether another kind of picture is there or none, and then goes on as it is.
    static void Rests(AppPage p, EditorScreen e, ResourceRecord r)
    {
        Func<VoxelCharacter> there = () => GameObject.All.SelectMany(o => o.parts).OfType<VoxelCharacter>().Single();
        var who = there();
        float was = who.StateTime;
        p.Pass();
        That(who.StateTime > was, "it moves while it is seen");
        foreach (var other in new[] { e.Data.Records(e.Data.TypeOf("world-settings"))[0], e.Data.Records(e.Data.TypeOf("tile")).First(t => Shape(t) != "") })
        {
            e.Go(other);
            Wait(p);
            was = who.StateTime;
            Wait(p); Wait(p);
            That(who.StateTime == was && !who.gameObject.activeInHierarchy, "it rests while " + e.NameOf(other) + " is there: " + was + ", " + who.StateTime);
            e.Go(r);
            p.Pass(); p.Pass(); p.Pass();
            That(there() == who && who.RigBuilds == 1, "the same one is there again");
            That(who.StateTime > was && who.StateTime <= was + 3.5f * Time.deltaTime, "and goes on from where it was: " + was + ", " + who.StateTime);
        }
    }

    static void Again(string link, string game, string key, Process host)
    {
        var app = Start(link);
        var p = new AppPage(app, ugly, 1.5f);
        Wait(p);
        var e = app.Screen;
        That(e.Data == null && p.Sees("Load") && p.Sees("Edit"), "it asks which game to open: " + p.All());
        Keep(p, game, "4-start");
        p.Press("Edit");
        Wait(p);
        That(e.Data != null && !e.Data.Changed && e.Data.Problems().Count == 0, "it opens again, and nothing is wrong with it: " + string.Join("; ", e.Data?.Problems().Select(o => o.Text)));
        e.Go(e.Data.Find("tile", key));
        Wait(p);
        That(p.Picture.width == (int)Math.Round(p.Pane.W * 1.5) && Of(p).Any(c => (c >> 8 & 255) == 0 && c >> 16 > 100), "still pink, and as sharp as the screen");
        Keep(p, game, "5-again");
        p.Hit(EditorKey.Find);
        p.Type("a");
        p.Hit(EditorKey.Escape);
        p.Press(p.Swatch("Number", "Colour"));
        p.Press(p.Left("Done"));
        p.Type("#00ff00");
        p.Press("Done");
        That(e.Data.Changed, "changed by hand");

        host.StandardInput.Close();
        host.WaitForExit(5000);
        p.Hit(EditorKey.Save);
        Wait(p);
        That(p.Sees("The program that has the game's files doesn't answer.*") && e.Data.Changed, "without the host nothing is called saved: " + p.All());
        Keep(p, game, "6-lost");
        End(app);
    }
}
