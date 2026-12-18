using System;
using System.Linq;
using StaticVoid;
using UnityEditor;
using UnityEditor.PackageManager;
using UnityEditor.SceneManagement;
using UnityEngine;

public static class AuthoringCheck
{
    const string ScenePath = "Assets/Scenes/StaticVoidMVP.unity";
    const string Runtime = "Packages/com.brooswit.staticvoid/Runtime/";

    static void Require(bool valid, string detail)
    {
        if (!valid) throw new InvalidOperationException("Authoring check: " + detail);
    }

    static T Linked<T>(GameObject root) where T : MonoBehaviour
    {
        var component = root.GetComponent<T>();
        var path = Runtime + typeof(T).Name + ".cs";
        Require(component != null && AssetDatabase.GetAssetPath(MonoScript.FromMonoBehaviour(component)) == path, path);
        return component;
    }

    [MenuItem("Tools/Static Void/Check authoring scene")]
    public static void Run()
    {
        Require(!EditorApplication.isPlayingOrWillChangePlaymode, "Edit Mode only");
        var package = UnityEditor.PackageManager.PackageInfo.FindForAssetPath(Runtime + "StreamedWorld.cs");
        Require(package != null && package.name == "com.brooswit.staticvoid" &&
                package.source == PackageSource.Embedded, "expected embedded Static Void source");
        Require(PlayerSettings.companyName == "brooswit-uberdoodad" &&
                PlayerSettings.productName == "Static Void", "standalone project settings");
        Require(AssetDatabase.AssetPathToGUID(ScenePath) == "e8d7c1446e7440b2b7ef1db0ee82d8bd", ScenePath);
        var shader = AssetDatabase.LoadAssetAtPath<Shader>(Runtime + "StaticVoidFlatColor.shader");
        var floor = AssetDatabase.LoadAssetAtPath<Material>("Assets/Resources/StaticVoidFloor.mat");
        Require(floor != null && shader != null && floor.shader == shader, "StaticVoidFloor");

        // Inspect the on-disk scene in isolation, even if the author has unsaved edits open.
        var scene = EditorSceneManager.OpenPreviewScene(ScenePath);
        Require(EditorSceneManager.IsPreviewScene(scene), "expected a disposable preview");
        try
        {
            var roots = scene.GetRootGameObjects();
            // The world arrives from the server at play time; the scene holds only the viewer.
            Require(roots.Length == 2, "unexpected root count");
            var camera = roots.Single(r => r.GetComponent<Camera>());
            var controls = Linked<StaticVoidFirstPerson>(camera);
            Require(camera.name == "Main Camera" && camera.transform.position == new Vector3(0,3,-8) &&
                    camera.GetComponent<Camera>() != null && controls.moveSpeed == 4f &&
                    controls.lookSpeed == 2f && controls.pitchLimit == 80f, "camera settings");
            var light = roots.Single(r => r.GetComponent<Light>()).GetComponent<Light>();
            Require(light != null && light.name == "Directional Light" && light.type == LightType.Directional &&
                    light.intensity == 1f, "directional light");

            using var edit = new SerializedObject(controls);
            foreach (var speed in new[] { 5f, 4f })
            {
                edit.FindProperty(nameof(controls.moveSpeed)).floatValue = speed;
                edit.ApplyModifiedPropertiesWithoutUndo();
                edit.Update();
                Require(controls.moveSpeed == speed && edit.FindProperty(nameof(controls.moveSpeed)).floatValue == speed,
                    "move speed edit");
            }
        }
        finally
        {
            Require(EditorSceneManager.ClosePreviewScene(scene), "preview cleanup");
        }
        Debug.Log("AUTHOR PASS StaticVoidMVP embedded package, scene links, settings and Inspector edit roundtrip");
    }
}
