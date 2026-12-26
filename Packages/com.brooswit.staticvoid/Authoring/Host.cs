using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

namespace StaticVoid.Authoring
{
    /// A game that the host opened, and where it is.
    public sealed class OpenedGame
    {
        public ProjectData Data;
        public string Root;
        /// Whether it is a copy that was made to work on, and not the game itself.
        public bool Copy;
    }

    /// What became of a save.
    public sealed class SaveAnswer
    {
        public bool Ok;
        /// A code for the editor ("changed", "untrusted" and so on) and words for people.
        /// "lost": whether it was saved isn't known.
        public string Code = "", Problem = "";
        /// Which records have something wrong, where that is known. at: which of
        /// its kind in the file, where that is what tells them apart, or -1.
        public readonly List<(string file, string type, string key, int at, string[] path, string text)> Problems = new List<(string, string, string, int, string[], string)>();
        /// The game's rules, to be read before they are trusted. Null unless that is what it waits for.
        public string RulesFile, RulesText, RulesHash;
        /// What stands for all that rooms which were saved would lose by it, as Problem
        /// says. Null unless it waits for a yes to that, and then this comes with the next.
        public string Agree;
        /// Which items go in which places, as the check found it (ProjectData.Takes), or null.
        public Dictionary<string, HashSet<string>> Takes;
    }

    /// A game that was opened lately.
    public sealed class RecentGame
    {
        public string Path, Name;
        public bool Copy;
        /// How many days ago that was. 0: today.
        public int Days;
    }

    /// What there is to begin picking a game from.
    public sealed class KnownGames
    {
        /// Newest first.
        public List<RecentGame> Recent = new List<RecentGame>();
        /// Whether the host can ask for a folder with the computer's own window for that (IHost.Pick).
        public bool Picks;
        /// Whether it can load a game, to be played (IHost.Load).
        public bool Loads;
        /// Why the game that this was started with isn't open, or "".
        public string Problem = "";
        /// The folder that it was started with, and that nobody has opened yet, or "".
        public string At = "";
    }

    /// A folder on the way to a game, and what is in it.
    public sealed class GameFolder
    {
        /// Up: the folder that it is in, or null.
        public string Path, Up;
        public readonly List<(string name, string path, bool game)> Folders = new List<(string, string, bool)>();
        /// How many more there are than those.
        public int More;
        /// What the game is called that is here, or null. Problem: why it can't be opened.
        public string Game, Problem = "";
        public bool Copy;
    }

    /// Whoever has the games' folders (project/host.cjs). Its answers may come
    /// in a later pass, and the editor can be drawn meanwhile. failed is given
    /// words for people.
    public interface IHost
    {
        /// The game at root, which is open there, as it is now. root null: what
        /// to begin with, and opened gets null if the user is to pick a game.
        void Open(string root, Action<OpenedGame> opened, Action<string> failed);
        /// trust: the hash of the rules that the user said may run, or null.
        void Save(string root, IList<(string file, string was, string text)> changes, string trust, string agree, Action<SaveAnswer> answer);

        void Recents(Action<KnownGames> answer, Action<string> failed);
        /// Takes one off that list, and nothing else.
        void Forget(string path, Action<KnownGames> answer, Action<string> failed);
        /// path "": where to begin looking.
        void Folder(string path, Action<GameFolder> answer, Action<string> failed);
        /// Has the user pick a folder in the computer's own window for that, where KnownGames.Picks. "": none after all.
        void Pick(Action<string> answer, Action<string> failed);
        /// Starts the game there, in place of the editor, where KnownGames.Loads.
        void Load(string path, Action done, Action<string> failed);
        /// Opens another game to edit: the one there, or a new copy of it.
        void Take(string path, bool copy, Action<OpenedGame> opened, Action<string> failed);
    }

    /// What goes to and from the host, as JSON. How it gets there is up to where the editor runs.
    public static class HostMessages
    {
        /// Null: there is none yet.
        public static OpenedGame Opened(string json)
        {
            var d = new JsonText(json);
            if (FieldType.Yes(d.Root, "none")) return null;
            var files = d.Root["files"];
            var game = new OpenedGame
            {
                Data = new ProjectData(d.Raw(d.Root["project"]), file => files[file].Text),
                Root = FieldType.Text(d.Root["project"], "root"), Copy = FieldType.Yes(d.Root, "copy"),
            };
            game.Data.Takes = Takes(d.Root);
            return game;
        }
        /// Which items go in which places, or null where nobody knows.
        static Dictionary<string, HashSet<string>> Takes(JsonNode said)
        {
            if (said["goes"] == null) return null;
            var all = new Dictionary<string, HashSet<string>>();
            foreach (var group in said["goes"].Members)
            {
                var items = new HashSet<string>(FieldType.Texts(group.Value["items"]));
                foreach (string place in FieldType.Texts(group.Value["places"])) all[place] = items;
            }
            return all;
        }
        public static string At(string root) => "{\"root\":" + JsonText.Quote(root) + "}";
        public static string Path(string path) => "{\"path\":" + JsonText.Quote(path) + "}";
        public static string Taking(string path, bool copy) => "{\"path\":" + JsonText.Quote(path) + ",\"copy\":" + (copy ? "true" : "false") + "}";
        public static KnownGames Recents(string json)
        {
            var d = new JsonText(json).Root;
            return new KnownGames
            {
                Picks = FieldType.Yes(d, "picks"), Loads = FieldType.Yes(d, "loads"), Problem = FieldType.Text(d, "started"), At = FieldType.Text(d, "at"),
                Recent = d["recents"].Members.Select(m => new RecentGame
                {
                    Path = FieldType.Text(m.Value, "path"), Name = FieldType.Text(m.Value, "name"), Copy = FieldType.Yes(m.Value, "copy"), Days = Number(m.Value["days"]),
                }).ToList(),
            };
        }
        public static string Picked(string json) => FieldType.Text(new JsonText(json).Root, "path");
        public static GameFolder Folder(string json)
        {
            var d = new JsonText(json).Root;
            var game = d["game"];
            bool any = game != null && game.Kind == JsonKind.Object;
            var folder = new GameFolder
            {
                Path = FieldType.Text(d, "path"), Up = d["up"]?.Kind == JsonKind.String ? d["up"].Text : null, More = Number(d["more"]),
                Game = any ? FieldType.Text(game, "name") : null, Problem = any ? FieldType.Text(game, "problem") : "", Copy = any && FieldType.Yes(game, "copy"),
            };
            foreach (var m in d["folders"].Members) folder.Folders.Add((FieldType.Text(m.Value, "name"), FieldType.Text(m.Value, "path"), FieldType.Yes(m.Value, "game")));
            return folder;
        }
        static int Number(JsonNode n) => n != null && n.TryNumber(out double v) ? (int)v : 0;
        public static string Saving(string root, IEnumerable<(string file, string was, string text)> changes, string trust, string agree = null) =>
            "{\"root\":" + JsonText.Quote(root) + ",\"trust\":" + (trust == null ? "null" : JsonText.Quote(trust)) + (agree == null ? "" : ",\"agree\":" + JsonText.Quote(agree)) + ",\"changes\":[" +
            string.Join(",", changes.Select(c => "{\"file\":" + JsonText.Quote(c.file) + ",\"was\":" + JsonText.Quote(c.was) + ",\"text\":" + JsonText.Quote(c.text) + "}")) + "]}";
        public static SaveAnswer Saved(string json)
        {
            var d = new JsonText(json).Root;
            var a = new SaveAnswer { Ok = FieldType.Yes(d, "ok"), Code = FieldType.Text(d, "code"), Problem = FieldType.Text(d, "problem") };
            if (d["problems"] != null)
                foreach (var p in d["problems"].Members)
                    a.Problems.Add((FieldType.Text(p.Value, "file"), FieldType.Text(p.Value, "type"), FieldType.Text(p.Value, "key"), p.Value["at"] == null ? -1 : Number(p.Value["at"]), FieldType.Texts(p.Value["path"]), FieldType.Text(p.Value, "text")));
            a.Takes = Takes(d);
            if (d["agree"] != null) a.Agree = FieldType.Text(d, "agree");
            var rules = d["rules"];
            if (rules != null) { a.RulesFile = FieldType.Text(rules, "file"); a.RulesText = FieldType.Text(rules, "text"); a.RulesHash = FieldType.Text(rules, "hash"); }
            return a;
        }
        /// The host's own word for why it couldn't, or null.
        public static string Problem(string json)
        {
            try { var d = new JsonText(json).Root; return d.Kind == JsonKind.Object && d["problem"] != null ? d["problem"].Text : null; } catch (FormatException) { return null; }
        }
    }
}
