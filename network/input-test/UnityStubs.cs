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
    }
    public class Transform {
        public Vector3 forward, right, localEulerAngles, position;
        public GameObject gameObject => new GameObject();
        public void Rotate(float x,float y,float z,Space s) {}
        public void SetParent(Transform t,bool b) {}
        public Vector3 TransformPoint(Vector3 v) => v;
        public T GetComponent<T>() where T : class => null;
    }
    public class Camera { public bool isActiveAndEnabled; public static int allCamerasCount; }
    public static class Debug { public static void Log(object message) {} }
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
        public static Vector3 up;
        public float x,y,z;
        public Vector3(float x,float y,float z) { this.x=x; this.y=y; this.z=z; }
        public Vector3 normalized => this;
        public static Vector3 operator +(Vector3 v,Vector3 w) => v;
        public static Vector3 operator *(Vector3 v,float f) => v;
    }
    public static class Time { public static float time, deltaTime = .016f; }
    public static class Input {
        public static float vertical = 1, mouseY;
        public static float GetAxisRaw(string s) => s=="Vertical" ? vertical : 0;
        public static float GetAxis(string s) => s == "Mouse Y" ? mouseY : 0;
    }
    public static class Mathf {
        public static int Abs(int n) => System.Math.Abs(n);
        public static float Clamp(float v,float a,float b) => v;
        public static float Max(float a,float b) => System.Math.Max(a,b);
    }
    public static class JsonUtility { public static T FromJson<T>(string s) where T:new() => new T(); }
    public static class Application { public static string absoluteURL; }
}
