using System.Collections.Generic;
using UnityEngine;

namespace StaticVoid
{
    /// What ties two together (StaticVoidRoomSession.Ties), as a plain straight
    /// band from the one who used the item to the other, for as long as the
    /// server says so. Its look is the game's for the kind tether
    /// (StaticVoidItemCatalog.fields: edge is how wide it is, line how solid),
    /// else in the item's own colour. Makes no sound.
    public sealed class StaticVoidTies : MonoBehaviour
    {
        // How far over their feet it holds them, and how long it takes to come and go.
        const float Hold = 1f, FadeSeconds = .15f;
        static readonly int ColorId = Shader.PropertyToID("_Color"), LineId = Shader.PropertyToID("_Line");

        sealed class Drawn
        {
            public StaticVoidTie row;
            public FieldLook look;
            public Color color;
            public LineRenderer line;
            public float strength;
            public bool over;
        }

        public StaticVoidInventory inventory;
        readonly Dictionary<string, Drawn> drawn = new Dictionary<string, Drawn>();
        readonly List<string> gone = new List<string>();
        StaticVoidRoomSession heard;
        Material material;
        MaterialPropertyBlock tint;

        internal static void Attach(StaticVoidInventory inventory)
        {
            if (inventory.GetComponent<StaticVoidTies>() != null) return;
            var ties = inventory.gameObject.AddComponent<StaticVoidTies>();
            // AddComponent enables it at once; enable it again once wired.
            ties.enabled = false;
            ties.inventory = inventory;
            ties.enabled = true;
        }

        void OnEnable()
        {
            heard = inventory != null ? inventory.session : null;
            if (heard == null) return;
            if (material == null) material = Resources.Load<Material>("StaticVoidMark");
            if (tint == null) tint = new MaterialPropertyBlock();
            heard.TiesChanged += Apply;
            Apply(new StaticVoidTiesFrame { roomId = heard.RoomId, rows = heard.Ties });
        }

        void OnDisable()
        {
            if (heard != null) heard.TiesChanged -= Apply;
            heard = null;
            foreach (var d in drawn.Values) Destroy(d.line.gameObject);
            drawn.Clear();
        }

        /// Every tie this player sees, or null once the connection is gone.
        public void Apply(StaticVoidTiesFrame frame)
        {
            foreach (var d in drawn.Values) d.over = true;
            foreach (var row in frame?.rows ?? System.Array.Empty<StaticVoidTie>())
            {
                if (string.IsNullOrEmpty(row.id)) continue;
                if (!drawn.TryGetValue(row.id, out var d)) drawn.Add(row.id, d = Draw(row));
                d.row = row;
                d.over = false;
            }
        }

        Drawn Draw(StaticVoidTie row)
        {
            var d = new Drawn { row = row, look = inventory.catalog.FieldLookOf("tether") };
            if (!ColorUtility.TryParseHtmlString(d.look.color, out d.color)) d.color = inventory.catalog.ColorOf(row.def);
            var shown = new GameObject("Static Void Tie " + row.def);
            shown.transform.SetParent(transform, false);
            d.line = shown.AddComponent<LineRenderer>();
            d.line.sharedMaterial = material;
            d.line.useWorldSpace = true;
            d.line.positionCount = 2;
            d.line.widthMultiplier = d.look.edge;
            // All of it is outline to the mark's shader.
            d.line.startColor = d.line.endColor = new Color(1, 1, 0, 1);
            d.line.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            d.line.receiveShadows = false;
            d.line.enabled = false;
            return d;
        }

        // After both have moved.
        void LateUpdate()
        {
            if (drawn.Count == 0) return;
            gone.Clear();
            foreach (var pair in drawn)
            {
                var d = pair.Value;
                d.strength = Mathf.MoveTowards(d.strength, d.over ? 0 : 1, Time.deltaTime / FadeSeconds);
                if (d.over && d.strength <= 0) { gone.Add(pair.Key); continue; }
                // One end missing here (still loading, or just left): nothing to draw to.
                d.line.enabled = End(d.row.who, out var from) & End(d.row.other, out var to);
                if (!d.line.enabled) continue;
                d.line.SetPosition(0, from);
                d.line.SetPosition(1, to);
                tint.SetColor(ColorId, d.color);
                tint.SetFloat(LineId, d.look.line * d.strength);
                d.line.SetPropertyBlock(tint);
            }
            foreach (var id in gone) { Destroy(drawn[id].line.gameObject); drawn.Remove(id); }
        }

        bool End(string who, out Vector3 at)
        {
            if (string.IsNullOrEmpty(who) || !StaticVoidFields.Feet(inventory, heard, who, out at)) { at = Vector3.zero; return false; }
            at.y += Hold;
            if (inventory.world != null) at = inventory.world.transform.TransformPoint(at);
            return true;
        }
    }
}
