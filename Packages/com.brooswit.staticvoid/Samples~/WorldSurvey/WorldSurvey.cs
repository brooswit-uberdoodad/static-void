using UnityEngine;
using System.Collections.Generic;

namespace StaticVoid.Samples
{
    // The standalone demo supplies a snapshot produced by the server-side
    // offline test. With no snapshot, wait for the authenticated SDK adapter.
    [RequireComponent(typeof(StreamedWorld))]
    public sealed class WorldSurvey : MonoBehaviour
    {
        Material material;
        Camera eye;
        StreamedWorld view;

        void Awake()
        {
            view = GetComponent<StreamedWorld>();
            material = new Material(Shader.Find("Static Void/Samples/Survey"));
            view.surface = material;
            view.Placed += DrawObjects;
            view.Positioned += Focus;
            eye = Camera.main;
            if (!eye) eye = new GameObject("Survey camera").AddComponent<Camera>();
            eye.orthographic = true;
            eye.orthographicSize = 26;
            eye.transform.rotation = Quaternion.Euler(63, 0, 0);
            eye.clearFlags = CameraClearFlags.SolidColor;
            eye.backgroundColor = new Color(.06f,.12f,.16f);
        }

        void Focus(int x,int z)
        {
            eye.transform.position = new Vector3(x,0,z-3) - eye.transform.forward * 90;
        }

        void DrawObjects(ChunkData chunk, Transform tile, IReadOnlyDictionary<int,TileDefinition> definitions)
        {
            var mesh = SurveyMesh.Build(chunk,definitions);
            if (!mesh) return;
            var child = new GameObject("Landmarks");
            child.transform.SetParent(tile,false);
            child.AddComponent<MeshFilter>().sharedMesh = mesh;
            child.AddComponent<MeshRenderer>().sharedMaterial = material;
            child.AddComponent<OwnedMesh>().owned = mesh;
        }

        void OnDestroy()
        {
            if (view)
            {
                view.Placed -= DrawObjects;
                view.Positioned -= Focus;
            }
            if (material) Destroy(material);
        }
    }
}
