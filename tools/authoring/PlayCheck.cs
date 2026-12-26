// The player of any game's directory (GamePlayer.cs), without Unity: it runs as
// it is on AppStubs.cs, asks for a game over HTTP from what project/play.cjs
// made (pretend.cjs), and gives it to the engine, whose StreamedWorld takes the
// tiles. The engine's session, characters and items only note here what they
// were given, as they need much more of Unity.
// A game's playtest goals are shown by the engine's own panel, as it is.
// Its sounds are found by what the engine plays them with; which of them is played
// when is checked elsewhere (tools/world/CombatSoundsCheck.cs).
//   PlayCheck.exe PAGE TILES LIST GOAL LISTS SOUNDS CLIP FILE   the titles of a goal that has to be met twice since it was
//     edited, and of its list, and how many lists there are; the sounds of a fight as they were edited, and a clip they name with its file
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using StaticVoid;
using StaticVoid.Player;
using UnityEngine;

namespace StaticVoid
{
    public sealed class StaticVoidFirstPerson : MonoBehaviour { public bool look = true; public float lookSpeed = 2; }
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
    public static class StaticVoidMovementSounds { public static void Install(TextAsset sounds) => Given.Take("movement sounds", sounds); }
    public static class StaticVoidCombatSounds { public static void Install(TextAsset sounds) => Given.Take("combat sounds", sounds); }
    public static class StaticVoidGearSounds { public static void Install(TextAsset sounds) => Given.Take("gear sounds", sounds); }
    public static class StaticVoidUseSounds { public static void Install(TextAsset sounds) => Given.Take("use sounds", sounds); }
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
        for (int i = 0; i < 60; i++) GameObject.Frame();
        return player;
    }
    static string Says(GamePlayer player)
    {
        var words = new Words();
        GUI.Pass(words, new Event { rawType = EventType.Repaint }, () => player.Tell("OnGUI"));
        return words.Said;
    }
    /// The panel of goals as it stands after a button of it is pressed, if one is.
    static string Goals(string press = null)
    {
        var panel = UnityEngine.Object.FindAnyObjectByType<PlaytestGoals>();
        if (panel == null) return null;
        var words = new Words();
        if (press != null)
        {
            GUI.Press = press;
            GUI.Pass(words, new Event { rawType = EventType.MouseUp }, () => panel.Tell("OnGUI"));
            That(GUI.Press == null, "there is a button " + press);
        }
        GUI.Pass(words, new Event { rawType = EventType.Layout }, () => panel.Tell("OnGUI"));
        GUI.Pass(words, new Event { rawType = EventType.Repaint }, () => panel.Tell("OnGUI"));
        GameObject.Frame();
        return words.Said + "\n";
    }
    /// Meets a goal once, as the engine or a game's code tells of it.
    static void Meet(PlaytestGoal goal)
    {
        // Mono's compiler doesn't see that a row of pairs is one.
        var fields = (goal.where ?? new PlaytestField[0]).Select(f => ValueTuple.Create(f.key, (object)f.value)).ToArray();
        typeof(PlaytestEvents).GetMethod("Raise").Invoke(null, new object[] { goal.@event, fields });
    }
    static StaticVoidFirstPerson Eye => GameObject.All.Single(o => o.tag == "MainCamera").GetComponent<StaticVoidFirstPerson>();

    static void Edited(string page, string list, string title, int lists)
    {
        Func<string, string> beside = name => page.Replace("/index.html", "/" + name + "/index.html");
        string goal = "\n[ ] " + title + "\n";
        var player = Start(page);
        Eye.enabled = true;
        Input.Clicked = true; GameObject.Frame(); Input.Clicked = false;
        That(Goals().StartsWith("\n[Goals 0/") && Cursor.lockState == CursorLockMode.Locked, "the goals stay out of the way: " + Goals());
        That(Goals("Goals ").Split('\n').Count(l => l.Contains("  0/")) == lists, "every list is there to pick from: " + Goals());
        That(Cursor.lockState == CursorLockMode.None && Eye.lookSpeed == 0, "with the mouse");
        Input.Clicked = true; GameObject.Frame(); Input.Clicked = false;
        That(Cursor.lockState == CursorLockMode.None, "which a click there doesn't take");
        string said = Goals(list + "  ");
        That(said.Contains(goal), "the list that was edited: " + said);
        That(said.Substring(said.IndexOf(goal, StringComparison.Ordinal) + goal.Length).Split('\n').Take(2).Contains("    0 of 2"), "its goal has to be met twice, as it was saved: " + said);
        var panel = UnityEngine.Object.FindAnyObjectByType<PlaytestGoals>();
        var its = panel.Run.List.goals.Single(g => g.title == title);
        Meet(its);
        That(Goals().Contains("    0 of 2\n"), "nothing counts before it is started");
        Goals("Start tracking");
        Meet(its);
        said = Goals();
        That(said.Contains(goal) && said.Contains("    1 of 2\n"), "once isn't enough: " + said);
        Goals("Close");
        That(!panel.Open && Eye.lookSpeed == 2, "and the player looks around again");
        End();

        // The same game goes on where it was, with the list that was picked. One that was edited since begins again.
        player = Start(page);
        said = Goals("Goals ");
        That(said.Contains(goal) && said.Contains("    1 of 2\n"), "it goes on: " + said);
        Goals("Lists"); Goals("Back");
        Meet(UnityEngine.Object.FindAnyObjectByType<PlaytestGoals>().Run.List.goals.Single(g => g.title == title));
        That(Goals().Contains("\n[x] " + title + "  ("), "twice is: " + Goals());
        End();
        player = Start(beside("later"));
        said = Goals("Goals ");
        That(said.Contains(goal) && said.Contains("    0 of 2\n") && said.Contains("[Start tracking]"), "another game than that: " + said);
        End();
        player = Start(beside("gone"));
        That(Says(player).Contains("Not all of the game's playtest goals can be read.") && Goals("Goals ").Contains("\n[x] " + title + "  (") && Given.All.ContainsKey("tiles"), "the lists that are there: " + Says(player));
        End();
        That(Regex.IsMatch(Says(player), @"(^|\n)4 of the game's \d+ sounds can't be played: never, nowhere, none and 1 more\."), "and the sounds: " + Says(player));
        End();
        player = Start(beside("bare"));
        That(Says(player) == "" && Goals() == null && Given.All.ContainsKey("tiles"), "and a game without any has no panel");
        End();
    }
    static void Heard(string page, string sounds, string clip, string file)
    {
        Start(page);
        That(Given.All["combat sounds"].text == File.ReadAllText(sounds) && Regex.IsMatch(Given.All["combat sounds"].text, "\"volume\": 0.25\\b"), "the sounds are as they were saved");
        var all = JsonUtility.FromJson<CombatSoundTable>(Given.All["combat sounds"].text).sounds;
        That(all.Length > 0 && all[0].volume == .25f, "the engine reads them so");
        var voices = new SoundVoices(new GameObject("session").transform, "combat", 4);
        voices.Play(all[0].clips[0], Vector3.zero, all[0].volume, 1, 20);
        var voice = UnityEngine.Object.FindAnyObjectByType<AudioSource>();
        That(voice && voice.isPlaying && voice.clip.name == clip && voice.volume == .25f, "it plays the clip");
        That(voice.clip.bytes.SequenceEqual(File.ReadAllBytes(file)), "which is the game's own file");
        End();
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
            That(Says(player).StartsWith("The game's " + what + " can't be used: ") && Given.All.ContainsKey("tiles"), "there is a world without its " + what);
            Given.Refuse = null;
            End();
        }
        player = Start(page.Replace("/index.html", "/nowhere/index.html"));
        That(Says(player).StartsWith("There is no game beside this page") && Given.Order.Count == 0, "no game, and it says so: " + Says(player));
        End();
        player = Start("");
        That(Says(player).StartsWith("This plays a game from its page") && Given.Order.Count == 0, "no page");
        End();
        Edited(page, args[2], args[3], int.Parse(args[4]));
        Heard(page, args[5], args[6], args[7]);
        Console.WriteLine("PASS player: " + checks + " checks, given its " + string.Join(", ", had) + ", and " + args[4] + " lists of goals with one edited, and an edited sound");
        return 0;
    }
}
