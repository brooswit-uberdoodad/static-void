using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using StaticVoid.Authoring;

/// A window that isn't there: it keeps what the editor draws, and somebody who
/// sees only that presses and types. Letters are as wide as Arial's.
class Page : ISurface
{
    sealed class Drawn { public Box Box, Clip; public string Text; public float Size; public int Rgb; public Align Align; public bool Bold, Wrap, Fill; public Action<string> Picture; }

    static readonly int[] Plain = Numbers("278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584");
    static readonly int[] Heavy = Numbers("278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584");
    static int[] Numbers(string s) => s.Split(' ').Select(int.Parse).ToArray();

    readonly EditorScreen screen;
    readonly List<Drawn> drawn = new List<Drawn>();
    readonly Stack<Box> clips = new Stack<Box>();
    Pointer pointer;
    EditorKey key;
    protected string typing;
    protected Box edited;
    public float Width { get; set; } = 1400;
    public float Height { get; set; } = 860;
    public Pointer Pointer => pointer;
    public EditorKey Key => key;
    /// What was wrong with how something looked, in any pass.
    public readonly SortedSet<string> Ugly;
    /// Called between passes: what the host has to say comes then.
    public Action Between = () => { };
    public Page(EditorScreen screen, SortedSet<string> ugly = null) { this.screen = screen; Ugly = ugly ?? new SortedSet<string>(); }

    // ---- as a surface

    Box Clipped => clips.Count == 0 ? new Box(0, 0, Width, Height) : clips.Peek();
    public void Fill(Box box, int rgb) => drawn.Add(new Drawn { Box = box, Clip = Clipped, Rgb = rgb, Fill = true });
    /// A picture, by what writes it to a file.
    protected void Shown(Box box, Action<string> save) => drawn.Add(new Drawn { Box = box, Clip = Clipped, Fill = true, Rgb = -1, Picture = save });
    public void Text(Box box, string text, float size, int rgb, Align align = Align.Left, bool bold = false, bool wrap = false)
    {
        if (text != "") drawn.Add(new Drawn { Box = box, Clip = Clipped, Text = text, Size = size, Rgb = rgb, Align = align, Bold = bold, Wrap = wrap });
    }
    public float Wide(string text, float size, bool bold = false) => text.Sum(c => c >= 32 && c < 127 ? (bold ? Heavy : Plain)[c - 32] : c == '−' || c == '×' ? 584 : 1000) * size / 1000;
    public float Tall(string text, float size, float width) => Wrapped(text, size, width).Count * High(size);
    static float High(float size) => (float)Math.Ceiling(size * 1.2f);
    List<string> Wrapped(string text, float size, float width)
    {
        var lines = new List<string>();
        foreach (var part in text.Split('\n'))
        {
            string line = "";
            foreach (var word in part.Split(' '))
            {
                string more = line == "" ? word : line + " " + word;
                if (line != "" && Wide(more, size) > width) { lines.Add(line); line = word; } else line = more;
            }
            lines.Add(line);
        }
        return lines;
    }
    public void Clip(Box box) => clips.Push(Clipped.Meet(box));
    public void Unclip() => clips.Pop();
    public string Edit(Box box, string text, float size, int rgb, bool fresh)
    {
        edited = box;
        string now = typing ?? text;
        typing = null;
        Text(box, now, size, rgb);
        return now;
    }

    // ---- as somebody at it

    /// The window as it is drawn once.
    protected virtual void Draw() => screen.Draw(this);
    public void Pass()
    {
        drawn.Clear();
        clips.Clear();
        Between();
        Draw();
        if (clips.Count > 0) Ugly.Add("a clip that isn't ended");
        key = EditorKey.None;
        pointer.Wheel = 0;
        pointer.Down = pointer.Up = false;
        typing = null;
    }
    /// What was done, and once more to see what it led to.
    void Then() { Pass(); Pass(); Look(); }

    // With * for any words.
    static bool Same(string a, string b) => b.IndexOf('*') < 0 ? a == b : System.Text.RegularExpressions.Regex.IsMatch(a, "^" + System.Text.RegularExpressions.Regex.Escape(b).Replace("\\*", ".*") + "$", System.Text.RegularExpressions.RegexOptions.Singleline);
    Box Part(Drawn d)
    {
        if (d.Fill) return d.Box.Meet(d.Clip);
        float w = d.Wrap ? Wrapped(d.Text, d.Size, d.Box.W).Max(l => Wide(l, d.Size)) : Wide(d.Text, d.Size, d.Bold), h = d.Wrap ? Tall(d.Text, d.Size, d.Box.W) : High(d.Size);
        float x = d.Align == Align.Left ? d.Box.X : d.Align == Align.Right ? d.Box.Right - w : d.Box.X + (d.Box.W - w) / 2;
        return new Box(x, d.Wrap ? d.Box.Y : d.Box.Y + (d.Box.H - h) / 2, w, h).Meet(d.Clip);
    }
    static bool Covers(Box a, Box b) => a.X <= b.X + .5f && a.Y <= b.Y + .5f && a.Right >= b.Right - .5f && a.Bottom >= b.Bottom - .5f;
    // The texts that can be seen, with where they are.
    IEnumerable<(Drawn d, Box at)> Seen()
    {
        for (int i = 0; i < drawn.Count; i++)
        {
            if (drawn[i].Fill) continue;
            var at = Part(drawn[i]);
            // A field that is typed in cuts off what is too long.
            if (drawn[i].Box.Equals(edited)) at = at.Meet(edited);
            if (at.W < 1 || at.H < 1) continue;
            if (!drawn.Skip(i + 1).Any(o => o.Fill && Covers(Part(o), at))) yield return (drawn[i], at);
        }
    }
    public bool Sees(string text) => Seen().Any(s => Same(s.d.Text, text));
    public string All() => string.Join(" | ", Seen().Select(s => s.d.Text));
    public Box Find(string text, int nth = 0)
    {
        var all = Seen().Where(s => Same(s.d.Text, text)).ToList();
        if (all.Count <= nth) throw new Exception("nobody can see \"" + text + "\" in: " + All());
        return all[nth].at;
    }
    public List<Box> Every(string text) => Seen().Where(s => Same(s.d.Text, text)).Select(s => s.at).ToList();
    /// Texts right of another in its row, from left to right.
    public List<Box> Beside(string text, string what = "*", float room = 520)
    {
        var from = Find(text);
        return Seen().Where(s => Same(s.d.Text, what) && s.at.X > from.Right && s.at.X < from.Right + room && s.at.Y + s.at.H / 2 > from.Y - 2 && s.at.Y + s.at.H / 2 < from.Bottom + 2).OrderBy(s => s.at.X).Select(s => s.at).ToList();
    }
    /// Fills of a colour between two texts, the ones on top first.
    public List<Box> Fills(int rgb, string from, string to)
    {
        Box a = Find(from), b = Find(to);
        return drawn.Where(d => d.Fill && d.Rgb == rgb).Select(Part).Where(f => f.W > 0 && f.H > 0 && f.Y > a.Y && f.Bottom < b.Y && f.X >= a.X - 2).Reverse().ToList();
    }
    /// The small coloured box of a field, by the name of one above it and its own.
    public Box Swatch(string above, string label)
    {
        for (int i = 0; ; i++)
        {
            var from = Find(above);
            var name = Seen().Where(s => s.d.Text == label && s.at.Y > from.Y).Select(s => s.at).ToList();
            if (name.Count == 0 && i < 20) { Roll(from.X, from.Y, 30); continue; }
            return Seen().Where(s => s.d.Text.StartsWith("#") && s.at.X > name[0].Right && Math.Abs(s.at.Y - name[0].Y) < 8).Select(s => new Box(s.at.X - 34, s.at.Y, 10, s.at.H)).First();
        }
    }
    /// The field left of a button.
    public Box Left(string button) { var b = Find(button); return Seen().Where(s => s.at.Right < b.X && Math.Abs(s.at.Y - b.Y) < 8).Select(s => s.at).OrderBy(f => b.X - f.Right).First(); }
    /// A row of the list of records, from 0.
    public Box Row(int nth) { var search = Seen().Where(s => s.d.Text.StartsWith("Search ")).Select(s => s.at).First(); return new Box(search.X, search.Bottom + 26 + nth * 38, 100, 10); }
    /// A text that may be further down, or up, where the wheel is turned.
    public Box Reach(string text, Box at)
    {
        for (int i = 0; i < 100 && !Sees(text); i++) Roll(at.X, at.Y, 90);
        for (int i = 0; i < 100 && !Sees(text); i++) Roll(at.X, at.Y, -90);
        return Find(text);
    }
    public void Move(float x, float y) { pointer.X = x; pointer.Y = y; }
    public void Press(float x, float y)
    {
        Move(x, y);
        pointer.Down = pointer.Held = true;
        Pass();
        pointer.Up = true; pointer.Held = false;
        Then();
    }
    public void Press(Box b) => Press(b.X + b.W / 2, b.Y + b.H / 2);
    public void Press(string text, int nth = 0) => Press(Find(text, nth));
    public void Drag(float x, float y, float dx, float dy)
    {
        Move(x, y);
        pointer.Down = pointer.Held = true;
        Pass();
        for (int i = 1; i <= 5; i++) { Move(x + dx * i / 5, y + dy * i / 5); Pass(); }
        pointer.Up = true; pointer.Held = false;
        Then();
    }
    /// Types over what is there, a letter at a time.
    public void Type(string text)
    {
        for (int i = Math.Min(1, text.Length); i <= text.Length; i++) { typing = text.Substring(0, i); Pass(); }
        Then();
    }
    public void Hit(EditorKey k) { key = k; Then(); }
    public void Roll(float x, float y, float by) { Move(x, y); pointer.Wheel = by; Then(); }

    // ---- what it looks like

    /// Texts over each other, and outside of the window.
    void Look()
    {
        var seen = Seen().ToList();
        for (int i = 0; i < seen.Count; i++)
        {
            var (d, at) = seen[i];
            if (d.Box.Right > Width + 1 || d.Box.X < -1) Ugly.Add("outside of the window: " + d.Text);
            if (!d.Wrap && Wide(d.Text, d.Size, d.Bold) > d.Box.W + 1 && !d.Box.Equals(edited)) Ugly.Add("wider than its place: " + d.Text);
            if (d.Wrap && Wrapped(d.Text, d.Size, d.Box.W).Any(l => Wide(l, d.Size) > d.Box.W + 1)) Ugly.Add("a word wider than its place: " + d.Text);
            for (int j = i + 1; j < seen.Count; j++)
            {
                var both = at.Meet(seen[j].at);
                if (both.W < 1.5f || both.H < 3) continue;
                // Unless something was drawn between them, as under a sheet.
                int a = drawn.IndexOf(d), b = drawn.IndexOf(seen[j].d);
                if (!drawn.Skip(a).Take(b - a).Any(o => o.Fill && Covers(Part(o), both))) Ugly.Add("over each other: " + d.Text + " / " + seen[j].d.Text);
            }
        }
    }
    /// What was drawn, for tools/authoring/picture.py.
    public void Save(string file)
    {
        Func<Box, string> box = b => string.Join(",", new[] { b.X, b.Y, b.W, b.H }.Select(v => v.ToString("0.##", CultureInfo.InvariantCulture)));
        var s = new StringBuilder("{\"size\":[" + Width + "," + Height + "],\"drawn\":[");
        int pictures = 0;
        Func<Drawn, string> what = d =>
        {
            if (d.Picture == null) return "" + d.Rgb;
            string to = file + "." + pictures++ + ".ppm";
            d.Picture(to);
            return JsonText.Quote(Path.GetFileName(to));
        };
        s.Append(string.Join(",\n", drawn.Select(d => "[[" + box(d.Box) + "],[" + box(d.Clip) + "]," + what(d) + (d.Fill ? "]" :
            "," + d.Size.ToString(CultureInfo.InvariantCulture) + "," + (int)d.Align + "," + (d.Bold ? 1 : 0) + ",[" + string.Join(",", (d.Wrap ? Wrapped(d.Text, d.Size, d.Box.W) : new List<string> { d.Text }).Select(JsonText.Quote)) + "]," + (d.Wrap ? 1 : 0) + "]"))));
        File.WriteAllText(file, s + "]}\n");
    }
}
