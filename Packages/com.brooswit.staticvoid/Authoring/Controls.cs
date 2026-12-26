using System;
using System.Collections.Generic;

namespace StaticVoid.Authoring
{
    /// The editor's colours and sizes, in one place, also for views that are made elsewhere.
    public static class Look
    {
        public const int Back = 0x17191c, Panel = 0x1e2125, Raised = 0x2b2f35, Over = 0x383d45, Line = 0x33383f;
        public const int Ink = 0xe6e8ea, Dim = 0x9aa1a9, Off = 0x666c74;
        public const int Accent = 0x4d8dff, AccentBack = 0x24406e, Bad = 0xff7a6b, BadBack = 0x4a2522, Good = 0x6fcf87, Note = 0xe2b34d, NoteBack = 0x3f3520;
        public const float Text = 14, Small = 12, Title = 20, Row = 30;
        /// A colour the way a side that is less lit has it.
        public static int Shade(int rgb, float k) => (int)((rgb >> 16 & 255) * k) << 16 | (int)((rgb >> 8 & 255) * k) << 8 | (int)((rgb & 255) * k);
        /// Black or white, whichever can be read on it.
        public static int On(int rgb) => (rgb >> 16 & 255) * .3 + (rgb >> 8 & 255) * .59 + (rgb & 255) * .11 > 140 ? 0x101214 : 0xffffff;
    }

    /// How far something is scrolled, and how far it can be.
    public sealed class Scroll { public float At, Most; internal float Grip, Room; }

    /// Buttons, fields and lists, made of what a surface can do. They have
    /// names, so that a press that started on one can't end on another.
    public sealed class Controls
    {
        public ISurface S { get; private set; }
        /// Off for what is under something that has to be answered first.
        public bool Live = true;
        Pointer pointer;
        readonly Stack<Box> clips = new Stack<Box>();
        string hot;
        bool used;

        // The one field that is being typed in.
        string editing, typed;
        bool fresh, seen;
        /// What is to happen with a text once the user goes on to something else.
        Action<string> leave;

        public void Begin(ISurface s)
        {
            S = s;
            pointer = s.Pointer;
            used = false;
            seen = false;
            clips.Clear();
        }
        public void End()
        {
            if (pointer.Up) hot = null;
            // A press beside the field, or the field is gone.
            if (editing != null && (pointer.Down && !used || !seen)) Leave();
        }

        public Pointer Pointer => pointer;
        public bool Inside(Box box)
        {
            if (!Live || !box.Has(pointer.X, pointer.Y)) return false;
            return clips.Count == 0 || clips.Peek().Has(pointer.X, pointer.Y);
        }
        public bool Over(Box box) => Inside(box) && !pointer.Held;
        /// Whether a press begins here. It is then nobody else's.
        public bool Down(string id, Box box)
        {
            if (!pointer.Down || used || !Inside(box)) return false;
            used = true;
            hot = id;
            if (editing != null && editing != id) Leave();
            return true;
        }
        /// Whether the press that began here is still going on, wherever it is by now.
        public bool Drags(string id) => hot == id && (pointer.Held || pointer.Up);
        public bool Press(string id, Box box)
        {
            Down(id, box);
            return pointer.Up && hot == id && Inside(box);
        }
        public void Clip(Box box) { clips.Push(clips.Count == 0 ? box : clips.Peek().Meet(box)); S.Clip(box); }
        public void Unclip() { clips.Pop(); S.Unclip(); }
        /// Whether any of it can be seen where it is.
        public bool Shows(Box box) { if (clips.Count == 0) return true; var m = clips.Peek().Meet(box); return m.H > 0 && m.W > 0; }

        // ---- what they look like

        public void Frame(Box b, int rgb)
        {
            S.Fill(new Box(b.X, b.Y, b.W, 1), rgb);
            S.Fill(new Box(b.X, b.Bottom - 1, b.W, 1), rgb);
            S.Fill(new Box(b.X, b.Y, 1, b.H), rgb);
            S.Fill(new Box(b.Right - 1, b.Y, 1, b.H), rgb);
        }
        /// As much of a line as fits, with a sign that there is more.
        public string Fit(string text, float size, float width, bool bold = false)
        {
            if (S.Wide(text, size, bold) <= width) return text;
            int from = 0, to = text.Length;
            while (from < to) { int mid = (from + to + 1) / 2; if (S.Wide(text.Substring(0, mid) + "…", size, bold) <= width) from = mid; else to = mid - 1; }
            return from == 0 ? "" : text.Substring(0, from).TrimEnd() + "…";
        }
        /// Some words and a path, of which the end is what counts where not all of it fits.
        public string End(string words, string path, float size, float width)
        {
            if (S.Wide(words + path, size) <= width) return words + path;
            int from = 0, to = path.Length;
            while (from < to) { int mid = (from + to) / 2; if (S.Wide(words + "…" + path.Substring(mid), size) <= width) to = mid; else from = mid + 1; }
            return words + "…" + path.Substring(from);
        }
        public void Line(Box box, string text, float size = Look.Text, int rgb = Look.Ink, Align align = Align.Left, bool bold = false) =>
            S.Text(box, Fit(text, size, box.W, bold), size, rgb, align, bold);
        /// Text on as many lines as it needs. Gives how tall it is.
        public float Words(float x, float y, float width, string text, float size = Look.Text, int rgb = Look.Ink)
        {
            text = Broken(text, size, width);
            float h = S.Tall(text, size, width);
            var box = new Box(x, y, width, h);
            if (Shows(box)) S.Text(box, text, size, rgb, Align.Left, false, true);
            return h;
        }

        // Words that are wider than a line, as paths are, go on in the next.
        string Broken(string text, float size, float width)
        {
            if (S.Wide(text, size) <= width) return text;
            var words = text.Split(' ');
            for (int i = 0; i < words.Length; i++)
            {
                string done = "", left = words[i];
                while (left.Length > 1 && left.IndexOf('\n') < 0 && S.Wide(left, size) > width)
                {
                    int from = 1, to = left.Length - 1;
                    while (from < to) { int mid = (from + to + 1) / 2; if (S.Wide(left.Substring(0, mid), size) <= width) from = mid; else to = mid - 1; }
                    done += left.Substring(0, from) + "\n";
                    left = left.Substring(from);
                }
                words[i] = done + left;
            }
            return string.Join(" ", words);
        }

        public bool Button(string id, Box box, string text, bool enabled = true, bool main = false, bool picked = false)
        {
            bool over = enabled && Over(box);
            S.Fill(box, !enabled ? Look.Panel : main ? over ? Look.Shade(Look.Accent, .85f) : Look.Shade(Look.Accent, .7f) : picked ? Look.AccentBack : over ? Look.Over : Look.Raised);
            if (picked) Frame(box, Look.Accent);
            Line(box.In(6, 0), text, Look.Text, enabled ? Look.Ink : Look.Off, Align.Middle);
            return enabled && Press(id, box);
        }
        /// As wide as its text, from the left or the right of a bar, which gets shorter.
        public bool Button(string id, ref Box bar, string text, bool right = false, bool enabled = true, bool main = false, bool picked = false)
        {
            float w = S.Wide(text, Look.Text) + 24;
            var box = right ? bar.Cut(w, out bar) : bar.Left(w, out bar);
            bar = right ? new Box(bar.X, bar.Y, bar.W - 6, bar.H) : new Box(bar.X + 6, bar.Y, bar.W - 6, bar.H);
            return Button(id, box, text, enabled, main, picked);
        }
        /// A line of a list that can be picked.
        public bool Item(string id, Box box, bool picked)
        {
            if (picked) S.Fill(box, Look.AccentBack); else if (Over(box)) S.Fill(box, Look.Raised);
            return Press(id, box);
        }

        // ---- typing

        public bool Editing(string id) => editing == id;
        public bool Types => editing != null;
        public void Open(string id, string text, Action<string> onLeave = null)
        {
            Leave();
            editing = id;
            typed = text;
            fresh = true;
            seen = true;
            leave = onLeave;
        }
        /// Ends typing as if the user had gone elsewhere.
        public void Leave()
        {
            if (editing == null) return;
            var act = leave;
            string text = typed;
            editing = null;
            leave = null;
            act?.Invoke(text);
        }
        /// Ends typing and forgets it.
        public void Drop() { editing = null; leave = null; }

        /// A box to type in. It shows shown until it is pressed, and then what
        /// is typed from there on: true whenever that changes.
        public bool Field(string id, Box box, string shown, out string text, string hint = "", bool bad = false, Action<string> onLeave = null)
        {
            bool on = editing == id;
            S.Fill(box, on ? Look.Back : Over(box) ? Look.Raised : Look.Back);
            Frame(box, bad ? Look.Bad : on ? Look.Accent : Look.Line);
            text = on ? typed : shown;
            if (Down(id, box) && !on) { Open(id, shown, onLeave); on = true; text = shown; }
            var inner = box.In(8, 0);
            if (!on)
            {
                Line(inner, text == "" ? hint : text, Look.Text, text == "" ? Look.Off : Look.Ink);
                return false;
            }
            seen = true;
            string now = S.Edit(inner, typed, Look.Text, Look.Ink, fresh);
            fresh = false;
            if (now == "" && hint != "") Line(inner, hint, Look.Text, Look.Off);
            if (now == typed) return false;
            text = typed = now;
            return true;
        }
        /// Puts another text in the field that is being typed in.
        public void Retype(string text) { typed = text; }

        // ---- scrolling

        /// Everything until EndScroll goes in a box that is scrolled. Gives where to begin, which may be above it.
        public float BeginScroll(string id, Box box, Scroll scroll)
        {
            if (Inside(box) && pointer.Wheel != 0) scroll.At += pointer.Wheel;
            // The bar gets the press before what is under it.
            var bar = new Box(box.Right - 10, box.Y, 10, box.H);
            if (scroll.Most > box.H)
            {
                float grip = Math.Max(24, box.H * box.H / scroll.Most), room = box.H - grip, far = scroll.Most - box.H;
                if (Down(id, bar))
                {
                    float at = box.Y + room * scroll.At / far;
                    scroll.Grip = pointer.Y >= at && pointer.Y < at + grip ? pointer.Y - at : grip / 2;
                }
                if (Drags(id)) scroll.At = (pointer.Y - scroll.Grip - box.Y) / room * far;
            }
            scroll.At = Math.Max(0, Math.Min(scroll.At, scroll.Most - box.H));
            scroll.Room = box.H;
            Clip(box);
            return box.Y - scroll.At;
        }
        public void EndScroll(string id, Box box, Scroll scroll, float end)
        {
            Unclip();
            scroll.Most = end + scroll.At - box.Y;
            if (scroll.Most <= box.H) return;
            float grip = Math.Max(24, box.H * box.H / scroll.Most);
            S.Fill(new Box(box.Right - 7, box.Y + (box.H - grip) * Math.Min(1, scroll.At / (scroll.Most - box.H)), 5, grip), Drags(id) ? Look.Dim : Look.Over);
        }
        /// Scrolls so that some of what is in it can be seen, given by where it is from its top.
        public static void Show(Scroll scroll, float from, float to, float height)
        {
            if (from < scroll.At || to - from > height) scroll.At = from; else if (to > scroll.At + height) scroll.At = to - height;
            scroll.Most = Math.Max(scroll.Most, to);
        }
    }
}
