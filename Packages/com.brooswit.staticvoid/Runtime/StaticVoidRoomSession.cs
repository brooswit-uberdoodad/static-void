using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using UnityEngine;

namespace StaticVoid
{
    /// A session with neither an endpoint nor a Solo bridge uses local preview movement.
    public sealed class StaticVoidRoomSession : MonoBehaviour, IStaticVoidRoomSession
    {
        [NonSerialized] public string databaseUri;
        [NonSerialized] public string databaseName;
        public string roomId = "alpha";

        private readonly StaticVoidSessionState state = new StaticVoidSessionState();
        private bool bridgeConnected;
#if STATIC_VOID_LAN_OBJECTIVE && STATIC_VOID_DESKTOP_LAN
        // Game-owned input gate. Keep the camera, recovery and leave active.
        public bool MovementPaused { get; set; }
#endif

        // Transport choice survives disconnect: wait for reconnect instead of predicting locally.
        private bool usesSoloBridge = false;
        internal bool UsesAuthoritativeMovement => usesSoloBridge || !string.IsNullOrEmpty(databaseUri);

        public bool IsConnected => state.IsConnected;
        public string Identity => state.Identity;
        public string RoomId => state.RoomId;
        public uint WorldSeed => state.WorldSeed;
        public StaticVoidPlayerState[] Players => state.Players;
        public event Action<StaticVoidRoomSnapshot> StateChanged;
        public event Action<string> ConnectionFailed;

#if STATIC_VOID_DESKTOP_SOLO && UNITY_WEBGL && !UNITY_EDITOR
        [DllImport("__Internal", EntryPoint = "StaticVoidSolo_Connect")]
        private static extern void StartLocal(string gameObject);
        internal void ConnectSolo()
        {
            usesSoloBridge = true;
            StartLocal(name);
        }
#endif

        public void Connect()
        {
            if (string.IsNullOrEmpty(databaseUri)) return;
            string page = null;
#if STATIC_VOID_BROWSER && UNITY_WEBGL && !UNITY_EDITOR
            page = Application.absoluteURL;
#endif
            if (!BrowserSessionAddress.Allowed(page, databaseUri, databaseName))
            {
                ConnectionFailed?.Invoke("Invalid online session address.");
                return;
            }
#if UNITY_WEBGL && !UNITY_EDITOR
            StaticVoidSessionBridge.Connect(name, databaseUri, databaseName, BrowserSessionAddress.PageTemplate);
#else
            ConnectionFailed?.Invoke("Static Void WebGL bridge is unavailable outside a WebGL player.");
#endif
        }

        public void JoinRoom(string requestedRoomId)
        {
            if (!bridgeConnected || string.IsNullOrEmpty(requestedRoomId)) return;
            roomId = requestedRoomId;
#if UNITY_WEBGL && !UNITY_EDITOR
            StaticVoidSessionBridge.JoinRoom(name, requestedRoomId);
#endif
        }

        public void SendMovementIntent(int dx, int dy)
        {
#if STATIC_VOID_LAN_OBJECTIVE && STATIC_VOID_DESKTOP_LAN
            if (MovementPaused) return;
#endif
            if (!bridgeConnected || Mathf.Abs(dx) > 1 || Mathf.Abs(dy) > 1 || (dx == 0 && dy == 0)) return;
#if UNITY_WEBGL && !UNITY_EDITOR
            StaticVoidSessionBridge.MoveIntent(name, dx, dy);
#endif
        }

        public void SendActionIntent(uint sequence, uint choice = 0)
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            if (bridgeConnected && sequence != 0) StaticVoidSessionBridge.ActionIntent(name, sequence, choice);
#endif
        }

        public void Disconnect()
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            StaticVoidSessionBridge.Disconnect(name);
#endif
            StaticVoidSession_OnDisconnected(string.Empty);
        }

        private void OnDisable() { Disconnect(); }

        public void StaticVoidSession_OnDisconnected(string unused)
        {
            bridgeConnected = false;
            state.MarkDisconnected();
            StateChanged?.Invoke(new StaticVoidRoomSnapshot { players = state.Players });
        }

        // Called by the WebGL bridge through Unity SendMessage.
        public void StaticVoidSession_OnConnected(string payload)
        {
            var info = JsonUtility.FromJson<StaticVoidConnectionInfo>(payload);
            state.MarkConnected(info == null ? string.Empty : info.identity);
            bridgeConnected = true;
            JoinRoom(roomId);
        }

        public void StaticVoidSession_OnSnapshot(string payload)
        {
            var snapshot = JsonUtility.FromJson<StaticVoidRoomSnapshot>(payload);
            if (state.Apply(snapshot)) StateChanged?.Invoke(snapshot);
        }

        public void StaticVoidSession_OnError(string message)
        {
            ConnectionFailed?.Invoke(message ?? "Static Void session failed.");
        }

        private static class StaticVoidSessionBridge
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            [DllImport("__Internal", EntryPoint = "StaticVoidSession_Connect")] internal static extern void Connect(string gameObject, string uri, string database, string pageTemplate);
            [DllImport("__Internal", EntryPoint = "StaticVoidSession_JoinRoom")] internal static extern void JoinRoom(string gameObject, string room);
            [DllImport("__Internal", EntryPoint = "StaticVoidSession_MoveIntent")] internal static extern void MoveIntent(string gameObject, int dx, int dy);
            [DllImport("__Internal", EntryPoint = "StaticVoidSession_ActionIntent")] internal static extern void ActionIntent(string gameObject, uint sequence, uint choice);
            [DllImport("__Internal", EntryPoint = "StaticVoidSession_Disconnect")] internal static extern void Disconnect(string gameObject);
#else
            internal static void Connect(string gameObject, string uri, string database, string pageTemplate) { }
            internal static void JoinRoom(string gameObject, string room) { }
            internal static void MoveIntent(string gameObject, int dx, int dy) { }
            internal static void ActionIntent(string gameObject, uint sequence, uint choice) { }
            internal static void Disconnect(string gameObject) { }
#endif
        }
    }

    /// Displays the server's sender-scoped rows as capsules. It is inert
    /// until a StaticVoidRoomSession receives an authoritative snapshot.
    public sealed class StaticVoidReplicatedMovement : MonoBehaviour
    {
        public StaticVoidRoomSession session;
        public Transform localPlayer;
        public float tileSize = 2f;
        public float avatarHeight = 1f;
        private readonly Dictionary<string, GameObject> avatars = new Dictionary<string, GameObject>();

        private void OnEnable()
        {
            if (session != null) session.StateChanged += ApplySnapshot;
        }

        private void OnDisable()
        {
            if (session != null) session.StateChanged -= ApplySnapshot;
        }

        private void ApplySnapshot(StaticVoidRoomSnapshot snapshot)
        {
            var present = new HashSet<string>();
            foreach (var player in snapshot.players ?? Array.Empty<StaticVoidPlayerState>())
            {
                if (string.IsNullOrEmpty(player.identity)) continue;
                present.Add(player.identity);
                var target = player.identity == session.Identity && localPlayer != null ? localPlayer.gameObject : GetAvatar(player.identity);
                target.transform.position = new Vector3(player.x * tileSize, target == localPlayer?.gameObject ? target.transform.position.y : avatarHeight, player.y * tileSize);
            }
            var stale = new List<string>();
            foreach (var pair in avatars) if (!present.Contains(pair.Key)) stale.Add(pair.Key);
            foreach (var identity in stale) { Destroy(avatars[identity]); avatars.Remove(identity); }
        }

        private GameObject GetAvatar(string identity)
        {
            if (avatars.TryGetValue(identity, out var existing)) return existing;
            var avatar = GameObject.CreatePrimitive(PrimitiveType.Capsule);
            // WebGL may strip the default primitive shader. Reuse the dungeon's
            // included flat shader without tinting the floor or cloning materials.
            var flat = Resources.Load<Material>("StaticVoidFloor");
            if (flat != null)
            {
                var renderer = avatar.GetComponent<MeshRenderer>();
                renderer.sharedMaterial = flat;
                var tint = new MaterialPropertyBlock();
                tint.SetColor("_Color", new Color(.16f, .84f, .74f, 1f));
                renderer.SetPropertyBlock(tint);
            }
            avatar.name = "Static Void Player " + identity;
            avatar.transform.SetParent(transform, true);
            avatars.Add(identity, avatar);
            return avatar;
        }
    }
}
