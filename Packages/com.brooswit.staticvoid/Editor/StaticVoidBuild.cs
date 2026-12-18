using System;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace StaticVoid.Editor
{
    /// Batch builds for CI. A game's project calls, for example:
    ///   SV_WEB_OUT=/abs/new/dir/out Unity -batchmode -nographics -quit -projectPath GAME \
    ///     -executeMethod StaticVoid.Editor.StaticVoidBuild.WebGL -logFile -
    /// It builds the scenes enabled in Build Settings for the browser transport,
    /// uncompressed, into a new folder named `out` (the file names
    /// tools/assemble-browser.mjs expects). Player settings are left unchanged.
    public static class StaticVoidBuild
    {
        public static void WebGL()
        {
            var output = Environment.GetEnvironmentVariable("SV_WEB_OUT");
            if (!Application.isBatchMode || string.IsNullOrEmpty(output) || !Path.IsPathRooted(output) ||
                Path.GetFileName(output.TrimEnd('/', '\\')) != "out" || Directory.Exists(output) || File.Exists(output))
                throw new InvalidOperationException("Set SV_WEB_OUT to a new absolute folder named out, in batch mode");
            var scenes = EditorBuildSettings.scenes.Where(s => s.enabled).Select(s => s.path).ToArray();
            if (scenes.Length == 0) throw new InvalidOperationException("No enabled scenes in Build Settings");

            var compression = PlayerSettings.WebGL.compressionFormat;
            try
            {
                PlayerSettings.WebGL.compressionFormat = WebGLCompressionFormat.Disabled;
                var report = BuildPipeline.BuildPlayer(new BuildPlayerOptions {
                    target = BuildTarget.WebGL, scenes = scenes, locationPathName = output,
                    extraScriptingDefines = new[] { "STATIC_VOID_BROWSER" },
                    options = BuildOptions.StrictMode
                });
                if (report.summary.result != BuildResult.Succeeded || report.summary.totalErrors != 0)
                    throw new InvalidOperationException("WebGL build failed: " + report.summary.result);
                Debug.Log("STATIC VOID WEBGL BUILT " + output);
            }
            finally
            {
                PlayerSettings.WebGL.compressionFormat = compression;
            }
        }
    }
}
