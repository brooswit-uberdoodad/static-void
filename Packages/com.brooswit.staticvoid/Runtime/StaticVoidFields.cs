using System.Collections.Generic;
using UnityEngine;

namespace StaticVoid
{
    /// The areas items make, as plain shapes on the floor: a ring that will go
    /// off, a strip to cross, what goes along with somebody and what stays where
    /// it was thrown. Where they are, how big and until when are the server's
    /// (FieldShape); the colours are the game's (StaticVoidItemCatalog.fields,
    /// else the item's own). The inside of one that will go off fills in as its
    /// time comes, once a use of this player's own has told the server's time.
    /// A cloud and a light are lying shapes as well, and so is the light round
    /// whoever is lit, which goes along with them and comes with their conditions.
    /// Needs no quick slots: an NPC's are drawn in any game. Makes no sound.
    public sealed class StaticVoidFields : MonoBehaviour
    {
        const float Lift = .03f, FadeSeconds = .15f, Refit = .5f, Full = .5f;
        static readonly int ColorId = Shader.PropertyToID("_Color"), LineId = Shader.PropertyToID("_Line"), FillId = Shader.PropertyToID("_Fill");

        sealed class Drawn
        {
            public StaticVoidField row;
            public FieldLook look;
            public Color color;
            public GameObject shown;
            public MeshRenderer renderer;
            public Mesh mesh;
            public FieldShape.Spoke[] spokes;
            public double[] loops;
            public Vector3[] points;
            public Color32[] marks;
            public Vector3 at;
            public float next, strength;
            public double seen;
            public bool timed, placed, over;
        }

        public StaticVoidInventory inventory;
        readonly Dictionary<string, Drawn> drawn = new Dictionary<string, Drawn>();
        readonly List<string> gone = new List<string>();
        const float LitCells = 6;
        StaticVoidField[] areas = System.Array.Empty<StaticVoidField>();
        StaticVoidCondition[] conditions = System.Array.Empty<StaticVoidCondition>();
        // What stands in each cell, for as long as one shape is being laid.
        readonly Dictionary<Vector2Int, WalkColumn> cells = new Dictionary<Vector2Int, WalkColumn>();
        FieldShape.Laid[] laid = System.Array.Empty<FieldShape.Laid>();
        FieldShape.FloorAt floor;
        StaticVoidRoomSession heard;
        Material material;
        MaterialPropertyBlock tint;

        internal static void Attach(StaticVoidInventory inventory)
        {
            if (inventory.GetComponent<StaticVoidFields>() != null) return;
            var fields = inventory.gameObject.AddComponent<StaticVoidFields>();
            // AddComponent enables it at once; enable it again once wired.
            fields.enabled = false;
            fields.inventory = inventory;
            fields.enabled = true;
        }

        void OnEnable()
        {
            heard = inventory != null ? inventory.session : null;
            if (heard == null) return;
            if (material == null) material = Resources.Load<Material>("StaticVoidMark");
            if (tint == null) tint = new MaterialPropertyBlock();
            floor = Floor;
            heard.FieldsChanged += Apply;
            heard.ConditionsChanged += Apply;
            conditions = heard.Conditions ?? System.Array.Empty<StaticVoidCondition>();
            Apply(new StaticVoidFieldsFrame { roomId = heard.RoomId, rows = heard.Fields });
        }

        void OnDisable()
        {
            if (heard != null)
            {
                heard.FieldsChanged -= Apply;
                heard.ConditionsChanged -= Apply;
            }
            heard = null;
            foreach (var d in drawn.Values) Clear(d);
            drawn.Clear();
        }

        static void Clear(Drawn d) { Destroy(d.shown); Destroy(d.mesh); }

        /// Every area this player knows of, or null once the connection is gone.
        public void Apply(StaticVoidFieldsFrame frame)
        {
            areas = frame?.rows ?? System.Array.Empty<StaticVoidField>();
            Keep();
        }

        /// What everybody has on them, of which only whoever is lit counts here.
        public void Apply(StaticVoidConditionsFrame frame)
        {
            conditions = frame?.rows ?? System.Array.Empty<StaticVoidCondition>();
            Keep();
        }

        void Keep()
        {
            foreach (var d in drawn.Values) d.over = true;
            foreach (var row in areas) Keep(row);
            foreach (var c in conditions)
                if (c.@is == "lit" && !string.IsNullOrEmpty(c.who)) Keep(new StaticVoidField { id = "lit " + c.who, kind = "glow", def = "", who = c.who, radius = LitCells });
        }

        void Keep(StaticVoidField row)
        {
            if (string.IsNullOrEmpty(row.id)) return;
            if (!drawn.TryGetValue(row.id, out var d)) drawn.Add(row.id, d = Draw(row));
            d.row = row;
            d.over = false;
        }

        Drawn Draw(StaticVoidField row)
        {
            var look = inventory.catalog.FieldLookOf(row.kind);
            var d = new Drawn { row = row, look = look, spokes = FieldShape.Spokes(row), loops = FieldShape.Loops(FieldShape.Reach(row), look.edge) };
            if (!ColorUtility.TryParseHtmlString(look.color, out d.color)) d.color = inventory.catalog.ColorOf(row.def);
            int across = d.loops.Length;
            d.points = new Vector3[d.spokes.Length * across];
            d.marks = new Color32[d.points.Length];
            var triangles = new List<int>();
            for (int i = 0; i < d.spokes.Length; i++)
                for (int j = 1; j < across; j++)
                {
                    int a = i * across + j, b = (i + 1) % d.spokes.Length * across + j;
                    triangles.AddRange(new[] { a - 1, a, b, a - 1, b, b - 1 });
                }
            d.mesh = new Mesh { name = "area", vertices = d.points, triangles = triangles.ToArray() };
            d.mesh.MarkDynamic();
            d.shown = new GameObject("Static Void Area " + row.def);
            d.shown.transform.SetParent(transform, false);
            d.shown.AddComponent<MeshFilter>().sharedMesh = d.mesh;
            d.renderer = d.shown.AddComponent<MeshRenderer>();
            d.renderer.sharedMaterial = material;
            d.renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            d.renderer.receiveShadows = false;
            d.renderer.enabled = false;
            return d;
        }

        // After whoever it goes along with has moved.
        void LateUpdate()
        {
            if (drawn.Count == 0) return;
            var clock = inventory.bar != null ? inventory.bar.Clock : null;
            var known = clock != null && clock.Known;
            var now = known ? clock.At(Time.realtimeSinceStartupAsDouble) : 0;
            gone.Clear();
            foreach (var pair in drawn)
            {
                var d = pair.Value;
                if (known && !d.timed) { d.timed = true; d.seen = now; }
                d.strength = Mathf.MoveTowards(d.strength, d.over ? 0 : 1, Time.deltaTime / FadeSeconds);
                if (d.over && d.strength <= 0) { gone.Add(pair.Key); continue; }
                if (!d.over) Place(d);
                d.renderer.enabled = d.placed;
                if (!d.placed) continue;
                var near = (float)FieldShape.Near(d.row, d.seen, now, known && d.timed);
                tint.SetColor(ColorId, d.color);
                tint.SetFloat(LineId, d.look.line * d.strength);
                tint.SetFloat(FillId, Mathf.Lerp(d.look.fill, Mathf.Max(d.look.fill, Full), near) * d.strength);
                d.renderer.SetPropertyBlock(tint);
            }
            foreach (var id in gone) { Clear(drawn[id]); drawn.Remove(id); }
        }

        // Lays it again where it has moved, and now and then for a floor that has changed.
        void Place(Drawn d)
        {
            var at = new Vector3((float)d.row.x, (float)d.row.y, (float)d.row.z);
            if (d.row.kind == "aura" || d.row.kind == "glow")
            {
                if (!Feet(inventory, heard, d.row.who, out at)) { d.placed = false; return; }
                // Off the ground, it stays on the floor it was on.
                cells.Clear();
                if (Floor(at.x, at.z, at.y, out var under)) at.y = (float)under;
                else if (d.placed) at.y = d.at.y;
            }
            if (d.placed && Time.time < d.next && (at - d.at).sqrMagnitude < .0025f) return;
            d.at = at;
            d.next = Time.time + Refit;
            d.placed = true;
            cells.Clear();
            int across = d.loops.Length;
            if (laid.Length < across) laid = new FieldShape.Laid[across];
            for (int i = 0; i < d.spokes.Length; i++)
            {
                FieldShape.Lay(d.row, at.x, at.y, at.z, d.spokes[i], d.loops, floor, laid);
                for (int j = 0; j < across; j++)
                {
                    var p = laid[j];
                    d.points[i * across + j] = new Vector3((float)p.X - at.x, (float)p.Y - at.y + Lift, (float)p.Z - at.z);
                    // Red: whether somebody there is reached. Green: whether it is the outline.
                    d.marks[i * across + j] = new Color32(p.On ? (byte)255 : (byte)0, j > across - 3 ? (byte)255 : (byte)0, 0, 255);
                }
            }
            d.mesh.vertices = d.points;
            d.mesh.colors32 = d.marks;
            d.mesh.RecalculateBounds();
            var world = inventory.world;
            if (world != null) d.shown.transform.SetPositionAndRotation(world.transform.TransformPoint(at), world.transform.rotation);
            else d.shown.transform.SetPositionAndRotation(at, Quaternion.identity);
        }

        bool Floor(double x, double z, double from, out double y)
        {
            var world = inventory.world;
            y = from;
            if (world == null) return true;
            var cell = new Vector2Int(StaticVoidWalk.CellOf(x), StaticVoidWalk.CellOf(z));
            if (!cells.TryGetValue(cell, out var column)) cells.Add(cell, column = world.Column(cell.x, cell.y));
            float ground = 0;
            var loaded = column == null && world.TryGround(x, z, out ground);
            return FieldShape.Floor(column, loaded, ground, x, z, from, out y);
        }

        // Where somebody's feet are drawn, in the world's own space.
        internal static bool Feet(StaticVoidInventory inventory, StaticVoidRoomSession heard, string who, out Vector3 at)
        {
            at = Vector3.zero;
            var world = inventory.world;
            float y;
            if (who == CombatEvents.Player(heard.Identity))
            {
                var eye = Camera.main;
                if (eye == null || !heard.TryLocalMotion(out var row)) return false;
                at = world != null ? world.transform.InverseTransformPoint(eye.transform.position) : eye.transform.position;
                at.y = (float)row.y;
                if (world != null && world.TryFeet(at.x, at.z, row.y, out y)) at.y = y;
                return true;
            }
            var c = who.StartsWith("npc:") ? StaticVoidCharacters.Find(StaticVoidCharacters.Npc, who.Substring(4)) : StaticVoidCombatSounds.PlayerNamed(heard, who);
            if (c != null)
            {
                at = world != null ? world.transform.InverseTransformPoint(c.transform.position) : c.transform.position;
                return true;
            }
            foreach (var p in heard.Players ?? System.Array.Empty<StaticVoidPlayerState>())
            {
                if (CombatEvents.Player(p.identity) != who || !heard.TryMotion(p.identity, out var moved)) continue;
                at = new Vector3((float)moved.x, (float)moved.y, (float)moved.z);
                if (world != null && world.TryFeet(moved.x, moved.z, moved.y, out y)) at.y = y;
                return true;
            }
            return false;
        }
    }
}
