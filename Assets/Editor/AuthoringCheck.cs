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
        var package = UnityEditor.PackageManager.PackageInfo.FindForAssetPath(Runtime + "StaticVoidDungeonPreview.cs");
        Require(package != null && package.name == "com.brooswit.staticvoid" &&
                package.source == PackageSource.Embedded, "expected embedded Static Void source");
        Require(PlayerSettings.companyName == "brooswit-uberdoodad" &&
                PlayerSettings.productName == "Static Void", "standalone project settings");
        Require(AssetDatabase.AssetPathToGUID(ScenePath) == "e8d7c1446e7440b2b7ef1db0ee82d8bd", ScenePath);
        var shader = AssetDatabase.LoadAssetAtPath<Shader>(Runtime + "StaticVoidFlatColor.shader");
        foreach (var name in new[] { "StaticVoidFloor", "StaticVoidWall" })
        {
            var material = AssetDatabase.LoadAssetAtPath<Material>("Assets/Resources/" + name + ".mat");
            Require(material != null && shader != null && material.shader == shader, name);
        }

        // Inspect the on-disk scene in isolation, even if the author has unsaved edits open.
        var scene = EditorSceneManager.OpenPreviewScene(ScenePath);
        Require(EditorSceneManager.IsPreviewScene(scene), "expected a disposable preview");
        try
        {
            var roots = scene.GetRootGameObjects();
            Require(roots.Length == 3, "unexpected root count");
            var dungeon = Linked<StaticVoidDungeonPreview>(roots.Single(r => r.GetComponent<StaticVoidDungeonPreview>()));
            Require(dungeon.seed == 12345 && dungeon.width == 24 && dungeon.height == 24 &&
                    dungeon.roomCount == 6 && dungeon.tileSize == 2f, "dungeon settings");
            Require(dungeon.name == "Dungeon Preview" && dungeon.transform.position == new Vector3(-23,0,-23),
                "dungeon root");
            var camera = roots.Single(r => r.GetComponent<Camera>());
            var controls = Linked<StaticVoidFirstPerson>(camera);
            Require(camera.name == "Main Camera" && camera.transform.position == new Vector3(0,3,-8) &&
                    camera.GetComponent<Camera>() != null && controls.moveSpeed == 4f &&
                    controls.lookSpeed == 2f && controls.pitchLimit == 80f, "camera settings");
            var light = roots.Single(r => r.GetComponent<Light>()).GetComponent<Light>();
            Require(light != null && light.name == "Directional Light" && light.type == LightType.Directional &&
                    light.intensity == 1f, "directional light");

            using var edit = new SerializedObject(dungeon);
            foreach (var seed in new[] { 12346, 12345 })
            {
                edit.FindProperty(nameof(dungeon.seed)).intValue = seed;
                edit.ApplyModifiedPropertiesWithoutUndo();
                edit.Update();
                Require(dungeon.seed == seed && edit.FindProperty(nameof(dungeon.seed)).intValue == seed, "seed edit");
            }
        }
        finally
        {
            Require(EditorSceneManager.ClosePreviewScene(scene), "preview cleanup");
        }
        Debug.Log("AUTHOR PASS StaticVoidMVP embedded package, scene links, settings and preview edit roundtrip");
    }
}
