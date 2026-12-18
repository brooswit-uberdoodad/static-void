using System;
using UnityEngine;

namespace StaticVoid
{
    /// Install once after creating the local player. Build flags select a single
    /// transport. The existing menu owns admission, retry, leave and shutdown.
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

        public static void Install(uint seed, float tileSize, Vector3 facing,
            Action<StaticVoidRoomSession> bind = null, BrowserRoute online = null)
        {
#if UNITY_WEBGL && !UNITY_EDITOR
#if STATIC_VOID_DESKTOP_LAN
            PrivateSessionMenu.Install(seed, tileSize, facing, bind);
#elif STATIC_VOID_DESKTOP_SOLO
            BrowserSessionMenu.InstallSolo(seed, tileSize, facing, bind);
#elif STATIC_VOID_BROWSER
            // The browser menu stays idle without an explicit online action.
            // An online request with no configured route fails validation.
            BrowserSessionMenu.Install(online?.Authority, online?.Database, seed,
                tileSize, facing, online?.PageTemplate, bind);
#endif
#endif
        }
    }
}
