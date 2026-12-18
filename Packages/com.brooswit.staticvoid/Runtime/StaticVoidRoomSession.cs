using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using UnityEngine;

namespace StaticVoid
{
    /// A session without an endpoint uses local preview movement.
    public sealed class StaticVoidRoomSession : MonoBehaviour, IStaticVoidRoomSession
    {
        [NonSerialized] public string databaseUri;
        [NonSerialized] public string databaseName;
        public string roomId = "alpha";
        // Receives the server's terrain window around this player, if set.
        public StreamedWorld world;

        private readonly StaticVoidSessionState state = new StaticVoidSessionState();
        private bool bridgeConnected;

        // The endpoint survives disconnect: wait for reconnect instead of predicting locally.
        internal bool UsesAuthoritativeMovement => !string.IsNullOrEmpty(databaseUri);

        public bool IsConnected => state.IsConnected;
        public string Identity => state.Identity;
        public string RoomId => state.RoomId;
        public StaticVoidPlayerState[] Players => state.Players;
        public event Action<StaticVoidRoomSnapshot> StateChanged;
        public event Action<string> ConnectionFailed;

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
            if (world != null) world.ClearWorld(string.Empty);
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

        public void StaticVoidSession_OnWindow(string frame)
        {
            if (world != null && bridgeConnected) world.ApplyWindow(frame);
        }

        public void StaticVoidSession_OnClearWorld(string unused)
        {
            if (world != null) world.ClearWorld(string.Empty);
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

    /// Displays the server's sender-scoped rows as capsules standing on the
    /// streamed ground. It is inert until a StaticVoidRoomSession receives an
    /// authoritative snapshot. One world cell is one Unity unit.
    public sealed class StaticVoidReplicatedMovement : MonoBehaviour
    {
        public StaticVoidRoomSession session;
        public Transform localPlayer;
        public StreamedWorld world;
        public float eyeHeight = 1.6f;
        public float avatarHeight = 1f;
        private readonly Dictionary<string, GameObject> avatars = new Dictionary<string, GameObject>();
        private readonly Dictionary<string, GameObject> creatures = new Dictionary<string, GameObject>();

        private void OnEnable()
        {
            if (session != null) session.StateChanged += ApplySnapshot;
            if (world != null) world.Positioned += ReportView;
        }

        private void OnDisable()
        {
            if (session != null) session.StateChanged -= ApplySnapshot;
            if (world != null) world.Positioned -= ReportView;
        }

        // Ground under a cell, or zero before its chunk arrives.
        private Vector3 Cell(int x, int z, float lift)
        {
            float ground = 0;
            if (world != null && world.TryHeight(x, z, out var h)) ground = h;
            var local = new Vector3(x, ground + lift, z);
            return world != null ? world.transform.TransformPoint(local) : local;
        }

        private void ApplySnapshot(StaticVoidRoomSnapshot snapshot)
        {
            var present = new HashSet<string>();
            foreach (var player in snapshot.players ?? Array.Empty<StaticVoidPlayerState>())
            {
                if (string.IsNullOrEmpty(player.identity)) continue;
                present.Add(player.identity);
                if (player.identity == session.Identity && localPlayer != null)
                {
                    localPlayer.position = Cell(player.x, player.z, eyeHeight);
                    ReportView(player.x, player.z);
                }
                else
                    Avatar(avatars, player.identity, "Static Void Player ", new Color(.16f, .84f, .74f, 1f))
                        .transform.position = Cell(player.x, player.z, avatarHeight);
            }
            Sweep(avatars, present);
            present.Clear();
            foreach (var entity in snapshot.entities ?? Array.Empty<StaticVoidEntityState>())
            {
                if (entity == null || string.IsNullOrEmpty(entity.roomId) || entity.health == 0) continue;
                present.Add(entity.roomId);
                Avatar(creatures, entity.roomId, "Static Void Creature ", new Color(.86f, .27f, .22f, 1f))
                    .transform.position = Cell(entity.x, entity.z, avatarHeight);
            }
            Sweep(creatures, present);
        }

        // One console line whenever the ground under the local player becomes
        // known or unknown (on a snapshot, or when a window is drawn): where the
        // camera is against the streamed ground, and whether a camera draws it.
        private bool? groundReported;
        private void ReportView(int x, int z)
        {
            if (localPlayer == null) return;
            bool known = world != null && world.TryHeight(x, z, out _);
            if (groundReported == known) return;
            groundReported = known;
            var camera = localPlayer.GetComponent<Camera>();
            float ground = 0;
            if (known) world.TryHeight(x, z, out ground);
            Debug.Log($"Static Void view: player at {x},{z}, camera y {localPlayer.position.y:0.##}, " +
                (known ? $"ground {ground:0.##}" : "ground not streamed yet") +
                $", camera {(camera == null ? "missing" : camera.isActiveAndEnabled ? "on" : "off")}, {Camera.allCamerasCount} active cameras");
        }

        private static void Sweep(Dictionary<string, GameObject> shown, HashSet<string> present)
        {
            var stale = new List<string>();
            foreach (var pair in shown) if (!present.Contains(pair.Key)) stale.Add(pair.Key);
            foreach (var key in stale) { Destroy(shown[key]); shown.Remove(key); }
        }

        private GameObject Avatar(Dictionary<string, GameObject> shown, string key, string label, Color color)
        {
            if (shown.TryGetValue(key, out var existing)) return existing;
            var avatar = GameObject.CreatePrimitive(PrimitiveType.Capsule);
            // WebGL may strip the default primitive shader. Reuse the package's
            // included flat shader without cloning materials.
            var flat = Resources.Load<Material>("StaticVoidFloor");
            if (flat != null)
            {
                var renderer = avatar.GetComponent<MeshRenderer>();
                renderer.sharedMaterial = flat;
                var tint = new MaterialPropertyBlock();
                tint.SetColor("_Color", color);
                renderer.SetPropertyBlock(tint);
            }
            Destroy(avatar.GetComponent<Collider>());
            avatar.name = label + key;
            avatar.transform.SetParent(transform, true);
            shown.Add(key, avatar);
            return avatar;
        }
    }
}
