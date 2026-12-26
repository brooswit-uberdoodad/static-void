using System;
using System.Collections;
using System.Collections.Generic;
using System.Text;
using StaticVoid.Authoring;
using UnityEngine;
using UnityEngine.Networking;

namespace StaticVoid.EditorApp
{
    /// Asks the program that has the games' folders (project/host.cjs). It gives
    /// its address and key as http://127.0.0.1:PORT/#KEY.
    public sealed class HttpHost : IHost
    {
        const string NoAnswer = "The program that has the game's files doesn't answer. It may have been closed. Start the editor again.";
        readonly MonoBehaviour runs;
        readonly string address, key;

        public HttpHost(MonoBehaviour runs, string link)
        {
            this.runs = runs;
            int at = (link ?? "").IndexOf('#');
            if (at < 0 || !Uri.TryCreate(link.Substring(0, at), UriKind.Absolute, out var uri) || uri.Scheme != "http" || uri.Host != "127.0.0.1" || at + 1 == link.Length) return;
            address = "http://127.0.0.1:" + uri.Port;
            key = link.Substring(at + 1);
        }

        public void Open(string root, Action<OpenedGame> opened, Action<string> failed) =>
            Get("/game", root == null ? null : HostMessages.At(root), HostMessages.Opened, "The game's data can't be read: ", opened, failed);
        public void Take(string path, bool copy, Action<OpenedGame> opened, Action<string> failed) =>
            Get("/open", HostMessages.Taking(path, copy), HostMessages.Opened, "The game's data can't be read: ", opened, failed);
        public void Recents(Action<KnownGames> answer, Action<string> failed) => Get("/recents", null, HostMessages.Recents, "", answer, failed);
        public void Forget(string path, Action<KnownGames> answer, Action<string> failed) => Get("/forget", HostMessages.Path(path), HostMessages.Recents, "", answer, failed);
        public void Folder(string path, Action<GameFolder> answer, Action<string> failed) => Get("/folder", HostMessages.Path(path), HostMessages.Folder, "", answer, failed);
        public void Pick(Action<string> answer, Action<string> failed) => Get("/pick", "{}", HostMessages.Picked, "", answer, failed);
        public void Load(string path, Action done, Action<string> failed) => Get("/load", HostMessages.Path(path), text => true, "", ok => done(), failed);

        void Get<T>(string path, string body, Func<string, T> read, string unread, Action<T> answer, Action<string> failed)
        {
            if (address == null) { failed("This window wasn't told where the program is that has the games' files. Use the whole link that it gave, up to its end."); return; }
            runs.StartCoroutine(Ask(path, body, (status, text) =>
            {
                string problem = HostMessages.Problem(text);
                if (problem != null || status != 200) { failed(problem ?? NoAnswer); return; }
                T said;
                try { said = read(text); }
                catch (Exception e) { Debug.LogException(e); failed(unread + e.Message); return; }
                answer(said);
            }, () => failed(NoAnswer)));
        }

        public void Save(string root, IList<(string file, string was, string text)> changes, string trust, string agree, Action<SaveAnswer> answer) =>
            runs.StartCoroutine(Ask("/save", HostMessages.Saving(root, changes, trust, agree), (status, text) =>
            {
                SaveAnswer a;
                try { a = HostMessages.Saved(text); }
                catch (FormatException) { a = Lost(); }
                answer(a);
            }, () => answer(Lost())));
        // It may have been saved before the answer was lost.
        static SaveAnswer Lost() => new SaveAnswer { Code = "lost", Problem = NoAnswer + " Nobody can say from here whether this was saved." };

        IEnumerator Ask(string path, string body, Action<long, string> said, Action lost)
        {
            using (var ask = new UnityWebRequest(address + path, body == null ? "GET" : "POST"))
            {
                ask.downloadHandler = new DownloadHandlerBuffer();
                if (body != null) ask.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(body)) { contentType = "application/json" };
                ask.SetRequestHeader("x-static-void-key", key);
                yield return ask.SendWebRequest();
                if (ask.result == UnityWebRequest.Result.ConnectionError || ask.result == UnityWebRequest.Result.DataProcessingError || ask.responseCode == 0) lost();
                else said(ask.responseCode, ask.downloadHandler.text);
            }
        }
    }
}
