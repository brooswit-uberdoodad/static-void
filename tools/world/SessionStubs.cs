// Just enough of Unity for SessionCheck.cs and CombatSoundsCheck.cs to compile and
// run the real StaticVoidRoomSession, and what plays its combat sounds, without a
// player, a page or a scene.
using System;

namespace UnityEngine
{
    public class Object
    {
        public string name = "Object";
        public static void Destroy(object o) { }
        public static T FindAnyObjectByType<T>() where T : class => null;
    }
    public class Component : Object
    {
        public Transform transform = new Transform();
        public T GetComponent<T>() where T : new() => new T();
    }
    public class MonoBehaviour : Component
    {
        public GameObject gameObject = new GameObject();
        public bool enabled = true, isActiveAndEnabled = true;
    }
    public class GameObject : Object
    {
        public Transform transform = new Transform();
        public bool activeSelf = true;
        public GameObject(string name = "") { this.name = name; }
        public static GameObject CreatePrimitive(PrimitiveType p) => new GameObject();
        public T GetComponent<T>() where T : new() => new T();
        public T AddComponent<T>() where T : new() => new T();
        public void SetActive(bool on) { activeSelf = on; }
    }
    public class Transform
    {
        public Vector3 position, localScale;
        public int childCount;
        // Turned a quarter round, or not at all.
        public bool turned;
        public void SetParent(Transform t, bool b) { }
        public Vector3 TransformPoint(Vector3 v) => v;
        public Vector3 InverseTransformPoint(Vector3 v) => v;
        public Vector3 InverseTransformDirection(Vector3 v) => turned ? new Vector3(-v.z, v.y, v.x) : v;
    }
    public enum PrimitiveType { Capsule }
    public class Collider { }
    public class Material { }
    public class MaterialPropertyBlock { public void SetColor(string name, Color value) { } }
    public class MeshRenderer { public Material sharedMaterial; public void SetPropertyBlock(MaterialPropertyBlock b) { } }
    public static class Resources
    {
        // What a game's folder holds; empty unless a check says.
        public static Func<string, object> Holds = s => null;
        public static T Load<T>(string s) => (T)Holds(s);
    }
    public class AudioClip : Object { }
    public class AudioListener : MonoBehaviour { }
    public enum AudioRolloffMode { Linear }
    public class AudioSource : MonoBehaviour
    {
        // Each sound as it starts.
        public static Action<AudioSource> Played = s => { };
        public AudioClip clip;
        public float volume, minDistance, maxDistance, spatialBlend, dopplerLevel;
        public bool loop, playOnAwake, isPlaying;
        public AudioRolloffMode rolloffMode;
        public void Play() { isPlaying = true; Played(this); }
        public void Stop() { isPlaying = false; }
    }
    public class Camera : MonoBehaviour { public static Camera main; }
    public class TextAsset { public string text; }
    public static class Debug
    {
        public static void Log(object o) { }
        public static void LogWarning(object o) { }
        public static void LogError(object o) { }
    }
    public struct Color { public Color(float r, float g, float b, float a = 1) { } }
    public struct Vector3
    {
        public static Vector3 zero;
        public float x, y, z;
        public Vector3(float x, float y, float z) { this.x = x; this.y = y; this.z = z; }
        public float sqrMagnitude => x * x + y * y + z * z;
        public void Normalize() { var m = (float)Math.Sqrt(sqrMagnitude); if (m > 0) this /= m; }
        public static Vector3 operator /(Vector3 v, float f) => new Vector3(v.x / f, v.y / f, v.z / f);
        public static Vector3 up => new Vector3(0, 1, 0);
        public static Vector3 operator +(Vector3 a, Vector3 b) => new Vector3(a.x + b.x, a.y + b.y, a.z + b.z);
        public static Vector3 operator -(Vector3 a, Vector3 b) => new Vector3(a.x - b.x, a.y - b.y, a.z - b.z);
        public static Vector3 operator *(Vector3 v, float f) => new Vector3(v.x * f, v.y * f, v.z * f);
        public static float Distance(Vector3 a, Vector3 b) => (float)Math.Sqrt((a - b).sqrMagnitude);
        public static float Angle(Vector3 a, Vector3 b) => 0;
    }
    public static class Time
    {
        public static float time;
        public static double realtimeSinceStartupAsDouble;
        public static float unscaledTime => time;
    }
    public static class Mathf
    {
        public static int Abs(int n) => Math.Abs(n);
        public static float Abs(float n) => Math.Abs(n);
        public static float Max(float a, float b) => Math.Max(a, b);
        public static float Max(float a, float b, float c) => Math.Max(a, Math.Max(b, c));
        public static int RoundToInt(float v) => (int)Math.Round(v);
        public static float Clamp01(float v) => Math.Max(0, Math.Min(1, v));
    }
    // Hands over the frame the check made, in place of reading it from text.
    public static class JsonUtility
    {
        public static object Next;
        public static T FromJson<T>(string s) => (T)Next;
    }
    public static class Application { public static string absoluteURL; }
}

namespace StaticVoid
{
    // Open, flat ground.
    public class StreamedWorld : UnityEngine.MonoBehaviour
    {
        public void ApplyWindow(string frame) { }
        public void ApplyTowns(StaticVoidTownsFrame frame) { }
        public void ClearWorld(string reason) { }
        public bool TryHeight(int x, int z, out float height) { height = 0; return true; }
        public bool TryFeet(double x, double z, double y, out float height) { height = 0; return true; }
        public WalkColumn Column(int x, int z) => null;
    }
}
