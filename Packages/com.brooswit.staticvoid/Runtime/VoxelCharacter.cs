using System;
using System.Collections.Generic;
using UnityEngine;

namespace StaticVoid
{
    /// One loaded character set: meshes built once per model and shared by
    /// every character that shows them.
    public sealed class CharacterLibrary
    {
        public readonly CharacterSetData data;
        public readonly IReadOnlyDictionary<string, ItemLookData> items;
        public readonly Material material;
        readonly Dictionary<string, VoxelModelData> models = new Dictionary<string, VoxelModelData>();
        readonly Dictionary<string, Mesh> meshes = new Dictionary<string, Mesh>();
        readonly Dictionary<string, RigData> rigs = new Dictionary<string, RigData>();
        readonly Dictionary<string, ClipData> clips = new Dictionary<string, ClipData>();
        readonly Dictionary<string, CharacterKindData> kinds = new Dictionary<string, CharacterKindData>();

        public float Voxel => data.voxel > 0 ? data.voxel : 1f / 16f;

        public CharacterLibrary(CharacterSetData set, Material material)
        {
            if (set == null || set.format != 1) throw new ArgumentException("Character set is missing or not format 1");
            data = set;
            this.material = material;
            items = CharacterLookResolver.Index(set.items);
            foreach (var m in set.models ?? Array.Empty<VoxelModelData>()) if (!string.IsNullOrEmpty(m?.id)) models[m.id] = m;
            foreach (var r in set.rigs ?? Array.Empty<RigData>()) if (!string.IsNullOrEmpty(r?.id)) rigs[r.id] = r;
            foreach (var c in set.clips ?? Array.Empty<ClipData>()) if (!string.IsNullOrEmpty(c?.name)) clips[c.name] = c;
            foreach (var k in set.kinds ?? Array.Empty<CharacterKindData>()) if (!string.IsNullOrEmpty(k?.kind)) kinds[k.kind] = k;
        }

        public static CharacterLibrary Load(TextAsset json, Material material) =>
            new CharacterLibrary(JsonUtility.FromJson<CharacterSetData>(json.text), material);

        public CharacterKindData Kind(string kind) => kind != null && kinds.TryGetValue(kind, out var k) ? k : null;
        public RigData Rig(string id) => id != null && rigs.TryGetValue(id, out var r) ? r : null;
        public ClipData Clip(string name) => name != null && clips.TryGetValue(name, out var c) ? c : null;

        /// The mesh for a model id, or null for "" or an id this set lacks.
        public Mesh Mesh(string id)
        {
            if (string.IsNullOrEmpty(id)) return null;
            if (meshes.TryGetValue(id, out var mesh)) return mesh;
            mesh = models.TryGetValue(id, out var model) ? VoxelMeshBuilder.Build(model, model.voxel > 0 ? model.voxel : Voxel) : null;
            meshes[id] = mesh;
            return mesh;
        }
    }

    /// Visible faces only, coloured per voxel from the palette with a little
    /// fixed shading per face direction baked in (top brightest), so it reads
    /// without lights. Shaders read the vertex colour.
    public static class VoxelMeshBuilder
    {
        static readonly Vector3Int[] Normals = {
            new Vector3Int(1,0,0), new Vector3Int(-1,0,0), new Vector3Int(0,1,0),
            new Vector3Int(0,-1,0), new Vector3Int(0,0,1), new Vector3Int(0,0,-1) };
        static readonly float[] Shade = { .82f, .74f, 1f, .55f, .9f, .66f };

        public static Mesh Build(VoxelModelData model, float voxel)
        {
            var palette = new Dictionary<char, Color>();
            foreach (var entry in model.palette ?? Array.Empty<string>())
                if (entry != null && entry.Length >= 3 && entry[1] == '=' && ColorUtility.TryParseHtmlString(entry.Substring(2), out var c))
                    palette[entry[0]] = c;
            var layers = model.layers ?? Array.Empty<string>();
            var grid = new char[layers.Length][][];
            for (int y = 0; y < layers.Length; y++)
            {
                var rows = (layers[y] ?? string.Empty).Split('/');
                grid[y] = new char[rows.Length][];
                for (int z = 0; z < rows.Length; z++) grid[y][z] = rows[z].ToCharArray();
            }
            bool Filled(int x, int y, int z)
            {
                if (y < 0 || y >= grid.Length || z < 0 || z >= grid[y].Length || x < 0 || x >= grid[y][z].Length) return false;
                var ch = grid[y][z][x];
                return ch != '.' && ch != ' ' && palette.ContainsKey(ch);
            }
            var pivot = model.pivot != null && model.pivot.Length == 3
                ? new Vector3(model.pivot[0], model.pivot[1], model.pivot[2]) : Vector3.zero;
            var vertices = new List<Vector3>();
            var colors = new List<Color>();
            var triangles = new List<int>();
            for (int y = 0; y < grid.Length; y++)
            for (int z = 0; z < grid[y].Length; z++)
            for (int x = 0; x < grid[y][z].Length; x++)
            {
                if (!Filled(x, y, z)) continue;
                var color = palette[grid[y][z][x]];
                for (int f = 0; f < 6; f++)
                {
                    var n = Normals[f];
                    if (Filled(x + n.x, y + n.y, z + n.z)) continue;
                    Face(new Vector3(x, y, z) - pivot, f, color * Shade[f], voxel, vertices, colors, triangles);
                }
            }
            var mesh = new Mesh { name = model.id };
            if (vertices.Count > 65000) mesh.indexFormat = UnityEngine.Rendering.IndexFormat.UInt32;
            mesh.SetVertices(vertices);
            mesh.SetColors(colors);
            mesh.SetTriangles(triangles, 0);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }

        // Corners of each face, wound clockwise seen from outside.
        static readonly Vector3[][] Corners = {
            new[]{ new Vector3(1,0,0), new Vector3(1,1,0), new Vector3(1,1,1), new Vector3(1,0,1) },
            new[]{ new Vector3(0,0,1), new Vector3(0,1,1), new Vector3(0,1,0), new Vector3(0,0,0) },
            new[]{ new Vector3(0,1,0), new Vector3(0,1,1), new Vector3(1,1,1), new Vector3(1,1,0) },
            new[]{ new Vector3(0,0,1), new Vector3(0,0,0), new Vector3(1,0,0), new Vector3(1,0,1) },
            new[]{ new Vector3(1,0,1), new Vector3(1,1,1), new Vector3(0,1,1), new Vector3(0,0,1) },
            new[]{ new Vector3(0,0,0), new Vector3(0,1,0), new Vector3(1,1,0), new Vector3(1,0,0) } };

        static void Face(Vector3 at, int face, Color color, float voxel, List<Vector3> v, List<Color> c, List<int> t)
        {
            int start = v.Count;
            foreach (var corner in Corners[face]) { v.Add((at + corner) * voxel); c.Add(color); }
            t.Add(start); t.Add(start + 1); t.Add(start + 2);
            t.Add(start); t.Add(start + 2); t.Add(start + 3);
        }
    }

    /// A character drawn from a rig: bone transforms built once, a renderer per
    /// body part under its bone, and sockets for held items. Changing what it
    /// wears or holds only swaps meshes on those renderers; the skeleton, its
    /// pivots and the clip that is playing carry on untouched.
    public sealed class VoxelCharacter : MonoBehaviour
    {
        public CharacterLibrary Library { get; private set; }
        public RigData Rig { get; private set; }
        public CharacterLook Look { get; private set; }
        public int RigBuilds { get; private set; }

        readonly Dictionary<string, Transform> bones = new Dictionary<string, Transform>();
        readonly Dictionary<string, MeshFilter> parts = new Dictionary<string, MeshFilter>();
        readonly Dictionary<string, Transform> sockets = new Dictionary<string, Transform>();
        readonly Dictionary<string, MeshFilter> held = new Dictionary<string, MeshFilter>();
        readonly Dictionary<string, string> partModels = new Dictionary<string, string>();
        readonly Dictionary<string, string> socketModels = new Dictionary<string, string>();
        Transform[] boneList;
        Vector3[] restPosition;
        Quaternion[] restRotation;
        int layer;

        // Animation.
        string baseState = "idle", fromState;
        float baseTime, fromTime, fade = 1;
        string overlayState;
        float overlayTime, overlayHold;
        // A melee swing over the overlay: how wide, which way, and where along
        // it (0..1) the blade stopped. 1 sweeps all the way.
        bool swinging, swingRightToLeft;
        float swingArc, swingStop = 1;
        const float RecoilSeconds = .12f, RecoilBack = .5f, SwingSettle = .15f;
        // A timed swing (Swing with an active time): the clip's cut, up to its
        // active marker (or its end), plays over swingActive seconds and the
        // rest, its follow-through, over swingRecovery. 0: the clip as authored.
        float swingActive, swingRecovery;
        const float TimedFadeIn = .015f, TimedRecoilBack = .15f;
        bool dead, crouching, sliding, guarding;
        float guardWeight;
        // A telegraphed melee attack's wind-up (WindUp): the clip it poses
        // from, whether that is the swing clip held at its start, which way the
        // swing will go, how wide, how long the wind-up runs, how long until it
        // begins, and how far it has faded in.
        string windupState;
        bool windupFromSwing, windupRightToLeft, windupShown;
        float windupArc, windupSeconds, windupDelay, windupTime, windupWeight, windupYaw;
        const float WindupFadeOut = .1f, WindupTurn = 900f;
        // States held while an item is drawn (ItemLookData.pose / offPose),
        // faded in over PoseFade when they change.
        readonly List<string> heldPoses = new List<string>();
        float poseWeight = 1;
        const float PoseFade = .15f, GuardFade = .12f;
        // An additive one-shot (Jolt) over everything else.
        string joltState;
        float joltTime;
        // An item being used in the off hand (Use), and what shows it there: a
        // renderer of its own in the off hand's socket, so what the hand holds
        // otherwise is never touched.
        readonly UseMotion use = new UseMotion();
        MeshFilter used;
        string usedMesh = "";
        public float Speed { get; set; }

        public static VoxelCharacter Create(CharacterLibrary library, string rigId, Transform parent, string name, int layer = 0)
        {
            var rig = library.Rig(rigId);
            if (rig == null) return null;
            var go = new GameObject(name);
            go.layer = layer;
            go.transform.SetParent(parent, false);
            var character = go.AddComponent<VoxelCharacter>();
            character.Build(library, rig, layer);
            return character;
        }

        void Build(CharacterLibrary library, RigData rig, int layer)
        {
            Library = library;
            Rig = rig;
            this.layer = layer;
            var list = new List<Transform>();
            foreach (var bone in rig.bones ?? Array.Empty<BoneData>())
            {
                if (string.IsNullOrEmpty(bone?.name) || bones.ContainsKey(bone.name)) continue;
                var t = Child(bone.name, !string.IsNullOrEmpty(bone.parent) && bones.TryGetValue(bone.parent, out var p) ? p : transform);
                t.localPosition = V(bone.pivot);
                t.localRotation = Quaternion.Euler(V(bone.rest));
                bones[bone.name] = t;
                list.Add(t);
            }
            boneList = list.ToArray();
            restPosition = new Vector3[boneList.Length];
            restRotation = new Quaternion[boneList.Length];
            for (int i = 0; i < boneList.Length; i++) { restPosition[i] = boneList[i].localPosition; restRotation[i] = boneList[i].localRotation; }
            foreach (var part in rig.parts ?? Array.Empty<PartData>())
            {
                if (string.IsNullOrEmpty(part?.name) || parts.ContainsKey(part.name) || !bones.TryGetValue(part.bone ?? "", out var bone)) continue;
                var t = Child("part " + part.name, bone);
                t.localPosition = V(part.offset);
                parts[part.name] = Renderer(t);
            }
            foreach (var socket in rig.sockets ?? Array.Empty<SocketData>())
            {
                if (string.IsNullOrEmpty(socket?.name) || sockets.ContainsKey(socket.name) || !bones.TryGetValue(socket.bone ?? "", out var bone)) continue;
                var t = Child("socket " + socket.name, bone);
                t.localPosition = V(socket.offset);
                t.localRotation = Quaternion.Euler(V(socket.rotation));
                sockets[socket.name] = t;
            }
            RigBuilds++;
            Apply(new CharacterLook());
        }

        Transform Child(string name, Transform parent)
        {
            var go = new GameObject(name);
            go.layer = layer;
            go.transform.SetParent(parent, false);
            return go.transform;
        }

        MeshFilter Renderer(Transform t)
        {
            var filter = t.gameObject.AddComponent<MeshFilter>();
            var renderer = t.gameObject.AddComponent<MeshRenderer>();
            renderer.sharedMaterial = Library.material;
            renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            return filter;
        }

        /// Show this look: swaps part and held meshes, nothing else.
        public void Apply(CharacterLook look)
        {
            if (look == null) look = new CharacterLook();
            if (Look != null && Look.SameAs(look)) return;
            Look = look;
            // The hand is wanted for what the server says is in it now.
            if (look.drawn && (look.offHand.Length > 0 || look.grip == 2 && look.mainHand.Length > 0)) use.End();
            CharacterLookResolver.Resolve(Rig, Library.items, look, partModels, socketModels);
            HeldPoses(look);
            foreach (var pair in parts)
            {
                var mesh = partModels.TryGetValue(pair.Key, out var id) ? Library.Mesh(id) : null;
                pair.Value.sharedMesh = mesh;
                pair.Value.GetComponent<MeshRenderer>().enabled = mesh != null;
            }
            foreach (var pair in sockets)
            {
                var mesh = socketModels.TryGetValue(pair.Key, out var id) ? Library.Mesh(id) : null;
                if (!held.TryGetValue(pair.Key, out var filter))
                {
                    if (mesh == null) continue;
                    held[pair.Key] = filter = Renderer(Child("held", pair.Value));
                }
                filter.sharedMesh = mesh;
                filter.GetComponent<MeshRenderer>().enabled = mesh != null;
            }
        }

        // The drawn items' held poses this rig has clips for, main hand first;
        // a change fades the new ones in.
        void HeldPoses(CharacterLook look)
        {
            var before = string.Join("\n", heldPoses);
            CharacterLookResolver.HeldPoses(Library.items, look, heldPoses);
            heldPoses.RemoveAll(state => Clip(state) == null);
            if (string.Join("\n", heldPoses) != before) poseWeight = 0;
        }

        /// The held poses the drawn items hold now (ItemLookData.pose), for checks.
        public IReadOnlyList<string> HeldPoseStates => heldPoses;

        /// A bone's transform, for effects that follow the body (null if the rig lacks it).
        public Transform Bone(string name) => name != null && bones.TryGetValue(name, out var t) ? t : null;

        /// A socket's transform (null if the rig lacks it).
        public Transform Socket(string name) => name != null && sockets.TryGetValue(name, out var t) ? t : null;

        /// The transform of what a socket shows now, for effects that follow a
        /// held item (a blade's tip, a bow's string); null when it shows nothing.
        public Transform HeldIn(string socket) =>
            socket != null && held.TryGetValue(socket, out var f) && f.sharedMesh != null && f.GetComponent<MeshRenderer>().enabled ? f.transform : null;

        /// Seconds into the state State names (a one-shot, or the locomotion).
        public float StateTime => dead ? 0 : overlayState != null ? overlayTime : baseTime;

        /// An additive one-shot: the state's clip is added on top of whatever
        /// plays (its keys are offsets from the current pose, starting and
        /// ending at zero), without interrupting it. For a small recoil, such
        /// as a shield taking a blocked strike. Does nothing on a rig without
        /// the clip.
        public void Jolt(string state)
        {
            if (dead || Clip(state) == null) return;
            joltState = state;
            joltTime = 0;
        }

        /// The additive one-shot playing, if any.
        public string Jolting => joltState;

        /// The model a part or socket shows now, for checks ("" if none).
        public string ShownModel(string partOrSocket)
        {
            if (parts.TryGetValue(partOrSocket, out var p)) return p.sharedMesh != null ? p.sharedMesh.name : "";
            if (held.TryGetValue(partOrSocket, out var h)) return h.sharedMesh != null ? h.sharedMesh.name : "";
            return "";
        }

        public bool HasPart(string name) => parts.ContainsKey(name);
        public bool HasSocket(string name) => sockets.ContainsKey(name);

        /// The off hand begins using an item (its cast), then uses it
        /// (UseItem): the item itself in the hand, moved by the rig's clip for
        /// the motion (UseMotion.State), on the bones that clip poses and no
        /// others, so the main hand keeps its weapon and the legs go on. A rig
        /// without the clip still shows the item in the hand.
        public void CastItem(string item, string motion, float seconds)
        {
            if (dead || !Uses(item, motion, out var length, out var marker)) return;
            use.Begin(motion, item, length, marker, seconds);
        }

        /// It takes effect, and the hand goes back over seconds.
        public void UseItem(string item, string motion, float seconds)
        {
            if (dead || !Uses(item, motion, out var length, out var marker)) return;
            use.Used(motion, item, length, marker, seconds);
        }

        /// Broken off: the hand goes back at once.
        public void EndUse() => use.End();

        /// Where a used item sits, for a rig that holds it another way round
        /// than a weapon (the side to read towards the reader); else the off
        /// hand's own socket.
        public const string UseSocket = "use.l";

        /// The item the off hand is using now ("" for none), for checks.
        public string UsedItem => use.Holding ? use.Item : "";

        bool Uses(string item, string motion, out float length, out float marker)
        {
            var clip = Clip(UseMotion.State(motion));
            length = clip != null ? clip.length : 1;
            marker = clip == null || clip.active <= 0 || clip.active >= length ? length / 2 : clip.active;
            return !string.IsNullOrEmpty(item) && !string.IsNullOrEmpty(motion);
        }

        void ShowUsed()
        {
            string want = use.Holding && Library.items.TryGetValue(use.Item, out var item) ? item.held ?? "" : "";
            if (want == usedMesh) return;
            usedMesh = want;
            if (used == null)
            {
                if (!sockets.TryGetValue(UseSocket, out var socket) && !sockets.TryGetValue(CharacterLookResolver.OffSocket, out socket)) return;
                used = Renderer(Child("used", socket));
            }
            var mesh = want.Length > 0 ? Library.Mesh(want) : null;
            used.sharedMesh = mesh;
            used.GetComponent<MeshRenderer>().enabled = mesh != null;
        }

        /// One-shot states (attack, hurt, jump) play over the locomotion.
        /// hold: seconds to stay in it at least; a clip shorter than that
        /// keeps its last pose until then (a knockdown lies down for as long
        /// as the server says it lasts).
        public void Play(string state, float hold = 0)
        {
            if (dead || Clip(state) == null) return;
            overlayState = state;
            overlayTime = 0;
            overlayHold = Mathf.Max(0, hold);
            swinging = false;
            swingActive = swingRecovery = 0;
        }

        /// A confirmed melee swing: plays the state's clip while the rig's
        /// swing bone turns across arcDegrees, right to left or left to right
        /// around the way the character faces. stopFraction (0..1) is where
        /// along the arc the blade stopped (on a target it couldn't pass, or a
        /// wall): there the swing halts, recoils back a little and recovers.
        /// 1 sweeps all the way. Does nothing on a rig without the clip.
        public void Swing(string state, float arcDegrees, bool rightToLeft, float stopFraction) =>
            Swing(state, arcDegrees, rightToLeft, stopFraction, 0, 0);

        /// A timed melee swing: as Swing, but the blade crosses the arc in
        /// activeSeconds, the weapon's short cut, however long the clip is. The
        /// clip's cut (up to its active marker, or all of it) plays over that
        /// time, then the rest of the clip, its follow-through, over
        /// recoverySeconds; a clip with no follow-through holds its last pose
        /// and eases out over the recovery. The weight of a heavy weapon shows
        /// in its wind-up and recovery, not a slow cut. A stop still halts the
        /// blade, recoils and settles. activeSeconds 0: the clip as authored.
        public void Swing(string state, float arcDegrees, bool rightToLeft, float stopFraction, float activeSeconds, float recoverySeconds)
        {
            if (dead || Clip(state) == null) return;
            Play(state);
            swingActive = Mathf.Max(0, activeSeconds);
            swingRecovery = swingActive > 0 ? Mathf.Max(0, recoverySeconds) : 0;
            // The swing starts from where the wind-up drew back to.
            windupState = null;
            windupWeight = 0;
            swinging = true;
            swingArc = Mathf.Clamp(arcDegrees, 0, 360);
            swingRightToLeft = rightToLeft;
            swingStop = Mathf.Clamp01(stopFraction);
        }

        /// A melee swing is playing.
        public bool Swinging => swinging && overlayState != null;

        /// The tell before a melee strike: the rig draws back toward the side
        /// its swing will start from (rightToLeft: the right) over seconds,
        /// then holds there, readied, until Swing or EndWindUp. It poses from
        /// the rig's windup_rl / windup_lr (or windup) clip, played once and
        /// held on its last pose, else from the swing clip held at its first
        /// pose, and turns the swing bone to the start of the arc. delay:
        /// seconds before it begins (an attack buffered during a swing's
        /// recovery). A swing ends it; a hurt or other one-shot plays over it.
        /// Does nothing on a rig with neither clip.
        public void WindUp(float arcDegrees, bool rightToLeft, float seconds, float delay = 0)
        {
            if (dead || !WindUpClip(rightToLeft, out var state, out var fromSwing)) return;
            bool fresh = windupState == null || windupWeight <= 0;
            windupTime = 0;
            windupState = state;
            windupFromSwing = fromSwing;
            windupRightToLeft = rightToLeft;
            windupArc = Mathf.Clamp(arcDegrees, 0, 360);
            if (fresh) windupYaw = rightToLeft ? windupArc / 2 : -windupArc / 2;
            windupSeconds = Mathf.Max(seconds, .06f);
            windupDelay = Mathf.Max(0, delay);
            windupShown = true;
        }

        /// The wind-up's length changed (the server's, for one this client
        /// predicted): it keeps its progress and runs to the new length.
        public void RetimeWindUp(float seconds)
        {
            if (windupState != null) windupSeconds = Mathf.Max(seconds, .06f);
        }

        /// The side of the wind-up's swing changed.
        public void WindUpSide(bool rightToLeft)
        {
            if (windupState == null || windupRightToLeft == rightToLeft || !WindUpClip(rightToLeft, out var state, out var fromSwing)) return;
            windupState = state;
            windupFromSwing = fromSwing;
            windupRightToLeft = rightToLeft;
        }

        bool WindUpClip(bool rightToLeft, out string state, out bool fromSwing)
        {
            var own = rightToLeft ? "windup_rl" : "windup_lr";
            if (!Has(own)) own = "windup";
            var swing = rightToLeft ? "swing_rl" : "swing_lr";
            if (!Has(swing)) swing = "attack";
            fromSwing = !Has(own);
            state = fromSwing ? swing : own;
            return Has(state);
        }

        /// Drop a wind-up (cancelled, or the strike came from another clip): it
        /// fades back out quickly.
        public void EndWindUp() => windupShown = false;

        /// A wind-up is waiting to begin (its delay: a buffered attack).
        public bool WindUpWaiting => windupState != null && windupShown && windupDelay > 0;

        /// A wind-up is showing (begun, not ended).
        public bool WindingUp => windupState != null && windupShown && windupDelay <= 0;

        bool Timed => swinging && swingActive > 0;

        /// Where a timed swing's cut ends in its clip: the clip's active
        /// marker, else its end.
        static float CutEnd(ClipData c, float len) => c.active > 0 && c.active < len ? c.active : len;

        /// Where in its clip the overlay is: a swing that stopped short holds
        /// at the stop and recoils back by RecoilBack of the time it is past it.
        /// A timed swing maps its cut onto swingActive and its follow-through
        /// onto swingRecovery.
        float OverlaySample(ClipData c, float len)
        {
            if (Timed)
            {
                float cut = CutEnd(c, len), t = overlayTime;
                if (swingStop < 1)
                {
                    float stopAt = swingActive * swingStop, stop = cut * swingStop;
                    if (t <= stopAt) return cut * t / swingActive;
                    return Mathf.Max(0, stop - Mathf.Min(t - stopAt, RecoilSeconds) / RecoilSeconds * Mathf.Min(stop, cut * TimedRecoilBack));
                }
                if (t <= swingActive) return cut * t / swingActive;
                if (cut >= len) return len;
                return cut + (len - cut) * Mathf.Clamp01((t - swingActive) / Mathf.Max(swingRecovery, .01f));
            }
            if (!swinging || swingStop >= 1) return overlayTime;
            float stopped = len * swingStop;
            if (overlayTime <= stopped) return overlayTime;
            return Mathf.Max(0, stopped - Mathf.Min(overlayTime - stopped, RecoilSeconds) * RecoilBack);
        }

        /// How long the overlay lasts: a swing that stopped short ends after
        /// its recoil and a short settle; a timed swing after its cut and
        /// recovery.
        float OverlayLength(ClipData c)
        {
            float len = Mathf.Max(c.length, overlayHold, .01f);
            if (Timed) return swingStop < 1 ? swingActive * swingStop + RecoilSeconds + SwingSettle : swingActive + Mathf.Max(swingRecovery, .1f);
            return swinging && swingStop < 1 ? len * swingStop + RecoilSeconds + SwingSettle : len;
        }

        /// How much of the overlay shows: fades in, then out at its end. A
        /// timed swing fades in almost at once (it starts from the wind-up's
        /// pose) and, with no follow-through in its clip, eases out over its
        /// whole recovery.
        float OverlayWeight(ClipData c, float len)
        {
            float total = OverlayLength(c);
            if (!Timed) return Mathf.Clamp01(Mathf.Min(overlayTime / .06f, (total - overlayTime) / .1f));
            float fadeOut = swingStop >= 1 && CutEnd(c, len) >= len ? Mathf.Max(swingRecovery, .1f) : .1f;
            float outW = Mathf.Clamp01((total - overlayTime) / fadeOut);
            return Mathf.Clamp01(Mathf.Min(overlayTime / TimedFadeIn, fadeOut > .1f ? Mathf.SmoothStep(0, 1, outW) : outW));
        }

        /// How far across its arc a playing swing's blade is (0..1): for
        /// effects that follow the cut (a trail). A timed swing crosses in its
        /// active time; otherwise over the clip. -1 when no swing is playing.
        public float SwingProgress
        {
            get
            {
                if (!Swinging) return -1;
                var c = Clip(overlayState);
                if (c == null) return -1;
                float len = Mathf.Max(c.length, overlayHold, .01f);
                return Mathf.Clamp01(OverlaySample(c, len) / (Timed ? CutEnd(c, len) : len));
            }
        }

        /// The timed swing's cut length (seconds), 0 for a swing played as
        /// authored or none.
        public float SwingActiveSeconds => Swinging ? swingActive : 0;

        /// Whether this character's rig has a clip for a state.
        public bool Has(string state) => Clip(state) != null;

        /// A raised guard (a blocking shield): the rig's block pose held over
        /// the locomotion, under any one-shot. No block clip, no pose.
        public void SetGuarding(bool value) => guarding = value;

        public void SetDead(bool value)
        {
            if (dead == value) return;
            dead = value;
            overlayState = null;
            overlayHold = 0;
            swinging = false;
            swingActive = swingRecovery = 0;
            joltState = null;
            if (value) use.Clear();
            windupState = null;
            windupWeight = 0;
            SetBase(dead ? "death" : "idle");
        }

        public void SetCrouching(bool value) => crouching = value;
        /// Sliding along the ground, crouched: the rig's slide pose, or without
        /// one its crouch held still.
        public void SetSliding(bool value) => sliding = value;

        ClipData Clip(string state)
        {
            if (Rig.states == null) return null;
            foreach (var s in Rig.states) if (s != null && s.state == state) return Library.Clip(s.clip);
            return null;
        }

        void SetBase(string state)
        {
            if (state == baseState) return;
            fromState = baseState;
            fromTime = baseTime;
            baseState = state;
            baseTime = 0;
            fade = 0;
        }

        public string State => dead ? "death" : overlayState ?? baseState;

        void Update()
        {
            if (boneList == null) return;
            var dt = Time.deltaTime;
            if (!dead)
            {
                float walk = Rig.walkSpeed > 0 ? Rig.walkSpeed : .3f, run = Rig.runSpeed > 0 ? Rig.runSpeed : 4.5f;
                string want = Speed >= run ? "run" : Speed >= walk ? "walk" : "idle";
                if (crouching) want = sliding ? "slide" : want == "idle" ? "crouch" : "crouchWalk";
                if (Clip(want) == null && want == "slide") want = "crouch";
                if (Clip(want) == null && want == "crouchWalk") want = "crouch";
                if (Clip(want) == null && want == "run") want = "walk";
                SetBase(want);
            }
            baseTime += dt;
            fromTime += dt;
            fade = Mathf.Min(1, fade + dt / .15f);
            if (overlayState != null)
            {
                overlayTime += dt;
                var c = Clip(overlayState);
                if (c == null || overlayTime >= OverlayLength(c)) { overlayState = null; swinging = false; swingActive = swingRecovery = 0; }
            }
            var swingBone = string.IsNullOrEmpty(Rig.swingBone) ? "spine" : Rig.swingBone;
            var guardClip = Clip("block");
            guardWeight = Mathf.MoveTowards(guardWeight, guarding && !dead && guardClip != null ? 1 : 0, dt / GuardFade);
            poseWeight = Mathf.MoveTowards(poseWeight, 1, dt / PoseFade);
            ClipData windup = null;
            if (windupState != null)
            {
                if (windupShown && windupDelay > 0) windupDelay = Mathf.Max(0, windupDelay - dt);
                else if (windupShown) windupTime += dt;
                // Fades in over the wind-up (eased, so the draw-back reads),
                // and out quickly once dropped.
                float want = windupShown && windupDelay <= 0 ? Mathf.SmoothStep(0, 1, Mathf.Clamp01(windupTime / windupSeconds)) : 0;
                windupWeight = windupShown ? (windupDelay > 0 ? Mathf.MoveTowards(windupWeight, 0, dt / WindupFadeOut) : Mathf.Max(want, windupWeight))
                    : Mathf.MoveTowards(windupWeight, 0, dt / WindupFadeOut);
                if (!windupShown && windupWeight <= 0) windupState = null;
                // Turns, not snaps, if the release changed the swing's side.
                windupYaw = Mathf.MoveTowards(windupYaw, windupRightToLeft ? windupArc / 2 : -windupArc / 2, dt * WindupTurn);
                windup = Clip(windupState);
            }
            ClipData jolt = null;
            if (joltState != null)
            {
                joltTime += dt;
                jolt = Clip(joltState);
                if (jolt == null || joltTime >= jolt.length) { joltState = null; jolt = null; }
            }
            use.Step(dt);
            ShowUsed();
            var useClip = use.Active ? Clip(UseMotion.State(use.Motion)) : null;
            for (int i = 0; i < boneList.Length; i++)
            {
                var name = boneList[i].name;
                Sample(Clip(baseState), name, baseTime, out var rot, out var pos);
                if (fade < 1 && Sample(Clip(fromState), name, fromTime, out var r0, out var p0))
                {
                    rot = Quaternion.Slerp(r0, rot, fade);
                    pos = Vector3.Lerp(p0, pos, fade);
                }
                // A drawn item's held pose (a shield carried low, a bow held
                // ready), on the bones its clip poses; not while dead.
                bool held = false;
                if (!dead)
                    foreach (var state in heldPoses)
                    {
                        var poseClip = Clip(state);
                        if (Tracks(poseClip, name) && Sample(poseClip, name, poseClip.loop ? baseTime : poseClip.length, out var rh, out var ph))
                        {
                            rot = Quaternion.Slerp(rot, rh, poseWeight);
                            pos = Vector3.Lerp(pos, ph, poseWeight);
                            held = true;
                        }
                    }
                // Only the bones the block clip poses (its arms): the legs keep walking.
                if (guardWeight > 0 && Tracks(guardClip, name) && Sample(guardClip, name, guardClip.loop ? baseTime : guardClip.length, out var rg, out var pg))
                {
                    rot = Quaternion.Slerp(rot, rg, guardWeight);
                    pos = Vector3.Lerp(pos, pg, guardWeight);
                }
                // An item in use, on the arm its clip poses.
                if (useClip != null && Tracks(useClip, name) && Sample(useClip, name, use.ClipTime, out var ru, out var pu))
                {
                    rot = Quaternion.Slerp(rot, ru, use.Weight);
                    pos = Vector3.Lerp(pos, pu, use.Weight);
                }
                // The wind-up, under any one-shot: its own clip played once and
                // held, or the swing's first pose, with the swing bone turned
                // to the side the swing starts from.
                if (windup != null && windupWeight > 0)
                {
                    float at = windupFromSwing ? 0 : Mathf.Min(windupTime, windup.length);
                    if ((!held || Tracks(windup, name)) && Sample(windup, name, at, out var rw, out var pw))
                    {
                        rot = Quaternion.Slerp(rot, rw, windupWeight);
                        pos = Vector3.Lerp(pos, pw, windupWeight);
                    }
                    if (name == swingBone)
                    {
                        rot = Quaternion.Slerp(Quaternion.identity, Quaternion.AngleAxis(windupYaw, Vector3.up), windupWeight) * rot;
                    }
                }
                var overlay = Clip(overlayState);
                if (overlay != null)
                {
                    float clipLen = Mathf.Max(overlay.length, overlayHold, .01f);
                    float at = OverlaySample(overlay, clipLen), w = OverlayWeight(overlay, clipLen);
                    // A one-shot poses its own bones; a bone it leaves alone
                    // that a held pose holds (a shield arm during a sword
                    // swing) stays where the held pose put it.
                    if ((!held || Tracks(overlay, name)) && Sample(overlay, name, at, out var ro, out var po))
                    {
                        rot = Quaternion.Slerp(rot, ro, w);
                        pos = Vector3.Lerp(pos, po, w);
                    }
                    // The swing turns its bone from one side of the arc to the
                    // other as the clip plays, or over a timed swing's cut
                    // (positive yaw turns to the right).
                    if (swinging && name == swingBone)
                    {
                        float u = Mathf.Clamp01(at / (Timed ? CutEnd(overlay, clipLen) : clipLen));
                        float right = swingRightToLeft ? swingArc / 2 - u * swingArc : u * swingArc - swingArc / 2;
                        rot = Quaternion.Slerp(Quaternion.identity, Quaternion.AngleAxis(right, Vector3.up), w) * rot;
                    }
                }
                // The additive one-shot, on top of everything.
                if (jolt != null && Tracks(jolt, name) && Sample(jolt, name, joltTime, out var rj, out var pj))
                {
                    rot = rot * rj;
                    pos += pj;
                }
                boneList[i].localRotation = restRotation[i] * rot;
                boneList[i].localPosition = restPosition[i] + pos;
            }
        }

        // Pose of one bone in a clip at a time; identity when the clip has no track for it.
        static bool Sample(ClipData clip, string bone, float time, out Quaternion rot, out Vector3 pos)
        {
            rot = Quaternion.identity;
            pos = Vector3.zero;
            if (clip?.tracks == null) return false;
            TrackData track = null;
            foreach (var t in clip.tracks) if (t != null && t.bone == bone) { track = t; break; }
            if (track?.times == null || track.times.Length == 0) return clip != null;
            float len = Mathf.Max(clip.length, .01f);
            time = clip.loop ? Mathf.Repeat(time, len) : Mathf.Min(time, len);
            var times = track.times;
            int b = 0;
            while (b < times.Length && times[b] < time) b++;
            int a = Mathf.Max(0, b - 1);
            if (b >= times.Length) b = clip.loop ? 0 : times.Length - 1;
            float span = b == a ? 0 : (b > a ? times[b] - times[a] : len - times[a] + times[b]);
            float u = span <= 0 ? 0 : Mathf.Clamp01((time - times[a] + (time < times[a] ? len : 0)) / span);
            if (track.rotations != null && track.rotations.Length >= times.Length * 3)
                rot = Quaternion.Slerp(Quaternion.Euler(Key(track.rotations, a)), Quaternion.Euler(Key(track.rotations, b)), u);
            if (track.positions != null && track.positions.Length >= times.Length * 3)
                pos = Vector3.Lerp(Key(track.positions, a), Key(track.positions, b), u);
            return true;
        }

        static bool Tracks(ClipData clip, string bone)
        {
            if (clip?.tracks == null) return false;
            foreach (var t in clip.tracks) if (t != null && t.bone == bone && t.times != null && t.times.Length > 0) return true;
            return false;
        }

        static Vector3 Key(float[] values, int i) => new Vector3(values[i * 3], values[i * 3 + 1], values[i * 3 + 2]);
        static Vector3 V(float[] v) => v != null && v.Length == 3 ? new Vector3(v[0], v[1], v[2]) : Vector3.zero;
    }
}
