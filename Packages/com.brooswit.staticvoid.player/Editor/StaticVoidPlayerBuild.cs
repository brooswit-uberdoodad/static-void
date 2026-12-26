using StaticVoid.Editor;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;

namespace StaticVoid.Player.Build
{
    /// Builds the player of any game's directory (tools/build-player.sh):
    ///   SV_PLAYER_OUT=/abs/new/dir/out Unity -batchmode -nographics -quit -projectPath STATIC_VOID \
    ///     -executeMethod StaticVoid.Player.Build.StaticVoidPlayerBuild.WebGL -logFile -
    /// Its scene is made here and taken away again.
    public static class StaticVoidPlayerBuild
    {
        const string Scene = "Assets/StaticVoidPlayer.unity";
        public static void WebGL()
        {
            var output = StaticVoidBuild.Output("SV_PLAYER_OUT");
            // Without the game's characters or items it goes on, where by default a page would stop at an error in them.
            var caught = PlayerSettings.WebGL.exceptionSupport;
            try
            {
                PlayerSettings.WebGL.exceptionSupport = WebGLExceptionSupport.FullWithoutStacktrace;
                var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
                new GameObject("Static Void Player").AddComponent<GamePlayer>();
                if (!EditorSceneManager.SaveScene(scene, Scene)) throw new System.InvalidOperationException("The player's scene can't be made");
                // The same transport as every game's own build for the web.
                StaticVoidBuild.Player(output, new[] { Scene }, "STATIC_VOID_BROWSER");
            }
            finally
            {
                PlayerSettings.WebGL.exceptionSupport = caught;
                EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
                AssetDatabase.DeleteAsset(Scene);
            }
        }
    }
}
