using System;
using System.Runtime.InteropServices;
using StaticVoid.Authoring;
using UnityEngine;

namespace StaticVoid.EditorApp
{
    /// The Static Void Editor. Alone in its scene; which game it opens is up to
    /// the program that gave it its link (project/host.cjs --app).
    public sealed class EditorApp : MonoBehaviour
    {
        /// Where it isn't a page: the same link that a browser would get.
        public const string Link = "SV_EDITOR_LINK";
        ImguiSurface surface;
        TileView tiles;
        bool unsaved;

        public EditorScreen Screen { get; private set; }

        void Awake()
        {
            // No layout is asked of Unity, so it needn't work one out.
            useGUILayout = false;
            // What the host answers comes also while the user is in another window.
            Application.runInBackground = true;
            // Unity wants a camera that wipes the window. There is nothing for it to see.
            var wipe = gameObject.AddComponent<Camera>();
            wipe.cullingMask = 0;
            wipe.clearFlags = CameraClearFlags.SolidColor;
            wipe.backgroundColor = Color.black;
            string link = Application.platform == RuntimePlatform.WebGLPlayer ? Application.absoluteURL : Environment.GetEnvironmentVariable(Link);
            // Here and not above: Unity lets nothing make a style while it makes this.
            surface = new ImguiSurface();
            Screen = new EditorScreen(new HttpHost(this, link));
            tiles = new TileView(transform, Resources.Load<Material>("StaticVoidEditorTile"));
            Screen.Views["tile"] = tiles;
        }
        void OnGUI() { surface.Pass(Screen.Draw); }
        void Update()
        {
            tiles.Render();
            bool any = Screen.Data != null && Screen.Data.Changed;
            if (any == unsaved) return;
            unsaved = any;
#if UNITY_WEBGL && !UNITY_EDITOR
            StaticVoidEditor_Unsaved(any ? 1 : 0);
#endif
        }
        void OnDestroy() { tiles?.Dispose(); }

#if UNITY_WEBGL && !UNITY_EDITOR
        [DllImport("__Internal")] static extern void StaticVoidEditor_Unsaved(int any);
#endif
    }
}
