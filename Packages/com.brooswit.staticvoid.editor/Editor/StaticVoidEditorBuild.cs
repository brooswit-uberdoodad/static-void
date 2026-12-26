using StaticVoid.Editor;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;

namespace StaticVoid.EditorApp.Build
{
    /// Builds the Static Void Editor for a browser window (tools/build-editor.sh):
    ///   SV_EDITOR_OUT=/abs/new/dir/out Unity -batchmode -nographics -quit -projectPath STATIC_VOID \
    ///     -executeMethod StaticVoid.EditorApp.Build.StaticVoidEditorBuild.WebGL -logFile -
    /// Its scene is made here and taken away again, and no setting is left changed.
    public static class StaticVoidEditorBuild
    {
        const string Scene = "Assets/StaticVoidEditorApp.unity";
        public static void WebGL()
        {
            var output = StaticVoidBuild.Output("SV_EDITOR_OUT");
            // Unity refuses to ask an http address unless a build says that it may.
            // The editor asks only its own program, on 127.0.0.1 (HttpHost).
            var http = PlayerSettings.insecureHttpOption;
            // Half of an edit can be anything. A tile that can't be drawn then is
            // caught (TileView), where by default a page would stop at it.
            var caught = PlayerSettings.WebGL.exceptionSupport;
            try
            {
                PlayerSettings.insecureHttpOption = InsecureHttpOption.AlwaysAllowed;
                PlayerSettings.WebGL.exceptionSupport = WebGLExceptionSupport.FullWithoutStacktrace;
                var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
                new GameObject("Static Void Editor").AddComponent<EditorApp>();
                if (!EditorSceneManager.SaveScene(scene, Scene)) throw new System.InvalidOperationException("The editor's scene can't be made");
                StaticVoidBuild.Player(output, new[] { Scene });
            }
            finally
            {
                PlayerSettings.insecureHttpOption = http;
                PlayerSettings.WebGL.exceptionSupport = caught;
                EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
                AssetDatabase.DeleteAsset(Scene);
            }
        }
    }
}
