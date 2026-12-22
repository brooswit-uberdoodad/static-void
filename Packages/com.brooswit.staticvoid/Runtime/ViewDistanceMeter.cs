using System;
using System.Collections;
using System.Globalization;
using UnityEngine;

namespace StaticVoid
{
    // Changes how far distant land is drawn and says what it costs, in worlds
    // that have it. O shows the readout, - and = step the distance, and P
    // measures: stand still, and it draws the chunks alone, then the distance
    // that was set, and times the same view at both. The result stays on screen
    // and goes to the browser's log with the build it came from. Nothing is sent.
    public sealed class ViewDistanceMeter : MonoBehaviour
    {
        public const int Frames = 300, Step = 128, Least = 256;
        const float Settle = 2, GiveUp = 20;
        const string Setting = "StaticVoid.ViewDistance";
        /// What the budget allows (network/world/README.md): most of the frames
        /// inside one 60 Hz refresh, and distance adding this much at most.
        public const float FrameBudget = 1000f / 60 + .5f, AddedBudget = 2;

        StaticVoidRoomSession session;
        DistantLand land;
        StreamedWorld world;
        bool open, asked;
        string result;
        Coroutine running;
        readonly float[] recent = new float[120];
        int count;

        internal void Bind(StaticVoidRoomSession source, DistantLand target, StreamedWorld streamed)
        {
            session = source;
            land = target;
            world = streamed;
        }

        public struct Timing { public float Median, P95, Worst; public int Samples; }

        /// The middle, 95th percentile and worst of some frame times, in their own unit.
        public static Timing Of(float[] times, int n)
        {
            var sorted = new float[n];
            Array.Copy(times, sorted, n);
            Array.Sort(sorted);
            float At(float share) => n == 0 ? 0 : sorted[Math.Min(n - 1, (int)Math.Ceiling(share * n) - 1)];
            return new Timing { Median = At(.5f), P95 = At(.95f), Worst = At(1), Samples = n };
        }

        void Update()
        {
            if (land == null || land.Most <= 0) return;
            recent[count++ % recent.Length] = Time.unscaledDeltaTime * 1000;
            // The distance this player chose last time, once per session.
            if (!asked)
            {
                asked = true;
                int kept = PlayerPrefs.GetInt(Setting, -1);
                if (kept >= 0 && kept != land.Cells) session.SetViewDistance(kept);
            }
            if (GUIUtility.keyboardControl != 0) return;
            if (Input.GetKeyDown(KeyCode.O)) open = !open;
            if (!open || running != null) return;
            if (Input.GetKeyDown(KeyCode.Minus)) Set(land.Cells <= Least ? 0 : land.Cells - Step);
            if (Input.GetKeyDown(KeyCode.Equals)) Set(land.Cells < Least ? Least : Mathf.Min(land.Most, land.Cells + Step));
            if (Input.GetKeyDown(KeyCode.P)) running = StartCoroutine(Compare());
        }

        void Set(int cells)
        {
            PlayerPrefs.SetInt(Setting, cells);
            PlayerPrefs.Save();
            session.SetViewDistance(cells);
        }

        IEnumerator Compare()
        {
            int far = land.Cells > 0 ? land.Cells : land.Most;
            var eye = Camera.main != null ? Camera.main.transform : null;
            Vector3 from = eye != null ? eye.position : Vector3.zero, facing = eye != null ? eye.eulerAngles : Vector3.zero;
            var times = new float[Frames];
            var found = new Timing[2];
            int triangles = 0, tiles = 0;
            for (int i = 0; i < 2; i++)
            {
                int cells = i == 0 ? 0 : far;
                result = "Measuring " + (cells == 0 ? "chunks only" : cells + " cells") + ". Stand still.";
                session.SetViewDistance(cells);
                float until = Time.realtimeSinceStartup + GiveUp;
                while ((land.Cells != cells || (cells > 0 && !land.Settled)) && Time.realtimeSinceStartup < until) yield return null;
                if (land.Cells != cells || (cells > 0 && !land.Settled)) { result = "Not measured: the view didn't arrive."; running = null; yield break; }
                yield return new WaitForSecondsRealtime(Settle);
                for (int n = 0; n < Frames; n++) { yield return null; times[n] = Time.unscaledDeltaTime * 1000; }
                found[i] = Of(times, Frames);
                triangles = land.Triangles;
                tiles = land.Tiles;
            }
            bool still = eye == null || (Vector3.Distance(from, eye.position) < .5f && Quaternion.Angle(Quaternion.Euler(facing), eye.rotation) < 2);
            float added = found[1].P95 - found[0].P95;
            string F(float v) => v.ToString("0.0", CultureInfo.InvariantCulture);
            string Line(Timing t) => "median " + F(t.Median) + " ms, 95% under " + F(t.P95) + " ms, worst " + F(t.Worst) + " ms";
            result = "Chunks only: " + Line(found[0]) + "\n" + far + " cells: " + Line(found[1]) + "\n" +
                tiles + " tiles, " + triangles + " triangles. Added " + F(added) + " ms: " +
                (!still ? "you moved, so measure again" : found[1].P95 <= FrameBudget && added <= AddedBudget ? "inside the budget" : "over the budget");
            Debug.Log("[view distance] build " + PlaytestGoals.BuildId + ", page " + Page() + ", seed " + world.Seed + ", at " +
                F(from.x) + "," + F(from.y) + "," + F(from.z) + " facing " + F(facing.y) + ", " + Screen.width + "x" + Screen.height +
                ", " + SystemInfo.graphicsDeviceName + "\n" + result);
            running = null;
        }

        // The page's path names the exact build in a browser; nothing after it is kept.
        static string Page() => Uri.TryCreate(Application.absoluteURL, UriKind.Absolute, out var page) ? page.AbsolutePath : "none";

        void OnGUI()
        {
            if (land == null || land.Most <= 0 || !open) return;
            var now = Of(recent, Math.Min(count, recent.Length));
            var box = new Rect(Screen.width * .5f - 230, 44, 460, result == null ? 66 : 132);
            GUILayout.BeginArea(box, GUI.skin.box);
            GUILayout.Label("View distance " + (land.Cells == 0 ? "off" : land.Cells + " of " + land.Most + " cells") +
                (land.Cells > 0 && !land.Settled ? " (arriving)" : "") + "    - and = change it    O hides this");
            GUILayout.Label("Frame " + now.Median.ToString("0.0") + " ms, 95% under " + now.P95.ToString("0.0") + " ms    " +
                land.Tiles + " tiles, " + land.Triangles + " triangles    P compares");
            if (result != null) GUILayout.Label(result);
            GUILayout.EndArea();
        }
    }
}
