using System;
using UnityEngine;

namespace StaticVoid
{
    /// Install once after creating the local player. Build flags select a single
    /// transport. The existing menu owns admission, retry, leave and shutdown.
    /// The server streams the world around the player into a StreamedWorld
    /// built from the game's tile catalog (the same Tiles.json the server was
    /// built with). One world cell is one Unity unit.
    public static class StaticVoidSessionMenu
    {
        // Consumer-owned constants, not an endpoint supplied by a player.
        public sealed class BrowserRoute
        {
            internal readonly string Authority, Database, PageTemplate;
            internal readonly bool Playtest;

            /// playtest: ?online=playtest opens the world's playtest room, if
            /// its pack has one (network/world/README.md).
            public BrowserRoute(string authority, string database, string pageTemplate, bool playtest = false)
            {
                Authority = authority;
                Database = database;
                PageTemplate = pageTemplate;
                Playtest = playtest;
            }
        }

        /// Raised once per session with its streamed world, for optional tools
        /// such as PlaytestGoals that watch what the server sends.
        public static event Action<StaticVoidRoomSession, StreamedWorld> SessionStarted;

        static TextAsset catalog;
        static Material ground, distantLand, sea, distantBuilt;

        /// surface colours the terrain; without one the package's flat floor material is used.
        public static void Install(TextAsset tiles, Vector3 facing,
            Action<StaticVoidRoomSession> bind = null, BrowserRoute online = null, Material surface = null)
        {
            if (tiles == null) throw new ArgumentNullException(nameof(tiles));
            catalog = tiles;
            ground = surface;
#if UNITY_WEBGL && !UNITY_EDITOR
#if STATIC_VOID_BROWSER
            // The menu stays idle without an explicit online action. The web
            // landing page asks for one; the desktop app's menu also names its
            // local or LAN server. A request with no configured route fails.
            BrowserSessionMenu.Install(online?.Authority, online?.Database,
                facing, online?.PageTemplate, bind, online != null && online.Playtest);
#endif
#endif
        }

        /// How distant land and the sea are drawn, in worlds that have them. A
        /// land material's shader must bend its tiles (StaticVoidLand.cginc);
        /// without one the engine's own look is used. The sea's too. Buildings
        /// far away have the colours of their blocks in the mesh; without a
        /// material for them the engine's plain one fades into the land's _Fog.
        public static void Distant(Material land, Material water = null, Material built = null)
        {
            distantLand = land;
            sea = water;
            distantBuilt = built;
        }

        // The engine's look for distant buildings, in the land's own distance colour.
        static Material plainBuilt;
        static Material Built(Material land)
        {
            var plain = Resources.Load<Material>("StaticVoidDistantBuilt");
            if (plain == null || land == null || !land.HasProperty("_Fog")) return plain;
            if (plainBuilt == null) plainBuilt = new Material(plain) { hideFlags = HideFlags.DontSave };
            plainBuilt.SetColor("_Fog", land.GetColor("_Fog"));
            return plainBuilt;
        }

        /// The receiver for one session: the menus call this once per session.
        internal static StreamedWorld CreateWorld(StaticVoidRoomSession session, StaticVoidReplicatedMovement view)
        {
            var world = new GameObject("Static Void World").AddComponent<StreamedWorld>();
            world.surface = ground != null ? ground : Resources.Load<Material>("StaticVoidFloor");
            world.Configure(catalog);
            session.world = world;
            view.world = world;
            var shots = session.gameObject.AddComponent<StaticVoidShots>();
            shots.session = session;
            shots.world = world;
            var far = new GameObject("Distant Land").AddComponent<DistantLand>();
            far.transform.SetParent(world.transform, false);
            var land = distantLand != null ? distantLand : Resources.Load<Material>("StaticVoidDistantLand");
            var built = distantBuilt != null ? distantBuilt : Built(land);
            far.Bind(session, world, land, sea != null ? sea : Resources.Load<Material>("StaticVoidSea"), built);
            far.gameObject.AddComponent<DistantWorks>().Bind(session, world, built);
            SessionStarted?.Invoke(session, world);
            return world;
        }
    }
}
