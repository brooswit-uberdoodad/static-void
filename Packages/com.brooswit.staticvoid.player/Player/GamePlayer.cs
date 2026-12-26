using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;
using UnityEngine.Networking;

namespace StaticVoid.Player
{
    /// Plays the game whose data lies beside its page (project/play.cjs puts it
    /// there). It is built once and knows no game: the tiles, characters,
    /// items, sounds and playtest goals that a game of its own would have built in
    /// are asked for as it starts. The world comes from the server, as for every game.
    ///
    /// It has what the engine draws. What a game draws by itself isn't here:
    /// tiles without a shape, its art, its music and its own rules for play.
    public sealed class GamePlayer : MonoBehaviour
    {
        /// What there is of a game, in project/game.json: the files beside it, or nothing.
        [Serializable]
        sealed class Listing
        {
            public int format;
            public string version, tiles, characters, items, movementSounds, combatSounds, gearSounds, useSounds;
            public string[] goals;
            public Clip[] clips;
        }
        /// A clip that the sounds name, and the file it is in: none if it can't be played.
        [Serializable] sealed class Clip { public string name, file; }
        const int Format = 1;
        const float Far = 600;
        // So many clips are asked for at once.
        const int Together = 16;

        StaticVoidFirstPerson player;
        string problem;
        PlaytestGoals goals;
        // The player's own look speed, while the goals are up and the mouse is for them.
        float? turning;

        void Awake()
        {
            var eye = new GameObject("Main Camera") { tag = "MainCamera" };
            var camera = eye.AddComponent<Camera>();
            camera.clearFlags = CameraClearFlags.SolidColor;
            camera.backgroundColor = new Color(.42f, .5f, .58f);
            camera.nearClipPlane = .05f;
            camera.farClipPlane = Far;
            player = eye.AddComponent<StaticVoidFirstPerson>();
            // Nobody is anywhere until the server says so.
            player.enabled = false;
            StartCoroutine(Begin(Beside(Application.absoluteURL)));
        }

        /// The folder of the game's data, from the address of the page.
        public static string Beside(string page)
        {
            int end = (page ?? "").IndexOfAny(new[] { '?', '#' });
            if (end >= 0) page = page.Substring(0, end);
            return string.IsNullOrEmpty(page) ? null : page.Substring(0, page.LastIndexOf('/') + 1) + "project/";
        }

        IEnumerator Begin(string folder)
        {
            if (folder == null) { problem = "This plays a game from its page, and there is none."; yield break; }
            string text = null;
            yield return Ask(folder + "game.json", t => text = t);
            var game = Read(text);
            if (game == null) { problem = "There is no game beside this page that this version can play."; yield break; }
            string tiles = null, characters = null, items = null;
            var lists = new List<TextAsset>();
            yield return Ask(folder + game.tiles, t => tiles = t);
            if (!string.IsNullOrEmpty(game.characters)) yield return Ask(folder + game.characters, t => characters = t);
            if (!string.IsNullOrEmpty(game.items)) yield return Ask(folder + game.items, t => items = t);
            foreach (string file in game.goals ?? Array.Empty<string>()) yield return Ask(folder + file, t => lists.Add(new TextAsset(t)));
            if (tiles == null) { problem = "The game's tiles can't be read."; yield break; }

            var ground = Resources.Load<Material>("StaticVoidPlayerGround");
            // Before the session, which takes them as it starts. Without either
            // there is still a world to walk in, so it goes on and says so.
            if (!string.IsNullOrEmpty(game.characters)) Take("characters", characters, set => StaticVoidCharacters.Install(set, ground));
            if (!string.IsNullOrEmpty(game.items)) Take("items", items, set => StaticVoidInventory.Install(set));
            yield return Sounds(folder, game);
            if (lists.Count < (game.goals ?? Array.Empty<string>()).Length) Say("Not all of the game's playtest goals can be read.");
            // Progress is for the game as it is now: after an edit the goals begin again, as its world does.
            if (lists.Count > 0) goals = PlaytestGoals.Install(lists.ToArray(), string.IsNullOrEmpty(game.version) ? null : game.version);
            StaticVoidSessionMenu.Install(new TextAsset(tiles), Vector3.forward, null, null, ground);
        }
        /// What is heard, each kind by a table of its own, and the clips that they name.
        IEnumerator Sounds(string folder, Listing game)
        {
            var clips = game.clips ?? Array.Empty<Clip>();
            var missing = new List<string>();
            missing.AddRange(clips.Where(c => string.IsNullOrEmpty(c.file)).Select(c => c.name));
            int named = clips.Length;
            clips = clips.Where(c => !string.IsNullOrEmpty(c.file)).ToArray();
            for (int from = 0; from < clips.Length; from += Together)
            {
                var asked = new List<UnityWebRequest>();
                for (int i = from; i < clips.Length && i < from + Together; i++)
                {
                    var ask = UnityWebRequestMultimedia.GetAudioClip(folder + clips[i].file, Sort(clips[i].file));
                    ask.SendWebRequest();
                    asked.Add(ask);
                }
                for (int i = 0; i < asked.Count; i++)
                {
                    using (var ask = asked[i])
                    {
                        while (!ask.isDone) yield return null;
                        var clip = ask.result == UnityWebRequest.Result.Success ? DownloadHandlerAudioClip.GetContent(ask) : null;
                        if (clip != null) { clip.name = clips[from + i].name; SoundClips.Give(clips[from + i].name, clip); }
                        else { missing.Add(clips[from + i].name); Debug.LogWarning(clips[from + i].name + " at " + ask.url + ": " + ask.responseCode + " " + ask.error); }
                    }
                }
            }
            if (missing.Count > 0) Say(missing.Count + " of the game's " + named + " sounds can't be played: " + string.Join(", ", missing.Take(3)) + (missing.Count > 3 ? " and " + (missing.Count - 3) + " more" : "") + ".");
            yield return Heard("movement", folder, game.movementSounds, StaticVoidMovementSounds.Install);
            yield return Heard("combat", folder, game.combatSounds, StaticVoidCombatSounds.Install);
            yield return Heard("gear", folder, game.gearSounds, StaticVoidGearSounds.Install);
            yield return Heard("use", folder, game.useSounds, StaticVoidUseSounds.Install);
        }
        IEnumerator Heard(string kind, string folder, string file, Action<TextAsset> install)
        {
            if (string.IsNullOrEmpty(file)) yield break;
            string table = null;
            yield return Ask(folder + file, t => table = t);
            Take(kind + " sounds", table, install);
        }
        static AudioType Sort(string file) => file.EndsWith(".wav") ? AudioType.WAV : file.EndsWith(".ogg") ? AudioType.OGGVORBIS : AudioType.MPEG;
        static Listing Read(string text)
        {
            if (text == null) return null;
            try
            {
                var game = JsonUtility.FromJson<Listing>(text);
                return game != null && game.format == Format && !string.IsNullOrEmpty(game.tiles) ? game : null;
            }
            catch (ArgumentException) { return null; }
        }
        void Say(string text) => problem = (problem == null ? "" : problem + "\n") + text;
        void Take(string what, string text, Action<TextAsset> install)
        {
            try
            {
                if (text == null) throw new InvalidOperationException("no answer");
                install(new TextAsset(text));
            }
            catch (Exception e)
            {
                Debug.LogWarning("The game's " + what + ": " + e);
                Say("The game's " + what + " can't be used: " + e.Message);
            }
        }
        static IEnumerator Ask(string address, Action<string> gave)
        {
            using (var ask = new UnityWebRequest(address, "GET"))
            {
                ask.downloadHandler = new DownloadHandlerBuffer();
                yield return ask.SendWebRequest();
                if (ask.result == UnityWebRequest.Result.Success) gave(ask.downloadHandler.text);
                else Debug.LogWarning(address + ": " + ask.responseCode + " " + ask.error);
            }
        }

        // The browser ends a lock by itself (Esc), and Unity would take it back at the next click
        // anywhere, also on a button. UnityEngine.WebGLInput can tell it not to, but a package's
        // code can't reach that, so the page is asked and the lock is let go of here.
#if UNITY_WEBGL && !UNITY_EDITOR
        [System.Runtime.InteropServices.DllImport("__Internal")] static extern int StaticVoidPlayer_MouseLocked();
        /// Whether the mouse is really locked, as far as anybody else can end that.
        public static Func<bool> Locked = () => StaticVoidPlayer_MouseLocked() != 0;
#else
        public static Func<bool> Locked = () => Cursor.lockState == CursorLockMode.Locked;
#endif
        // A lock is asked for by a click and there some time later.
        bool had;

        void Update()
        {
            if (Cursor.lockState != CursorLockMode.Locked) had = false;
            else if (Locked()) had = true;
            else if (had) { had = false; Cursor.lockState = CursorLockMode.None; }
            // The mouse is the game's from a click on, to look further round than the
            // window is wide, and is back for a screen that needs it, which has turned look off.
            bool up = goals != null && goals.Open;
            if (up && turning == null) { turning = player.lookSpeed; player.lookSpeed = 0; }
            else if (!up && turning != null) { player.lookSpeed = turning.Value; turning = null; }
            bool wants = player.isActiveAndEnabled && player.look && !up;
            if (!wants && Cursor.lockState == CursorLockMode.Locked) Cursor.lockState = CursorLockMode.None;
            else if (wants && Input.GetMouseButtonDown(0) && Cursor.lockState != CursorLockMode.Locked) Cursor.lockState = CursorLockMode.Locked;
        }
        void OnGUI()
        {
            if (problem != null) GUI.Label(new Rect(12, 12, Screen.width - 24, 80), problem);
        }
    }
}
