using System;
using System.Linq;
using StaticVoid;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;

// Editor-only. Compare the grid trace with the actual consumer's rectangular
// footprint. No raycasts, Rigidbody simulation, gameplay or network connection.
public static class ReplayMenu
{
    [MenuItem("Tools/Static Void/Replay survey grid (offline)")]
    public static void Run()
    {
        if (EditorApplication.isPlayingOrWillChangePlaymode)
            throw new InvalidOperationException("Edit Mode only");
        var frame = Resources.Load<TextAsset>("Frame");
        var catalog = Resources.Load<TextAsset>("Tiles");
        var fixture = AssetDatabase.LoadAssetAtPath<TextAsset>("Assets/Editor/replay.json");
        string trace = ReplayChecks.Run(frame.text, catalog.text, fixture.text);

        var temp = EditorSceneManager.NewPreviewScene();
        try
        {
            var root = new GameObject("Temporary replay");
            SceneManager.MoveGameObjectToScene(root, temp);
            var view = root.AddComponent<StreamedWorld>();
            view.Configure(catalog);
            view.ApplyWindow(frame.text);
            // Fixture v1: tile 30 has turns=1. Its south face is at Z=-17.5;
            // a northward step into Z=-17 must stop, X=20 must stay clear.
            var wreck = root.GetComponentsInChildren<BoxCollider>().Single(box => {
                var p = box.transform.TransformPoint(box.center);
                return p.x == 21 && p.z == -15;
            });
            if (wreck.size.x != 1 || wreck.size.z != 5)
                throw new InvalidOperationException("Rotated consumer footprint mismatch");
            Debug.Log("GRID FACE 21 -17.5 1 5");
            foreach (var line in trace.Split('\n')) Debug.Log("GRID TRACE " + line);
        }
        finally
        {
            EditorSceneManager.ClosePreviewScene(temp);
        }
    }
}
