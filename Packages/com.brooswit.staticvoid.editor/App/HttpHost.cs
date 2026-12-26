using System;
using System.Collections;
using System.Collections.Generic;
using System.Text;
using StaticVoid.Authoring;
using UnityEngine;
using UnityEngine.Networking;

namespace StaticVoid.EditorApp
{
    /// Asks the program that has the game's folder (project/host.cjs). It gives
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

        public void Open(Action<OpenedGame> opened, Action<string> failed)
        {
            if (address == null) { failed("The editor wasn't told which game to open. Use the whole link that its program gave, up to its end."); return; }
            runs.StartCoroutine(Ask("/game", null, (status, text) =>
            {
                string problem = HostMessages.Problem(text);
                if (problem != null || status != 200) { failed(problem ?? NoAnswer); return; }
                OpenedGame game;
                try { game = HostMessages.Opened(text); }
                catch (Exception e) { Debug.LogException(e); failed("The game's data can't be read: " + e.Message); return; }
                opened(game);
            }, () => failed(NoAnswer)));
        }

        public void Save(IList<(string file, string was, string text)> changes, string trust, Action<SaveAnswer> answer) =>
            runs.StartCoroutine(Ask("/save", HostMessages.Saving(changes, trust), (status, text) =>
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
