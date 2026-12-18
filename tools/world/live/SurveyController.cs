using System;
using System.Runtime.InteropServices;
using StaticVoid;
using UnityEngine;
using Window = StaticVoid.SurveyPredictionV1.Window;

// Added by the private WebGL bootstrap after WorldSurvey. No offline world.
public sealed class SurveyController : MonoBehaviour
{
#if UNITY_WEBGL && !UNITY_EDITOR
    [DllImport("__Internal")] static extern int SVSurveyOpen(int host);
    [DllImport("__Internal")] static extern int SVSurveyMove(string joinId, uint sequence, int dx, int dy);
    [DllImport("__Internal")] static extern void SVSurveyClose();

    const string CatalogHash = "f65a4b9f718edd04c5921717a5632ac65dbd0ff7cc75577b929830c9e078a10e";
    StreamedWorld world;
    WorldCatalog catalog;
    Camera eye;
    SurveyPredictionV1 prediction;
    Window confirmed;
    bool open;
    string status = "";

    void Open(bool host)
    {
        if (open) return;
        if (catalog == null)
        {
            world = GetComponent<StreamedWorld>();
            eye = Camera.main;
            var source = Resources.Load<TextAsset>("Tiles");
            if (!world || !eye || !source || gameObject.name != "SurveyV1")
            {
                status = "Survey scene or Tiles missing.";
                return;
            }
            using (var sha = System.Security.Cryptography.SHA256.Create())
            {
                var hash = BitConverter.ToString(sha.ComputeHash(source.bytes)).Replace("-", "").ToLowerInvariant();
                if (hash != CatalogHash) { status = "Wrong survey catalog."; return; }
            }
            world.Configure(source);
            catalog = JsonUtility.FromJson<WorldCatalog>(source.text);
            eye.orthographicSize = 12;
        }
        open = true;
        status = "Waiting for survey...";
        if (SVSurveyOpen(host ? 1 : 0) != 1) Close("Could not open survey.");
    }

    [UnityEngine.Scripting.Preserve]
    private void SurveyFrame(string json)
    {
        if (!open) return;
        var frame = new Window { processed = uint.MaxValue, x = int.MinValue, z = int.MinValue };
        try { JsonUtility.FromJsonOverwrite(json, frame); }
        catch (ArgumentException) { Close("Invalid survey data."); return; }
        if (frame.roomId != "alpha" || string.IsNullOrEmpty(frame.joinId) ||
            (confirmed == null ? frame.processed != 0 : frame.joinId != confirmed.joinId))
        {
            Close("Invalid survey session.");
            return;
        }

        // ApplyWindow returns void and clears invalid windows. Only this call's
        // synchronous Positioned signal admits the snapshot to prediction.
        bool positioned = false;
        void Check(int x, int z) => positioned = x == frame.x && z == frame.z;
        world.Positioned += Check;
        try { world.ApplyWindow(json); }
        finally { world.Positioned -= Check; }
        if (!positioned) { Close(WindowError(frame)); return; }

        if (prediction == null)
            prediction = new SurveyPredictionV1("alpha", frame.joinId, catalog, CatalogHash);
        if (!prediction.Observe(frame)) { Close("Invalid survey confirmation."); return; }

        // Multiple coalesced steps can return to the same cell without rejection.
        if (confirmed == null) status = "Ready. Step left to cross the seam.";
        else if (frame.processed == confirmed.processed + 1 && frame.x == confirmed.x && frame.z == confirmed.z)
            status = "Server rejected step " + frame.processed + ". Position unchanged.";
        else status = "Server confirmed.";
        confirmed = frame;
        if (frame.processed == uint.MaxValue) Close("Sequence exhausted. Start a new survey.");
    }

    // Explain a rejected window only. StreamedWorld still decides admission.
    internal static string WindowError(Window frame)
    {
        if (frame.chunks != null)
            foreach (var chunk in frame.chunks)
                if (chunk?.catalog?.Length == 64 && chunk.catalog != CatalogHash)
                    return "Client and server terrain definitions don't match.\nUse matching builds, then Host or Join.";
        return "Invalid survey window.";
    }

    [UnityEngine.Scripting.Preserve]
    private void SurveyClosed(string unused) => Close("Survey connection closed.");

    void OnDisable() => Close("");

    void Close(string message)
    {
        if (!open) return;
        open = false;
        status = message;
        confirmed = null;
        prediction?.Dispose();
        prediction = null;
        SVSurveyClose();
        if (world) world.ClearWorld("");
    }

    void Update()
    {
        if (!open) return;
        if (Input.GetKeyDown(KeyCode.Escape)) { Close("Left survey."); return; }
        if (confirmed == null) return;
        if (Input.GetKeyDown(KeyCode.UpArrow) || Input.GetKeyDown(KeyCode.W)) Step(0, 1);
        else if (Input.GetKeyDown(KeyCode.DownArrow) || Input.GetKeyDown(KeyCode.S)) Step(0, -1);
        else if (Input.GetKeyDown(KeyCode.LeftArrow) || Input.GetKeyDown(KeyCode.A)) Step(-1, 0);
        else if (Input.GetKeyDown(KeyCode.RightArrow) || Input.GetKeyDown(KeyCode.D)) Step(1, 0);
    }

    void Step(int dx, int dz)
    {
        var s = prediction.State;
        if (s.held || s.pending >= GridPrediction.MaxPending || s.processed >= uint.MaxValue - (uint)s.pending)
        {
            status = "Waiting for survey confirmation. Not sent.";
            return;
        }
        if (!prediction.TryStep(dx, dz, out var move))
        {
            status = "Blocked locally. Step not sent.";
            return;
        }
        status = "Step pending.";
        if (SVSurveyMove(move.joinId, move.sequence, move.dx, move.dy) != 1)
            Close("Step dispatch failed. Survey closed.");
    }

    void Marker(int x, int z, Color color)
    {
        const int size = StreamedWorld.Size;
        foreach (var chunk in confirmed.chunks)
        {
            int u = x - chunk.cx * size, v = z - chunk.cz * size;
            if (u < 0 || v < 0 || u >= size || v >= size) continue;
            float h = chunk.heights[v * (size + 1) + u];
            var p = eye.WorldToScreenPoint(new Vector3(x, h, z));
            GUI.color = Color.black;
            GUI.DrawTexture(new Rect(p.x - 7, Screen.height - p.y - 7, 14, 14), Texture2D.whiteTexture);
            GUI.color = color;
            GUI.DrawTexture(new Rect(p.x - 5, Screen.height - p.y - 5, 10, 10), Texture2D.whiteTexture);
            return;
        }
    }

    void OnGUI()
    {
        if (confirmed == null)
        {
            float left = Screen.width * .5f - 170, top = Screen.height * .5f - 60;
            GUI.Box(new Rect(left, top, 340, 130), "World Survey  /  alpha");
            if (!open)
            {
                if (GUI.Button(new Rect(left + 20, top + 34, 140, 38), "Host")) Open(true);
                if (GUI.Button(new Rect(left + 180, top + 34, 140, 38), "Join")) Open(false);
            }
            GUI.Label(new Rect(left + 20, top + 80, 310, 44), open ? status + "  Esc: cancel" : status);
            return;
        }

        var s = prediction.State;
        var tint = GUI.color;
        // WorldSurvey looks north in orthographic projection, so screen X
        // is independent of terrain height and Z.
        float seam = eye.WorldToScreenPoint(new Vector3(-.5f, 0, 0)).x;
        GUI.color = Color.cyan;
        GUI.DrawTexture(new Rect(seam - 1, 0, 2, Screen.height), Texture2D.whiteTexture);
        Marker(s.confirmedX, s.confirmedZ, Color.yellow);
        if (s.x != s.confirmedX || s.z != s.confirmedZ) Marker(s.x, s.z, Color.white);
        GUI.color = tint;
        GUI.Box(new Rect(10, 10, 460, 82),
            $"Confirmed ({s.confirmedX}, {s.confirmedZ})    Projected ({s.x}, {s.z})    Ack {s.processed}    Pending {s.pending}\n" +
            status + "\nWASD / arrows: step   |   Cyan: X = -0.5   |   Esc: leave");
    }
#endif
}
