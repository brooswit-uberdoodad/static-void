using System.Collections.Generic;
using UnityEngine;

namespace StaticVoid
{
    /// The traps on the ground, each as the art of the item that laid it, flat
    /// side down. One not armed yet is drawn small and grows to its size as it
    /// is. Which traps this player knows of, where they lie and when they go off
    /// are the server's; without art for one, a small block in its colour lies
    /// there.
    public sealed class StaticVoidTraps : MonoBehaviour
    {
        const float Scale = 1.25f, Unarmed = .55f, GrowSeconds = .25f, Lift = .02f;

        sealed class Lying
        {
            public GameObject shown;
            public string def;
            public Vector3 full;
            public float size;
            public StaticVoidTrap row;
        }

        public StaticVoidInventory inventory;
        readonly Dictionary<string, Lying> lying = new Dictionary<string, Lying>();
        readonly List<string> gone = new List<string>();

        internal static void Attach(StaticVoidInventory inventory)
        {
            if (inventory.GetComponent<StaticVoidTraps>() != null) return;
            var traps = inventory.gameObject.AddComponent<StaticVoidTraps>();
            // AddComponent enables it at once; enable it again once wired.
            traps.enabled = false;
            traps.inventory = inventory;
            traps.enabled = true;
        }

        StaticVoidRoomSession heard;

        void OnEnable()
        {
            heard = inventory != null ? inventory.session : null;
            if (heard == null) return;
            heard.TrapsChanged += Apply;
            Apply(new StaticVoidTrapsFrame { roomId = heard.RoomId, rows = heard.Traps });
        }

        bool Armed(StaticVoidTrap row)
        {
            var clock = inventory != null && inventory.bar != null ? inventory.bar.Clock : null;
            return clock == null || Conditions.Armed(row, clock.At(Time.realtimeSinceStartupAsDouble), clock.Known);
        }

        void OnDisable()
        {
            if (heard != null) heard.TrapsChanged -= Apply;
            heard = null;
            Apply(null);
        }

        /// Every trap this player knows of, or null once the connection is gone.
        public void Apply(StaticVoidTrapsFrame frame)
        {
            gone.Clear();
            gone.AddRange(lying.Keys);
            if (frame != null && isActiveAndEnabled)
                foreach (var row in frame.rows ?? System.Array.Empty<StaticVoidTrap>())
                {
                    if (string.IsNullOrEmpty(row.id) || string.IsNullOrEmpty(row.def)) continue;
                    if (lying.TryGetValue(row.id, out var trap) && trap.def == row.def) gone.Remove(row.id);
                    else
                    {
                        if (trap != null) { Destroy(trap.shown); gone.Remove(row.id); }
                        // One already armed as it comes into sight doesn't grow again.
                        lying[row.id] = trap = Lay(row);
                        trap.size = Armed(row) ? 1 : Unarmed;
                        trap.shown.transform.localScale = trap.full * trap.size;
                    }
                    trap.row = row;
                }
            foreach (var id in gone)
            {
                Destroy(lying[id].shown);
                lying.Remove(id);
            }
        }

        Lying Lay(StaticVoidTrap row)
        {
            var trap = new Lying { def = row.def, full = Vector3.one * Scale };
            var name = "Static Void Trap " + row.def;
            trap.shown = StaticVoidItemModels.Create(StaticVoidCharacters.Library, row.def, name, 0, out var size);
            if (trap.shown == null)
            {
                trap.shown = GameObject.CreatePrimitive(PrimitiveType.Cube);
                trap.shown.name = name;
                Destroy(trap.shown.GetComponent<Collider>());
                var tint = new MaterialPropertyBlock();
                tint.SetColor("_Color", inventory.catalog.ColorOf(row.def));
                trap.shown.GetComponent<Renderer>().SetPropertyBlock(tint);
                trap.full = new Vector3(.4f, .1f, .4f);
                size = Vector3.one;
            }
            // Each at its own steady turn, as the things dropped are.
            var turn = Quaternion.Euler(0, StaticVoidInventory.Hash(row.id) % 360, 0);
            var rotation = StaticVoidItemModels.Lay(Vector3.Scale(size, trap.full), turn * Vector3.forward, Vector3.up);
            var rest = StaticVoidItemModels.Reach(Vector3.Scale(size, trap.full), rotation, 1, Vector3.up) + Lift;
            var at = new Vector3((float)row.x, (float)row.y + rest, (float)row.z);
            var t = trap.shown.transform;
            t.SetParent(transform, false);
            var world = inventory.world;
            if (world != null) t.SetPositionAndRotation(world.transform.TransformPoint(at), world.transform.rotation * rotation);
            else t.SetPositionAndRotation(at, rotation);
            return trap;
        }

        void Update()
        {
            foreach (var trap in lying.Values)
            {
                var size = Armed(trap.row) ? 1 : Unarmed;
                if (trap.size == size) continue;
                trap.size = Mathf.MoveTowards(trap.size, size, Time.deltaTime * (1 - Unarmed) / GrowSeconds);
                trap.shown.transform.localScale = trap.full * trap.size;
            }
        }
    }
}
