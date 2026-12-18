// Only copied into a new disposable authoring project. Build only, never auto-run.
using System;
using System.IO;
using StaticVoid;
using StaticVoid.Samples;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;

public static class SurveyBuild
{
    public static void Compile()
    {
        var output = Environment.GetEnvironmentVariable("SV_WEB_OUT");
        const string path = "Assets/SurveyV1.unity";
        if (!Application.isBatchMode || Application.isPlaying || string.IsNullOrEmpty(output) ||
            !Path.IsPathRooted(output) || Directory.Exists(output) || File.Exists(path))
            throw new InvalidOperationException("Expected a new batch project and private output");
        var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
        var camera = new GameObject("Survey camera").AddComponent<Camera>();
        camera.tag = "MainCamera";
        var root = new GameObject("SurveyV1");
        root.AddComponent<WorldSurvey>(); // RequireComponent supplies StreamedWorld
        root.AddComponent<SurveyController>();
        if (!root.GetComponent<StreamedWorld>() || !Resources.Load<TextAsset>("Tiles") ||
            Resources.Load<TextAsset>("Frame") || !Resources.Load<Shader>("Survey") ||
            !EditorSceneManager.SaveScene(scene, path))
            throw new InvalidOperationException("Incomplete live-only survey scene");

        var previous = PlayerSettings.WebGL.template;
        var compression = PlayerSettings.WebGL.compressionFormat;
        try
        {
            PlayerSettings.WebGL.template = "PROJECT:SurveyV1";
            PlayerSettings.WebGL.compressionFormat = WebGLCompressionFormat.Disabled;
            var report = BuildPipeline.BuildPlayer(new BuildPlayerOptions {
                target = BuildTarget.WebGL, scenes = new[] { path }, locationPathName = output,
                options = BuildOptions.StrictMode
            });
            if (report.summary.result != BuildResult.Succeeded || report.summary.totalErrors != 0)
                throw new InvalidOperationException("Survey player compilation failed");
            Debug.Log("SURVEY V1 COMPILED: live scene, typed receiver, no Frame resource");
        }
        finally
        {
            PlayerSettings.WebGL.template = previous;
            PlayerSettings.WebGL.compressionFormat = compression;
        }
    }
}
