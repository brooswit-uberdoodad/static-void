using System;
using System.Collections.Generic;

namespace StaticVoid.Authoring
{
    /// Where Static Void begins: a game's folder, and whether to load it or to
    /// edit it. The folder is typed or pasted, picked in the computer's own
    /// window for that, or one that was opened lately. Drawn in place of the
    /// editor's window while nobody has picked one.
    public sealed class GamePicker
    {
        /// What is in the folder that the field names, once that is known.
        sealed class Choice
        {
            public string Path, Name;
            public bool Copy;
        }
        enum Way { None, Load, Edit }

        readonly IHost host;
        readonly Controls C;
        readonly string backTo;
        readonly Action<OpenedGame> opened;
        readonly Action back;

        List<RecentGame> recents;
        bool picks, loads;
        string path = "";
        Choice chosen;
        /// Looking: the host still has to say what is there.
        bool looking;
        /// What was pressed before that was known.
        Way next;
        /// To edit the game itself, and not a copy.
        bool itself;
        string problem = "", started = "", recentsProblem = "", busy;
        // Answers to what was asked before the latest are dropped.
        int asked;
        // Its own way through the folders, where the computer's window isn't to be had.
        bool browsing;
        GameFolder folder;
        readonly Scroll lately = new Scroll(), folders = new Scroll();

        /// backTo: the game that is open meanwhile, or null.
        public GamePicker(IHost host, Controls controls, string backTo, Action<OpenedGame> opened, Action back)
        {
            this.host = host;
            C = controls;
            this.backTo = backTo;
            this.opened = opened;
            this.back = back;
            host.Recents(k =>
            {
                Listed(k);
                if (path != "") return;
                if (k.At != "") See(k.At);
                else if (recents.Count > 0) Choose(recents[0]);
                else if (!picks) Browse();
            }, p => recentsProblem = p);
        }

        void Listed(KnownGames all)
        {
            recents = all.Recent;
            picks = all.Picks;
            loads = all.Loads;
            started = all.Problem;
        }
        void Fresh(string at)
        {
            asked++;
            path = at;
            chosen = null;
            looking = itself = false;
            next = Way.None;
            problem = "";
        }
        void Choose(RecentGame g)
        {
            Fresh(g.Path);
            chosen = new Choice { Path = g.Path, Name = g.Name, Copy = g.Copy };
        }
        /// Asks what is in a folder. "": where to begin looking.
        /// stay: what is in it isn't shown in the list of folders.
        void See(string at, bool stay = false)
        {
            Fresh(at);
            looking = true;
            int nth = asked;
            host.Folder(at, f =>
            {
                if (nth != asked) return;
                looking = false;
                if (!stay) { folder = f; folders.At = 0; }
                // The field keeps nothing that nobody asked for.
                if (at != "") path = f.Path;
                problem = f.Problem;
                if (f.Game != null && f.Problem == "") chosen = new Choice { Path = f.Path, Name = f.Game, Copy = f.Copy };
                var way = next;
                next = Way.None;
                if (way == Way.None) return;
                if (chosen != null) Go(way); else if (problem == "") problem = "There is no game in this folder.";
            }, p => { if (nth == asked) { looking = false; next = Way.None; problem = p; } });
        }
        /// The user is done typing.
        void Typed(string text) { if (text.Trim() == "") Fresh(""); else if (chosen == null || chosen.Path != text) See(text); }
        void Pick()
        {
            busy = "Pick a folder in the window that opened.";
            host.Pick(at => { busy = null; if (at != "") See(at); }, p => { busy = null; problem = p; });
        }
        void Browse() { browsing = true; if (folder == null) See(path); }
        void Forget()
        {
            string at = chosen.Path;
            Fresh("");
            host.Forget(at, Listed, p => recentsProblem = p);
        }
        void Go(Way way)
        {
            if (busy != null || problem != "") return;
            if (chosen == null) { next = way; if (!looking) See(path); return; }
            Action<string> failed = p => { busy = null; problem = p; };
            if (way == Way.Load)
            {
                busy = "Loading…";
                host.Load(chosen.Path, () => busy = null, failed);
                return;
            }
            bool copy = !chosen.Copy && !itself;
            busy = copy ? "Making a copy…" : "Opening…";
            host.Take(chosen.Path, copy, game => { busy = null; opened(game); }, failed);
        }

        // ---- one pass

        public void Draw(Box window, EditorKey key)
        {
            C.Live = busy == null;
            if (C.Live) Keys(key);
            float w = Math.Min(880, window.W - 48);
            var all = new Box((window.W - w) / 2, 32, w, window.H - 56);

            var title = all.Top(32, out all);
            if (backTo != null && C.Button("picker back", ref title, "Back to " + C.Fit(backTo, Look.Text, 240), true)) { C.Leave(); C.Live = true; back(); return; }
            C.Line(title, "Static Void", 24, Look.Ink, Align.Left, true);
            // The one that it was started with, and couldn't open.
            if (started != "") all.Top(C.Words(all.X, all.Y + 6, w, started, Look.Text, Look.Bad) + 6, out all);

            C.Line(all.Top(30, out all), "Game folder", Look.Small, Look.Dim);
            var bar = all.Top(36, out all);
            string look = picks ? "Choose a folder…" : browsing ? "Close the folders" : "Look for a folder…";
            if (C.Button("pick", bar.Cut(C.S.Wide(look, Look.Text) + 28, out bar), look))
            {
                C.Leave();
                if (picks) Pick(); else if (browsing) browsing = false; else Browse();
            }
            bar.Cut(8, out bar);
            // The end of a path says more than its start, and all of it is there to be typed in.
            string shown = C.Editing("path") ? path : C.End("", path, Look.Text, bar.W - 16);
            if (C.Down("path", bar) && !C.Editing("path")) C.Open("path", path, Typed);
            if (C.Field("path", bar, shown, out var text, "Paste or type where the game is", problem != "", Typed)) Fresh(text);

            Said(all.Top(44, out all));
            var ways = all.Top(148, out all);
            Load(ways.Left(ways.W / 2 - 6, out ways));
            Edit(ways.Cut(ways.W - 12, out _));
            all.Top(20, out all);
            if (browsing) Folders(all); else Recents(all);
            C.Live = true;
        }

        void Keys(EditorKey key)
        {
            switch (key)
            {
                case EditorKey.Escape: if (C.Types) C.Leave(); else if (backTo != null) back(); break;
                case EditorKey.Enter: C.Leave(); break;
                case EditorKey.Find: C.Open("path", path, Typed); break;
                case EditorKey.Up: Step(-1); break;
                case EditorKey.Down: Step(1); break;
            }
        }
        void Step(int by)
        {
            if (C.Types || browsing || recents == null || recents.Count == 0) return;
            int at = recents.FindIndex(g => g.Path == path);
            at = at < 0 ? 0 : Math.Max(0, Math.Min(recents.Count - 1, at + by));
            Choose(recents[at]);
            Controls.Show(lately, at * Tall, at * Tall + Tall, lately.Room);
        }

        /// What is there, or why it can't be opened.
        void Said(Box pane)
        {
            string words = busy ?? (problem != "" ? problem : looking && path != "" ? "Looking…" : "");
            if (words != "") { C.Words(pane.X, pane.Y + 8, pane.W, words, Look.Text, busy != null ? Look.Good : problem != "" ? Look.Bad : Look.Dim); return; }
            var line = new Box(pane.X, pane.Y + 6, pane.W, 24);
            if (chosen == null) { C.Line(line, path == "" ? "Any folder that has a game." : folder != null && folder.Path == path ? "There is no game in this folder." : "", Look.Text, Look.Dim); return; }
            var name = line.Left(Math.Min(line.W - 200, C.S.Wide(chosen.Name, 16, true) + 12), out line);
            C.Line(name, chosen.Name, 16, Look.Ink, Align.Left, true);
            if (chosen.Copy) C.Line(line, "A copy that was made to work on", Look.Small, Look.Dim);
        }

        bool Can => busy == null && problem == "" && path.Trim() != "" && (chosen != null || looking || folder?.Path != path);
        void Load(Box pane)
        {
            Back(pane);
            pane = pane.In(14);
            if (C.Button("load", pane.Top(44, out pane), "Load", loads && Can, true)) { C.Leave(); Go(Way.Load); }
            C.Words(pane.X, pane.Y + 10, pane.W, loads ? "Plays the game. Nothing in its folder changes." : "Games can't be loaded from here.", Look.Small, Look.Dim);
        }
        void Edit(Box pane)
        {
            Back(pane);
            pane = pane.In(14);
            if (C.Button("edit", pane.Top(44, out pane), "Edit", Can, true)) { C.Leave(); Go(Way.Edit); }
            pane.Top(8, out pane);
            if (chosen != null && chosen.Copy) { C.Words(pane.X, pane.Y + 2, pane.W, "Goes on with this copy. The game that it was made from stays as it is.", Look.Small, Look.Dim); return; }
            var how = pane.Top(26, out pane);
            if (C.Button("a copy", how.Left(how.W / 2 - 3, out how), "Work on a copy", Can, false, !itself)) itself = false;
            how.Left(6, out how);
            if (C.Button("itself", how, "Change the game itself", Can, false, itself)) itself = true;
            C.Words(pane.X, pane.Y + 8, pane.W, itself ? "Saves go to the game's own files. What they were before is kept." : "The copy gets a folder of its own, and the game stays as it is.", Look.Small, itself ? Look.Note : Look.Dim);
        }

        const float Tall = 48;
        void Recents(Box pane)
        {
            var title = pane.Top(30, out pane);
            if (chosen != null && recents != null && recents.Exists(g => g.Path == chosen.Path))
            {
                var side = new Box(title.X, title.Y - 2, title.W, 26);
                if (C.Button("forget", ref side, "Take off the list", true)) { C.Leave(); Forget(); }
            }
            C.Line(title.Top(24, out _), "Opened lately", Look.Text, Look.Ink, Align.Left, true);
            Back(pane);
            pane = pane.In(1);
            if (recents == null || recents.Count == 0 || recentsProblem != "")
            {
                C.Words(pane.X + 12, pane.Y + 12, pane.W - 24, recentsProblem != "" ? recentsProblem : recents == null ? "Looking…" : "Nothing yet. Games that you load or edit are listed here.", Look.Text, recentsProblem != "" ? Look.Bad : Look.Dim);
                return;
            }
            float y = C.BeginScroll("lately", pane, lately);
            foreach (var g in recents)
            {
                var row = new Box(pane.X, y, pane.W, Tall);
                y += Tall;
                if (!C.Shows(row)) continue;
                if (C.Item("recent " + g.Path, row, path == g.Path)) { C.Drop(); Choose(g); }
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
            var title = pane.Top(30, out pane);
            var side = new Box(title.X, title.Y - 2, title.W, 26);
            if (C.Button("folder up", ref side, "Up", true, folder?.Up != null)) { C.Drop(); See(folder.Up); }
            C.Line(title.Top(24, out _).Left(title.W - 60, out _), "Folders", Look.Text, Look.Ink, Align.Left, true);
            Back(pane);
            pane = pane.In(1);
            if (folder == null || folder.Folders.Count == 0)
            {
                C.Words(pane.X + 12, pane.Y + 10, pane.W - 24, folder != null ? "There are no folders in this one." : looking ? "Looking…" : "", Look.Text, Look.Dim);
                return;
            }
            const float line = 28;
            float y = C.BeginScroll("folders", pane, folders);
            for (int i = Math.Max(0, (int)((pane.Y - y) / line)); i < folder.Folders.Count && y + i * line < pane.Bottom; i++)
            {
                var f = folder.Folders[i];
                var row = new Box(pane.X, y + i * line, pane.W, line);
                if (C.Item("folder " + f.path, row, path == f.path)) { C.Drop(); See(f.path, f.game); }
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
        void Back(Box pane)
        {
            C.S.Fill(pane, Look.Panel);
            C.Frame(pane, Look.Line);
        }
    }
}
