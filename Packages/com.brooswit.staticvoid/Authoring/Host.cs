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
        /// Which records have something wrong, where that is known.
        public readonly List<(string file, string type, string key, string[] path, string text)> Problems = new List<(string, string, string, string[], string)>();
        /// The game's rules, to be read before they are trusted. Null unless that is what it waits for.
        public string RulesFile, RulesText, RulesHash;
    }

    /// Whoever has the game's folder (project/host.cjs). Its answers may come
    /// in a later pass, and the editor can be drawn meanwhile.
    public interface IHost
    {
        void Open(Action<OpenedGame> opened, Action<string> failed);
        /// trust: the hash of the rules that the user said may run, or null.
        void Save(IList<(string file, string was, string text)> changes, string trust, Action<SaveAnswer> answer);
    }

    /// What goes to and from the host, as JSON. How it gets there is up to where the editor runs.
    public static class HostMessages
    {
        public static OpenedGame Opened(string json)
        {
            var d = new JsonText(json);
            var files = d.Root["files"];
            return new OpenedGame
            {
                Data = new ProjectData(d.Raw(d.Root["project"]), file => files[file].Text),
                Root = FieldType.Text(d.Root["project"], "root"), Copy = FieldType.Yes(d.Root, "copy"),
            };
        }
        public static string Saving(IEnumerable<(string file, string was, string text)> changes, string trust) =>
            "{\"trust\":" + (trust == null ? "null" : JsonText.Quote(trust)) + ",\"changes\":[" +
            string.Join(",", changes.Select(c => "{\"file\":" + JsonText.Quote(c.file) + ",\"was\":" + JsonText.Quote(c.was) + ",\"text\":" + JsonText.Quote(c.text) + "}")) + "]}";
        public static SaveAnswer Saved(string json)
        {
            var d = new JsonText(json).Root;
            var a = new SaveAnswer { Ok = FieldType.Yes(d, "ok"), Code = FieldType.Text(d, "code"), Problem = FieldType.Text(d, "problem") };
            if (d["problems"] != null)
                foreach (var p in d["problems"].Members)
                    a.Problems.Add((FieldType.Text(p.Value, "file"), FieldType.Text(p.Value, "type"), FieldType.Text(p.Value, "key"), FieldType.Texts(p.Value["path"]), FieldType.Text(p.Value, "text")));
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
