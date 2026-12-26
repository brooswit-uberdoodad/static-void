// As much of Unity as the streamed world and the telemetry host ask for, so that
// telemetry/workload.cjs can run the shipped files on plain Mono. Nothing is drawn and
// a mesh only keeps its numbers: this times our own code, never Unity's.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Reflection;
using System.Web.Script.Serialization;

namespace UnityEngine
{
    [Flags] public enum HideFlags { None = 0, HideAndDontSave = 61 }
    public enum RuntimeInitializeLoadType { BeforeSceneLoad }
    [AttributeUsage(AttributeTargets.Method)] public sealed class RuntimeInitializeOnLoadMethodAttribute : Attribute { public RuntimeInitializeOnLoadMethodAttribute(RuntimeInitializeLoadType when) { } }
    [AttributeUsage(AttributeTargets.Class)] public sealed class DefaultExecutionOrderAttribute : Attribute { public DefaultExecutionOrderAttribute(int order) { } }

    public class Object
    {
        bool gone;
        public string name;
        public HideFlags hideFlags;
        public static implicit operator bool(Object o) { return !ReferenceEquals(o, null) && !o.gone; }
        public static void Destroy(Object o) { DestroyImmediate(o); }
        public static void DestroyImmediate(Object o)
        {
            if (!o) return;
            o.gone = true;
            var g = o as GameObject;
            if (ReferenceEquals(g, null)) return;
            foreach (var c in g.parts) { c.gone = true; Scene.Tell(c, "OnDisable"); Scene.Tell(c, "OnDestroy"); }
            foreach (var child in g.transform.children.ToArray()) DestroyImmediate(child.gameObject);
            if (g.transform.parent) g.transform.parent.children.Remove(g.transform);
        }
        public static void DontDestroyOnLoad(Object o) { }
    }
    public class Component : Object { public GameObject gameObject; public Transform transform { get { return gameObject.transform; } } }
    public sealed class Transform : Component
    {
        internal readonly List<Transform> children = new List<Transform>();
        internal Transform parent;
        public Vector3 localPosition;
        public void SetParent(Transform to, bool stays) { if (parent) parent.children.Remove(this); parent = to; to.children.Add(this); }
    }
    public sealed class GameObject : Object
    {
        internal readonly List<Component> parts = new List<Component>();
        Transform place;
        public Transform transform { get { return place; } }
        public bool active = true;
        public GameObject(string called) { name = called; place = new Transform { gameObject = this }; }
        public T AddComponent<T>() where T : Component, new() { var c = new T { gameObject = this }; parts.Add(c); Scene.Tell(c, "OnEnable"); return c; }
        public T GetComponent<T>() where T : Component { foreach (var c in parts) { var t = c as T; if (!ReferenceEquals(t, null)) return t; } return null; }
        public void SetActive(bool on) { active = on; }
    }
    public class MonoBehaviour : Component { public void StartCoroutine(IEnumerator work) { Scene.Coroutines.Add(new KeyValuePair<MonoBehaviour, IEnumerator>(this, work)); } }
    public sealed class WaitForEndOfFrame { }
    /// Calls what Unity would call.
    static class Scene
    {
        internal static readonly List<KeyValuePair<MonoBehaviour, IEnumerator>> Coroutines = new List<KeyValuePair<MonoBehaviour, IEnumerator>>();
        internal static void Tell(object to, string what)
        {
            var m = to.GetType().GetMethod(what, BindingFlags.Instance | BindingFlags.NonPublic | BindingFlags.Public, null, Type.EmptyTypes, null);
            if (m != null) m.Invoke(to, null);
        }
        internal static void EndOfFrame()
        {
            Coroutines.RemoveAll(c => !c.Key);
            foreach (var c in Coroutines) c.Value.MoveNext();
        }
        internal static void Draw() { Camera.Draw(); }
    }

    public sealed class Camera : Component
    {
        public static Action<Camera> onPreCull, onPostRender;
        internal static void Draw() { if (onPreCull != null) onPreCull(null); if (onPostRender != null) onPostRender(null); }
    }
    public sealed class Material : Object { }
    public sealed class MeshFilter : Component { public Mesh sharedMesh; }
    public sealed class MeshCollider : Component { public Mesh sharedMesh; }
    public sealed class MeshRenderer : Component { public Material sharedMaterial; }
    public sealed class BoxCollider : Component { public Vector3 center, size; }
    public sealed class Mesh : Object
    {
        // How many were made, and a sum over every corner of them, to compare two runs.
        internal static long Made, Corners; internal static double Sum;
        public Rendering.IndexFormat indexFormat;
        // Unity hands out copies of what it keeps.
        Vector3[] places = new Vector3[0], ways = new Vector3[0]; Color[] tints = new Color[0]; int[] threes = new int[0];
        public Vector3[] vertices { get { return (Vector3[])places.Clone(); } set { Take(value); } }
        public Vector3[] normals { get { return (Vector3[])ways.Clone(); } set { ways = (Vector3[])value.Clone(); } }
        public Color[] colors { get { return (Color[])tints.Clone(); } set { tints = (Color[])value.Clone(); } }
        public int[] triangles { get { return (int[])threes.Clone(); } set { threes = (int[])value.Clone(); } }
        public void SetVertices(List<Vector3> v) { Take(v.ToArray()); }
        public void SetNormals(List<Vector3> v) { ways = v.ToArray(); }
        public void SetColors(List<Color> v) { tints = v.ToArray(); }
        public void SetUVs(int channel, List<Vector2> v) { }
        public void SetTriangles(List<int> v, int part) { threes = v.ToArray(); }
        public void RecalculateBounds() { }
        public void RecalculateNormals() { ways = new Vector3[places.Length]; for (int i = 0; i < ways.Length; i++) ways[i] = Vector3.up; }
        void Take(Vector3[] v) { places = (Vector3[])v.Clone(); Made++; Corners += v.Length; double s = 0; foreach (var p in v) s += p.x + 3 * p.y + 7 * p.z; Sum += s; }
    }
    public sealed class TextAsset : Object { public byte[] bytes; public string text { get { return System.Text.Encoding.UTF8.GetString(bytes); } } }

    public static class Application { public static bool isPlaying = true, isEditor = false; public static string version = "workload", buildGUID = ""; }
    public static class Time { public static float unscaledDeltaTime; }
    public static class Debug { public static void LogWarning(object said) { Console.Error.WriteLine(said); } }
    public static class Mathf
    {
        public static float Abs(float a) { return Math.Abs(a); }
        public static float Max(float a, float b) { return Math.Max(a, b); }
        public static int Max(int a, int b) { return Math.Max(a, b); }
        public static float Min(float a, float b) { return Math.Min(a, b); }
        public static int Min(int a, int b) { return Math.Min(a, b); }
        public static float Clamp01(float a) { return Clamp(a, 0, 1); }
        public static float Clamp(float a, float lo, float hi) { return a < lo ? lo : a > hi ? hi : a; }
        public static int CeilToInt(float a) { return (int)Math.Ceiling(a); }
        public static int FloorToInt(float a) { return (int)Math.Floor(a); }
        public static int RoundToInt(float a) { return (int)Math.Round(a); }
    }
    public struct Vector2 { public float x, y; public Vector2(float a, float b) { x = a; y = b; } public static Vector2 zero { get { return new Vector2(); } } }
    public struct Vector2Int : IEquatable<Vector2Int>
    {
        public int x, y;
        public Vector2Int(int a, int b) { x = a; y = b; }
        public bool Equals(Vector2Int o) { return x == o.x && y == o.y; }
        public override bool Equals(object o) { return o is Vector2Int && Equals((Vector2Int)o); }
        public override int GetHashCode() { return (x * 73856093) ^ (y * 83492791); }
        public override string ToString() { return "(" + x + ", " + y + ")"; }
        public static bool operator ==(Vector2Int a, Vector2Int b) { return a.Equals(b); }
        public static bool operator !=(Vector2Int a, Vector2Int b) { return !a.Equals(b); }
    }
    public struct Vector3
    {
        public float x, y, z;
        public Vector3(float a, float b, float c) { x = a; y = b; z = c; }
        public static Vector3 up { get { return new Vector3(0, 1, 0); } }
        public static Vector3 down { get { return new Vector3(0, -1, 0); } }
        public static Vector3 left { get { return new Vector3(-1, 0, 0); } }
        public static Vector3 right { get { return new Vector3(1, 0, 0); } }
        public static Vector3 forward { get { return new Vector3(0, 0, 1); } }
        public static Vector3 back { get { return new Vector3(0, 0, -1); } }
        public static Vector3 operator +(Vector3 a, Vector3 b) { return new Vector3(a.x + b.x, a.y + b.y, a.z + b.z); }
        public static Vector3 operator -(Vector3 a, Vector3 b) { return new Vector3(a.x - b.x, a.y - b.y, a.z - b.z); }
        public static Vector3 operator -(Vector3 a) { return new Vector3(-a.x, -a.y, -a.z); }
        public static Vector3 operator *(Vector3 a, float k) { return new Vector3(a.x * k, a.y * k, a.z * k); }
        public static float Dot(Vector3 a, Vector3 b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
        public static Vector3 Cross(Vector3 a, Vector3 b) { return new Vector3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x); }
        public Vector3 normalized { get { var n = (float)Math.Sqrt(Dot(this, this)); return n > 1e-5f ? this * (1 / n) : new Vector3(); } }
    }
    public struct Color
    {
        public float r, g, b, a;
        public Color(float x, float y, float z, float w = 1) { r = x; g = y; b = z; a = w; }
        public static Color black { get { return new Color(0, 0, 0); } }
        public static Color Lerp(Color p, Color q, float t) { t = Mathf.Clamp01(t); return new Color(p.r + (q.r - p.r) * t, p.g + (q.g - p.g) * t, p.b + (q.b - p.b) * t, p.a + (q.a - p.a) * t); }
    }
    public struct Color32
    {
        public byte r, g, b, a;
        public Color32(byte x, byte y, byte z, byte w) { r = x; g = y; b = z; a = w; }
        public static implicit operator Color(Color32 c) { return new Color(c.r / 255f, c.g / 255f, c.b / 255f, c.a / 255f); }
    }

    /// Public fields by their names, as Unity reads them. Slower than Unity's own reader.
    public static class JsonUtility
    {
        static readonly JavaScriptSerializer reader = new JavaScriptSerializer { MaxJsonLength = int.MaxValue, RecursionLimit = 64 };
        public static T FromJson<T>(string text) { return (T)Made(typeof(T), reader.DeserializeObject(text)); }
        public static void FromJsonOverwrite(string text, object into) { Fill(into, (IDictionary<string, object>)reader.DeserializeObject(text)); }
        static void Fill(object into, IDictionary<string, object> from)
        {
            foreach (var pair in from)
            {
                var f = into.GetType().GetField(pair.Key);
                if (f != null && !f.IsStatic && !f.IsInitOnly) f.SetValue(into, Made(f.FieldType, pair.Value));
            }
        }
        static object Made(Type type, object from)
        {
            if (from == null) return type.IsValueType ? Activator.CreateInstance(type) : null;
            if (type.IsArray)
            {
                var all = (object[])from; var of = type.GetElementType(); var made = Array.CreateInstance(of, all.Length);
                for (int i = 0; i < all.Length; i++) made.SetValue(Made(of, all[i]), i);
                return made;
            }
            var fields = from as IDictionary<string, object>;
            if (fields == null) return Convert.ChangeType(from, type, System.Globalization.CultureInfo.InvariantCulture);
            var made2 = Activator.CreateInstance(type);
            Fill(made2, fields);
            return made2;
        }
    }
}
namespace UnityEngine.Rendering
{
    public enum IndexFormat { UInt16, UInt32 }
    public struct ScriptableRenderContext { }
    public static class RenderPipelineManager
    {
        public static event Action<ScriptableRenderContext, Camera> beginCameraRendering, endCameraRendering;
    }
}
namespace UnityEngine.Profiling { public static class Profiler { public static long GetTotalAllocatedMemoryLong() { return 0; } } }
