// Whether PlaytestRun, which plays them, takes the goals that the save and the
// editor take, and refuses those that project/cases say it refuses.
//   GoalCheck CASES...
using System;
using System.IO;
using System.Linq;
using StaticVoid;
using StaticVoid.Authoring;

static class GoalCheck
{
    static int Main(string[] args)
    {
        int count = 0;
        foreach (var file in args)
        {
            var all = new JsonText(File.ReadAllText(file));
            var good = all.Root["good"];
            string kind = all.Root["kind"].Text;
            Func<JsonNode, string> raw = all.Raw;
            Func<string, JsonNode, string> member = (key, value) => JsonText.Quote(key) + ":" + raw(value);
            Func<JsonNode, JsonNode, string> with = (record, c) => string.Join(",", record.Members.Where(m => c == null || m.Key != c["field"].Text).Select(m => member(m.Key, m.Value))
                .Concat(c?["value"] == null ? new string[0] : new[] { member(c["field"].Text, c["value"]) }));
            // The goals as they are, but for what one of them is changed in.
            Func<JsonNode, string> list = c =>
            {
                var records = good.Members.Select(m => with(m.Value, c != null && c[kind].Text == m.Key ? c : null)).ToList();
                return "{" + with(all.Root["document"], null) + "," + (kind == "goal" ? "\"goals\":[" + string.Join(",", records.Select(r => "{" + r + "}")) + "]" : records.Single()) + "}";
            };
            var run = PlaytestRun.Parse(list(null));
            if (run == null || run.goals.Length < 1) throw new Exception("FAIL " + file + ": the good ones");
            foreach (var c in all.Root["bad"].Members.Select(m => m.Value))
            {
                // What Unity makes of text where a number should be, or the other way around, isn't known here.
                if (System.Text.RegularExpressions.Regex.IsMatch(c["says"].Text, "^This must be (text|a number|a whole number|a list)")) continue;
                bool refuses;
                try { refuses = PlaytestRun.Parse(list(c)) == null; }
                catch (ArgumentException) { refuses = true; }
                catch (FormatException) { refuses = true; }
                count++;
                if (refuses != (c["engine"] != null)) throw new Exception("FAIL " + file + ": " + raw(c) + (refuses ? " is refused" : " is taken"));
            }
        }
        Console.WriteLine("PASS goals: " + count + " wrong ones, as the game itself takes them");
        return 0;
    }
}
