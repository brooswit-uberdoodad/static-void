using System;

namespace StaticVoid.Authoring
{
    /// A part of the window, in points from its top left corner.
    public struct Box
    {
        public readonly float X, Y, W, H;
        public Box(float x, float y, float w, float h) { X = x; Y = y; W = Math.Max(0, w); H = Math.Max(0, h); }
        public float Right => X + W;
        public float Bottom => Y + H;
        public bool Has(float x, float y) => x >= X && x < Right && y >= Y && y < Bottom;
        public Box In(float x, float y) => new Box(X + x, Y + y, W - 2 * x, H - 2 * y);
        public Box In(float by) => In(by, by);
        public Box Meet(Box o)
        {
            float x = Math.Max(X, o.X), y = Math.Max(Y, o.Y);
            return new Box(x, y, Math.Min(Right, o.Right) - x, Math.Min(Bottom, o.Bottom) - y);
        }
        // A piece off one side, and what is left, which may go in the box it was taken from.
        public Box Top(float h, out Box rest) { var all = this; h = Math.Min(h, H); rest = new Box(all.X, all.Y + h, all.W, all.H - h); return new Box(all.X, all.Y, all.W, h); }
        public Box Left(float w, out Box rest) { var all = this; w = Math.Min(w, W); rest = new Box(all.X + w, all.Y, all.W - w, all.H); return new Box(all.X, all.Y, w, all.H); }
        public Box Cut(float w, out Box rest) { var all = this; w = Math.Min(w, W); rest = new Box(all.X, all.Y, all.W - w, all.H); return new Box(all.X + all.W - w, all.Y, w, all.H); }
    }

    public enum Align { Left, Middle, Right }

    /// The mouse or a finger. Down and Up are true in the one pass they happen in.
    public struct Pointer
    {
        public float X, Y, Wheel;
        public bool Down, Held, Up;
    }

    /// Keys that mean something to the editor. Typing goes to Edit.
    public enum EditorKey { None, Enter, Escape, Next, Before, Up, Down, PageUp, PageDown, Undo, Redo, Save, Find }

    /// What the editor is drawn on and hears from. The screen is drawn again in
    /// every pass, and in each there is at most one thing that the user did.
    /// Everything the editor shows goes through here, so that it can be tried
    /// without a window, and so that the engine is all it needs.
    public interface ISurface
    {
        float Width { get; }
        float Height { get; }
        Pointer Pointer { get; }
        EditorKey Key { get; }

        void Fill(Box box, int rgb);
        /// One line, in the middle of the box from top to bottom, or with wrap
        /// as many as it needs from the top.
        void Text(Box box, string text, float size, int rgb, Align align = Align.Left, bool bold = false, bool wrap = false);
        float Wide(string text, float size, bool bold = false);
        float Tall(string text, float size, float width);
        /// Nothing outside of the box is drawn until Unclip. They nest.
        void Clip(Box box);
        void Unclip();
        /// The one field that is being typed in. fresh: it was just opened, so
        /// all of it is selected. Gives the text as it is now.
        string Edit(Box box, string text, float size, int rgb, bool fresh);
    }
}
