#if (STATIC_VOID_BROWSER || STATIC_VOID_DESKTOP_SOLO) && UNITY_WEBGL && !UNITY_EDITOR
#if STATIC_VOID_BROWSER && STATIC_VOID_DESKTOP_SOLO
#error Choose exactly one transport
#endif
using UnityEngine;

namespace StaticVoid
{
    // The two explicit links on the browser landing page select the action.
    public sealed class BrowserSessionMenu : MonoBehaviour
    {
        StaticVoidFirstPerson player;
        StaticVoidRoomSession session;
        string status = "Connecting…";
        bool closed;
        System.Action<StaticVoidRoomSession> onSession;
        float deadline;

        private static uint expectedSeed;
        private static float cellSize;
        private static Vector3 initialFacing;
#if STATIC_VOID_DESKTOP_SOLO
        public static void InstallSolo(uint seed, float tileSize, Vector3 facing,
                                       System.Action<StaticVoidRoomSession> bind)
        {
            expectedSeed = seed;
            cellSize = tileSize;
            initialFacing = facing;
            new GameObject("StaticVoidSolo").AddComponent<BrowserSessionMenu>().onSession = bind;
        }
#else
        public static void Install(string host, string database, uint seed, float tileSize,
                                   Vector3 facing, string pageTemplate, System.Action<StaticVoidRoomSession> bind = null)
        {
            BrowserSessionAddress.Authority = host;
            BrowserSessionAddress.Database = database;
            BrowserSessionAddress.PageTemplate = pageTemplate;
            expectedSeed = seed;
            cellSize = tileSize;
            initialFacing = facing;
            if (BrowserSessionAddress.Requested(Application.absoluteURL))
                new GameObject("StaticVoidBrowser").AddComponent<BrowserSessionMenu>().onSession = bind;
        }

#endif
        void Start()
        {
            player = FindObjectOfType<StaticVoidFirstPerson>();
            if (player != null) player.enabled = false;
#if STATIC_VOID_DESKTOP_SOLO
            status = "Starting offline Solo…";
            if (player == null || Application.absoluteURL != "staticvoid://app/index.html?solo=1")
            { Fail(); return; }
#else
            var uri = BrowserSessionAddress.Endpoint(Application.absoluteURL);
            if (uri == null || player == null) { Fail(); return; }
#endif
            session = gameObject.AddComponent<StaticVoidRoomSession>();
            player.session = session;
            player.transform.rotation = Quaternion.LookRotation(initialFacing);
#if STATIC_VOID_BROWSER
            session.databaseName = BrowserSessionAddress.Database;
            session.databaseUri = uri;
#endif
            var view = gameObject.AddComponent<StaticVoidReplicatedMovement>();
            view.enabled = false;
            view.tileSize = cellSize;
            view.session = session;
            view.localPlayer = player.transform;
            view.enabled = true;
            session.ConnectionFailed += error => Fail(error == "Room intent rejected");
            session.StateChanged += snapshot => {
                if (closed) return;
                foreach (var row in snapshot.players ?? System.Array.Empty<StaticVoidPlayerState>())
                    if (row.roomId == session.roomId && row.identity == session.Identity && !string.IsNullOrEmpty(row.identity))
                    {
                        if (snapshot.seed != expectedSeed) { Fail(); return; }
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
#if STATIC_VOID_DESKTOP_SOLO
            deadline = Time.realtimeSinceStartup + 55;
            session.ConnectSolo();
#else
            session.Connect();
#endif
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
#if STATIC_VOID_DESKTOP_SOLO
            status = "Offline Solo unavailable. Close the app and check the local server and save directory.";
#else
            // This generic signal also covers movement and transport errors.
            // Only the browser adapter knows why the entry reducer rejected.
            status = rejected ? "Request declined. Go back to the menu and try again." :
                "Online unavailable. Return to the menu and try again.";
#endif
            if (session != null) session.Disconnect();
        }

        void OnGUI()
        {
            if (status != "") GUI.Box(new Rect(12, 12, 490, 44), status);
        }
    }
}
#endif
