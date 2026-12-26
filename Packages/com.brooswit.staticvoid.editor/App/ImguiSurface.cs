using System;
using System.Collections.Generic;
using StaticVoid.Authoring;
using UnityEngine;

namespace StaticVoid.EditorApp
{
    /// The editor's window, drawn with Unity's immediate GUI: one pass for each
    /// of its events. What the editor measures in points is made larger on a
    /// screen with more dots to the inch, and lines stay on whole dots.
    public sealed class ImguiSurface : ISurface
    {
        const string Field = "Static Void field";
        readonly GUIStyle line = Plain(), words = Plain(), field = Plain();
        readonly GUIContent content = new GUIContent();
        readonly Dictionary<(string, int, bool), float> widths = new Dictionary<(string, int, bool), float>();
        Pointer pointer;
        bool held, focus, edited;
        int clips;

        public float Scale { get; private set; } = 1;
        public float Width => Screen.width / Scale;
        public float Height => Screen.height / Scale;
        public Pointer Pointer => pointer;
        public EditorKey Key { get; private set; }

        static GUIStyle Plain() => new GUIStyle { richText = false, wordWrap = false, clipping = TextClipping.Overflow };

        /// The whole window, in Unity's OnGUI.
        public void Pass(Action<ISurface> draw)
        {
            // In quarters, or text gets sizes that it looks bad in.
            Scale = Mathf.Max(1, Mathf.Round(Screen.dpi / 96 * 4) / 4);
            line.font = words.font = field.font = GUI.skin.font;
            Hear(Event.current);
            edited = false;
            clips = 0;
            try { draw(this); }
            finally { while (clips > 0) Unclip(); }
            if (edited) return;
            // Nothing is typed in any more, so nothing may take the keys.
            focus = false;
            if (GUIUtility.keyboardControl != 0) GUIUtility.keyboardControl = 0;
        }

        // ---- what the user did

        void Hear(Event e)
        {
            Key = EditorKey.None;
            pointer = new Pointer { X = e.mousePosition.x / Scale, Y = e.mousePosition.y / Scale };
            // rawType, as Unity hides an event from what isn't under it.
            switch (e.rawType)
            {
                case EventType.MouseDown: if (e.button == 0) held = pointer.Down = true; break;
                case EventType.MouseUp: if (e.button == 0 && held) { held = false; pointer.Up = true; } break;
                case EventType.ScrollWheel: pointer.Wheel = e.delta.y * 20; break;
                // It was let go of where nobody said so, such as outside of the window.
                case EventType.Repaint: if (held && !Input.GetMouseButton(0)) { held = false; pointer.Up = true; } break;
                case EventType.KeyDown:
                    Key = KeyOf(e);
                    // Unity sends a letter for some keys as well, in an event of its own.
                    if (Key != EditorKey.None || e.character == '\n' || e.character == '\r' || e.character == '\t' || e.character == (char)25) e.Use();
                    break;
            }
            pointer.Held = held;
        }
        static EditorKey KeyOf(Event e)
        {
            if (e.control || e.command)
                switch (e.keyCode)
                {
                    case KeyCode.Z: return e.shift ? EditorKey.Redo : EditorKey.Undo;
                    case KeyCode.Y: return EditorKey.Redo;
                    case KeyCode.S: return EditorKey.Save;
                    case KeyCode.F: return EditorKey.Find;
                    default: return EditorKey.None;
                }
            switch (e.keyCode)
            {
                case KeyCode.Return: case KeyCode.KeypadEnter: return EditorKey.Enter;
                case KeyCode.Escape: return EditorKey.Escape;
                case KeyCode.Tab: return e.shift ? EditorKey.Before : EditorKey.Next;
                case KeyCode.UpArrow: return EditorKey.Up;
                case KeyCode.DownArrow: return EditorKey.Down;
                case KeyCode.PageUp: return EditorKey.PageUp;
                case KeyCode.PageDown: return EditorKey.PageDown;
                default: return EditorKey.None;
            }
        }

        // ---- what it looks like

        static bool Drawing => Event.current.type == EventType.Repaint;
        static Color Of(int rgb) => new Color((rgb >> 16 & 255) / 255f, (rgb >> 8 & 255) / 255f, (rgb & 255) / 255f);
        // By its edges, so that boxes which touch still do.
        Rect On(Box b)
        {
            float x = Mathf.Round(b.X * Scale), y = Mathf.Round(b.Y * Scale);
            return new Rect(x, y, Mathf.Max(b.W > 0 ? 1 : 0, Mathf.Round(b.Right * Scale) - x), Mathf.Max(b.H > 0 ? 1 : 0, Mathf.Round(b.Bottom * Scale) - y));
        }
        int Dots(float size) => Mathf.RoundToInt(size * Scale);

        public void Fill(Box box, int rgb)
        {
            if (Drawing && box.W > 0 && box.H > 0) GUI.DrawTexture(On(box), Texture2D.whiteTexture, ScaleMode.StretchToFill, false, 0, Of(rgb), 0, 0);
        }
        /// A picture that fills the box.
        public void Picture(Box box, Texture picture)
        {
            if (Drawing) GUI.DrawTexture(On(box), picture, ScaleMode.StretchToFill, false);
        }
        public void Text(Box box, string text, float size, int rgb, Align align = Align.Left, bool bold = false, bool wrap = false)
        {
            if (!Drawing || string.IsNullOrEmpty(text)) return;
            var style = wrap ? words : line;
            style.wordWrap = wrap;
            style.fontSize = Dots(size);
            style.fontStyle = bold ? FontStyle.Bold : FontStyle.Normal;
            style.alignment = align == Align.Left ? wrap ? TextAnchor.UpperLeft : TextAnchor.MiddleLeft
                : align == Align.Right ? wrap ? TextAnchor.UpperRight : TextAnchor.MiddleRight
                : wrap ? TextAnchor.UpperCenter : TextAnchor.MiddleCenter;
            style.normal.textColor = Of(rgb);
            content.text = text;
            GUI.Label(On(box), content, style);
        }
        public float Wide(string text, float size, bool bold = false)
        {
            if (string.IsNullOrEmpty(text)) return 0;
            var key = (text, Dots(size), bold);
            if (widths.TryGetValue(key, out float wide)) return wide / Scale;
            if (widths.Count > 5000) widths.Clear();
            line.fontSize = key.Item2;
            line.fontStyle = bold ? FontStyle.Bold : FontStyle.Normal;
            content.text = text;
            widths[key] = wide = line.CalcSize(content).x;
            return wide / Scale;
        }
        public float Tall(string text, float size, float width)
        {
            words.wordWrap = true;
            words.fontSize = Dots(size);
            words.fontStyle = FontStyle.Normal;
            content.text = text;
            // A dot less than it may get, so that it never needs a line more than this says.
            return Mathf.Ceil(words.CalcHeight(content, Mathf.Max(1, Mathf.Floor(width * Scale) - 1)) / Scale);
        }

        // Inside of a clip, places are still counted from the window's corner.
        public void Clip(Box box) { var on = On(box); GUI.BeginClip(on, -on.position, Vector2.zero, false); clips++; }
        public void Unclip() { clips--; GUI.EndClip(); }

        public string Edit(Box box, string text, float size, int rgb, bool fresh)
        {
            edited = true;
            focus |= fresh;
            field.fontSize = Dots(size);
            field.alignment = TextAnchor.MiddleLeft;
            field.clipping = TextClipping.Clip;
            field.normal.textColor = field.focused.textColor = field.hover.textColor = field.active.textColor = Of(rgb);
            // The press that opened it isn't one in it.
            if (fresh && Event.current.isMouse) Event.current.Use();
            GUI.SetNextControlName(Field);
            string now = GUI.TextField(On(box), text, field);
            if (!focus) return now;
            GUI.FocusControl(Field);
            if (GUI.GetNameOfFocusedControl() != Field) return now;
            // Also where the field before this one had the keys, when Unity thinks that it is still the same.
            ((TextEditor)GUIUtility.GetStateObject(typeof(TextEditor), GUIUtility.keyboardControl)).SelectAll();
            focus = false;
            return now;
        }
    }
}
