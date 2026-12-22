#if STATIC_VOID_BROWSER && UNITY_WEBGL && !UNITY_EDITOR
using UnityEngine;

namespace StaticVoid
{
    // The page asks to host or join: the web landing page's two links, or the
    // desktop app's menu, which also names the local or LAN server. Or, where
    // the game's route allows it, a web page asks for the playtest room.
    public sealed class BrowserSessionMenu : MonoBehaviour
    {
        StaticVoidFirstPerson player;
        StaticVoidRoomSession session;
        string status = "Connecting…";
        bool closed;
        System.Action<StaticVoidRoomSession> onSession;
        float deadline;

        private static Vector3 initialFacing;
        public static void Install(string host, string database,
                                   Vector3 facing, string pageTemplate, System.Action<StaticVoidRoomSession> bind = null,
                                   bool playtest = false)
        {
            BrowserSessionAddress.Authority = host;
            BrowserSessionAddress.Database = database;
            BrowserSessionAddress.PageTemplate = pageTemplate;
            BrowserSessionAddress.Playtest = playtest;
            initialFacing = facing;
            if (BrowserSessionAddress.Requested(Application.absoluteURL))
                new GameObject("StaticVoidBrowser").AddComponent<BrowserSessionMenu>().onSession = bind;
        }

        void Start()
        {
            player = FindObjectOfType<StaticVoidFirstPerson>();
            if (player != null) player.enabled = false;
            var uri = BrowserSessionAddress.Endpoint(Application.absoluteURL);
            if (uri == null || player == null) { Fail(); return; }
            session = gameObject.AddComponent<StaticVoidRoomSession>();
            player.session = session;
            player.transform.rotation = Quaternion.LookRotation(initialFacing);
            session.databaseName = BrowserSessionAddress.DatabaseFor(Application.absoluteURL);
            session.databaseUri = uri;
            session.roomId = BrowserSessionAddress.RoomFor(Application.absoluteURL);
            var view = gameObject.AddComponent<StaticVoidReplicatedMovement>();
            view.enabled = false;
            view.session = session;
            StaticVoidSessionMenu.CreateWorld(session, view);
            view.localPlayer = player.transform;
            view.enabled = true;
            session.ConnectionFailed += error => Fail(error == "Room intent rejected");
            session.StateChanged += snapshot => {
                if (closed) return;
                foreach (var row in snapshot.players ?? System.Array.Empty<StaticVoidPlayerState>())
                    if (row.roomId == session.roomId && row.identity == session.Identity && !string.IsNullOrEmpty(row.identity))
                    {
                        player.enabled = true;
                        deadline = 0;
                        status = "";
                        return;
                    }
                // Clear input while the transport performs its one bounded retry.
                // Calling Disconnect here would cancel the in-memory identity.
                if (player.enabled) {
                    player.enabled = false;
                    status = "Reconnecting…";
                    deadline = Time.realtimeSinceStartup + 15;
                }
            };
            deadline = Time.realtimeSinceStartup + 15;
            onSession?.Invoke(session);
            // A local server the desktop app just started may still be warming up.
            if (BrowserSessionAddress.Desktop(Application.absoluteURL)) deadline = Time.realtimeSinceStartup + 55;
            session.Connect();
        }

        void Update()
        {
            if (!closed && deadline > 0 && Time.realtimeSinceStartup >= deadline) Fail();
        }

        void Fail(bool rejected = false)
        {
            if (closed) return;
            closed = true;
            if (player != null) player.enabled = false;
            // This generic signal also covers transport errors and a failed move
            // call; a step the server refuses never reaches it.
            // Only the browser adapter knows why the entry reducer rejected.
            status = rejected ? "Request declined. Go back to the menu and try again." :
                "Server unavailable. Return to the menu and try again.";
            if (session != null) session.Disconnect();
        }

        void OnGUI()
        {
            if (status != "") GUI.Box(new Rect(12, 12, 490, 44), status);
        }
    }
}
#endif
