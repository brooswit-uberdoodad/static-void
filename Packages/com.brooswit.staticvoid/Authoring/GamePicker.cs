using System;
using System.Collections.Generic;

namespace StaticVoid.Authoring
{
    /// Asks which game to open: one that was opened lately, or any folder that
    /// has one, found by its path or by going through folders. Drawn in place
    /// of the editor's window while nobody has picked one.
    public sealed class GamePicker
    {
        sealed class Choice
        {
            public string Path, Name, Problem = "";
            public bool Copy, Recent;
            /// Whether the host still has to say what it is.
            public bool Asked;
        }

        readonly IHost host;
        readonly Controls C;
        readonly string backTo;
        readonly Action<OpenedGame> opened;
        readonly Action back;

        List<RecentGame> recents;
        GameFolder folder;
        Choice chosen;
        string recentsProblem = "", folderProblem = "", problem = "", busy;
        /// What stands in the field and wasn't gone to yet, or null.
        string typed;
        // Answers to what was asked before the latest of its kind are dropped.
        int asked, picked;
        readonly Scroll lately = new Scroll(), folders = new Scroll();

        /// backTo: the game that is open meanwhile, or null.
        public GamePicker(IHost host, Controls controls, string backTo, Action<OpenedGame> opened, Action back)
        {
            this.host = host;
            C = controls;
            this.backTo = backTo;
            this.opened = opened;
            this.back = back;
            host.Recents(Listed, p => recentsProblem = p);
            GoTo("");
        }

        void Listed(List<RecentGame> all)
        {
            recents = all;
            if (chosen == null && all.Count > 0) Choose(all[0]);
        }
        void Choose(RecentGame g)
        {
            picked++;
            problem = "";
            chosen = new Choice { Path = g.Path, Name = g.Name, Copy = g.Copy, Recent = true };
        }
        void Choose(string path, string name)
        {
            int nth = ++picked;
            problem = "";
            chosen = new Choice { Path = path, Name = name, Asked = true };
            host.Folder(path, f => { if (nth == picked) Choose(f); }, p => { if (nth == picked) { chosen.Asked = false; chosen.Problem = p; } });
        }
        void Choose(GameFolder f)
        {
            picked++;
            problem = "";
            chosen = f.Game == null ? null : new Choice { Path = f.Path, Name = f.Game, Problem = f.Problem, Copy = f.Copy };
        }
        void GoTo(string path)
        {
            int nth = ++asked;
            host.Folder(path, f =>
            {
                if (nth != asked) return;
                folder = f;
                folderProblem = "";
                typed = null;
                folders.At = 0;
                if (f.Game != null) Choose(f);
            }, p => { if (nth == asked) folderProblem = p; });
        }
        void Forget()
        {
            string path = chosen.Path;
            chosen = null;
            host.Forget(path, Listed, p => recentsProblem = p);
        }
        void Open(bool copy)
        {
            if (busy != null || chosen == null || chosen.Asked || chosen.Problem != "") return;
            busy = copy ? "Making a copy…" : "Opening…";
            problem = "";
            host.Take(chosen.Path, copy, game => { busy = null; opened(game); }, p => { busy = null; problem = p; });
        }

        // ---- one pass

        public void Draw(Box window, EditorKey key)
        {
            C.Live = busy == null;
            if (C.Live) Keys(key);
            float w = Math.Min(1040, window.W - 48);
            var all = new Box((window.W - w) / 2, 24, w, window.H - 48);
            var head = all.Top(52, out all);
            if (backTo != null)
            {
                var buttons = new Box(head.X, head.Y, head.W, 32);
                if (C.Button("picker back", ref buttons, "Back to " + C.Fit(backTo, Look.Text, 240), true)) { C.Leave(); C.Live = true; back(); return; }
                head = new Box(head.X, head.Y, buttons.W, head.H);
            }
            C.Line(head.Top(28, out var low), "Open a game", Look.Title, Look.Ink, Align.Left, true);
            C.Line(low.Top(18, out _), "A game is a folder. Static Void opens the one that you pick.", Look.Small, Look.Dim);
            var foot = new Box(all.X, all.Bottom - 132, all.W, 132);
            var middle = new Box(all.X, all.Y + 8, all.W, all.H - 132 - 24);
            Recents(middle.Left(middle.W * .42f - 10, out middle));
            middle.Left(20, out middle);
            Folders(middle);
            Chosen(foot);
            C.Live = true;
        }

        void Keys(EditorKey key)
        {
            switch (key)
            {
                case EditorKey.Escape: if (C.Types) { typed = null; C.Drop(); } else if (backTo != null) back(); break;
                case EditorKey.Enter: if (C.Editing("path")) { C.Leave(); GoTo(typed ?? folder?.Path ?? ""); } else Open(chosen != null && !chosen.Copy); break;
                case EditorKey.Find: C.Open("path", typed ?? folder?.Path ?? ""); break;
                case EditorKey.Up: Step(-1); break;
                case EditorKey.Down: Step(1); break;
            }
        }
        void Step(int by)
        {
            if (C.Types || recents == null || recents.Count == 0) return;
            int at = chosen == null ? -1 : recents.FindIndex(g => g.Path == chosen.Path);
            at = at < 0 ? 0 : Math.Max(0, Math.Min(recents.Count - 1, at + by));
            Choose(recents[at]);
            Controls.Show(lately, at * Tall, at * Tall + Tall, lately.Room);
        }

        const float Tall = 48;
        void Recents(Box pane)
        {
            C.Line(pane.Top(24, out pane), "Opened lately", Look.Text, Look.Ink, Align.Left, true);
            Back(pane);
            pane = pane.In(1);
            if (recents == null || recents.Count == 0 || recentsProblem != "")
            {
                C.Words(pane.X + 12, pane.Y + 12, pane.W - 24, recentsProblem != "" ? recentsProblem : recents == null ? "Looking…" : "Nothing yet. Games that you open are listed here.", Look.Text, recentsProblem != "" ? Look.Bad : Look.Dim);
                return;
            }
            float y = C.BeginScroll("lately", pane, lately);
            foreach (var g in recents)
            {
                var row = new Box(pane.X, y, pane.W, Tall);
                y += Tall;
                if (!C.Shows(row)) continue;
                if (C.Item("recent " + g.Path, row, chosen != null && chosen.Path == g.Path)) { C.Leave(); Choose(g); }
                var inner = row.In(12, 5).Top(20, out var low);
                string when = g.Days == 0 ? "today" : g.Days == 1 ? "yesterday" : g.Days + " days ago";
                C.Line(inner.Cut(C.S.Wide(when, Look.Small) + 8, out inner), when, Look.Small, Look.Dim, Align.Right);
                C.Line(inner, g.Name);
                low = low.Top(18, out _);
                C.Line(low, C.End(g.Copy ? "Copy in " : "", g.Path, Look.Small, low.W), Look.Small, Look.Dim);
            }
            C.EndScroll("lately", pane, lately, y);
        }

        void Folders(Box pane)
        {
            C.Line(pane.Top(24, out pane), "Browse", Look.Text, Look.Ink, Align.Left, true);
            var bar = pane.Top(32, out pane);
            pane = new Box(pane.X, pane.Y + 8, pane.W, pane.H - 8);
            if (C.Button("folder up", bar.Left(48, out bar), "Up", folder?.Up != null)) { C.Leave(); GoTo(folder.Up); }
            bar.Left(6, out bar);
            bool go = C.Button("folder go", bar.Cut(48, out bar), "Go");
            bar.Cut(6, out bar);
            // The end of a path says more than its start, and all of it is there to be typed in.
            string here = typed ?? folder?.Path ?? "", shown = C.Editing("path") ? here : C.End("", here, Look.Text, bar.W - 16);
            if (C.Down("path", bar) && !C.Editing("path")) C.Open("path", here);
            if (C.Field("path", bar, shown, out var text, "The folder's path", folderProblem != "")) typed = text;
            if (go) { C.Leave(); GoTo(typed ?? folder?.Path ?? ""); }

            Back(pane);
            pane = pane.In(1);
            if (folderProblem != "") { float h = C.Words(pane.X + 12, pane.Y + 10, pane.W - 24, folderProblem, Look.Text, Look.Bad) + 20; pane = new Box(pane.X, pane.Y + h, pane.W, pane.H - h); }
            if (folder == null || folder.Folders.Count == 0)
            {
                C.Words(pane.X + 12, pane.Y + 10, pane.W - 24, folderProblem != "" ? "" : folder != null ? "There are no folders in this one." : "Looking…", Look.Text, Look.Dim);
                return;
            }
            const float line = 28;
            float y = C.BeginScroll("folders", pane, folders);
            for (int i = Math.Max(0, (int)((pane.Y - y) / line)); i < folder.Folders.Count && y + i * line < pane.Bottom; i++)
            {
                var f = folder.Folders[i];
                var row = new Box(pane.X, y + i * line, pane.W, line);
                if (C.Item("folder " + f.path, row, f.game && chosen != null && chosen.Path == f.path)) { C.Leave(); if (f.game) Choose(f.path, f.name); else GoTo(f.path); }
                var inner = row.In(12, 0);
                // A game is picked; anything else is gone into.
                var right = inner.Cut(60, out inner);
                C.Line(right, f.game ? "Game" : "›", f.game ? Look.Small : Look.Text, f.game ? Look.Accent : Look.Dim, Align.Right, f.game);
                C.Line(inner, f.name, Look.Text, f.game ? Look.Ink : Look.Dim);
            }
            y += folder.Folders.Count * line;
            if (folder.More > 0)
            {
                var row = new Box(pane.X + 12, y, pane.W - 24, line);
                if (C.Shows(row)) C.Line(row, folder.More + " more aren't listed. Type the path of one.", Look.Small, Look.Dim);
                y += line;
            }
            C.EndScroll("folders", pane, folders, y);
        }

        /// What was picked, and what can be done with it.
        void Chosen(Box pane)
        {
            Back(pane);
            pane = pane.In(16, 12);
            if (chosen == null) { C.Line(pane.Top(24, out _), "Pick a game above, or go to the folder that it is in.", Look.Text, Look.Dim); return; }
            var top = pane.Top(24, out var rest);
            if (chosen.Recent)
            {
                var side = new Box(top.X, top.Y, top.W, 28);
                if (C.Button("forget", ref side, "Take off the list", true)) { Forget(); return; }
                top = new Box(top.X, top.Y, side.W, top.H);
            }
            C.Line(top, chosen.Name, 16, Look.Ink, Align.Left, true);
            var where = rest.Top(20, out rest);
            C.Line(where, C.End(chosen.Copy ? "Copy in " : "", chosen.Path, Look.Small, where.W), Look.Small, Look.Dim);
            var buttons = new Box(rest.X, pane.Bottom - 32, rest.W, 32);
            string wrong = problem != "" ? problem : chosen.Problem;
            bool can = !chosen.Asked && chosen.Problem == "" && busy == null;
            if (chosen.Copy) { if (C.Button("open", ref buttons, "Go on with this copy", false, can, true)) Open(false); }
            else
            {
                if (C.Button("open a copy", ref buttons, "Work on a copy", false, can, true)) Open(true);
                if (C.Button("open it", ref buttons, "Open the game itself", false, can)) Open(false);
            }
            buttons.Left(8, out buttons);
            if (wrong != "") { C.Words(buttons.X, buttons.Bottom - 32 - Math.Max(0, C.S.Tall(wrong, Look.Small, buttons.W) - 32), buttons.W, wrong, Look.Small, Look.Bad); return; }
            C.Words(buttons.X, buttons.Y + 1, buttons.W, busy ?? (chosen.Asked ? "Looking…" : chosen.Copy ? "The game that it was made from stays as it is." :
                "A copy goes in a folder of its own, and the game stays as it is. Saving to the game itself keeps what the files were before."), Look.Small, busy != null ? Look.Good : Look.Dim);
        }

        void Back(Box pane)
        {
            C.S.Fill(pane, Look.Panel);
            C.Frame(pane, Look.Line);
        }
    }
}
