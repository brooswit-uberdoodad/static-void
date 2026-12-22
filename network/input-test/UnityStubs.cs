// Just enough of Unity to dispatch one real FirstPerson.Update without a scene.
namespace UnityEngine
{
    public class MonoBehaviour {
        public string name = "Player";
        public Transform transform = new Transform();
        public T GetComponent<T>() where T : new() => new T();
        public GameObject gameObject => new GameObject();
        public static void Destroy(object o) {}
    }
    public class GameObject : MonoBehaviour {
        public static GameObject CreatePrimitive(PrimitiveType p) => new GameObject();
        public T AddComponent<T>() where T : new() => new T();
        public bool activeSelf = true;
        public void SetActive(bool b) { activeSelf = b; }
    }
    public class Transform {
        public Vector3 forward, right, localEulerAngles, position, localScale;
        public int childCount;
        public GameObject gameObject => new GameObject();
        public void Rotate(float x,float y,float z,Space s) {}
        public void SetParent(Transform t,bool b) {}
        public Vector3 TransformPoint(Vector3 v) => v;
        public Vector3 InverseTransformDirection(Vector3 v) => v;
    }
    public enum PrimitiveType { Capsule }
    public enum Space { World }
    public class Collider { public bool enabled; }
    public class CharacterController {
        public float height, radius, stepOffset;
        public Vector3 center;
        public bool isGrounded = true;
        public static int moves;
        public void Move(Vector3 v) { moves++; }
    }
    public class Material {}
    public class Color { public Color(float r,float g,float b,float a) {} }
    public class MaterialPropertyBlock { public void SetColor(string name,Color value) {} }
    public class MeshRenderer {
        public Material sharedMaterial;
        public void SetPropertyBlock(MaterialPropertyBlock b) {}
    }
    public static class Resources { public static T Load<T>(string s) => default(T); }
    public struct Vector2 {
        public float x,y;
        public Vector2(float x,float y) { this.x=x; this.y=y; }
    }
    public struct Vector3 {
        public static Vector3 up, zero, forward = new Vector3(0,0,1), right = new Vector3(1,0,0);
        public float x,y,z;
        public Vector3(float x,float y,float z) { this.x=x; this.y=y; this.z=z; }
        public Vector3 normalized => this;
        public static Vector3 operator +(Vector3 v,Vector3 w) => v;
        public static Vector3 operator *(Vector3 v,float f) => v;
        public static Vector3 operator /(Vector3 v,float f) => new Vector3(v.x/f,v.y/f,v.z/f);
        public float sqrMagnitude => x*x+y*y+z*z;
        public void Normalize() { var m = (float)System.Math.Sqrt(sqrMagnitude); if (m > 0) { x/=m; y/=m; z/=m; } }
        public static float Angle(Vector3 a, Vector3 b) {
            var m = System.Math.Sqrt(a.sqrMagnitude*b.sqrMagnitude);
            return m < 1e-12 ? 0f : (float)(System.Math.Acos(System.Math.Max(-1, System.Math.Min(1, (a.x*b.x+a.y*b.y+a.z*b.z)/m)))*180/System.Math.PI);
        }
    }
    public static class Time { public static float time, unscaledTime, deltaTime = .016f; }
    public static class Input {
        public static float vertical = 1, horizontal, mouseY;
        public static float GetAxisRaw(string s) => s=="Vertical" ? vertical : s=="Horizontal" ? horizontal : 0;
        public static float GetAxis(string s) => s == "Mouse Y" ? mouseY : 0;
        public static bool GetKeyDown(KeyCode k) => false;
        public static readonly System.Collections.Generic.HashSet<KeyCode> held = new System.Collections.Generic.HashSet<KeyCode>();
        public static bool GetKey(KeyCode k) => held.Contains(k);
    }
    public enum KeyCode { Space, LeftControl, C, LeftShift, RightShift }
    public static class Mathf {
        public static int Abs(int n) => System.Math.Abs(n);
        public static float Abs(float n) => System.Math.Abs(n);
        public static float Max(float a,float b,float c) => System.Math.Max(a,System.Math.Max(b,c));
        public static int RoundToInt(float v) => (int)System.Math.Round(v);
        public static float Clamp(float v,float a,float b) => v;
        public static float Clamp01(float v) => System.Math.Max(0,System.Math.Min(1,v));
        public static float Max(float a,float b) => System.Math.Max(a,b);
        public static float Min(float a,float b) => System.Math.Min(a,b);
        public static float Exp(float v) => (float)System.Math.Exp(v);
        public static float MoveTowards(float a,float b,float d) => System.Math.Abs(b-a) <= d ? b : a + System.Math.Sign(b-a)*d;
    }
    // Fills public string fields from flat JSON; enough for connection info.
    public static class JsonUtility {
        public static T FromJson<T>(string s) where T:new() {
            object value = new T();
            foreach (var field in typeof(T).GetFields())
                if (field.FieldType == typeof(string)) {
                    var match = System.Text.RegularExpressions.Regex.Match(s ?? "", "\"" + field.Name + "\":\"([^\"]*)\"");
                    if (match.Success) field.SetValue(value, match.Groups[1].Value);
                }
            return (T)value;
        }
    }
    public static class Application { public static string absoluteURL; }
}
