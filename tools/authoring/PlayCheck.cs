// The player of any game's directory (GamePlayer.cs), without Unity: it runs as
// it is on AppStubs.cs, asks for a game over HTTP from what project/play.cjs
// made (pretend.cjs), and gives it to the engine, whose StreamedWorld takes the
// tiles. The engine's session, characters and items only note here what they
// were given, as they need much more of Unity.
//   PlayCheck.exe PAGE TILES
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;
using StaticVoid;
using StaticVoid.Player;
using UnityEngine;

namespace StaticVoid
{
    public sealed class StaticVoidFirstPerson : MonoBehaviour { public bool look = true; }
    public sealed class BrowserRoute { }
    public static class Given
    {
        public static readonly List<string> Order = new List<string>();
        public static readonly Dictionary<string, TextAsset> All = new Dictionary<string, TextAsset>();
        public static Material Ground;
        public static string Refuse;
        public static void Take(string what, TextAsset text) { if (what == Refuse) throw new InvalidOperationException("no such " + what); Order.Add(what); All.Add(what, text); }
    }
    public static class StaticVoidCharacters { public static void Install(TextAsset set, Material material) => Given.Take("characters", set); }
    public static class StaticVoidInventory { public static void Install(TextAsset items) => Given.Take("items", items); }
    public static class StaticVoidSessionMenu
    {
        public static void Install(TextAsset tiles, Vector3 facing, Action<object> bind = null, BrowserRoute online = null, Material surface = null) { Given.Ground = surface; Given.Take("tiles", tiles); }
    }
}

sealed class Words : IDraws
{
    public string Said = "";
    void IDraws.Fill(Rect at, int rgb) { }
    void IDraws.Shows(Rect at, RenderTexture picture) { }
    void IDraws.Text(Rect at, string text, GUIStyle style) { }
    void IDraws.Label(string text) { Said += text; }
    void IDraws.Clip(Rect at) { }
    void IDraws.Unclip() { }
    float IDraws.Wide(string text, float size, bool bold) => 0;
    float IDraws.Tall(string text, float size, float width) => 0;
    string IDraws.Typed => null;
}

static class PlayCheck
{
    static int checks;
    static void That(bool ok, string what) { checks++; if (!ok) throw new Exception("FAIL " + what + "\n" + string.Join("\n", Debug.Said)); }
    static string Hash(byte[] bytes) { using (var sha = SHA256.Create()) return string.Concat(sha.ComputeHash(bytes).Select(b => b.ToString("x2"))); }

    static GamePlayer Start(string page)
    {
        Given.Order.Clear(); Given.All.Clear(); Given.Ground = null; Debug.Said.Clear();
        Application.absoluteURL = page;
        var player = new GameObject("Static Void Player").AddComponent<GamePlayer>();
        for (int i = 0; i < 20; i++) GameObject.Frame();
        return player;
    }
    static string Says(GamePlayer player)
    {
        var words = new Words();
        GUI.Pass(words, new Event { rawType = EventType.Repaint }, () => player.Tell("OnGUI"));
        return words.Said;
    }
    static void End() { foreach (var o in GameObject.All.ToArray()) UnityEngine.Object.Destroy(o); GameObject.Frame(); }

    static int Main(string[] args)
    {
        string page = args[0], file = args[1], folder = page.Substring(0, page.LastIndexOf('/') + 1) + "project/";
        That(GamePlayer.Beside(page) == folder && GamePlayer.Beside(page + "?online=host&server=127.0.0.1:3000/a#/b") == folder, "the folder beside the page");
        That(GamePlayer.Beside("staticvoid://app/index.html?online=host") == "staticvoid://app/project/", "in the desktop app too");
        That(GamePlayer.Beside("") == null && GamePlayer.Beside(null) == null, "and none without a page");

        var player = Start(page + "?online=host&server=127.0.0.1:3000&database=game");
        That(Says(player) == "", "nothing is wrong: " + Says(player));
        That(Given.Order.Last() == "tiles" && Hash(Given.All["tiles"].bytes) == Hash(File.ReadAllBytes(file)), "it has the very tiles of the game, and the session starts last");
        That(Given.Ground, "with colours for them");
        var had = Given.Order.ToList();
        var world = new GameObject("world").AddComponent<StreamedWorld>();
        world.surface = Given.Ground;
        world.Configure(Given.All["tiles"]);
        That(Equals(typeof(StreamedWorld).GetField("catalogHash", BindingFlags.Instance | BindingFlags.NonPublic).GetValue(world), Hash(File.ReadAllBytes(file))), "the engine takes them, as the ones that the server has");

        // Nobody walks before the server says where they are, and the mouse is taken by a click and given back.
        var eye = GameObject.All.Single(o => o.tag == "MainCamera").GetComponent<StaticVoidFirstPerson>();
        That(!eye.enabled, "nobody walks yet");
        Input.Clicked = true; GameObject.Frame();
        That(Cursor.lockState == CursorLockMode.None, "a click before that is nothing");
        eye.enabled = true; GameObject.Frame();
        That(Cursor.lockState == CursorLockMode.Locked, "a click takes the mouse");
        Input.Clicked = false;
        // In a browser it is there a moment later, and Esc ends it without telling Unity.
        bool locked = false;
        var asked = GamePlayer.Locked;
        GamePlayer.Locked = () => locked;
        GameObject.Frame();
        That(Cursor.lockState == CursorLockMode.Locked, "it is waited for");
        locked = true; GameObject.Frame();
        locked = false; GameObject.Frame();
        That(Cursor.lockState == CursorLockMode.None, "the browser ended it, and the next click may be on a button");
        Input.Clicked = true; GameObject.Frame(); Input.Clicked = false;
        That(Cursor.lockState == CursorLockMode.Locked, "a click takes it again");
        GamePlayer.Locked = asked;
        eye.look = false; GameObject.Frame();
        That(Cursor.lockState == CursorLockMode.None, "a screen that needs it has it back");
        eye.look = true; GameObject.Frame();
        That(Cursor.lockState == CursorLockMode.None, "until the next click");
        End();

        // What it can go on without, and what it can't.
        foreach (string what in had.Where(w => w != "tiles"))
        {
            Given.Refuse = what;
            player = Start(page);
            That(Says(player).StartsWith("The game's " + what + " can't be shown: ") && Given.All.ContainsKey("tiles"), "there is a world without its " + what);
            Given.Refuse = null;
            End();
        }
        player = Start(page.Replace("/index.html", "/nowhere/index.html"));
        That(Says(player).StartsWith("There is no game beside this page") && Given.Order.Count == 0, "no game, and it says so: " + Says(player));
        End();
        player = Start("");
        That(Says(player).StartsWith("This plays a game from its page") && Given.Order.Count == 0, "no page");
        Console.WriteLine("PASS player: " + checks + " checks, given its " + string.Join(", ", had));
        return 0;
    }
}
