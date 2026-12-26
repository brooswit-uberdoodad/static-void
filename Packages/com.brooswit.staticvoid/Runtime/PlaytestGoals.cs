using System;
using System.Runtime.InteropServices;
using UnityEngine;

namespace StaticVoid
{
    // The in-game Playtester Goals panel. A game adds this component and ships
    // its milestone's goals as Resources/PlaytestGoals.json (or assigns a list).
    // It does nothing until the tester presses Start tracking, keeps progress
    // only on this device for this build and list, and sends nothing: the
    // report leaves only when the tester copies or downloads it.
    // It can have several lists to pick from. Each keeps its own progress, and
    // those that are tracked all go on while another one is shown.
    public sealed class PlaytestGoals : MonoBehaviour
    {
        [SerializeField] TextAsset list;
        [SerializeField] string resource = "PlaytestGoals";
        [SerializeField] KeyCode toggleKey = KeyCode.G;

        /// One list: what it is played as, or what is wrong with it.
        sealed class Shown { public PlaytestRun Run; public string Key, Error; }
        const string Choice = "StaticVoid.Playtest.List";
        TextAsset[] several;
        string build;
        Shown[] all = Array.Empty<Shown>();
        Shown now;

        PlaytestRun run => now?.Run;
        string status;
        bool open, picking;
        Vector2 scroll;
        string noteFor, note = "";

        public PlaytestRun Run => run;
        /// Whether the panel is up, and so needs the mouse and the keys.
        public bool Open => open;

        /// Adds the panel once, for games that build their scene in code.
        public static PlaytestGoals Install(TextAsset goals = null) => Install(goals == null ? null : new[] { goals }, null);

        /// The same with several lists, which the tester picks from. build: what is
        /// played, where that isn't this app itself. Progress and reports are for it.
        public static PlaytestGoals Install(TextAsset[] goals, string build)
        {
            var existing = FindAnyObjectByType<PlaytestGoals>();
            if (existing != null) return existing;
            var go = new GameObject("Playtester Goals");
            DontDestroyOnLoad(go);
            go.SetActive(false);
            var panel = go.AddComponent<PlaytestGoals>();
            panel.several = goals;
            panel.build = build;
            go.SetActive(true);
            return panel;
        }

        public static string BuildId =>
            Application.version + "+" + (string.IsNullOrEmpty(Application.buildGUID) ? "editor" : Application.buildGUID);

        void Awake()
        {
            if (several == null)
            {
                var asset = list != null ? list : Resources.Load<TextAsset>(resource);
                if (asset == null) { enabled = false; return; }
                several = new[] { asset };
            }
            all = Array.ConvertAll(several, Read);
            string chosen = PlayerPrefs.GetString(Choice, "");
            now = Array.Find(all, s => s.Run != null && s.Run.List.milestone == chosen);
            // Nothing picked yet: ask first, where there is something to pick from.
            picking = now == null && all.Length > 1;
            now = now ?? (all.Length > 0 ? all[0] : null);
        }
        Shown Read(TextAsset asset)
        {
            try
            {
                var goals = PlaytestRun.Parse(asset.text);
                string of = build ?? BuildId, key = PlaytestRun.Key(goals, of);
                return new Shown { Key = key, Run = new PlaytestRun(goals, of, PlayerPrefs.GetString(key, "")) };
            }
            catch (ArgumentException e)
            {
                Debug.LogWarning("Playtester goals: " + e.Message);
                return new Shown { Error = e.Message };
            }
        }

        void OnEnable()
        {
            PlaytestEvents.Raised += Heard;
            // Picks up a goal already met when a saved run resumes with tracking on.
            if (Array.Exists(all, s => s.Run != null && s.Run.State.tracking)) PlaytestEvents.Restate();
        }
        void OnDisable() => PlaytestEvents.Raised -= Heard;

        void Heard(PlaytestEvent e)
        {
            foreach (var s in all) if (s.Run != null && s.Run.Observe(e)) Save(s);
        }

        void Save() => Save(now);
        static void Save(Shown one)
        {
            PlayerPrefs.SetString(one.Key, one.Run.Save());
            PlayerPrefs.Save();
        }

        static string Title(PlaytestGoalList of) => string.IsNullOrEmpty(of.title) ? of.milestone : of.title;
        /// The lists by their titles, to press one.
        void Pick()
        {
            var style = new GUIStyle(GUI.skin.button) { wordWrap = true, alignment = TextAnchor.MiddleLeft };
            scroll = GUILayout.BeginScrollView(scroll);
            foreach (var s in all)
            {
                if (s.Run == null) { GUILayout.Label(s.Error); continue; }
                if (!GUILayout.Button((s == now ? "> " : "") + Title(s.Run.List) + "  " + s.Run.Completed + "/" + s.Run.List.goals.Length, style)) continue;
                now = s;
                picking = false;
                scroll = Vector2.zero;
                noteFor = status = null;
                PlayerPrefs.SetString(Choice, s.Run.List.milestone);
                PlayerPrefs.Save();
            }
            GUILayout.EndScrollView();
        }

        void OnGUI()
        {
            var e = Event.current;
            if (e.type == EventType.KeyDown && e.keyCode == toggleKey && GUIUtility.keyboardControl == 0)
            { open = !open; e.Use(); }
            float w = Mathf.Min(420, Screen.width - 20);
            if (!open)
            {
                string label = run == null ? "Goals" : "Goals " + run.Completed + "/" + run.List.goals.Length;
                if (GUI.Button(new Rect(Screen.width - 130, 10, 120, 26), label + " (" + toggleKey + ")")) open = true;
                return;
            }
            GUILayout.BeginArea(new Rect(Screen.width - w - 10, 10, w, Mathf.Min(560, Screen.height - 20)), GUI.skin.box);
            GUILayout.BeginHorizontal();
            GUILayout.Label(run == null || picking ? "Playtester goals" : Title(run.List) + "  (v" + run.List.version + ")");
            if (all.Length > 1 && GUILayout.Button(picking ? "Back" : "Lists", GUILayout.Width(60))) { picking = !picking; scroll = Vector2.zero; }
            if (GUILayout.Button("Close", GUILayout.Width(60))) open = false;
            GUILayout.EndHorizontal();
            if (picking) { Pick(); GUILayout.EndArea(); return; }
            if (run == null) { GUILayout.Label(now?.Error ?? "No goals list in this build."); GUILayout.EndArea(); return; }
            if (!run.State.tracking)
            {
                GUILayout.Label("These goals guide this milestone's playtest. Tracking is off until you start it. " +
                    "Progress stays on this device for this build, and nothing is sent: you copy or download the report yourself.");
                if (GUILayout.Button("Start tracking")) { run.Start(); Save(); PlaytestEvents.Restate(); }
            }
            else GUILayout.Label(run.Completed + " of " + run.List.goals.Length + " done. Seeds seen: " +
                (run.State.seeds.Count == 0 ? "none yet" : string.Join(", ", run.State.seeds)));
            scroll = GUILayout.BeginScrollView(scroll);
            for (int i = 0; i < run.List.goals.Length; i++) Goal(run.List.goals[i], run.State.results[i]);
            GUILayout.EndScrollView();
            if (run.State.tracking)
            {
                GUILayout.BeginHorizontal();
                if (GUILayout.Button("Copy report")) { Copy(run.Report()); status = "Report copied."; }
                if (GUILayout.Button("Download report")) { Download(FileName(), run.Report()); status = "Report downloaded."; }
                if (GUILayout.Button("Reset", GUILayout.Width(60))) { run.Reset(); Save(); status = "Progress cleared. Start tracking again to continue."; }
                GUILayout.EndHorizontal();
            }
            if (status != null) GUILayout.Label(status);
            GUILayout.EndArea();
        }

        void Goal(PlaytestGoal g, PlaytestResult r)
        {
            bool met = r.status == PlaytestRun.Done || r.status == PlaytestRun.Seen;
            string mark = met ? "[x] " : r.status == PlaytestRun.NotAsExpected ? "[!] " : "[ ] ";
            GUILayout.Label(mark + g.title + (met || r.status == PlaytestRun.NotAsExpected ? "  (" + PlaytestRun.Label(r.status) + ")" : ""));
            if (!string.IsNullOrEmpty(g.prompt) && !met) GUILayout.Label("    " + g.prompt);
            if (g.kind == "event" && !met && g.count > 1) GUILayout.Label("    " + r.hits + " of " + g.count);
            if (g.kind != "observation" || !run.State.tracking) return;
            if (noteFor == g.id)
            {
                note = GUILayout.TextField(note, 500);
                GUILayout.BeginHorizontal();
                if (GUILayout.Button("Seen as expected")) { run.Mark(g.id, true, note); Save(); noteFor = null; }
                if (GUILayout.Button("Not as expected")) { run.Mark(g.id, false, note); Save(); noteFor = null; }
                if (GUILayout.Button("Cancel", GUILayout.Width(60))) noteFor = null;
                GUILayout.EndHorizontal();
            }
            else if (GUILayout.Button(r.status == PlaytestRun.Pending ? "Answer this check" : "Change answer", GUILayout.Width(150)))
            { noteFor = g.id; note = r.note ?? ""; GUIUtility.keyboardControl = 0; }
        }

        string FileName() => "playtest-" + run.List.milestone + "-v" + run.List.version + ".md";

#if UNITY_WEBGL && !UNITY_EDITOR
        [DllImport("__Internal")] static extern void StaticVoidPlaytest_Copy(string text);
        [DllImport("__Internal")] static extern void StaticVoidPlaytest_Download(string name, string text);
        static void Copy(string text) => StaticVoidPlaytest_Copy(text);
        static void Download(string name, string text) => StaticVoidPlaytest_Download(name, text);
#else
        static void Copy(string text) => GUIUtility.systemCopyBuffer = text;
        static void Download(string name, string text)
        {
            var path = System.IO.Path.Combine(Application.persistentDataPath, name);
            System.IO.File.WriteAllText(path, text);
            Debug.Log("Playtest report saved to " + path);
        }
#endif
    }
}
