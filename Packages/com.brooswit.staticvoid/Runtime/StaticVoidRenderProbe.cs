using System;
using System.Collections;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace StaticVoid
{
    // Diagnostic only: added once by StreamedWorld after its first drawn window.
    // A few frames later it logs, as "Static Void render: …" console lines, how
    // each active camera is set up, how the world's renderers look to it, what
    // that camera draws into a small render texture of its own, and what the
    // finished frame's back buffer holds. A flat canvas then shows whether the
    // camera draws nothing, draws only its clear colour, or draws the world but
    // the page never shows it. It changes nothing and removes itself.
    public sealed class StaticVoidRenderProbe : MonoBehaviour
    {
        IEnumerator Start()
        {
            for (int i = 0; i < 30; i++) yield return null;
            Log($"device {SystemInfo.graphicsDeviceType}, colour space {QualitySettings.activeColorSpace}, " +
                $"pipeline {(GraphicsSettings.currentRenderPipeline == null ? "built-in" : GraphicsSettings.currentRenderPipeline.name)}, " +
                $"screen {Screen.width}x{Screen.height}, quality {QualitySettings.names[QualitySettings.GetQualityLevel()]}");
            var renderers = GetComponentsInChildren<MeshRenderer>();
            int visible = 0;
            foreach (var r in renderers) if (r.isVisible) visible++;
            Log($"world: {renderers.Length} renderers, {visible} visible to a camera last frame");
            if (renderers.Length > 0) Log("first chunk: " + Describe(renderers[0]));
            foreach (var camera in Camera.allCameras)
            {
                Log($"camera {camera.name}: clear {camera.clearFlags} {Rgba(camera.backgroundColor)}, " +
                    $"fov {camera.fieldOfView:0.##}, ortho {camera.orthographic}, near {camera.nearClipPlane:0.###}, far {camera.farClipPlane:0.#}, " +
                    $"rect {camera.rect}, pixels {camera.pixelRect}, mask 0x{camera.cullingMask:X8}, depth {camera.depth}, " +
                    $"display {camera.targetDisplay}, eye {camera.stereoTargetEye}, target {(camera.targetTexture == null ? "screen" : camera.targetTexture.name)}, " +
                    $"at {camera.transform.position}, facing {camera.transform.forward}, projection finite {Finite(camera.projectionMatrix)}");
                if (renderers.Length > 0)
                    Log($"camera {camera.name} sees first chunk layer: {(camera.cullingMask & (1 << renderers[0].gameObject.layer)) != 0}");
                Log($"camera {camera.name} into a texture: " + Offscreen(camera));
            }
            yield return new WaitForEndOfFrame();
            Log("back buffer: " + BackBuffer());
            Destroy(this);
        }

        static void Log(string line) => Debug.Log("Static Void render: " + line);

        static string Describe(MeshRenderer r)
        {
            var filter = r.GetComponent<MeshFilter>();
            var mesh = filter != null ? filter.sharedMesh : null;
            var material = r.sharedMaterial;
            var shader = material != null ? material.shader : null;
            return $"layer {r.gameObject.layer}, enabled {r.enabled}, active {r.gameObject.activeInHierarchy}, " +
                $"bounds {r.bounds.center} size {r.bounds.size}, " +
                $"mesh {(mesh == null ? "missing" : mesh.vertexCount + " vertices, " + mesh.triangles.Length / 3 + " triangles")}, " +
                $"material {(material == null ? "missing" : material.name)}, " +
                $"shader {(shader == null ? "missing" : shader.name + (shader.isSupported ? " supported" : " NOT supported"))}, " +
                $"colour {(material != null && material.HasProperty("_Color") ? Rgba(material.color) : "none")}";
        }

        // The camera drawn into a 64x40 texture: top, centre and bottom pixels,
        // and the share of the most common colour (1 = flat).
        static string Offscreen(Camera camera)
        {
            RenderTexture rt = null; Texture2D read = null;
            var keep = camera.targetTexture; var active = RenderTexture.active;
            try
            {
                rt = new RenderTexture(64, 40, 24, RenderTextureFormat.ARGB32);
                camera.targetTexture = rt;
                camera.Render();
                RenderTexture.active = rt;
                read = new Texture2D(64, 40, TextureFormat.RGBA32, false);
                read.ReadPixels(new Rect(0, 0, 64, 40), 0, 0);
                read.Apply();
                return Sample(read);
            }
            catch (Exception e) { return "failed: " + e.Message; }
            finally
            {
                camera.targetTexture = keep;
                RenderTexture.active = active;
                if (rt != null) { rt.Release(); Destroy(rt); }
                if (read != null) Destroy(read);
            }
        }

        // Read at end of frame with no render texture active, so ReadPixels
        // copies the back buffer (ScreenCapture is an optional module that a
        // game need not include).
        static string BackBuffer()
        {
            Texture2D shot = null; var active = RenderTexture.active;
            try
            {
                int w = Screen.width, h = Screen.height;
                if (w <= 0 || h <= 0) return $"screen is {w}x{h}";
                RenderTexture.active = null;
                shot = new Texture2D(w, h, TextureFormat.RGBA32, false);
                shot.ReadPixels(new Rect(0, 0, w, h), 0, 0);
                shot.Apply();
                return $"{w}x{h}, " + Sample(shot);
            }
            catch (Exception e) { return "failed: " + e.Message; }
            finally { RenderTexture.active = active; if (shot != null) Destroy(shot); }
        }

        static string Sample(Texture2D t)
        {
            int w = t.width, h = t.height;
            var counts = new Dictionary<int, int>();
            var pixels = t.GetPixels32();
            int most = 0;
            foreach (var p in pixels)
            {
                int key = p.r | p.g << 8 | p.b << 16 | p.a << 24;
                counts.TryGetValue(key, out var n); counts[key] = ++n; if (n > most) most = n;
            }
            return $"top {Rgba(t.GetPixel(w / 2, h * 7 / 8))}, centre {Rgba(t.GetPixel(w / 2, h / 2))}, " +
                $"bottom {Rgba(t.GetPixel(w / 2, h / 8))}, {counts.Count} colours, most common {most * 100 / Math.Max(1, pixels.Length)}%";
        }

        static string Rgba(Color c)
        {
            Color32 b = c;
            return $"({b.r},{b.g},{b.b},{b.a})";
        }

        static bool Finite(Matrix4x4 m)
        {
            for (int i = 0; i < 16; i++) if (float.IsNaN(m[i]) || float.IsInfinity(m[i])) return false;
            return true;
        }
    }
}
