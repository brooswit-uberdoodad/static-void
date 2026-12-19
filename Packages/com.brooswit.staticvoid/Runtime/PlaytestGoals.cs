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
    public sealed class PlaytestGoals : MonoBehaviour
    {
        [SerializeField] TextAsset list;
        [SerializeField] string resource = "PlaytestGoals";
        [SerializeField] KeyCode toggleKey = KeyCode.G;

        PlaytestRun run;
        string key, error, status;
        bool open;
        Vector2 scroll;
        string noteFor, note = "";

        public PlaytestRun Run => run;

        /// Adds the panel once, for games that build their scene in code.
        public static PlaytestGoals Install(TextAsset goals = null)
        {
            var existing = FindAnyObjectByType<PlaytestGoals>();
            if (existing != null) return existing;
            var go = new GameObject("Playtester Goals");
            DontDestroyOnLoad(go);
            go.SetActive(false);
            var panel = go.AddComponent<PlaytestGoals>();
            panel.list = goals;
            go.SetActive(true);
            return panel;
        }

        public static string BuildId =>
            Application.version + "+" + (string.IsNullOrEmpty(Application.buildGUID) ? "editor" : Application.buildGUID);

        void Awake()
        {
            var asset = list != null ? list : Resources.Load<TextAsset>(resource);
            if (asset == null) { enabled = false; return; }
            try
            {
                var goals = PlaytestRun.Parse(asset.text);
                key = PlaytestRun.Key(goals, BuildId);
                run = new PlaytestRun(goals, BuildId, PlayerPrefs.GetString(key, ""));
            }
            catch (ArgumentException e) { error = e.Message; Debug.LogWarning("Playtester goals: " + e.Message); }
        }

        void OnEnable()
        {
            PlaytestEvents.Raised += Heard;
            // Picks up a goal already met when a saved run resumes with tracking on.
            if (run != null && run.State.tracking) PlaytestEvents.Restate();
        }
        void OnDisable() => PlaytestEvents.Raised -= Heard;

        void Heard(PlaytestEvent e)
        {
            if (run != null && run.Observe(e)) Save();
        }

        void Save()
        {
            PlayerPrefs.SetString(key, run.Save());
            PlayerPrefs.Save();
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
            GUILayout.Label(run == null ? "Playtester goals" : (run.List.title ?? run.List.milestone) + "  (v" + run.List.version + ")");
            if (GUILayout.Button("Close", GUILayout.Width(60))) open = false;
            GUILayout.EndHorizontal();
            if (run == null) { GUILayout.Label(error ?? "No goals list in this build."); GUILayout.EndArea(); return; }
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
