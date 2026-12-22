using System;

namespace StaticVoid
{
    // On the web the game supplies one compiled-in authority and database; URLs
    // cannot override them. Only the desktop app's own page (staticvoid://app)
    // may name a server and database, which its menu chose: its local server
    // for solo or hosting, or the LAN host the player typed.
    internal static class BrowserSessionAddress
    {
        internal static string Authority, Database, PageTemplate;
        // Whether this route's pages may open the playtest room (?online=playtest).
        internal static bool Playtest;
        const string PlaytestQuery = "?online=playtest";
        const string DesktopPage = "staticvoid://app/index.html?";

        internal static bool Desktop(string page) => page != null && page.StartsWith(DesktopPage, StringComparison.Ordinal);

        // staticvoid://app/index.html?online=host|join&server=HOST:PORT&database=NAME
        static string[] DesktopFields(string page)
        {
            var fields = page.Substring(DesktopPage.Length).Split('&');
            if (fields.Length != 3 || (fields[0] != "online=host" && fields[0] != "online=join") ||
                !fields[1].StartsWith("server=", StringComparison.Ordinal) ||
                !fields[2].StartsWith("database=", StringComparison.Ordinal)) return null;
            var database = fields[2].Substring("database=".Length);
            if (database.Length == 0 || database.Length > 64) return null;
            foreach (char c in database)
                if (!(c >= 'a' && c <= 'z') && !(c >= '0' && c <= '9') && c != '-') return null;
            return new[] { fields[1].Substring("server=".Length), database };
        }

        // The database the page names: the desktop page's own, else the compiled-in one.
        internal static string DatabaseFor(string page) =>
            Desktop(page) ? DesktopFields(page)?[1] : Database;

        static string DesktopEndpoint(string page)
        {
            var server = DesktopFields(page)?[0];
            if (server == null) return null;
            int colon = server.LastIndexOf(':');
            if (colon <= 0 || colon > 253) return null;
            var host = server.Substring(0, colon);
            var port = server.Substring(colon + 1);
            if (port.Length == 0 || port.Length > 5 || port[0] == '0') return null;
            foreach (char c in port) if (c < '0' || c > '9') return null;
            if (int.Parse(port) > 65535) return null;
            if (host.StartsWith(".") || host.EndsWith(".") || host.Contains("..")) return null;
            foreach (char c in host)
                if (!(c >= 'a' && c <= 'z') && !(c >= '0' && c <= '9') && c != '.' && c != '-') return null;
            return "ws://" + host + ":" + port;
        }

        internal static bool Requested(string page)
        {
            if (page == null || !page.Contains("?")) return false;
            foreach (string field in page.Substring(page.IndexOf('?') + 1).Split('&'))
                if (field.Split('=')[0].Equals("online", StringComparison.OrdinalIgnoreCase)) return true;
            return false;
        }

        internal static string Endpoint(string page)
        {
            if (Desktop(page)) return DesktopEndpoint(page);
            if (!Uri.TryCreate(page, UriKind.Absolute, out var url) ||
                url.Port != 443 ||
                (url.Query != "?online=host" && url.Query != "?online=join" &&
                 !(Playtest && url.Query == PlaytestQuery))) return null;
            string authority = Authority;
            if (string.IsNullOrEmpty(authority) || authority != url.Host || url.HostNameType != UriHostNameType.Dns) return null;
            if (string.IsNullOrEmpty(PageTemplate)) return null;
            var parts = PageTemplate.Split(new[] { "{revision}" }, StringSplitOptions.None);
            if (parts.Length != 2 || !parts[0].StartsWith("/") || !parts[1].StartsWith("/") ||
                url.AbsolutePath.Length != parts[0].Length + 40 + parts[1].Length) return null;
            var revision = url.AbsolutePath.Substring(parts[0].Length, 40);
            foreach (char c in revision) if ("0123456789abcdef".IndexOf(c) < 0) return null;
            if (page != "https://" + authority + parts[0] + revision + parts[1] + url.Query)
                return null;
            return "wss://" + authority;
        }

        // The room a page plays in. Only a web page Endpoint takes gets this far.
        internal static string RoomFor(string page) =>
            Playtest && !Desktop(page) && page != null && page.EndsWith(PlaytestQuery, StringComparison.Ordinal) ? "playtest" : "alpha";

        internal static bool Allowed(string page, string address, string database)
        {
            if (Requested(page)) return !string.IsNullOrEmpty(address) &&
                address == Endpoint(page) && database == DatabaseFor(page);
            return false;
        }
    }
}
