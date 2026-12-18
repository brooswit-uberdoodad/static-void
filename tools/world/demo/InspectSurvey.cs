using System;
using System.IO;
using System.Linq;
using StaticVoid;
using StaticVoid.Samples;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;
using Object = UnityEngine.Object;

// Generated demo project only. No network, world seed, generator or Play Mode.
public static class InspectSurvey
{
    const string ScenePath = "Assets/SurveyPreview.unity";
    const string Folder = "Assets/SurveyMeshes";
    [Serializable] sealed class Window
    {
        public string roomId;
        public int x, z;
        public ChunkData[] chunks;
    }

    static void Check(bool ok, string label)
    {
        if (!ok) throw new InvalidOperationException("Survey: " + label);
    }

    [MenuItem("Tools/Static Void/Inspect Survey (offline)")]
    public static void Inspect()
    {
        Check(!EditorApplication.isPlayingOrWillChangePlaymode, "Edit Mode only");
        if (File.Exists(ScenePath))
        {
            if (EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo())
                EditorSceneManager.OpenScene(ScenePath);
            return;
        }
        if (!EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo()) return;
        Bake();
    }

    // Called once against an empty disposable project by the batch importer.
    public static void Bake()
    {
        Check(!Application.isPlaying && !File.Exists(ScenePath) && !Directory.Exists(Folder),
            "use a fresh demo project");
        var catalog = Resources.Load<TextAsset>("Tiles");
        // Authoring-only exports deliberately omit SurveyEntry and runtime frames.
        const string editorFrame = "Assets/Editor/Frame.json";
        bool authoring = File.Exists(editorFrame);
        Check(authoring != File.Exists("Assets/Resources/Frame.json"), "expected one snapshot source");
        var frame = authoring ? AssetDatabase.LoadAssetAtPath<TextAsset>(editorFrame)
                              : Resources.Load<TextAsset>("Frame");
        var shader = AssetDatabase.LoadAssetAtPath<Shader>("Assets/WorldSurvey/Survey.shader");
        Check(catalog && frame && shader && !ShaderUtil.ShaderHasError(shader), "import inputs");
        var sample = JsonUtility.FromJson<Window>(frame.text);
        var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
        var view = new GameObject("Temporary receiver").AddComponent<StreamedWorld>();
        view.Configure(catalog);
        int positions = 0, received = 0;
        view.Positioned += (x,z) => positions++;
        view.Placed += (data,tile,definitions) => received++;
        view.ApplyWindow(frame.text);
        Check(received == 9 && positions == 1, "initial window");
        view.ApplyWindow(frame.text);
        Check(received == 9 && positions == 2, "warm update duplicated terrain");

        void Reject(string reason, Action<Window> mutate)
        {
            var bad = JsonUtility.FromJson<Window>(frame.text);
            mutate(bad);
            view.ApplyWindow(JsonUtility.ToJson(bad));
            Check(positions == 2 && received == 9 && view.transform.childCount == 0, reason);
        }
        Reject("foreign catalog", f=>f.chunks[0].catalog="mismatch");
        Reject("format", f=>f.chunks[1].format=1);
        Reject("foreign room", f=>f.chunks[0].roomId="other");
        Reject("negative boundary", f=>f.x=-1);
        Reject("duplicate chunk", f=>f.chunks[0]=f.chunks[1]);
        Reject("short heights", f=>f.chunks[0].heights=new float[1]);
        Reject("east seam", f=>f.chunks.First(c=>c.cx==0 && c.cz==0).heights[32]+=1);
        Reject("north seam", f=>f.chunks.First(c=>c.cx==0 && c.cz==0).heights[32*33]+=1);
        Reject("unknown tile", f=>f.chunks.First(c=>c.tiles.Length>0).tiles[0].id=-1);
        Reject("bad rotation", f=>f.chunks.First(c=>c.tiles.Length>0).tiles[0].turns=4);
        Reject("duplicate tile", f=>{
            var chunk=f.chunks.First(c=>c.tiles.Length>=2);
            chunk.tiles[1]=chunk.tiles[0];
        });
        Debug.Log("SURVEY PASS 9 chunks, warm reuse, invalid frame clears, 11 contract rejections");

        AssetDatabase.CreateFolder("Assets","SurveyMeshes");
        var surface = new Material(shader);
        AssetDatabase.CreateAsset(surface,Folder+"/Surface.mat");
        view.surface = surface;
        int landmarks = 0, solids = 0;
        view.Placed += (data,tile,definitions) => {
            string key = "Chunk_" + data.cx + "_" + data.cz;
            var copy = Object.Instantiate(tile.gameObject);
            copy.name = key;
            copy.transform.position = tile.position;
            var filter = copy.GetComponent<MeshFilter>();
            var terrain = Object.Instantiate(filter.sharedMesh);
            AssetDatabase.CreateAsset(terrain,Folder+"/"+key+".asset");
            filter.sharedMesh = terrain;
            copy.GetComponent<MeshCollider>().sharedMesh = terrain;
            var points = terrain.vertices;
            Check(points.Length == 1089 && terrain.triangles.Length == 6144, "surface dimensions");
            for (int i=0;i<points.Length;i++)
                Check(points[i].y == data.heights[i], "height sample");
            var expected = data.tiles.Count(t=>definitions[t.id].solidHeight>0);
            Check(expected == copy.GetComponents<BoxCollider>().Length, "solid count");
            solids += expected;
            var geometry = SurveyMesh.Build(data,definitions);
            if (!geometry) return;
            Check(geometry.vertexCount == data.tiles.Sum(t=>definitions[t.id].boxes.Length)*20,
                  "landmark catalog geometry");
            AssetDatabase.CreateAsset(geometry,Folder+"/"+key+"_tiles.asset");
            var props = new GameObject("Tile geometry");
            props.transform.SetParent(copy.transform,false);
            props.AddComponent<MeshFilter>().sharedMesh = geometry;
            props.AddComponent<MeshRenderer>().sharedMaterial = surface;
            landmarks++;
        };
        view.ApplyWindow(frame.text);
        Check(received==18 && positions==3 && solids>0 && landmarks>0, "valid frame after clear");
        view.ClearWorld("");
        Object.DestroyImmediate(view.gameObject);
        var eye = new GameObject("Survey camera").AddComponent<Camera>();
        eye.orthographic = true;
        eye.orthographicSize = 26;
        eye.transform.rotation = Quaternion.Euler(63,0,0);
        eye.transform.position = new Vector3(sample.x,0,sample.z-3) - eye.transform.forward * 90;
        eye.clearFlags = CameraClearFlags.SolidColor;
        eye.backgroundColor = new Color(.06f,.12f,.16f);
        AssetDatabase.SaveAssets();
        Check(EditorSceneManager.SaveScene(scene,ScenePath), "save");
        var loaded = EditorSceneManager.OpenScene(ScenePath);
        var roots = loaded.GetRootGameObjects();
        Check(roots.Count(r=>r.GetComponent<MeshCollider>())==9 &&
              roots.Sum(r=>r.GetComponents<BoxCollider>().Length)==solids &&
              roots.Sum(r=>r.GetComponentsInChildren<MeshRenderer>().Length)==9+landmarks &&
              roots.All(r=>!r.GetComponent<StreamedWorld>()), "saved scene reload");
        Debug.Log($"SURVEY PASS baked {landmarks} landmark meshes, {solids} solids, 9 terrain meshes and colliders; reloaded {ScenePath}");
    }
}
