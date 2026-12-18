using System;
using UnityEngine;

namespace StaticVoid
{
    [Serializable]
    public struct StaticVoidPlayerState
    {
        public string identity;
        public string roomId;
        public int x;
        public int y;
        public uint loadout, actionSeq, health;
        public string equipment;
        public bool manualEquipment;
    }

    [Serializable]
    public sealed class StaticVoidEntityState
    {
        public string roomId;
        public int x, y;
        public uint health, revision;
#if STATIC_VOID_LAN_OBJECTIVE && STATIC_VOID_DESKTOP_LAN && !STATIC_VOID_DESKTOP_SOLO
        public uint objective;
#endif
    }

    [Serializable]
    public sealed class StaticVoidRoomSnapshot
    {
        public string roomId;
        public uint seed;
        public StaticVoidPlayerState[] players;
        public StaticVoidEntityState[] entities;
    }

    [Serializable]
    public sealed class StaticVoidConnectionInfo
    {
        public string identity;
    }

    /// Transport boundary for the generated SpacetimeDB adapter. Implementations
    /// must send intents only; snapshots remain authoritative server state.
    public interface IStaticVoidSessionTransport
    {
        event Action<StaticVoidConnectionInfo> Connected;
        event Action<StaticVoidRoomSnapshot> SnapshotReceived;
        event Action<string> Failed;
        void Connect(string uri, string database, string identityLabel);
        void JoinRoom(string roomId);
        void MoveIntent(int dx, int dy);
        void Disconnect();
    }

    public interface IStaticVoidRoomSession
    {
        bool IsConnected { get; }
        string Identity { get; }
        string RoomId { get; }
        uint WorldSeed { get; }
        StaticVoidPlayerState[] Players { get; }
        event Action<StaticVoidRoomSnapshot> StateChanged;
        void Connect();
        void JoinRoom(string roomId);
        void SendMovementIntent(int dx, int dy);
        void SendActionIntent(uint sequence, uint choice = 0);
        void Disconnect();
    }

    /// Small testable state coordinator. It accepts only snapshots for the
    /// requested room and never invents or predicts player positions.
    public sealed class StaticVoidSessionState
    {
        public bool IsConnected { get; private set; }
        public string Identity { get; private set; }
        public string RoomId { get; private set; }
        public uint WorldSeed { get; private set; }
        public StaticVoidPlayerState[] Players { get; private set; } = Array.Empty<StaticVoidPlayerState>();

        public void MarkConnected(string identity)
        {
            Identity = identity ?? string.Empty;
            IsConnected = true;
        }

        public bool Apply(StaticVoidRoomSnapshot snapshot)
        {
            if (!IsConnected || snapshot == null || string.IsNullOrEmpty(snapshot.roomId)) return false;
            if (!string.IsNullOrEmpty(RoomId) && RoomId != snapshot.roomId) return false;
            RoomId = snapshot.roomId;
            WorldSeed = snapshot.seed;
            Players = snapshot.players ?? Array.Empty<StaticVoidPlayerState>();
            return true;
        }

        public void MarkDisconnected()
        {
            IsConnected = false;
            Identity = RoomId = string.Empty;
            WorldSeed = 0;
            Players = Array.Empty<StaticVoidPlayerState>();
        }
    }
}
