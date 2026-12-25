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
        public Vector3 position, localScale;
        public Quaternion localRotation = Quaternion.identity;
        public Vector3 localEulerAngles { get { return localRotation.eulerAngles; } set { localRotation = Quaternion.Euler(value.x, value.y, value.z); } }
        public Vector3 forward => localRotation * new Vector3(0,0,1);
        public Vector3 right => localRotation * new Vector3(1,0,0);
        public Vector3 up => localRotation * new Vector3(0,1,0);
        public int childCount;
        public GameObject gameObject => new GameObject();
        public void Rotate(float x,float y,float z,Space s) { localRotation = Quaternion.Euler(x,y,z) * localRotation; }
        public void SetParent(Transform t,bool b) {}
        public Vector3 TransformPoint(Vector3 v) => v;
        public Vector3 InverseTransformDirection(Vector3 v) => v;
        public Vector3 InverseTransformPoint(Vector3 v) => v;
    }
    // Rolls about z first, then pitches about x, then turns about y, as Unity does.
    public struct Quaternion {
        public float x,y,z,w;
        public Quaternion(float x,float y,float z,float w) { this.x=x; this.y=y; this.z=z; this.w=w; }
        public static Quaternion identity => new Quaternion(0,0,0,1);
        public static Quaternion Euler(float x,float y,float z) {
            System.Func<float,double> half = a => a*System.Math.PI/360;
            var qx = new Quaternion((float)System.Math.Sin(half(x)),0,0,(float)System.Math.Cos(half(x)));
            var qy = new Quaternion(0,(float)System.Math.Sin(half(y)),0,(float)System.Math.Cos(half(y)));
            var qz = new Quaternion(0,0,(float)System.Math.Sin(half(z)),(float)System.Math.Cos(half(z)));
            return qy * qx * qz;
        }
        public static Quaternion operator *(Quaternion a,Quaternion b) => new Quaternion(
            a.w*b.x+a.x*b.w+a.y*b.z-a.z*b.y, a.w*b.y+a.y*b.w+a.z*b.x-a.x*b.z,
            a.w*b.z+a.z*b.w+a.x*b.y-a.y*b.x, a.w*b.w-a.x*b.x-a.y*b.y-a.z*b.z);
        public static Vector3 operator *(Quaternion q,Vector3 v) => new Vector3(
            (1-2*(q.y*q.y+q.z*q.z))*v.x+2*(q.x*q.y-q.w*q.z)*v.y+2*(q.x*q.z+q.w*q.y)*v.z,
            2*(q.x*q.y+q.w*q.z)*v.x+(1-2*(q.x*q.x+q.z*q.z))*v.y+2*(q.y*q.z-q.w*q.x)*v.z,
            2*(q.x*q.z-q.w*q.y)*v.x+2*(q.y*q.z+q.w*q.x)*v.y+(1-2*(q.x*q.x+q.y*q.y))*v.z);
        public Vector3 eulerAngles { get {
            var f = this * new Vector3(0,0,1);
            System.Func<double,float> turn = a => (float)((a*180/System.Math.PI+360)%360);
            return new Vector3(turn(System.Math.Asin(System.Math.Max(-1,System.Math.Min(1,-f.y)))), turn(System.Math.Atan2(f.x,f.z)),
                turn(System.Math.Atan2(2*(x*y+w*z),1-2*(x*x+z*z))));
        } }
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
    public static class Time { public static float time, unscaledTime, deltaTime = .016f; public static double realtimeSinceStartupAsDouble; }
    public static class Input {
        public static float vertical = 1, horizontal, mouseX, mouseY;
        public static float GetAxisRaw(string s) => s=="Vertical" ? vertical : s=="Horizontal" ? horizontal : 0;
        public static float GetAxis(string s) => s == "Mouse Y" ? mouseY : s == "Mouse X" ? mouseX : 0;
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
