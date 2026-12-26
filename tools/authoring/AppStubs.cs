// As much of Unity as the editor's app and the engine's StreamedWorld use, so
// that both run as they are without it (AppCheck.cs, and PlayCheck.cs the player). It keeps objects, frames
// and the immediate GUI's rules, sends real requests, and draws meshes with a
// small camera of its own. What Unity itself does with any of it isn't shown.
using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Reflection;
using System.Text;
using StaticVoid.Authoring;

namespace UnityEngine
{
    // ---- objects and frames

    public class Object
    {
        public string name = "";
        internal bool gone;
        public static void DontDestroyOnLoad(Object o) { }
        public static T FindAnyObjectByType<T>() where T : Component => GameObject.All.Where(o => o.activeInHierarchy).SelectMany(o => o.parts).OfType<T>().FirstOrDefault();
        static readonly List<Object> leaving = new List<Object>();
        public static implicit operator bool(Object o) => !ReferenceEquals(o, null) && !o.gone;
        public static bool operator ==(Object a, Object b) => (bool)a == (bool)b && (!(bool)a || ReferenceEquals(a, b));
        public static bool operator !=(Object a, Object b) => !(a == b);
        public override bool Equals(object o) => ReferenceEquals(this, o);
        public override int GetHashCode() => System.Runtime.CompilerServices.RuntimeHelpers.GetHashCode(this);
        public static void Destroy(Object o) { if (o) leaving.Add(o); }
        public static void DestroyImmediate(Object o) { if (o) o.Go(); }
        internal virtual void Go() { gone = true; }
        internal static void EndFrame() { var now = leaving.ToArray(); leaving.Clear(); foreach (var o in now) if (o) o.Go(); }
    }
    public class Component : Object
    {
        public GameObject gameObject { get; internal set; }
        public Transform transform => gameObject.transform;
        public T GetComponent<T>() where T : Component => gameObject.GetComponent<T>();
        internal void Tell(string message)
        {
            for (var t = GetType(); t != null && t != typeof(MonoBehaviour); t = t.BaseType)
            {
                var m = t.GetMethod(message, BindingFlags.Instance | BindingFlags.NonPublic | BindingFlags.Public | BindingFlags.DeclaredOnly, null, Type.EmptyTypes, null);
                if (m == null) continue;
                try { m.Invoke(this, null); } catch (TargetInvocationException e) { throw new Exception(e.InnerException.Message, e.InnerException); }
                return;
            }
        }
        bool awake;
        /// Its object is there and active: from then on it is awake.
        internal void Wake() { if (!awake) { awake = true; Tell("Awake"); } if ((this as Behaviour)?.enabled != false) Tell("OnEnable"); }
        internal override void Go() { if (gameObject.activeInHierarchy) Tell("OnDisable"); Tell("OnDestroy"); base.Go(); gameObject.parts.Remove(this); }
    }
    public class Behaviour : Component { public bool enabled = true; public bool isActiveAndEnabled => enabled && gameObject.activeInHierarchy; }
    public class MonoBehaviour : Behaviour
    {
        public bool useGUILayout = true;
        internal readonly List<IEnumerator> running = new List<IEnumerator>();
        public object StartCoroutine(IEnumerator routine) { routine = Whole(routine); if (routine.MoveNext()) running.Add(routine); return null; }
        /// A routine that a routine gives back runs to its end first.
        static IEnumerator Whole(IEnumerator routine)
        {
            while (routine.MoveNext())
            {
                var inner = routine.Current as IEnumerator;
                if (inner == null) { yield return routine.Current; continue; }
                for (inner = Whole(inner); inner.MoveNext();) yield return inner.Current;
            }
        }
        internal void Step() { foreach (var r in running.ToArray()) if (!r.MoveNext()) running.Remove(r); }
    }
    public sealed class Transform : Component, IEnumerable
    {
        internal readonly List<Transform> children = new List<Transform>();
        public Transform parent { get; private set; }
        // Nothing here is made bigger or smaller.
        public Vector3 localPosition;
        public Quaternion localRotation = Quaternion.identity;
        public Quaternion rotation { get => parent ? parent.rotation * localRotation : localRotation; set => localRotation = parent ? Quaternion.Inverse(parent.rotation) * value : value; }
        public Vector3 position { get => parent ? parent.position + parent.rotation * localPosition : localPosition; set => localPosition = parent ? parent.rotation.Back(value - parent.position) : value; }
        public void SetPositionAndRotation(Vector3 at, Quaternion way) { rotation = way; position = at; }
        public void SetParent(Transform to, bool stays) { if (parent) parent.children.Remove(this); parent = to; if (to) to.children.Add(this); }
        public IEnumerator GetEnumerator() => children.ToArray().GetEnumerator();
        internal override void Go() { base.Go(); }
    }
    public enum HideFlags { None, HideAndDontSave }
    public sealed class GameObject : Object
    {
        internal static readonly List<GameObject> All = new List<GameObject>();
        internal readonly List<Component> parts = new List<Component>();
        public Transform transform { get; }
        public string tag = "Untagged";
        public int layer;
        public HideFlags hideFlags;
        public bool activeSelf { get; private set; } = true;
        public bool activeInHierarchy => activeSelf && (!transform.parent || transform.parent.gameObject.activeInHierarchy);
        public GameObject(string name = "") { this.name = name; transform = new Transform { gameObject = this, name = name }; All.Add(this); }
        /// While a component is made, Unity allows it little.
        internal static bool Making;
        public T AddComponent<T>() where T : Component, new() { Making = true; T c; try { c = new T { gameObject = this, name = name }; } finally { Making = false; } parts.Add(c); if (activeInHierarchy) c.Wake(); return c; }
        public T GetComponent<T>() where T : Component => parts.OfType<T>().FirstOrDefault();
        IEnumerable<GameObject> Under() => new[] { this }.Concat(transform.children.SelectMany(c => c.gameObject.Under()));
        public T[] GetComponentsInChildren<T>() where T : Component => Under().Where(o => o.activeInHierarchy).SelectMany(o => o.parts.OfType<T>()).ToArray();
        public void SetActive(bool on)
        {
            if (activeSelf == on) return;
            var were = Under().Where(o => o.activeInHierarchy).ToList();
            activeSelf = on;
            foreach (var o in on ? Under().Where(o => o.activeInHierarchy).ToList() : were) foreach (var c in o.parts.ToArray()) if (on) c.Wake(); else c.Tell("OnDisable");
        }
        internal override void Go()
        {
            foreach (var c in transform.children.ToArray()) if (c.gameObject) c.gameObject.Go();
            foreach (var c in parts.ToArray()) c.Go();
            transform.SetParent(null, false);
            base.Go();
            All.Remove(this);
        }
        /// One frame, as Unity goes through it, less the GUI.
        internal static void Frame()
        {
            var all = All.Where(o => o.activeInHierarchy).SelectMany(o => o.parts).OfType<MonoBehaviour>().Where(b => b.enabled).ToList();
            foreach (var b in all) if (b) b.Tell("Update");
            foreach (var b in all) if (b) b.Step();
            foreach (var b in all) if (b) b.Tell("LateUpdate");
            EndFrame();
        }
    }
    public enum RuntimePlatform { LinuxPlayer, WebGLPlayer }
    public static class Application
    {
        public static bool isPlaying = true, runInBackground;
        public static RuntimePlatform platform = RuntimePlatform.LinuxPlayer;
        public static string absoluteURL = "", version = "1", buildGUID = "", persistentDataPath = Path.GetTempPath();
    }
    public static class Debug
    {
        public static readonly List<string> Said = new List<string>();
        public static void Log(object o) => Said.Add("" + o);
        public static void LogWarning(object o) => Said.Add("" + o);
        public static void LogError(object o) => Said.Add("" + o);
        public static void LogException(Exception e) => Said.Add("" + e);
    }
    public sealed class SerializeField : Attribute { }
    public static class PlayerPrefs
    {
        internal static readonly Dictionary<string, string> Kept = new Dictionary<string, string>();
        public static string GetString(string key, string other) => Kept.TryGetValue(key, out var had) ? had : other;
        public static void SetString(string key, string text) => Kept[key] = text;
        public static void Save() { }
    }
    public static class Resources { public static T Load<T>(string path) where T : Object => new[] { "editor/App", "player/Player" }.Any(p => File.Exists("Packages/com.brooswit.staticvoid." + p + "/Resources/" + path + ".mat")) ? new Material { name = path } as T : null; }
    public sealed class TextAsset : Object
    {
        public string text { get; }
        public byte[] bytes => Encoding.UTF8.GetBytes(text);
        public TextAsset(string text) { this.text = text; }
    }

    /// Fields by their names, as Unity reads JSON: what is missing is empty, and what isn't known is left out.
    public static class JsonUtility
    {
        public static T FromJson<T>(string json) where T : new() { object o = new T(); Into(o, Read(json)); return (T)o; }
        public static void FromJsonOverwrite(string json, object o) => Into(o, Read(json));
        public static string ToJson(object o) => o == null ? "\"\"" : o is string s ? JsonText.Quote(s) : o is bool b ? (b ? "true" : "false")
            : o.GetType().IsPrimitive ? Convert.ToString(o, System.Globalization.CultureInfo.InvariantCulture)
            : o is IEnumerable all ? "[" + string.Join(",", all.Cast<object>().Select(ToJson)) + "]"
            : "{" + string.Join(",", o.GetType().GetFields(BindingFlags.Instance | BindingFlags.Public).Select(f => JsonText.Quote(f.Name) + ":" + ToJson(f.GetValue(o)))) + "}";
        static JsonNode Read(string json) { try { return new JsonText(json).Root; } catch (FormatException e) { throw new ArgumentException(e.Message); } }
        static void Into(object o, JsonNode from)
        {
            foreach (var f in o.GetType().GetFields(BindingFlags.Instance | BindingFlags.Public))
            {
                var node = from != null && from.Kind == JsonKind.Object ? from[f.Name] : null;
                if (node == null && (f.FieldType.IsValueType || f.GetValue(o) != null)) continue;
                f.SetValue(o, Of(f.FieldType, node));
            }
        }
        static object Of(Type t, JsonNode n)
        {
            if (t == typeof(string)) return n != null && n.Kind == JsonKind.String ? n.Text : "";
            if (t == typeof(bool)) return n != null && n.Kind == JsonKind.Bool && n.Text == "true";
            if (t.IsPrimitive)
            {
                double v = 0;
                n?.TryNumber(out v);
                return t == typeof(int) ? (int)v : t == typeof(long) ? (long)v : t == typeof(float) ? (float)v : t == typeof(uint) ? (uint)v : (object)v;
            }
            if (t.IsArray)
            {
                var from = n != null && n.Kind == JsonKind.Array ? n.Members : new List<JsonMember>();
                var list = Array.CreateInstance(t.GetElementType(), from.Count);
                for (int i = 0; i < from.Count; i++) list.SetValue(Of(t.GetElementType(), from[i].Value), i);
                return list;
            }
            object o = Activator.CreateInstance(t);
            if (o is IList any) { foreach (object one in (Array)Of(t.GetGenericArguments()[0].MakeArrayType(), n)) any.Add(one); return any; }
            Into(o, n);
            return o;
        }
    }

    // ---- numbers

    public static class Mathf
    {
        public const float Deg2Rad = (float)(Math.PI / 180);
        public static float Abs(float v) => Math.Abs(v);
        public static int Abs(int v) => Math.Abs(v);
        public static float Max(float a, float b) => Math.Max(a, b);
        public static int Max(int a, int b) => Math.Max(a, b);
        public static float Min(float a, float b) => Math.Min(a, b);
        public static int Min(int a, int b) => Math.Min(a, b);
        public static float Clamp(float v, float a, float b) => Math.Max(a, Math.Min(b, v));
        public static float Clamp01(float v) => Clamp(v, 0, 1);
        public static float Max(params float[] all) => all.Max();
        public static float MoveTowards(float from, float to, float most) => Math.Abs(to - from) <= most ? to : from + Math.Sign(to - from) * most;
        public static float SmoothStep(float from, float to, float t) { t = Clamp01(t); t = t * t * (3 - 2 * t); return from + (to - from) * t; }
        public static float Repeat(float t, float length) => Clamp(t - Floor(t / length) * length, 0, length);
        public static float Round(float v) => (float)Math.Round(v);
        public static int RoundToInt(float v) => (int)Math.Round(v);
        public static float Floor(float v) => (float)Math.Floor(v);
        public static float Ceil(float v) => (float)Math.Ceiling(v);
        public static int CeilToInt(float v) => (int)Math.Ceiling(v);
        public static float Sin(float v) => (float)Math.Sin(v);
        public static float Tan(float v) => (float)Math.Tan(v);
        public static float Atan(float v) => (float)Math.Atan(v);
    }
    public struct Vector2
    {
        public float x, y;
        public Vector2(float x, float y) { this.x = x; this.y = y; }
        public static Vector2 zero => default(Vector2);
        public static Vector2 operator -(Vector2 v) => new Vector2(-v.x, -v.y);
        public static Vector2 operator +(Vector2 a, Vector2 b) => new Vector2(a.x + b.x, a.y + b.y);
    }
    public struct Vector2Int : IEquatable<Vector2Int>
    {
        public int x, y;
        public Vector2Int(int x, int y) { this.x = x; this.y = y; }
        public bool Equals(Vector2Int o) => x == o.x && y == o.y;
        public override bool Equals(object o) => o is Vector2Int v && Equals(v);
        public override int GetHashCode() => x * 73856093 ^ y * 19349663;
        public static bool operator ==(Vector2Int a, Vector2Int b) => a.Equals(b);
        public static bool operator !=(Vector2Int a, Vector2Int b) => !a.Equals(b);
        public override string ToString() => "(" + x + ", " + y + ")";
    }
    public struct Vector3Int { public int x, y, z; public Vector3Int(int x, int y, int z) { this.x = x; this.y = y; this.z = z; } }
    public struct Vector3
    {
        public float x, y, z;
        public Vector3(float x, float y, float z) { this.x = x; this.y = y; this.z = z; }
        public static Vector3 zero => default(Vector3);
        public static float Distance(Vector3 a, Vector3 b) => (float)Math.Sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y) + (a.z - b.z) * (a.z - b.z));
        public static Vector3 one => new Vector3(1, 1, 1);
        public static Vector3 Lerp(Vector3 a, Vector3 b, float t) => a + (b - a) * Mathf.Clamp01(t);
        public static Vector3 up => new Vector3(0, 1, 0);
        public static Vector3 down => new Vector3(0, -1, 0);
        public static Vector3 left => new Vector3(-1, 0, 0);
        public static Vector3 right => new Vector3(1, 0, 0);
        public static Vector3 forward => new Vector3(0, 0, 1);
        public static Vector3 back => new Vector3(0, 0, -1);
        public float magnitude => (float)Math.Sqrt(Dot(this, this));
        public Vector3 normalized => magnitude > 0 ? this * (1 / magnitude) : zero;
        public static float Dot(Vector3 a, Vector3 b) => a.x * b.x + a.y * b.y + a.z * b.z;
        public static Vector3 Cross(Vector3 a, Vector3 b) => new Vector3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
        public static Vector3 operator +(Vector3 a, Vector3 b) => new Vector3(a.x + b.x, a.y + b.y, a.z + b.z);
        public static Vector3 operator -(Vector3 a, Vector3 b) => new Vector3(a.x - b.x, a.y - b.y, a.z - b.z);
        public static Vector3 operator -(Vector3 a) => a * -1;
        public static Vector3 operator *(Vector3 a, float k) => new Vector3(a.x * k, a.y * k, a.z * k);
        public static Vector3 operator *(float k, Vector3 a) => a * k;
        public static Vector3 operator /(Vector3 a, float k) => a * (1 / k);
        public static bool operator ==(Vector3 a, Vector3 b) => (a - b).magnitude < 1e-5f;
        public static bool operator !=(Vector3 a, Vector3 b) => !(a == b);
        public override bool Equals(object o) => o is Vector3 v && v.x == x && v.y == y && v.z == z;
        public override int GetHashCode() => x.GetHashCode() ^ y.GetHashCode() * 31 ^ z.GetHashCode() * 961;
    }
    public struct Vector4 { public float x, y, z, w; public Vector4(float x, float y, float z, float w) { this.x = x; this.y = y; this.z = z; this.w = w; } }
    public struct Quaternion
    {
        // The three sides of what it turns.
        Vector3 x, y, z;
        public static Quaternion identity => new Quaternion { x = Vector3.right, y = Vector3.up, z = Vector3.forward };
        /// About z, then x, then y, in degrees.
        public static Quaternion Euler(float ax, float ay, float az)
        {
            Func<Vector3, Vector3> turn = v => { v = About(v, az, 2); v = About(v, ax, 0); return About(v, ay, 1); };
            return new Quaternion { x = turn(Vector3.right), y = turn(Vector3.up), z = turn(Vector3.forward) };
        }
        static Vector3 About(Vector3 v, float degrees, int axis)
        {
            float c = (float)Math.Cos(degrees * Mathf.Deg2Rad), s = (float)Math.Sin(degrees * Mathf.Deg2Rad);
            return axis == 0 ? new Vector3(v.x, v.y * c - v.z * s, v.y * s + v.z * c) : axis == 1 ? new Vector3(v.x * c + v.z * s, v.y, v.z * c - v.x * s) : new Vector3(v.x * c - v.y * s, v.x * s + v.y * c, v.z);
        }
        public static Vector3 operator *(Quaternion q, Vector3 v) => q.x * v.x + q.y * v.y + q.z * v.z;
        public static Quaternion operator *(Quaternion a, Quaternion b) => new Quaternion { x = a * b.x, y = a * b.y, z = a * b.z };
        public static Quaternion Inverse(Quaternion q) => new Quaternion { x = q.Back(Vector3.right), y = q.Back(Vector3.up), z = q.Back(Vector3.forward) };
        public static Quaternion Euler(Vector3 v) => Euler(v.x, v.y, v.z);
        public static Quaternion LookRotation(Vector3 forward, Vector3 up) { var z = forward.normalized; var x = Vector3.Cross(up, z).normalized; return new Quaternion { x = x, y = Vector3.Cross(z, x), z = z }; }
        public static Quaternion AngleAxis(float degrees, Vector3 axis)
        {
            var a = axis.normalized;
            float c = (float)Math.Cos(degrees * Mathf.Deg2Rad), s = (float)Math.Sin(degrees * Mathf.Deg2Rad);
            Func<Vector3, Vector3> turn = v => v * c + Vector3.Cross(a, v) * s + a * (Vector3.Dot(a, v) * (1 - c));
            return new Quaternion { x = turn(Vector3.right), y = turn(Vector3.up), z = turn(Vector3.forward) };
        }
        /// A part of the one turn that leads from one to the other.
        public static Quaternion Slerp(Quaternion from, Quaternion to, float part)
        {
            var way = Inverse(from) * to;
            var axis = new Vector3(way.y.z - way.z.y, way.z.x - way.x.z, way.x.y - way.y.x);
            float degrees = (float)Math.Acos(Mathf.Clamp((way.x.x + way.y.y + way.z.z - 1) / 2, -1, 1)) / Mathf.Deg2Rad;
            return axis.magnitude < 1e-5f ? part < .5f ? from : to : from * AngleAxis(degrees * Mathf.Clamp01(part), axis);
        }
        internal Vector3 Back(Vector3 v) => new Vector3(Vector3.Dot(v, x), Vector3.Dot(v, y), Vector3.Dot(v, z));
    }
    public struct Bounds
    {
        public Vector3 center, size;
        public Vector3 extents => size * .5f;
        public Vector3 min => center - extents;
        public void Encapsulate(Bounds o) => this = Of(new[] { min, center + extents, o.min, o.center + o.extents });
        public Bounds(Vector3 center, Vector3 size) { this.center = center; this.size = size; }
        internal static Bounds Of(IList<Vector3> all)
        {
            if (all.Count == 0) return default(Bounds);
            var a = new Vector3(all.Min(v => v.x), all.Min(v => v.y), all.Min(v => v.z));
            var b = new Vector3(all.Max(v => v.x), all.Max(v => v.y), all.Max(v => v.z));
            return new Bounds((a + b) * .5f, b - a);
        }
    }
    public struct Rect
    {
        public float x, y, width, height;
        public Rect(float x, float y, float w, float h) { this.x = x; this.y = y; width = w; height = h; }
        public Vector2 position => new Vector2(x, y);
    }
    public struct Color
    {
        public float r, g, b, a;
        public Color(float r, float g, float b, float a = 1) { this.r = r; this.g = g; this.b = b; this.a = a; }
        public static Color black => new Color(0, 0, 0);
        public static Color white => new Color(1, 1, 1);
        public static Color Lerp(Color a, Color b, float t) { t = Mathf.Clamp01(t); return new Color(a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t, a.a + (b.a - a.a) * t); }
        public static Color operator *(Color c, float k) => new Color(c.r * k, c.g * k, c.b * k, c.a * k);
        public static implicit operator Color(Color32 c) => new Color(c.r / 255f, c.g / 255f, c.b / 255f, c.a / 255f);
        public static implicit operator Color32(Color c) => new Color32(Byte(c.r), Byte(c.g), Byte(c.b), Byte(c.a));
        static byte Byte(float v) => (byte)Math.Round(Mathf.Clamp01(v) * 255);
        internal int Rgb { get { Color32 c = this; return c.r << 16 | c.g << 8 | c.b; } }
    }
    public struct Color32 { public byte r, g, b, a; public Color32(byte r, byte g, byte b, byte a) { this.r = r; this.g = g; this.b = b; this.a = a; } }

    // ---- what a camera sees

    public class Texture : Object { public int width, height; }
    public sealed class Texture2D : Texture { public static readonly Texture2D whiteTexture = new Texture2D(); }
    public sealed class RenderTexture : Texture
    {
        public int antiAliasing = 1;
        internal int[] seen;
        internal static int Made, Released;
        public RenderTexture(int width, int height, int depth) { this.width = width; this.height = height; Made++; }
        public RenderTexture(int width, int height, int depth, RenderTextureFormat format) : this(width, height, depth) { }
        public bool IsCreated() => true;
        public bool Create() => true;
        public void Release() { Released++; }
    }
    public enum RenderTextureFormat { ARGB32 }
    public static class Time { public static float deltaTime = 1 / 30f; }
    public static class ColorUtility
    {
        /// "#", and two digits for each of red, green and blue.
        public static bool TryParseHtmlString(string text, out Color color)
        {
            int rgb = 0;
            bool fine = text.Length == 7 && text[0] == '#' && int.TryParse(text.Substring(1), System.Globalization.NumberStyles.AllowHexSpecifier, System.Globalization.CultureInfo.InvariantCulture, out rgb);
            color = new Color((rgb >> 16) / 255f, (rgb >> 8 & 255) / 255f, (rgb & 255) / 255f);
            return fine;
        }
    }
    public sealed class Material : Object { public Material() { } public Material(Material from) { name = from.name; } }
    public sealed class Mesh : Object
    {
        internal List<Vector3> points = new List<Vector3>(), facing = new List<Vector3>();
        internal List<Color> shades = new List<Color>();
        internal List<int> corners = new List<int>();
        public Rendering.IndexFormat indexFormat;
        public Vector3[] vertices { get => points.ToArray(); set => points = value.ToList(); }
        public Vector3[] normals { get => facing.ToArray(); set => facing = value.ToList(); }
        public Color[] colors { get => shades.ToArray(); set => shades = value.ToList(); }
        public Color32[] colors32 { get => shades.Select(c => (Color32)c).ToArray(); set => shades = value.Select(c => (Color)c).ToList(); }
        public int[] triangles { get => corners.ToArray(); set => corners = value.ToList(); }
        public int vertexCount => points.Count;
        public Bounds bounds { get; private set; }
        public void SetVertices(List<Vector3> v) { points = v.ToList(); }
        public void SetNormals(List<Vector3> v) { facing = v.ToList(); }
        public void SetColors(List<Color> v) { shades = v.ToList(); }
        public void SetColors(List<Color32> v) { colors32 = v.ToArray(); }
        public void SetUVs(int channel, List<Vector2> v) { }
        public void SetUVs(int channel, List<Vector3> v) { }
        public void SetUVs(int channel, List<Vector4> v) { }
        // Unity works out the bounds with these.
        public void SetTriangles(List<int> v, int part) { corners = v.ToList(); RecalculateBounds(); }
        public void RecalculateBounds() { bounds = Bounds.Of(points); }
        public void RecalculateNormals() { }
    }
    public class Collider : Component { }
    public sealed class BoxCollider : Collider { public Vector3 center, size; }
    public sealed class MeshCollider : Collider { public Mesh sharedMesh; }
    public sealed class MeshFilter : Component { public Mesh sharedMesh; }
    public class Renderer : Component
    {
        public Material sharedMaterial;
        public Rendering.ShadowCastingMode shadowCastingMode;
        public bool enabled = true;
        public Bounds bounds { get { var mesh = GetComponent<MeshFilter>().sharedMesh; return Bounds.Of(mesh.points.Select(p => transform.position + transform.rotation * p).ToList()); } }
    }
    public sealed class MeshRenderer : Renderer { }
    public enum CameraClearFlags { SolidColor }
    public sealed class Camera : Behaviour
    {
        public static Camera main => GameObject.All.Where(o => o.tag == "MainCamera").Select(o => o.GetComponent<Camera>()).FirstOrDefault(c => c);
        public CameraClearFlags clearFlags;
        public Color backgroundColor;
        public float fieldOfView = 60, nearClipPlane = .3f, farClipPlane = 1000, aspect = 1;
        public int cullingMask = -1;
        // Only for the inventory's small pictures, which nothing here draws.
        public bool orthographic, allowHDR, allowMSAA;
        public float orthographicSize;
        public RenderTexture targetTexture;
        /// Triangles that turn clockwise, in the colours of their corners, the nearest one at each dot.
        public void Render()
        {
            if (GUI.At != null) throw new Exception("a camera can't draw while the window does");
            int w = targetTexture.width, h = targetTexture.height;
            var seen = Enumerable.Repeat(backgroundColor.Rgb, w * h).ToArray();
            var near = new float[w * h];
            float up = 1 / Mathf.Tan(fieldOfView / 2 * Mathf.Deg2Rad);
            foreach (var r in GameObject.All.Where(o => o.activeInHierarchy).Where(o => (cullingMask >> o.layer & 1) != 0).SelectMany(o => o.parts).OfType<MeshRenderer>().Where(r => r.enabled))
            {
                var mesh = r.GetComponent<MeshFilter>().sharedMesh;
                if (!r.sharedMaterial || mesh.shades.Count != mesh.points.Count) throw new Exception("nothing to draw " + r.name + " with");
                var at = mesh.points.Select(p => transform.rotation.Back(r.transform.rotation * p + r.transform.position - transform.position)).ToList();
                for (int i = 0; i < mesh.corners.Count; i += 3)
                {
                    int[] c = { mesh.corners[i], mesh.corners[i + 1], mesh.corners[i + 2] };
                    // Nothing here stands across the camera, so what is partly behind it is left out.
                    if (c.Any(k => at[k].z < nearClipPlane) || c.All(k => at[k].z > farClipPlane)) continue;
                    var x = c.Select(k => (at[k].x / at[k].z * up / aspect + 1) * w / 2).ToArray();
                    var y = c.Select(k => (1 - at[k].y / at[k].z * up) * h / 2).ToArray();
                    float area = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0]);
                    if (area <= 0) continue;
                    for (int py = Math.Max(0, (int)y.Min()); py <= Math.Min(h - 1, (int)y.Max()); py++)
                        for (int px = Math.Max(0, (int)x.Min()); px <= Math.Min(w - 1, (int)x.Max()); px++)
                        {
                            float sx = px + .5f, sy = py + .5f;
                            float a = ((x[1] - sx) * (y[2] - sy) - (x[2] - sx) * (y[1] - sy)) / area, b = ((x[2] - sx) * (y[0] - sy) - (x[0] - sx) * (y[2] - sy)) / area, d = 1 - a - b;
                            if (a < 0 || b < 0 || d < 0) continue;
                            float depth = a / at[c[0]].z + b / at[c[1]].z + d / at[c[2]].z;
                            if (depth <= near[py * w + px]) continue;
                            near[py * w + px] = depth;
                            Color p = mesh.shades[c[0]], q = mesh.shades[c[1]], s = mesh.shades[c[2]];
                            seen[py * w + px] = new Color(p.r * a + q.r * b + s.r * d, p.g * a + q.g * b + s.g * d, p.b * a + q.b * b + s.b * d).Rgb;
                        }
                }
            }
            targetTexture.seen = seen;
        }
    }

    // ---- the immediate GUI

    public enum EventType { MouseDown, MouseUp, MouseMove, MouseDrag, KeyDown, KeyUp, ScrollWheel, Repaint, Layout, Ignore, Used }
    public enum KeyCode { None, Return, KeypadEnter, Escape, Tab, UpArrow, DownArrow, PageUp, PageDown, F, G, S, Y, Z, A }
    public sealed class Event
    {
        public static Event current;
        public EventType rawType;
        public EventType type => used ? EventType.Used : rawType;
        internal bool used;
        public int button;
        public bool control, command, shift;
        public KeyCode keyCode;
        public char character;
        public Vector2 mousePosition, delta;
        public bool isMouse => type == EventType.MouseDown || type == EventType.MouseUp || type == EventType.MouseDrag || type == EventType.MouseMove;
        public void Use()
        {
            if (type == EventType.Repaint || type == EventType.Layout) throw new Exception("Event.Use in a repaint");
            used = true;
        }
    }
    public static class Input { internal static bool Held, Clicked; public static bool GetMouseButtonDown(int button) => button == 0 && Clicked; public static bool GetMouseButton(int button) => button == 0 && Held; }
    public enum CursorLockMode { None, Locked, Confined }
    public static class Cursor { public static CursorLockMode lockState; }
    public static class Screen { public static int width = 1400, height = 860; public static float dpi; }
    public enum ScaleMode { StretchToFill }
    public enum TextClipping { Overflow, Clip }
    public enum FontStyle { Normal, Bold }
    public enum TextAnchor { UpperLeft, UpperCenter, UpperRight, MiddleLeft, MiddleCenter, MiddleRight }
    public sealed class Font : Object { }
    /// A clip that was asked for is the bytes it came as.
    public sealed class AudioClip : Object { public byte[] bytes; }
    public enum AudioType { UNKNOWN, MPEG, OGGVORBIS, WAV }
    public enum AudioRolloffMode { Linear }
    public sealed class AudioListener : Behaviour { }
    public sealed class AudioSource : Behaviour
    {
        public AudioClip clip;
        public float volume, minDistance, maxDistance, spatialBlend, dopplerLevel;
        public bool loop, playOnAwake, isPlaying;
        public AudioRolloffMode rolloffMode;
        public void Play() => isPlaying = true;
        public void Stop() => isPlaying = false;
    }
    public sealed class GUIContent { public string text = ""; }
    public sealed class GUIStyleState { public Color textColor; }
    public sealed class GUIStyle
    {
        public GUIStyle() { if (GameObject.Making) throw new Exception("a style made with a component, before its Awake"); }
        public GUIStyle(GUIStyle from) : this() { font = from.font; }
        public Font font;
        public bool richText = true, wordWrap;
        public TextClipping clipping;
        public int fontSize;
        public FontStyle fontStyle;
        public TextAnchor alignment;
        public readonly GUIStyleState normal = new GUIStyleState(), hover = new GUIStyleState(), active = new GUIStyleState(), focused = new GUIStyleState();
        void Ready() { if (!font || fontSize <= 0 || richText) throw new Exception("a style without its font or size"); }
        public Vector2 CalcSize(GUIContent c) { Ready(); return new Vector2(GUI.At.Wide(c.text, fontSize, fontStyle == FontStyle.Bold), 0); }
        public float CalcHeight(GUIContent c, float width) { Ready(); return GUI.At.Tall(c.text, fontSize, width); }
        internal void Check() => Ready();
    }
    public sealed class GUISkin : Object { public Font font = new Font(); public readonly GUIStyle button = new GUIStyle(), box = new GUIStyle(); }
    /// Who the window is for (AppCheck.cs, PlayCheck.cs), in dots.
    public interface IDraws
    {
        void Fill(Rect at, int rgb);
        void Shows(Rect at, RenderTexture picture);
        void Text(Rect at, string text, GUIStyle style);
        void Label(string text);
        void Clip(Rect at);
        void Unclip();
        float Wide(string text, float size, bool bold);
        float Tall(string text, float size, float width);
        string Typed { get; }
    }
    public static class GUI
    {
        const int Field = 7;
        internal static IDraws At;
        static readonly GUISkin own = new GUISkin();
        static readonly Stack<Vector2> from = new Stack<Vector2>();
        static string next = "", named = "";
        internal static bool All;
        public static GUISkin skin { get { if (At == null) throw new Exception("GUI.skin outside of OnGUI"); return own; } }
        /// The button that is pressed in this pass, by how its words begin.
        internal static string Press;
        public static bool Button(Rect at, string text)
        {
            if (Shown) At.Label("\n[" + text + "]");
            if (Press == null || Event.current.type != EventType.MouseUp || !text.StartsWith(Press, StringComparison.Ordinal)) return false;
            Press = null;
            Event.current.Use();
            return true;
        }
        internal static void Pass(IDraws at, Event e, Action draw)
        {
            At = at; Event.current = e; next = named = "";
            from.Clear(); from.Push(Vector2.zero);
            try { draw(); if (from.Count != 1) throw new Exception("GUI.EndClip wasn't called"); }
            finally { At = null; Event.current = null; }
            if (GUILayout.Within != 0) throw new Exception("a group wasn't ended");
        }
        static Rect In(Rect r) => new Rect(r.x + from.Peek().x, r.y + from.Peek().y, r.width, r.height);
        static bool Shown => Event.current.type == EventType.Repaint;
        public static void DrawTexture(Rect at, Texture t, ScaleMode mode, bool blend, float aspect, Color color, float border, float radius) { if (Shown) At.Fill(In(at), color.Rgb); }
        public static void DrawTexture(Rect at, Texture t, ScaleMode mode, bool blend)
        {
            if (!t) throw new Exception("a picture that is gone");
            if (Shown) At.Shows(In(at), (RenderTexture)t);
        }
        public static void Label(Rect at, GUIContent c, GUIStyle style) { style.Check(); if (Shown) At.Text(In(at), c.text, style); }
        /// In Unity's own look.
        public static void Label(Rect at, string text) { if (Shown) At.Label(text); }
        public static void BeginClip(Rect at, Vector2 scroll, Vector2 offset, bool reset)
        {
            var r = In(at);
            At.Clip(r);
            from.Push(r.position + scroll);
        }
        public static void EndClip() { At.Unclip(); from.Pop(); }
        public static void SetNextControlName(string name) => next = name;
        public static void FocusControl(string name) { if (name != named) GUIUtility.keyboardControl = 0; else if (GUIUtility.keyboardControl != Field) { GUIUtility.keyboardControl = Field; All = false; } }
        public static string GetNameOfFocusedControl() => GUIUtility.keyboardControl == Field ? named : "";
        public static string TextField(Rect at, string text, GUIStyle style)
        {
            style.Check();
            named = next;
            next = "";
            var e = Event.current;
            if (e.type == EventType.KeyDown && e.character != 0)
            {
                if (GUIUtility.keyboardControl != Field) throw new Exception("typed where nothing takes it");
                // As somebody does who sees the old text marked.
                if (At.Typed.Length == 1 && !All) throw new Exception("the text there wasn't marked, so this comes after it");
                All = false;
                e.Use();
                return At.Typed;
            }
            if (Shown) At.Text(In(at), text, style);
            return text;
        }
    }
    public sealed class GUILayoutOption { }
    /// In Unity's own look, one under the other. Where anything lies isn't worked out.
    public static class GUILayout
    {
        internal static int Within;
        public static GUILayoutOption Width(float width) => null;
        public static void BeginArea(Rect at, GUIStyle style) => Within++;
        public static void EndArea() => Within--;
        public static void BeginHorizontal() => Within++;
        public static void EndHorizontal() => Within--;
        public static Vector2 BeginScrollView(Vector2 at) { Within++; return at; }
        public static void EndScrollView() => Within--;
        public static void Label(string text) => GUI.Label(default(Rect), "\n" + text);
        public static bool Button(string text, params GUILayoutOption[] how) => GUI.Button(default(Rect), text);
        public static bool Button(string text, GUIStyle style) => GUI.Button(default(Rect), text);
        public static string TextField(string text, int most) => text;
    }
    public sealed class TextEditor { public void SelectAll() { GUI.All = true; } }
    public static class GUIUtility
    {
        public static int keyboardControl;
        public static string systemCopyBuffer = "";
        static readonly TextEditor editor = new TextEditor();
        public static object GetStateObject(Type t, int control) { if (control == 0) throw new Exception("no field has the keys"); return editor; }
    }
}
namespace UnityEngine.Rendering { public enum IndexFormat { UInt16, UInt32 } public enum ShadowCastingMode { On, Off } }
namespace UnityEngine.Networking
{
    public abstract class DownloadHandler { public string text => System.Text.Encoding.UTF8.GetString(bytes); internal byte[] bytes = new byte[0]; }
    public sealed class DownloadHandlerBuffer : DownloadHandler { }
    /// Takes what begins as a sound of that sort does, as Unity only finds out by decoding it.
    public sealed class DownloadHandlerAudioClip : DownloadHandler
    {
        internal AudioType sort;
        public static AudioClip GetContent(UnityWebRequest from)
        {
            var got = (DownloadHandlerAudioClip)from.downloadHandler;
            string starts = got.sort == AudioType.WAV ? "RIFF" : got.sort == AudioType.OGGVORBIS ? "OggS" : "ID3";
            return got.text.StartsWith(starts, StringComparison.Ordinal) ? new AudioClip { bytes = got.bytes } : null;
        }
    }
    public static class UnityWebRequestMultimedia
    {
        public static UnityWebRequest GetAudioClip(string url, AudioType sort) => new UnityWebRequest(url, "GET") { downloadHandler = new DownloadHandlerAudioClip { sort = sort } };
    }
    public sealed class UploadHandlerRaw { internal byte[] data; public string contentType; public UploadHandlerRaw(byte[] data) { this.data = data; } }
    /// Really asks. The answer is there a frame later.
    public sealed class UnityWebRequest : IDisposable
    {
        public enum Result { InProgress, Success, ConnectionError, ProtocolError, DataProcessingError }
        readonly HttpWebRequest ask;
        public DownloadHandler downloadHandler;
        public string url => ask.RequestUri.ToString();
        public bool isDone => result != Result.InProgress;
        public UploadHandlerRaw uploadHandler;
        public Result result { get; private set; }
        public long responseCode { get; private set; }
        public string error => result == Result.Success ? null : result.ToString();
        public UnityWebRequest(string url, string method) { ask = (HttpWebRequest)WebRequest.Create(url); ask.Method = method; ask.Proxy = null; ask.ServicePoint.Expect100Continue = false; }
        public void SetRequestHeader(string name, string value) => ask.Headers[name] = value;
        public object SendWebRequest()
        {
            try
            {
                if (uploadHandler != null)
                {
                    ask.ContentType = uploadHandler.contentType;
                    using (var to = ask.GetRequestStream()) to.Write(uploadHandler.data, 0, uploadHandler.data.Length);
                }
                WebResponse answer;
                try { answer = ask.GetResponse(); } catch (WebException e) when (e.Response != null) { answer = e.Response; }
                using (answer) using (var from = answer.GetResponseStream()) using (var all = new MemoryStream()) { from.CopyTo(all); downloadHandler.bytes = all.ToArray(); }
                responseCode = (long)((HttpWebResponse)answer).StatusCode;
                result = responseCode < 400 ? Result.Success : Result.ProtocolError;
            }
            catch (WebException) { result = Result.ConnectionError; }
            return null;
        }
        public void Dispose() { }
    }
}
/// Newer C# than Mono's compiler reads, said in older words (older.py).
static class Older
{
    public static bool Of<A, B>((A, B) two, out A a, out B b) { a = two.Item1; b = two.Item2; return true; }
    public static bool Of<A, B>(KeyValuePair<A, B> two, out A a, out B b) { a = two.Key; b = two.Value; return true; }
    public static List<T> Each<A, B, T>(List<(A, B)> pairs, Func<A, B, T> gives) { var all = new List<T>(); foreach (var pair in pairs) all.Add(gives(pair.Item1, pair.Item2)); return all; }
    public static void Row<T>(int length, out T[] row) => row = new T[length];
    public static Dictionary<A, List<B>> Lists<A, B>(A key, B one) => new Dictionary<A, List<B>>();
}
