#if STATIC_VOID_DESKTOP_LAN && UNITY_WEBGL && !UNITY_EDITOR
#if STATIC_VOID_BROWSER || STATIC_VOID_DESKTOP_SOLO
#error Private LAN is a separate transport
#endif
using UnityEngine;
using System.Runtime.InteropServices;

namespace StaticVoid
{
    // Private, unpackaged desktop only. Electron owns interface/role approval.
    public sealed class PrivateSessionMenu : MonoBehaviour
    {
        [DllImport("__Internal")] private static extern void StaticVoid_LanMenu(string action, string host);
        private StaticVoidFirstPerson player;
        private StaticVoidRoomSession session;
        private string[] interfaces = new string[0];
        private string choice = "", address = "", mode = "", status = "", hosting = "";
        private bool waiting, playing, stopping, entered, refreshing;
        private Vector3 initialFacing, menuPosition;
        private float deadline;
        private Vector2 scroll;

        public static void Install(uint seed, float tileSize, Vector3 facing,
                                   System.Action<StaticVoidRoomSession> bind)
        {
            if (Application.absoluteURL != "staticvoid://app/index.html?privateMenu=1") return;
            var menu = new GameObject("StaticVoidPrivateMenu").AddComponent<PrivateSessionMenu>();
            menu.Setup(seed, tileSize, facing, bind);
        }

        private void Setup(uint seed, float tileSize, Vector3 facing,
                           System.Action<StaticVoidRoomSession> bind)
        {
            player = FindFirstObjectByType<StaticVoidFirstPerson>();
            if (player == null) { status = "Player missing."; return; }
            player.enabled = false;
            session = gameObject.AddComponent<StaticVoidRoomSession>();
            player.session = session;
            menuPosition = player.transform.position;
            initialFacing = facing;
            player.transform.rotation = Quaternion.LookRotation(facing);
            var view = gameObject.AddComponent<StaticVoidReplicatedMovement>();
            view.enabled = false;
            view.tileSize = tileSize;
            view.session = session;
            view.localPlayer = player.transform;
            view.enabled = true;
            bind?.Invoke(session);
            session.ConnectionFailed += _ => Leave("LAN unavailable. Check the host and address.");
            session.StateChanged += snapshot => {
                if (mode == "") return;
                foreach (var row in snapshot.players ?? System.Array.Empty<StaticVoidPlayerState>())
                    if (row.roomId == session.roomId && row.identity == session.Identity && !string.IsNullOrEmpty(row.identity))
                    {
                        if (snapshot.seed != seed) { Leave("Different dungeon."); return; }
                        entered = playing = player.enabled = true;
                        waiting = false;
                        deadline = 0;
                        return;
                    }
                if (playing) {
                    player.enabled = playing = false;
                    waiting = true;
                    status = "Reconnecting…";
                    deadline = Time.realtimeSinceStartup + 12;
                }
            };
            Refresh();
        }

        internal static bool IsLan(string host)
        {
            if (string.IsNullOrEmpty(host) || host.Length > 15) return false;
            var parts = host.Split('.');
            if (parts.Length != 4) return false;
            foreach (var part in parts)
            {
                if (part.Length == 0 || part.Length > 3 || (part.Length > 1 && part[0] == '0')) return false;
                foreach (char c in part) if (c < '0' || c > '9') return false;
                if (int.Parse(part) > 255) return false;
            }
            int second = int.Parse(parts[1]);
            return parts[0] == "10" || (parts[0] == "192" && second == 168) ||
                (parts[0] == "172" && second >= 16 && second <= 31);
        }

        private void Update()
        {
            if (deadline > 0 && Time.realtimeSinceStartup >= deadline)
                Leave("No session response. Check the host and port 3000.");
            // Before "ready" the native menu may still be confirming a host.
            // Once approved, a pending connection or retry can be cancelled too.
            if ((playing || deadline > 0) && Input.GetKeyDown(KeyCode.Escape)) Leave("");
        }

        private void Refresh()
        {
            // Interface replies have no request ID. Only one lookup can be
            // outstanding; the previous list is not valid while it runs.
            if (refreshing || waiting || playing) return;
            refreshing = true;
            interfaces = System.Array.Empty<string>();
            choice = "";
            scroll = default(Vector2);
            StaticVoid_LanMenu("interfaces", "");
        }

        private void Request(string action, string host)
        {
            if (waiting || playing) return;
            if (!IsLan(host)) { status = "Enter a private IPv4 address only, without a port."; return; }
            mode = action;
            waiting = true;
            hosting = action == "host" ? "Host LAN   " + host + ":3000" : "";
            status = action == "join" ? "Joining…" : "Confirm Host LAN…";
            StaticVoid_LanMenu(action, host);
        }

        private void Leave(string message)
        {
            if (mode == "") return;
            mode = hosting = "";
            playing = player.enabled = false;
            waiting = stopping = true;
            deadline = 0;
            status = message;
            session.Disconnect();
            session.databaseUri = null;
            player.ResetNetworkInput();
            player.transform.position = menuPosition;
            player.transform.rotation = Quaternion.LookRotation(initialFacing);
            if (message == "") address = choice = "";
            StaticVoid_LanMenu("stop", "");
        }

        public void LocalReply(string reply)
        {
            if (reply.StartsWith("interfaces:")) {
                if (!refreshing) return;
                refreshing = false;
                interfaces = System.Array.FindAll(reply.Substring(11).Split(','), IsLan);
                return;
            }
            if (refreshing && reply == "error" && mode == "") {
                refreshing = false;
                return;
            }
            if (reply == "stopped" || reply == "stop-error") {
                if (!stopping) return;
                stopping = false;
                if (reply == "stopped") {
                    waiting = false;
                    if (status == "") status = entered ? "Left session." : "Connection cancelled.";
                }
                else status = "Could not confirm shutdown. Close the app.";
                entered = false;
                return;
            }
            // Only the first native reply can start the admission deadline.
            // A duplicate must not extend it or interrupt an automatic retry.
            if (mode == "" || !waiting || deadline > 0) return;
            if (!reply.StartsWith("ready:") || !IsLan(reply.Substring(6))) {
                // A rejected host confirmation and a failed child start share
                // the same native reply. Don't claim a specific cause.
                Leave(mode == "host"
                    ? "Host LAN cancelled or failed to start.\nCheck the Host launcher and refresh the interface list."
                    : "Join LAN unavailable.\nCheck the Join launcher and the host's private IPv4 address.");
                return;
            }
            session.databaseUri = "ws://" + reply.Substring(6) + ":3000";
            status = "Connecting…";
            deadline = Time.realtimeSinceStartup + 12;
        }

        private void OnGUI()
        {
            if (playing) {
                GUI.Box(new Rect(12, 12, 310, 30), hosting + "    Esc: Leave");
                return;
            }
            GUI.BeginGroup(new Rect((Screen.width-500)/2, (Screen.height-430)/2, 500, 430));
            GUI.Box(new Rect(0,0,500,430), "Private LAN");
            GUI.Label(new Rect(30,35,440,56),
                "Use the action for your launcher. Solo is not available here.\nHost starts a local server. Join connects to an existing host.");
            GUI.enabled = !refreshing && !waiting && session != null;
            GUI.Label(new Rect(30,100,325,26),"Host launcher: choose a trusted interface");
            if (GUI.Button(new Rect(365,98,105,26),"Refresh")) Refresh();
            scroll = GUI.BeginScrollView(new Rect(30,132,440,76),scroll,
                new Rect(0,0,408,Mathf.Max(70, interfaces.Length*34)));
            if (interfaces.Length == 0) GUI.Label(new Rect(0,0,400,30),refreshing
                ? "Checking approved host interfaces…"
                : "No approved host interface listed. To join, enter the address below.");
            for (int i=0;i<interfaces.Length;i++)
                if (GUI.Button(new Rect(0,i*34,405,32),(choice == interfaces[i] ? "Selected: " : "") + interfaces[i]))
                    choice = interfaces[i];
            GUI.EndScrollView();
            GUI.enabled = GUI.enabled && choice != "";
            if (GUI.Button(new Rect(30,214,440,40),"Host LAN   " + (choice == "" ? "" : choice+":3000"))) Request("host",choice);
            GUI.enabled = !waiting && session != null;
            GUI.Label(new Rect(30,270,440,26),"Join launcher: host's private IPv4 address (port 3000)");
            address = GUI.TextField(new Rect(30,302,284,38),address,128);
            if (GUI.Button(new Rect(326,302,144,38),"Join LAN")) Request("join",address);
            GUI.enabled = true;
            GUI.Label(new Rect(30,356,445,68), stopping ? "Leaving…" :
                deadline > 0 ? status + "   Esc: Cancel" : status);
            GUI.EndGroup();
        }
    }
}
#endif
