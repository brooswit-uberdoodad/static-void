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

            public BrowserRoute(string authority, string database, string pageTemplate)
            {
                Authority = authority;
                Database = database;
                PageTemplate = pageTemplate;
            }
        }

        static TextAsset catalog;
        static Material ground;

        /// surface colours the terrain; without one the package's flat floor material is used.
        public static void Install(TextAsset tiles, Vector3 facing,
            Action<StaticVoidRoomSession> bind = null, BrowserRoute online = null, Material surface = null)
        {
            if (tiles == null) throw new ArgumentNullException(nameof(tiles));
            catalog = tiles;
            ground = surface;
#if UNITY_WEBGL && !UNITY_EDITOR
#if STATIC_VOID_DESKTOP_LAN
            PrivateSessionMenu.Install(facing, bind);
#elif STATIC_VOID_DESKTOP_SOLO
            BrowserSessionMenu.InstallSolo(facing, bind);
#elif STATIC_VOID_BROWSER
            // The browser menu stays idle without an explicit online action.
            // An online request with no configured route fails validation.
            BrowserSessionMenu.Install(online?.Authority, online?.Database,
                facing, online?.PageTemplate, bind);
#endif
#endif
        }

        /// The receiver for one session: the menus call this once per session.
        internal static StreamedWorld CreateWorld(StaticVoidRoomSession session, StaticVoidReplicatedMovement view)
        {
            var world = new GameObject("Static Void World").AddComponent<StreamedWorld>();
            world.surface = ground != null ? ground : Resources.Load<Material>("StaticVoidFloor");
            world.Configure(catalog);
            session.world = world;
            view.world = world;
            return world;
        }
    }
}
