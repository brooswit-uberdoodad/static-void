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
        private StaticVoidMotionFrame motion;
        private StaticVoidNpcFrame npcs;
        private StaticVoidItemsFrame items;
        private StaticVoidShotState[] shots = Array.Empty<StaticVoidShotState>();
        private StaticVoidHitState[] hits = Array.Empty<StaticVoidHitState>();
        private StaticVoidSwing[] swings = Array.Empty<StaticVoidSwing>();
        private StaticVoidBlock[] blocks = Array.Empty<StaticVoidBlock>();
        private StaticVoidStrike[] strikes = Array.Empty<StaticVoidStrike>();
        private StaticVoidAttack[] attacks = Array.Empty<StaticVoidAttack>();
        private StaticVoidGear[] gear = Array.Empty<StaticVoidGear>();
        private StaticVoidItemCharge[] charges = Array.Empty<StaticVoidItemCharge>();
        private StaticVoidUseAnswer useAnswer;
        private StaticVoidUse[] uses = Array.Empty<StaticVoidUse>();
        private StaticVoidLikeness[] likenesses = Array.Empty<StaticVoidLikeness>();
        private StaticVoidCondition[] conditions = Array.Empty<StaticVoidCondition>();
        // When each condition of this player's ends, by the server's clock: 0 for one that lasts as long as they wear what gives it.
        private readonly Dictionary<string, double> mine = new Dictionary<string, double>();
        private StaticVoidTrap[] traps = Array.Empty<StaticVoidTrap>();
        private StaticVoidField[] fields = Array.Empty<StaticVoidField>();
        private StaticVoidTie[] ties = Array.Empty<StaticVoidTie>();
        private StaticVoidMeleeTiming[] meleeTimings = Array.Empty<StaticVoidMeleeTiming>();
        private StaticVoidSprintRule sprint;
        private SprintSkills skills;
        private StaticVoidWallrunRule wallrun;
        private StaticVoidFeatherRule feather;
        private StaticVoidFallRule fall;
        private StaticVoidLoading loading;
        private bool loads;
        private float loadAskedUntil, loadCoolsUntil;
        private StaticVoidRidable[] ridables = Array.Empty<StaticVoidRidable>();
        private readonly Dictionary<string, StaticVoidRidableKind> ridableKinds = new Dictionary<string, StaticVoidRidableKind>();
        // Who is up on what: the rider, as rows name them, to its place in ridables.
        private readonly Dictionary<string, int> riders = new Dictionary<string, int>();
        private float windedUntil = float.NegativeInfinity;
        // HoldGuard: what was last sent and when.
        private bool guardSent;
        private Vector3 guardFacingSent;
        private float guardSentAt = float.NegativeInfinity;

        // The endpoint survives disconnect: wait for reconnect instead of predicting locally.
        internal bool UsesAuthoritativeMovement => !string.IsNullOrEmpty(databaseUri);

        public bool IsConnected => state.IsConnected;
        public string Identity => state.Identity;
        public string RoomId => state.RoomId;
        public StaticVoidPlayerState[] Players => state.Players;
        public StaticVoidEntityState[] Entities => state.Entities;
        public event Action<StaticVoidRoomSnapshot> StateChanged;
        public event Action<string> ConnectionFailed;
        /// Where every player in the room stands between cells. A server
        /// without continuous walking never sends one.
        public event Action<StaticVoidMotionFrame> MotionChanged;
        /// How this player moves, as StaticVoidFirstPerson predicts it: each tick
        /// with how far it went, and each correction by the server, which went
        /// nowhere (0). True: put there, not moved there.
        public event Action<StaticVoidMovementState, double, bool> OwnMoved;
        internal void Moved(StaticVoidMovementState at, double distance, bool fresh) { OwnMoved?.Invoke(at, distance, fresh); }
        /// Shots in flight in the room (arrows). A server without shooting
        /// never sends any; on leaving or disconnecting the list empties.
        public StaticVoidShotState[] Shots => shots;
        public event Action<StaticVoidShotFrame> ShotsChanged;
        /// Each target's latest hit reaction in the room (flinch, stagger or
        /// knockdown). A server without hit
        /// reactions never sends any; on leaving or disconnecting it empties.
        public StaticVoidHitState[] Hits => hits;
        public event Action<StaticVoidHitFrame> HitsChanged;
        // This player's own knockdown, as the server rolled it: the server
        // takes their inputs without moving them until the window ends. The
        // row carries the window's length, not its clock, so it runs from
        // when the reaction arrived (a little after the server's, never
        // before). KnockdownVersion goes up at each new one.
        private uint localHitSeq;
        private bool localHitKnown;
        internal float KnockedDownUntil { get; private set; } = float.NegativeInfinity;
        internal int KnockdownVersion { get; private set; }
        /// Whether this player is in a knockdown the server is still holding.
        public bool KnockedDown => Time.time < KnockedDownUntil;
        /// Each player's latest confirmed melee swing; SwingsChanged fires on
        /// every frame (a new swing has a higher seq).
        public StaticVoidSwing[] Swings => swings;
        public event Action<StaticVoidSwingFrame> SwingsChanged;
        /// Each player's latest blocked strike (a raised shield took it);
        /// BlocksChanged fires on every frame (a new block has a higher seq).
        public StaticVoidBlock[] Blocks => blocks;
        public event Action<StaticVoidBlockFrame> BlocksChanged;
        /// Who each player's latest swing met and how it went, one row per
        /// target in the order the blade met them (a server from before strike
        /// rows sends none); StrikesChanged fires on every frame. A row's swing
        /// is the StaticVoidSwing seq it belongs to.
        public StaticVoidStrike[] Strikes => strikes;
        public event Action<StaticVoidStrikeFrame> StrikesChanged;
        /// Each fighter's current or latest telegraphed melee attack (its
        /// wind-up, release, strike or cancel); AttacksChanged fires on every
        /// frame. A server from before wind-ups sends none.
        public StaticVoidAttack[] Attacks => attacks;
        public event Action<StaticVoidAttackFrame> AttacksChanged;
        /// Whether this room's server sends attack rows (it has the view): a
        /// game then shows the creature's tell from them instead of guessing
        /// from damage, and predicts its own wind-up.
        public bool AttacksSeen { get; private set; }
        /// Each character's latest gear change (what it drew, put away, swapped,
        /// put on, took off or moved, and for how long its hands are busy);
        /// GearChanged fires on every frame. Only what the server confirmed: this
        /// client never guesses its own. A server from before them sends none.
        public StaticVoidGear[] Gear => gear;
        public event Action<StaticVoidGearFrame> GearChanged;
        /// A cue for every melee attack the server lets go, struck or missed, and
        /// what it was made with (main hand, off hand, foot, shield): Blows.Mine
        /// for this player's own, to pose its hands by, Blows.Happened for
        /// everybody's. A server from before them tells none.
        public BlowEvents Blows { get; } = new BlowEvents();
        /// What this player's usable items have left; an item with no row is
        /// full. ChargesChanged fires on every frame, and with null once the
        /// room or the connection is gone. Empty on a server without usable items.
        public StaticVoidItemCharge[] Charges => charges;
        public event Action<StaticVoidChargesFrame> ChargesChanged;
        /// The server's answer to this player's last SendUse with its own time
        /// as it said so, null before the first, and when it came here
        /// (Time.realtimeSinceStartupAsDouble). It is said once on joining too,
        /// so that a countdown has the server's time before anything is used.
        /// UseAnswered fires on each, and with null once the room or the
        /// connection is gone.
        public StaticVoidUseAnswer UseAnswer => useAnswer;
        public double UseAnsweredAt { get; private set; }
        public event Action<StaticVoidUseAnswer> UseAnswered;
        /// Each character's latest use of an item, a player's or an NPC's alike,
        /// and the latest artifact of theirs that went off (UseEvents reads
        /// them); UsesChanged fires on every frame. Only what the server
        /// confirmed: this player's own use is played from its row too.
        public StaticVoidUse[] Uses => uses;
        public event Action<StaticVoidUseFrame> UsesChanged;
        /// What usable items left on the characters in sight.
        public StaticVoidCondition[] Conditions => conditions;
        public event Action<StaticVoidConditionsFrame> ConditionsChanged;
        /// Which NPCs in this room are somebody's likeness, and whose (the characters wear what those do).
        public StaticVoidLikeness[] Likenesses => likenesses;
        public event Action<StaticVoidLikenessesFrame> LikenessesChanged;
        /// The traps this player knows of.
        public StaticVoidTrap[] Traps => traps;
        public event Action<StaticVoidTrapsFrame> TrapsChanged;
        /// The areas items made in this room (StaticVoidFields draws them).
        public StaticVoidField[] Fields => fields;
        public event Action<StaticVoidFieldsFrame> FieldsChanged;
        /// Who is tied to whom, of those this player sees (StaticVoidTies draws it).
        public StaticVoidTie[] Ties => ties;
        public event Action<StaticVoidTiesFrame> TiesChanged;
        /// Every weapon's swing timing (wind-up, cut, recovery), from the
        /// world's item data; MeleeTimingsChanged fires when it arrives. Empty
        /// from a server from before swing timings.
        public StaticVoidMeleeTiming[] MeleeTimings => meleeTimings;
        public event Action<StaticVoidMeleeTimingFrame> MeleeTimingsChanged;
        /// The swing timing for a weapon (a swing row's weapon; "" the room
        /// creature): its own, else the default "*". False when the server
        /// sends no timings, or the creature's has none.
        public bool TryMeleeTiming(string weapon, out StaticVoidMeleeTiming timing)
        {
            if (weapon == null) weapon = "";
            bool fallback = false;
            timing = default(StaticVoidMeleeTiming);
            foreach (var t in meleeTimings)
            {
                if (t.weapon == weapon) { timing = t; return true; }
                if (t.weapon == "*" && weapon != "") { timing = t; fallback = true; }
            }
            return fallback;
        }
        /// Whether characters sprint in this world: the server has sent its
        /// sprint rule (speed over 0).
        public bool CanSprint => sprint.speed > 0;
        public StaticVoidSprintRule SprintRule => sprint;
        internal double SprintStep => sprint.speed * StaticVoidWalk.TickSeconds;
        // What this player's sprint builds up speed by; null where it goes at one speed.
        internal SprintSkills Skills => skills;
        /// Whether players wallrun in this world: the server has sent its rule
        /// (over 0 seconds).
        public bool CanWallrun => wallrun.seconds > 0;
        public StaticVoidWallrunRule WallrunRule => wallrun;
        /// How long players feather for in this world: 0 seconds where they don't.
        public StaticVoidFeatherRule FeatherRule => feather;
        /// What a landing takes in this world: 0 damage where falls take nothing.
        public StaticVoidFallRule FallRule => fall;
        /// What this player has in hand that has to be loaded before it shoots
        /// (StaticVoidLoading), for a game to show. False with nothing of the kind,
        /// and on a server from before it. SendShoot loads it, and lets it go once
        /// it is loaded.
        public bool TryLoading(out StaticVoidLoading found)
        {
            found = loading;
            return loads;
        }
        // Whether a press just sent is taken to have begun loading it, until the
        // server says so or has had the time to.
        internal bool AsksToLoad => loads && Time.time < loadAskedUntil;
        // The part of their speed this player walks at, as far as this client
        // knows, or 0 when they aren't loading anything. asked: for a tick sent after such a press.
        // Under the condition 'slowed' it is at most half: the least of the two, as index.ts stride has it.
        internal double LadenPart(bool asked)
        {
            var part = loads && (loading.loading || asked && AsksToLoad) ? loading.part : 0;
            return !IsSlowed ? part : part > 0 ? Math.Min(part, StaticVoidWalk.Slowed) : StaticVoidWalk.Slowed;
        }
        private bool IsSlowed => mine.TryGetValue("slowed", out var until) && Lasts(until);
        // Until the server's row for it is gone, or before that once its time is
        // up by the server's clock, where an answer to a use has told it.
        private bool Lasts(double until) => until <= 0 ||
            useAnswer == null || useAnswer.now + (Time.realtimeSinceStartupAsDouble - UseAnsweredAt) * 1e6 < until;
        /// What is on this player that changes how they move, as far as this client
        /// knows: their own steps are predicted by it (index.ts stride).
        internal WalkWays Ways
        {
            get
            {
                var ways = new WalkWays();
                foreach (var on in mine) if (Lasts(on.Value)) ways.Add(on.Key);
                return ways;
            }
        }
        /// How much further off this player can pick something up, as a part of how far
        /// everybody can, for what they wear (index.ts take). 0: no further.
        internal float Further
        {
            get
            {
                foreach (var c in conditions) if (c.@is == "reach" && c.who == "player:" + Identity) return c.left / 100f;
                return 0;
            }
        }
        const float LoadAnswer = .6f;

        /// The ridables near this player, ridden or not (ridables.ts); none on a
        /// server from before them.
        public StaticVoidRidable[] Ridables => ridables;
        public event Action<StaticVoidRidableFrame> RidablesChanged;
        public bool TryRidableKind(string kind, out StaticVoidRidableKind found) => ridableKinds.TryGetValue(kind ?? string.Empty, out found);

        /// What somebody is up on: rider is "player:IDENTITY" or "npc:KEY".
        public bool TryRidden(string rider, out StaticVoidRidable ridden, out StaticVoidRidableKind kind)
        {
            ridden = default(StaticVoidRidable);
            kind = default(StaticVoidRidableKind);
            if (string.IsNullOrEmpty(rider) || !riders.TryGetValue(rider, out var at)) return false;
            ridden = ridables[at];
            return TryRidableKind(ridden.kind, out kind);
        }

        /// What this player is up on, if anything.
        public bool TryRiding(out StaticVoidRidable ridden, out StaticVoidRidableKind kind) => TryRidden("player:" + Identity, out ridden, out kind);

        /// The nearest ridable within reach of where this player stands (world
        /// cells) that they could get on, for a prompt. The server decides.
        public bool TryMountable(double x, double z, double y, out StaticVoidRidable found)
        {
            found = default(StaticVoidRidable);
            var best = MountReach * MountReach;
            foreach (var r in ridables)
            {
                if (r.health <= 0 || !string.IsNullOrEmpty(r.rider) || !string.IsNullOrEmpty(r.refuses) || Math.Abs(r.y - y) > 1) continue;
                var d = (r.x - x) * (r.x - x) + (r.z - z) * (r.z - z);
                if (d > best) continue;
                best = d;
                found = r;
            }
            return !string.IsNullOrEmpty(found.key);
        }

        /// How near one has to be to get on (ridables.ts MOUNT_REACH).
        public const double MountReach = 2.2;
        /// Whether this player is sprinting or wallrunning, or still recovering
        /// from it, where characters sprint. The
        /// server refuses their attacks, bashes and guard until it is over and
        /// keeps none of them for later, so meanwhile SendSwing, SendWindUp,
        /// SendShoot, SendBash and the primary action send nothing and HoldGuard
        /// waits. A game checks this before it takes the next action number.
        public bool Winded => Time.time < windedUntil;
        // This client just sent a sprinting or wallrunning tick (StaticVoidFirstPerson). One
        // tick longer than the server's own time, so that an action sent as it
        // ends doesn't arrive a moment early.
        internal void Sprinted()
        {
            windedUntil = Time.time + Mathf.Max(sprint.RecoverySeconds, (float)StaticVoidWalk.TickSeconds) + (float)StaticVoidWalk.TickSeconds;
        }
        /// A wind-up this client just asked for (SendWindUp), with its
        /// sequence, before the server confirms it: for the view model.
        public event Action<uint> WindUpSent;
        /// A held or buffered attack this client just dropped (SendCancelAttack).
        public event Action CancelSent;
        /// The NPCs resident in the room, whenever they change. A server
        /// without spawn lists never sends one.
        public event Action<StaticVoidNpcFrame> NpcsChanged;
        public StaticVoidNpcState[] Npcs => npcs == null || npcs.rows == null ? Array.Empty<StaticVoidNpcState>() : npcs.rows;
        /// Where the room's creature stands between cells, or lies
        /// (StaticVoidNpcFrame.creature). False from a server that only says
        /// which cell it is on.
        public bool TryCreature(out StaticVoidNpcState body)
        {
            body = npcs != null ? npcs.creature : default(StaticVoidNpcState);
            return body.walks;
        }
        internal bool CreatureLives
        {
            get
            {
                foreach (var entity in Entities) if (entity != null && entity.health != 0) return true;
                return false;
            }
        }
        /// Changes with every applied motion frame and on disconnect.
        internal int MotionVersion { get; private set; }
        /// Items the server lets this player see and every player's weapon
        /// stance, whenever they change. A server without items never sends one.
        public event Action<StaticVoidItemsFrame> ItemsChanged;
        /// The newest item frame for this room, or null before the first.
        public StaticVoidItemsFrame Items => items;

        /// A player's weapon stance, once the server has sent one.
        public bool TryStance(string identity, out StaticVoidStanceState stance)
        {
            stance = default(StaticVoidStanceState);
            if (items == null || items.stances == null || string.IsNullOrEmpty(identity)) return false;
            foreach (var candidate in items.stances)
                if (candidate.identity == identity) { stance = candidate; return true; }
            return false;
        }

        /// Whether this player's hands are free for ledges, mantling,
        /// climbing and wallrunning: true with an empty active set, or no item stance.
        public bool HandsFree => !TryStance(state.Identity, out var mine) || mine.handsFree;

        /// Whether a melee press would be a punch, in a game with fists: free
        /// hands that hold on to nothing, neither a ledge nor a climb nor a ridable.
        public bool FistsReady => HandsFree && !TryRiding(out _, out _) && !(TryLocalMotion(out var at) && StaticVoidWalk.Clinging(at.grip));

        /// Whether this player's off hand is free, as the server has it
        /// (items.ts offhandFree): the active kit has nothing in the
        /// off hand and its weapon not held in both. What a kick on a button that
        /// otherwise raises a shield asks, and anything else the off hand does.
        public bool OffhandFree
        {
            get
            {
                if (!TryStance(state.Identity, out var mine)) return true;
                if (mine.twoHanded) return false;
                string hand = "kit" + mine.activeKit + ".offHand";
                foreach (var item in items.items ?? Array.Empty<StaticVoidItemState>())
                    if (item.owner == mine.identity && item.slot == hand) return false;
                return true;
            }
        }

        /// Whether this player has a blocking item raised.
        public bool Blocking => TryStance(state.Identity, out var mine) && mine.blocking;

        /// A target's latest hit reaction: a creature by its room id, a player by identity.
        public bool TryHit(string target, string who, out StaticVoidHitState hit)
        {
            hit = default(StaticVoidHitState);
            if (string.IsNullOrEmpty(who)) return false;
            foreach (var candidate in hits)
                if (candidate.target == target && candidate.who == who) { hit = candidate; return true; }
            return false;
        }

        /// This player's latest row from the server, once it has sent one.
        internal bool TryLocalMotion(out StaticVoidMotionState row)
        {
            row = default(StaticVoidMotionState);
            return !string.IsNullOrEmpty(state.Identity) && TryMotion(state.Identity, out row);
        }

        /// A player's latest motion row (where they stand, whether they are
        /// in the air or crouched), once the server has sent one.
        public bool TryMotion(string identity, out StaticVoidMotionState row)
        {
            row = default(StaticVoidMotionState);
            if (motion == null || motion.rows == null || string.IsNullOrEmpty(identity)) return false;
            foreach (var candidate in motion.rows)
                if (candidate.identity == identity) { row = candidate; return true; }
            return false;
        }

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
            Probes.Start(Probe.NetConnect);
            StaticVoidSessionBridge.Connect(name, databaseUri, databaseName, BrowserSessionAddress.PageTemplate);
#else
            ConnectionFailed?.Invoke("Static Void WebGL bridge is unavailable outside a WebGL player.");
#endif
        }

        public void JoinRoom(string requestedRoomId)
        {
            if (!bridgeConnected || string.IsNullOrEmpty(requestedRoomId)) return;
            Probes.Start(Probe.NetJoin);
            Probes.Start(Probe.NetFirstWindow);
            roomId = requestedRoomId;
            motion = null;
            items = null;
            MotionVersion++;
            ClearShots();
            ClearHits();
            ClearSwings();
            ClearBlocks();
            ClearTowns();
            ClearTrade();
            ClearStrikes();
            ClearAttacks();
            ClearGear();
            Blows.Clear();
            ClearUses();
            ClearNpcs();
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

        /// One 50 ms tick of continuous walking (StaticVoidWalk): a world-frame
        /// direction scaled to StaticVoidWalk.InputScale, numbered in order.
        public void SendWalk(uint sequence, int mx, int mz)
        {
            if (!bridgeConnected || sequence == 0 || !StaticVoidWalk.ValidInput(mx, mz)) return;
#if UNITY_WEBGL && !UNITY_EDITOR
            StaticVoidSessionBridge.Walk(name, sequence, mx, mz);
#endif
        }

        /// The largest aim axis sent to shootIntent.
        public const int AimScale = 1000000;

        /// Releases a shot (an arrow) toward a direction in this scene's
        /// space, or begins to load what has to be (TryLoading); the server checks what the player holds and the recovery
        /// time. It shares the action sequence with SendActionIntent.
        public void SendShoot(uint sequence, Vector3 direction)
        {
            if (!bridgeConnected || sequence == 0 || Winded) return;
            if (world != null) direction = world.transform.InverseTransformDirection(direction);
            if (!(direction.sqrMagnitude > 1e-12f)) return;
            if (loads && loading.loaded)
            {
                loadAskedUntil = 0;
                loadCoolsUntil = Time.time + (float)(loading.cools / 1e6);
            }
            else if (loads && !loading.loading && !AsksToLoad && Time.time >= loadCoolsUntil) loadAskedUntil = Time.time + LoadAnswer;
            direction /= Mathf.Max(Mathf.Abs(direction.x), Mathf.Abs(direction.y), Mathf.Abs(direction.z));
            int ax = Mathf.RoundToInt(direction.x * AimScale), ay = Mathf.RoundToInt(direction.y * AimScale), az = Mathf.RoundToInt(direction.z * AimScale);
#if UNITY_WEBGL && !UNITY_EDITOR
            StaticVoidSessionBridge.Shoot(name, sequence, ax, ay, az);
#endif
        }

        /// Uses the item in a quick slot (from 0) toward a direction in this
        /// scene's space. itemId is the very item that was shown there: the
        /// server uses no other, not even one of the same kind. It is sent
        /// whatever this side thinks of it (a hand that is taken, no charge, a
        /// player still reeling): the server decides, a refusal uses nothing up,
        /// and what it said comes with UseAnswered. It shares the action
        /// sequence with SendActionIntent.
        public void SendUse(uint sequence, int slot, string itemId, Vector3 aim)
        {
            if (!bridgeConnected || sequence == 0 || slot < 0 || string.IsNullOrEmpty(itemId)) return;
            if (world != null) aim = world.transform.InverseTransformDirection(aim);
            if (!(aim.sqrMagnitude > 1e-12f)) return;
            aim /= Mathf.Max(Mathf.Abs(aim.x), Mathf.Abs(aim.y), Mathf.Abs(aim.z));
#if UNITY_WEBGL && !UNITY_EDITOR
            StaticVoidSessionBridge.Use(name, sequence, slot, itemId, Mathf.RoundToInt(aim.x * AimScale), Mathf.RoundToInt(aim.y * AimScale), Mathf.RoundToInt(aim.z * AimScale));
#endif
        }

        /// One tick that may also jump, crouch and mantle (StaticVoidWalk.Move):
        /// act is StaticVoidWalk.Jump on the tick the jump is pressed,
        /// StaticVoidWalk.Duck while crouch is held, StaticVoidWalk.Hold
        /// while jump is held and StaticVoidWalk.Sprint while sprinting (only
        /// where CanSprint) or, in the air, while the run key is held (only
        /// where CanWallrun); the input may be still.
        public void SendStep(uint sequence, int mx, int mz, int act)
        {
            if (!bridgeConnected || sequence == 0 || !StaticVoidWalk.ValidAct(act) ||
                Math.Abs(mx) > StaticVoidWalk.InputScale || Math.Abs(mz) > StaticVoidWalk.InputScale) return;
#if UNITY_WEBGL && !UNITY_EDITOR
            StaticVoidSessionBridge.Step(name, sequence, mx, mz, act);
#endif
        }

        /// Get on the ridable with this key (Ridables, TryMountable). The server
        /// checks reach, whose it is and that the seat is free; the next frame
        /// shows the result. Shares the action sequence with SendActionIntent.
        public void SendMount(uint sequence, string ridable)
        {
            if (!bridgeConnected || sequence == 0 || string.IsNullOrEmpty(ridable) || ridable.Length > 128) return;
#if UNITY_WEBGL && !UNITY_EDITOR
            StaticVoidSessionBridge.Mount(name, sequence, ridable);
#endif
        }

        /// Get off whatever this player is on. Shares the action sequence too.
        public void SendDismount(uint sequence)
        {
            if (!bridgeConnected || sequence == 0) return;
#if UNITY_WEBGL && !UNITY_EDITOR
            StaticVoidSessionBridge.Dismount(name, sequence);
#endif
        }

        // A way in this scene's space as SendGather sends it, both 0 for none:
        // what says what a stroke would be at (StaticVoidInventory.TryNode)
        // asks with the same numbers.
        internal void GatherAim(Vector3 direction, out int ax, out int az)
        {
            ax = az = 0;
            if (world != null) direction = world.transform.InverseTransformDirection(direction);
            direction.y = 0f;
            if (direction.sqrMagnitude <= 1e-12f) return;
            direction /= Mathf.Max(Mathf.Abs(direction.x), Mathf.Abs(direction.z));
            ax = Mathf.RoundToInt(direction.x * AimScale); az = Mathf.RoundToInt(direction.z * AimScale);
        }

        /// One stroke at the tree, mine or deposit in reach that lies most the
        /// way the player faces in this scene's space (only its flat part
        /// counts), by the rules a town's workers gather by. What comes off
        /// it shows up in Items. Shares the action sequence with SendActionIntent.
        public void SendGather(uint sequence, Vector3 direction)
        {
            if (!bridgeConnected || sequence == 0 || Winded) return;
            GatherAim(direction, out var ax, out var az);
#if UNITY_WEBGL && !UNITY_EDITOR
            StaticVoidSessionBridge.Gather(name, sequence, ax, az);
#endif
        }

        /// Turn to a shopkeeper or a fence by their npc key, or away from
        /// whoever it was with an empty one. The server checks reach; what
        /// there is to deal in then comes as Trade. Shares the action sequence.
        public void SendTradeWith(uint sequence, string trader)
        {
            if (!bridgeConnected || sequence == 0 || trader == null || trader.Length > 128) return;
#if UNITY_WEBGL && !UNITY_EDITOR
            StaticVoidSessionBridge.TradeWith(name, sequence, trader);
#endif
        }

        /// Take up a line of Trade as it was shown. If it can't be had like
        /// that any more nothing changes hands, and Trade says what can.
        /// Shares the action sequence.
        public void SendTrade(uint sequence, StaticVoidTradeLine line)
        {
            if (!bridgeConnected || sequence == 0 || line.n == 0 || string.IsNullOrEmpty(line.what)) return;
#if UNITY_WEBGL && !UNITY_EDITOR
            StaticVoidSessionBridge.Trade(name, sequence, line.what, line.side, line.n, line.gold);
#endif
        }

        /// The Bash control: a shield bash while blocking with a shield, else a
        /// kick with both feet on the ground. direction: the way the player
        /// faces in this scene's space (only its flat part counts). It shares
        /// the action sequence with SendActionIntent; the server decides
        /// which bash it is and whether it lands.
        public void SendBash(uint sequence, Vector3 direction)
        {
            if (!bridgeConnected || sequence == 0 || Winded) return;
            if (world != null) direction = world.transform.InverseTransformDirection(direction);
            direction.y = 0f;
            int ax = 0, az = 0;
            if (direction.sqrMagnitude > 1e-12f)
            {
                direction /= Mathf.Max(Mathf.Abs(direction.x), Mathf.Abs(direction.z));
                ax = Mathf.RoundToInt(direction.x * AimScale); az = Mathf.RoundToInt(direction.z * AimScale);
            }
#if UNITY_WEBGL && !UNITY_EDITOR
            StaticVoidSessionBridge.Bash(name, sequence, ax, az);
#endif
        }

        /// A melee swing: the front-arc sweep with the drawn weapon. direction:
        /// the way the player faces in this scene's space (only its flat part
        /// counts). strafe: -1 strafing left, 1 right, 0 neither; kept for older
        /// servers, a current one ignores it. The server picks the side (R→L
        /// then L→R, alternating whatever the movement), the targets and where
        /// the blade stops; the
        /// confirmed swing arrives in SwingsChanged. It shares the action
        /// sequence with SendActionIntent.
        public void SendSwing(uint sequence, Vector3 direction, int strafe)
        {
            if (!bridgeConnected || sequence == 0 || Winded) return;
            if (world != null) direction = world.transform.InverseTransformDirection(direction);
            direction.y = 0f;
            int ax = 0, az = 0;
            if (direction.sqrMagnitude > 1e-12f)
            {
                direction /= Mathf.Max(Mathf.Abs(direction.x), Mathf.Abs(direction.z));
                ax = Mathf.RoundToInt(direction.x * AimScale); az = Mathf.RoundToInt(direction.z * AimScale);
            }
            strafe = Math.Sign(strafe);
#if UNITY_WEBGL && !UNITY_EDITOR
            StaticVoidSessionBridge.Swing(name, sequence, ax, az, strafe);
#endif
        }

        /// Telegraphed melee, one press: begin the drawn melee weapon's
        /// wind-up, after which the strike lands by itself; holding the button
        /// doesn't delay it, and letting go early neither cancels nor sets it
        /// off. A held button repeats by pressing again (StaticVoidMeleeHold
        /// says when). A press during a wind-up or the last
        /// swing's recovery buffers one next attack (one only: a further press
        /// is dropped), whose wind-up begins as soon as it may. direction and
        /// strafe are as for SendSwing; it shares the action sequence with
        /// SendActionIntent. The server's row arrives in AttacksChanged. A
        /// server from before wind-ups ignores it (a game swings with SendSwing
        /// there); one from before one-press melee holds it until
        /// SendReleaseAttack.
        public void SendWindUp(uint sequence, Vector3 direction, int strafe)
        {
            if (!bridgeConnected || sequence == 0 || Winded) return;
            Flat(direction, out var ax, out var az);
            strafe = Math.Sign(strafe);
#if UNITY_WEBGL && !UNITY_EDITOR
            StaticVoidSessionBridge.WindUp(name, sequence, ax, az, strafe);
#endif
            WindUpSent?.Invoke(sequence);
        }

        /// For a server from before one-press melee only: there the press
        /// holds its wind-up until this commits it. A current server ignores
        /// it (the press already committed the strike), and one from before
        /// wind-ups swings now (as SendSwing) with this sequence.
        public void SendReleaseAttack(uint sequence, Vector3 direction, int strafe)
        {
            if (!bridgeConnected) return;
            Flat(direction, out var ax, out var az);
            strafe = Math.Sign(strafe);
#if UNITY_WEBGL && !UNITY_EDITOR
            StaticVoidSessionBridge.ReleaseAttack(name, sequence, ax, az, strafe);
#endif
        }

        /// Drop a buffered press (focus or pointer-lock loss, a panel, a weapon
        /// change) so no stale press fires later. A wind-up already under way
        /// keeps its strike.
        public void SendCancelAttack()
        {
            if (!bridgeConnected) return;
#if UNITY_WEBGL && !UNITY_EDITOR
            StaticVoidSessionBridge.CancelAttack(name);
#endif
            CancelSent?.Invoke();
        }

        /// Raise or lower a blocking item (a shield) in the drawn kit, facing
        /// this way in this scene's space (only its flat part counts). The
        /// server refuses to raise it with nothing drawn that blocks, or while
        /// a hit reaction has broken the guard; the next item frame's stance
        /// shows the result. A game with melee blocking measures which
        /// strikes the shield takes from this facing (zero: none).
        public void SetBlocking(bool blocking, Vector3 facing)
        {
            if (!bridgeConnected || (blocking && Winded)) return;
            Flat(facing, out var ax, out var az);
#if UNITY_WEBGL && !UNITY_EDITOR
            StaticVoidSessionBridge.SetBlocking(name, blocking ? 1 : 0, ax, az);
#endif
        }

        /// Raise or lower with no facing: the shield blocks no strike.
        public void SetBlocking(bool blocking) => SetBlocking(blocking, Vector3.zero);

        /// The guard while a block input is held, called every frame: raises
        /// as the input goes down and lowers as it comes up, sends the facing
        /// again as the player turns, and asks again while it is held but the
        /// server shows it lowered (a hit reaction broke it, which the server
        /// refuses to undo until the reaction ends), so a held input raises
        /// the guard again once the player recovers.
        public void HoldGuard(bool held, Vector3 facing)
        {
            if (!bridgeConnected) return;
            facing.y = 0f;
            if (facing.sqrMagnitude > 1e-12f) facing.Normalize();
            var now = Time.unscaledTime;
            if (!held)
            {
                if (guardSent) { SetBlocking(false, Vector3.zero); guardSent = false; guardSentAt = now; }
                return;
            }
            // Sprinting lowered it; it goes up again after the recovery.
            if (Winded) { guardSent = false; return; }
            var turned = Vector3.Angle(facing, guardFacingSent) > GuardTurnDegrees && now - guardSentAt >= GuardTurnSeconds;
            var refused = !Blocking && now - guardSentAt >= GuardRetrySeconds;
            if (guardSent && !turned && !refused) return;
            SetBlocking(true, facing);
            guardSent = true; guardFacingSent = facing; guardSentAt = now;
        }

        const float GuardTurnDegrees = 6f, GuardTurnSeconds = 0.1f, GuardRetrySeconds = 0.25f;

        // A direction in this scene's space as the server's flat world axes,
        // the larger axis at AimScale.
        void Flat(Vector3 direction, out int ax, out int az)
        {
            if (world != null) direction = world.transform.InverseTransformDirection(direction);
            direction.y = 0f;
            ax = 0; az = 0;
            if (direction.sqrMagnitude <= 1e-12f) return;
            direction /= Mathf.Max(Mathf.Abs(direction.x), Mathf.Abs(direction.z));
            ax = Mathf.RoundToInt(direction.x * AimScale); az = Mathf.RoundToInt(direction.z * AimScale);
        }

        public void SendActionIntent(uint sequence, uint choice = 0)
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            if (bridgeConnected && sequence != 0 && (choice != 0 || !Winded)) StaticVoidSessionBridge.ActionIntent(name, sequence, choice);
#endif
        }

        /// Item requests. The server checks reach, slots and grip rules and does
        /// nothing when a request doesn't fit; the next item frame shows the result.
        public void PickUp(string itemId)
        {
            if (!bridgeConnected || !ValidItemId(itemId)) return;
#if UNITY_WEBGL && !UNITY_EDITOR
            StaticVoidSessionBridge.PickUp(name, itemId);
#endif
        }

        /// to: an armour slot, kit0.mainHand, kit0.offHand, kit1.mainHand,
        /// kit1.offHand, or pack:N for backpack cell N.
        public void MoveItem(string itemId, string to)
        {
            if (!bridgeConnected || !ValidItemId(itemId) || string.IsNullOrEmpty(to) || to.Length > 64) return;
#if UNITY_WEBGL && !UNITY_EDITOR
            StaticVoidSessionBridge.MoveItem(name, itemId, to);
#endif
        }

        public void DropItem(string itemId)
        {
            if (!bridgeConnected || !ValidItemId(itemId)) return;
#if UNITY_WEBGL && !UNITY_EDITOR
            StaticVoidSessionBridge.DropItem(name, itemId);
#endif
        }

        /// Select weapon kit 0 or 1; what is in it becomes active.
        public void SetKit(int kit)
        {
            if (!bridgeConnected || (kit != 0 && kit != 1)) return;
#if UNITY_WEBGL && !UNITY_EDITOR
            StaticVoidSessionBridge.SetKit(name, kit);
#endif
        }

        public void SetDrawn(bool drawn)
        {
            if (!bridgeConnected) return;
#if UNITY_WEBGL && !UNITY_EDITOR
            StaticVoidSessionBridge.SetDrawn(name, drawn ? 1 : 0);
#endif
        }

        /// Hold the active kit's versatile weapon in two hands (off hand empty) or one.
        public void SetGrip(bool twoHanded)
        {
            if (!bridgeConnected) return;
#if UNITY_WEBGL && !UNITY_EDITOR
            StaticVoidSessionBridge.SetGrip(name, twoHanded ? 1 : 0);
#endif
        }

        internal static bool ValidItemId(string id)
        {
            if (string.IsNullOrEmpty(id) || id.Length > 20 || id[0] == '0') return false;
            foreach (var c in id) if (c < '0' || c > '9') return false;
            return true;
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
            Probes.Forget(Probe.NetConnect);
            Probes.Forget(Probe.NetJoin);
            Probes.Forget(Probe.NetFirstWindow);
            bridgeConnected = false;
            state.MarkDisconnected();
            motion = null;
            MotionVersion++;
            ClearNpcs();
            if (items != null) { items = null; ItemsChanged?.Invoke(new StaticVoidItemsFrame()); }
            ClearShots();
            ClearHits();
            ClearSwings();
            ClearBlocks();
            ClearTowns();
            ClearTrade();
            ClearStrikes();
            ClearAttacks();
            ClearGear();
            Blows.Clear();
            ClearUses();
            guardSent = false;
            sprint = default(StaticVoidSprintRule);
            skills = null;
            wallrun = default(StaticVoidWallrunRule);
            feather = default(StaticVoidFeatherRule);
            fall = default(StaticVoidFallRule);
            loads = false;
            loading = default(StaticVoidLoading);
            loadAskedUntil = loadCoolsUntil = 0;
            ClearRidables();
            if (world != null) world.ClearWorld(string.Empty);
            StateChanged?.Invoke(new StaticVoidRoomSnapshot { players = state.Players });
        }

        // Called by the WebGL bridge through Unity SendMessage.
        public void StaticVoidSession_OnConnected(string payload)
        {
            var info = JsonUtility.FromJson<StaticVoidConnectionInfo>(payload);
            state.MarkConnected(info == null ? string.Empty : info.identity);
            bridgeConnected = true;
            Probes.Finish(Probe.NetConnect);
            JoinRoom(roomId);
        }

        public void StaticVoidSession_OnSnapshot(string payload)
        {
            var snapshot = JsonUtility.FromJson<StaticVoidRoomSnapshot>(payload);
            if (!state.Apply(snapshot)) return;
            Probes.Finish(Probe.NetJoin);
            StateChanged?.Invoke(snapshot);
        }

        public void StaticVoidSession_OnMotion(string payload)
        {
            ApplyMotion(JsonUtility.FromJson<StaticVoidMotionFrame>(payload));
        }

        internal void ApplyMotion(StaticVoidMotionFrame frame)
        {
            if (!bridgeConnected || frame == null || string.IsNullOrEmpty(frame.roomId) || frame.roomId != roomId) return;
            if (frame.rows == null) frame.rows = Array.Empty<StaticVoidMotionState>();
            motion = frame;
            MotionVersion++;
            MotionChanged?.Invoke(frame);
        }

        public void StaticVoidSession_OnNpcs(string payload)
        {
            ApplyNpcs(JsonUtility.FromJson<StaticVoidNpcFrame>(payload));
        }

        internal void ApplyNpcs(StaticVoidNpcFrame frame)
        {
            if (!bridgeConnected || frame == null || string.IsNullOrEmpty(frame.roomId) || frame.roomId != roomId) return;
            if (frame.rows == null) frame.rows = Array.Empty<StaticVoidNpcState>();
            npcs = frame;
            NpcsChanged?.Invoke(frame);
        }

        private void ClearNpcs()
        {
            if (npcs == null) return;
            npcs = null;
            NpcsChanged?.Invoke(new StaticVoidNpcFrame { roomId = roomId, rows = Array.Empty<StaticVoidNpcState>() });
        }

        public void StaticVoidSession_OnItems(string payload)
        {
            ApplyItems(JsonUtility.FromJson<StaticVoidItemsFrame>(payload));
        }

        internal void ApplyItems(StaticVoidItemsFrame frame)
        {
            if (!bridgeConnected || frame == null || string.IsNullOrEmpty(frame.roomId) || frame.roomId != roomId) return;
            if (frame.items == null) frame.items = Array.Empty<StaticVoidItemState>();
            if (frame.stances == null) frame.stances = Array.Empty<StaticVoidStanceState>();
            items = frame;
            ItemsChanged?.Invoke(frame);
        }

        public void StaticVoidSession_OnShots(string payload)
        {
            ApplyShots(JsonUtility.FromJson<StaticVoidShotFrame>(payload));
        }

        internal void ApplyShots(StaticVoidShotFrame frame)
        {
            if (!bridgeConnected || frame == null || string.IsNullOrEmpty(frame.roomId) || frame.roomId != roomId) return;
            if (frame.rows == null) frame.rows = Array.Empty<StaticVoidShotState>();
            shots = frame.rows;
            ShotsChanged?.Invoke(frame);
        }

        private void ClearShots()
        {
            if (shots.Length == 0) return;
            shots = Array.Empty<StaticVoidShotState>();
            ShotsChanged?.Invoke(new StaticVoidShotFrame { roomId = roomId, rows = shots });
        }

        public void StaticVoidSession_OnHits(string payload)
        {
            ApplyHits(JsonUtility.FromJson<StaticVoidHitFrame>(payload));
        }

        internal void ApplyHits(StaticVoidHitFrame frame)
        {
            if (!bridgeConnected || frame == null || string.IsNullOrEmpty(frame.roomId) || frame.roomId != roomId) return;
            if (frame.rows == null) frame.rows = Array.Empty<StaticVoidHitState>();
            hits = frame.rows;
            NoteOwnReaction(frame);
            HitsChanged?.Invoke(frame);
        }

        // A new reaction on this player (not a room's first frame, whose rows
        // may be over): a knockdown starts its window, anything else ends it.
        private void NoteOwnReaction(StaticVoidHitFrame frame)
        {
            bool found = false;
            StaticVoidHitState mine = default(StaticVoidHitState);
            foreach (var row in frame.rows)
                if (row.target == "player" && !string.IsNullOrEmpty(row.who) && row.who == Identity) { mine = row; found = true; break; }
            if (!found) { localHitKnown = false; KnockedDownUntil = float.NegativeInfinity; return; }
            bool fresh = !frame.initial && (!localHitKnown || mine.seq != localHitSeq);
            localHitKnown = true;
            localHitSeq = mine.seq;
            if (!fresh) return;
            if (mine.state == "knockdown")
            {
                KnockedDownUntil = Time.time + (float)(mine.duration / 1e6);
                KnockdownVersion++;
            }
            else KnockedDownUntil = float.NegativeInfinity;
        }

        public void StaticVoidSession_OnSwings(string payload)
        {
            ApplySwings(JsonUtility.FromJson<StaticVoidSwingFrame>(payload));
        }

        internal void ApplySwings(StaticVoidSwingFrame frame)
        {
            if (!bridgeConnected || frame == null || string.IsNullOrEmpty(frame.roomId) || frame.roomId != roomId) return;
            if (frame.rows == null) frame.rows = Array.Empty<StaticVoidSwing>();
            swings = frame.rows;
            SwingsChanged?.Invoke(frame);
        }

        public void StaticVoidSession_OnBlocks(string payload)
        {
            ApplyBlocks(JsonUtility.FromJson<StaticVoidBlockFrame>(payload));
        }

        internal void ApplyBlocks(StaticVoidBlockFrame frame)
        {
            if (!bridgeConnected || frame == null || string.IsNullOrEmpty(frame.roomId) || frame.roomId != roomId) return;
            if (frame.rows == null) frame.rows = Array.Empty<StaticVoidBlock>();
            blocks = frame.rows;
            BlocksChanged?.Invoke(frame);
        }

        public void StaticVoidSession_OnStrikes(string payload)
        {
            ApplyStrikes(JsonUtility.FromJson<StaticVoidStrikeFrame>(payload));
        }

        internal void ApplyStrikes(StaticVoidStrikeFrame frame)
        {
            if (!bridgeConnected || frame == null || string.IsNullOrEmpty(frame.roomId) || frame.roomId != roomId) return;
            if (frame.rows == null) frame.rows = Array.Empty<StaticVoidStrike>();
            strikes = frame.rows;
            StrikesChanged?.Invoke(frame);
        }

        public void StaticVoidSession_OnMeleeTimings(string payload)
        {
            ApplyMeleeTimings(JsonUtility.FromJson<StaticVoidMeleeTimingFrame>(payload));
        }

        internal void ApplyMeleeTimings(StaticVoidMeleeTimingFrame frame)
        {
            if (!bridgeConnected || frame == null) return;
            meleeTimings = frame.rows ?? Array.Empty<StaticVoidMeleeTiming>();
            MeleeTimingsChanged?.Invoke(frame);
        }

        public void StaticVoidSession_OnSprint(string payload)
        {
            ApplySprint(JsonUtility.FromJson<StaticVoidSprintFrame>(payload));
        }

        internal void ApplySprint(StaticVoidSprintFrame frame)
        {
            if (!bridgeConnected || frame == null) return;
            sprint = frame.rows != null && frame.rows.Length > 0 ? frame.rows[0] : default(StaticVoidSprintRule);
            skills = CanSprint && sprint.builds
                ? new SprintSkills { Sprint = sprint.sprint, Acceleration = sprint.acceleration, Juke = sprint.juke, TurnRate = sprint.turnRate } : null;
        }

        public void StaticVoidSession_OnWallrun(string payload)
        {
            ApplyWallrun(JsonUtility.FromJson<StaticVoidWallrunFrame>(payload));
        }

        internal void ApplyWallrun(StaticVoidWallrunFrame frame)
        {
            if (!bridgeConnected || frame == null) return;
            wallrun = frame.rows != null && frame.rows.Length > 0 ? frame.rows[0] : default(StaticVoidWallrunRule);
        }

        public void StaticVoidSession_OnFeather(string payload)
        {
            ApplyFeather(JsonUtility.FromJson<StaticVoidFeatherFrame>(payload));
        }

        public void StaticVoidSession_OnRidables(string payload)
        {
            ApplyRidables(JsonUtility.FromJson<StaticVoidRidableFrame>(payload));
        }

        internal void ApplyRidables(StaticVoidRidableFrame frame)
        {
            if (!bridgeConnected || frame == null) return;
            ridables = frame.rows ?? Array.Empty<StaticVoidRidable>();
            ridableKinds.Clear();
            riders.Clear();
            foreach (var kind in frame.kinds ?? Array.Empty<StaticVoidRidableKind>())
                if (!string.IsNullOrEmpty(kind.kind)) ridableKinds[kind.kind] = kind;
            for (int i = 0; i < ridables.Length; i++)
                if (!string.IsNullOrEmpty(ridables[i].rider)) riders[ridables[i].rider] = i;
            RidablesChanged?.Invoke(frame);
        }

        private void ClearRidables()
        {
            if (ridables.Length == 0 && ridableKinds.Count == 0) return;
            ridables = Array.Empty<StaticVoidRidable>();
            ridableKinds.Clear();
            riders.Clear();
            RidablesChanged?.Invoke(new StaticVoidRidableFrame { roomId = RoomId, kinds = Array.Empty<StaticVoidRidableKind>(), rows = ridables });
        }

        internal void ApplyFeather(StaticVoidFeatherFrame frame)
        {
            if (!bridgeConnected || frame == null) return;
            feather = frame.rows != null && frame.rows.Length > 0 ? frame.rows[0] : default(StaticVoidFeatherRule);
        }

        public void StaticVoidSession_OnFall(string payload)
        {
            ApplyFall(JsonUtility.FromJson<StaticVoidFallFrame>(payload));
        }

        internal void ApplyFall(StaticVoidFallFrame frame)
        {
            if (!bridgeConnected || frame == null) return;
            fall = frame.rows != null && frame.rows.Length > 0 ? frame.rows[0] : default(StaticVoidFallRule);
        }

        public void StaticVoidSession_OnLoading(string payload)
        {
            ApplyLoading(JsonUtility.FromJson<StaticVoidLoadingFrame>(payload));
        }

        internal void ApplyLoading(StaticVoidLoadingFrame frame)
        {
            if (!bridgeConnected || frame == null) return;
            var had = loads ? loading.weapon : null;
            loads = frame.rows != null && frame.rows.Length > 0;
            loading = loads ? frame.rows[0] : default(StaticVoidLoading);
            // The server's answer to the press, or another weapon altogether.
            if (loading.loading || loading.loaded || loading.weapon != had) loadAskedUntil = 0;
        }

        /// This player's distant land, whenever it changes (DistantLand draws
        /// it). A world with none, and a server from before it, send none.
        public event Action<StaticVoidLandFrame> LandChanged;

        public void StaticVoidSession_OnLand(string payload)
        {
            ApplyLand(JsonUtility.FromJson<StaticVoidLandFrame>(payload));
        }

        internal void ApplyLand(StaticVoidLandFrame frame)
        {
            if (!bridgeConnected || frame == null) return;
            if (frame.keys == null) frame.keys = Array.Empty<string>();
            if (frame.add == null) frame.add = Array.Empty<StaticVoidLandTile>();
            LandChanged?.Invoke(frame);
        }

        /// What stands of the towns in this player's distant view, whenever that
        /// changes (DistantWorks draws it).
        public event Action<StaticVoidFarWorksFrame> DistantWorksChanged;

        public void StaticVoidSession_OnDistantWorks(string payload)
        {
            ApplyDistantWorks(JsonUtility.FromJson<StaticVoidFarWorksFrame>(payload));
        }

        internal void ApplyDistantWorks(StaticVoidFarWorksFrame frame)
        {
            if (!bridgeConnected || frame == null) return;
            if (frame.keys == null) frame.keys = Array.Empty<string>();
            if (frame.add == null) frame.add = Array.Empty<StaticVoidFarWorkRow>();
            DistantWorksChanged?.Invoke(frame);
        }

        /// The towns of this room as they are doing, whenever that changes. None
        /// in a world without them or from a server from before them.
        public event Action<IReadOnlyList<StaticVoidTown>> TownsChanged;
        public IReadOnlyList<StaticVoidTown> Towns => towns;
        private StaticVoidTown[] towns = Array.Empty<StaticVoidTown>();

        public void StaticVoidSession_OnTowns(string payload)
        {
            ApplyTowns(JsonUtility.FromJson<StaticVoidTownsFrame>(payload));
        }

        internal void ApplyTowns(StaticVoidTownsFrame frame)
        {
            if (!bridgeConnected || frame == null) return;
            if (world != null) world.ApplyTowns(frame);
            towns = frame.towns ?? Array.Empty<StaticVoidTown>();
            TownsChanged?.Invoke(towns);
        }

        /// What this player could buy and sell with whoever they are dealing
        /// with (SendTradeWith), whenever that changes: a deal, a price, what
        /// they carry. Empty while they deal with nobody.
        public event Action<IReadOnlyList<StaticVoidTradeLine>> TradeChanged;
        public IReadOnlyList<StaticVoidTradeLine> Trade => trade;
        private StaticVoidTradeLine[] trade = Array.Empty<StaticVoidTradeLine>();

        public void StaticVoidSession_OnTrade(string payload)
        {
            ApplyTrade(JsonUtility.FromJson<StaticVoidTradeFrame>(payload));
        }

        internal void ApplyTrade(StaticVoidTradeFrame frame)
        {
            if (!bridgeConnected || frame == null) return;
            trade = frame.lines ?? Array.Empty<StaticVoidTradeLine>();
            TradeChanged?.Invoke(trade);
        }

        private void ClearTrade()
        {
            if (trade.Length == 0) return;
            trade = Array.Empty<StaticVoidTradeLine>();
            TradeChanged?.Invoke(trade);
        }

        /// How far to draw distant land, in cells; 0 is off. The server rounds
        /// it to what the world has and answers with a LandChanged.
        public void SetViewDistance(int cells)
        {
            if (!bridgeConnected || cells < 0) return;
#if UNITY_WEBGL && !UNITY_EDITOR
            StaticVoidSessionBridge.SetViewDistance(name, cells);
#endif
        }

        public void StaticVoidSession_OnAttacks(string payload)
        {
            ApplyAttacks(JsonUtility.FromJson<StaticVoidAttackFrame>(payload));
        }

        internal void ApplyAttacks(StaticVoidAttackFrame frame)
        {
            if (!bridgeConnected || frame == null || string.IsNullOrEmpty(frame.roomId) || frame.roomId != roomId) return;
            if (frame.rows == null) frame.rows = Array.Empty<StaticVoidAttack>();
            attacks = frame.rows;
            AttacksSeen = true;
            AttacksChanged?.Invoke(frame);
        }

        public void StaticVoidSession_OnGear(string payload)
        {
            ApplyGear(JsonUtility.FromJson<StaticVoidGearFrame>(payload));
        }

        internal void ApplyGear(StaticVoidGearFrame frame)
        {
            if (!bridgeConnected || frame == null || string.IsNullOrEmpty(frame.roomId) || frame.roomId != roomId) return;
            if (frame.rows == null) frame.rows = Array.Empty<StaticVoidGear>();
            gear = frame.rows;
            GearChanged?.Invoke(frame);
        }

        private void ClearGear()
        {
            if (gear.Length == 0) return;
            gear = Array.Empty<StaticVoidGear>();
            GearChanged?.Invoke(new StaticVoidGearFrame { roomId = roomId, rows = gear, initial = true });
        }

        public void StaticVoidSession_OnBlows(string payload)
        {
            ApplyBlows(JsonUtility.FromJson<StaticVoidBlowFrame>(payload));
        }

        internal void ApplyBlows(StaticVoidBlowFrame frame)
        {
            if (!bridgeConnected || frame == null || string.IsNullOrEmpty(frame.roomId) || frame.roomId != roomId) return;
            Blows.Frame(frame, Identity);
        }

        public void StaticVoidSession_OnCharges(string payload)
        {
            ApplyCharges(JsonUtility.FromJson<StaticVoidChargesFrame>(payload));
        }

        internal void ApplyCharges(StaticVoidChargesFrame frame)
        {
            if (!bridgeConnected || frame == null || string.IsNullOrEmpty(frame.roomId) || frame.roomId != roomId) return;
            if (frame.rows == null) frame.rows = Array.Empty<StaticVoidItemCharge>();
            charges = frame.rows;
            ChargesChanged?.Invoke(frame);
        }

        public void StaticVoidSession_OnUseAnswer(string payload)
        {
            ApplyUseAnswer(JsonUtility.FromJson<StaticVoidUseAnswer>(payload));
        }

        internal void ApplyUseAnswer(StaticVoidUseAnswer answer)
        {
            if (!bridgeConnected || answer == null || string.IsNullOrEmpty(answer.roomId) || answer.roomId != roomId) return;
            useAnswer = answer;
            UseAnsweredAt = Time.realtimeSinceStartupAsDouble;
            UseAnswered?.Invoke(answer);
        }

        public void StaticVoidSession_OnUses(string payload)
        {
            ApplyUses(JsonUtility.FromJson<StaticVoidUseFrame>(payload));
        }

        internal void ApplyUses(StaticVoidUseFrame frame)
        {
            if (!bridgeConnected || frame == null || string.IsNullOrEmpty(frame.roomId) || frame.roomId != roomId) return;
            if (frame.rows == null) frame.rows = Array.Empty<StaticVoidUse>();
            uses = frame.rows;
            UsesChanged?.Invoke(frame);
        }

        public void StaticVoidSession_OnLikenesses(string payload)
        {
            ApplyLikenesses(JsonUtility.FromJson<StaticVoidLikenessesFrame>(payload));
        }

        internal void ApplyLikenesses(StaticVoidLikenessesFrame frame)
        {
            if (!bridgeConnected || frame == null || string.IsNullOrEmpty(frame.roomId) || frame.roomId != roomId) return;
            if (frame.rows == null) frame.rows = Array.Empty<StaticVoidLikeness>();
            likenesses = frame.rows;
            LikenessesChanged?.Invoke(frame);
        }

        public void StaticVoidSession_OnConditions(string payload)
        {
            ApplyConditions(JsonUtility.FromJson<StaticVoidConditionsFrame>(payload));
        }

        internal void ApplyConditions(StaticVoidConditionsFrame frame)
        {
            if (!bridgeConnected || frame == null || string.IsNullOrEmpty(frame.roomId) || frame.roomId != roomId) return;
            if (frame.rows == null) frame.rows = Array.Empty<StaticVoidCondition>();
            conditions = frame.rows;
            mine.Clear();
            foreach (var c in conditions)
            {
                if (string.IsNullOrEmpty(c.@is) || c.who != "player:" + Identity) continue;
                mine[c.@is] = c.until <= 0 || mine.TryGetValue(c.@is, out var had) && had <= 0 ? 0 : c.until;
            }
            ConditionsChanged?.Invoke(frame);
        }

        public void StaticVoidSession_OnTraps(string payload)
        {
            ApplyTraps(JsonUtility.FromJson<StaticVoidTrapsFrame>(payload));
        }

        internal void ApplyTraps(StaticVoidTrapsFrame frame)
        {
            if (!bridgeConnected || frame == null || string.IsNullOrEmpty(frame.roomId) || frame.roomId != roomId) return;
            if (frame.rows == null) frame.rows = Array.Empty<StaticVoidTrap>();
            traps = frame.rows;
            TrapsChanged?.Invoke(frame);
        }

        public void StaticVoidSession_OnFields(string payload)
        {
            ApplyFields(JsonUtility.FromJson<StaticVoidFieldsFrame>(payload));
        }

        internal void ApplyFields(StaticVoidFieldsFrame frame)
        {
            if (!bridgeConnected || frame == null || string.IsNullOrEmpty(frame.roomId) || frame.roomId != roomId) return;
            if (frame.rows == null) frame.rows = Array.Empty<StaticVoidField>();
            fields = frame.rows;
            FieldsChanged?.Invoke(frame);
        }

        public void StaticVoidSession_OnTies(string payload)
        {
            ApplyTies(JsonUtility.FromJson<StaticVoidTiesFrame>(payload));
        }

        internal void ApplyTies(StaticVoidTiesFrame frame)
        {
            if (!bridgeConnected || frame == null || string.IsNullOrEmpty(frame.roomId) || frame.roomId != roomId) return;
            if (frame.rows == null) frame.rows = Array.Empty<StaticVoidTie>();
            ties = frame.rows;
            TiesChanged?.Invoke(frame);
        }

        // Everything about usable items: the next room says its own again.
        private void ClearUses()
        {
            charges = Array.Empty<StaticVoidItemCharge>();
            useAnswer = null;
            UseAnsweredAt = 0;
            mine.Clear();
            ChargesChanged?.Invoke(null);
            UseAnswered?.Invoke(null);
            if (uses.Length > 0)
            {
                uses = Array.Empty<StaticVoidUse>();
                UsesChanged?.Invoke(new StaticVoidUseFrame { roomId = roomId, rows = uses, initial = true });
            }
            if (likenesses.Length > 0)
            {
                likenesses = Array.Empty<StaticVoidLikeness>();
                LikenessesChanged?.Invoke(new StaticVoidLikenessesFrame { roomId = roomId, rows = likenesses });
            }
            if (conditions.Length > 0)
            {
                conditions = Array.Empty<StaticVoidCondition>();
                ConditionsChanged?.Invoke(new StaticVoidConditionsFrame { roomId = roomId, rows = conditions });
            }
            if (traps.Length > 0)
            {
                traps = Array.Empty<StaticVoidTrap>();
                TrapsChanged?.Invoke(new StaticVoidTrapsFrame { roomId = roomId, rows = traps });
            }
            if (fields.Length > 0)
            {
                fields = Array.Empty<StaticVoidField>();
                FieldsChanged?.Invoke(new StaticVoidFieldsFrame { roomId = roomId, rows = fields });
            }
            if (ties.Length > 0)
            {
                ties = Array.Empty<StaticVoidTie>();
                TiesChanged?.Invoke(new StaticVoidTiesFrame { roomId = roomId, rows = ties });
            }
        }

        private void ClearAttacks()
        {
            AttacksSeen = false;
            if (attacks.Length == 0) return;
            attacks = Array.Empty<StaticVoidAttack>();
            AttacksChanged?.Invoke(new StaticVoidAttackFrame { roomId = roomId, rows = attacks, initial = true });
        }

        private void ClearStrikes()
        {
            if (strikes.Length == 0) return;
            strikes = Array.Empty<StaticVoidStrike>();
            StrikesChanged?.Invoke(new StaticVoidStrikeFrame { roomId = roomId, rows = strikes, initial = true });
        }

        private void ClearTowns()
        {
            if (towns.Length == 0) return;
            towns = Array.Empty<StaticVoidTown>();
            TownsChanged?.Invoke(towns);
        }

        private void ClearBlocks()
        {
            if (blocks.Length == 0) return;
            blocks = Array.Empty<StaticVoidBlock>();
            BlocksChanged?.Invoke(new StaticVoidBlockFrame { roomId = roomId, rows = blocks, initial = true });
        }

        private void ClearSwings()
        {
            if (swings.Length == 0) return;
            swings = Array.Empty<StaticVoidSwing>();
            SwingsChanged?.Invoke(new StaticVoidSwingFrame { roomId = roomId, rows = swings, initial = true });
        }

        private void ClearHits()
        {
            localHitKnown = false;
            KnockedDownUntil = float.NegativeInfinity;
            if (hits.Length == 0) return;
            hits = Array.Empty<StaticVoidHitState>();
            HitsChanged?.Invoke(new StaticVoidHitFrame { roomId = roomId, rows = hits, initial = true });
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
            [DllImport("__Internal", EntryPoint = "StaticVoidSession_Walk")] internal static extern void Walk(string gameObject, uint sequence, int mx, int mz);
            [DllImport("__Internal", EntryPoint = "StaticVoidSession_Step")] internal static extern void Step(string gameObject, uint sequence, int mx, int mz, int act);
            [DllImport("__Internal", EntryPoint = "StaticVoidSession_ActionIntent")] internal static extern void ActionIntent(string gameObject, uint sequence, uint choice);
            [DllImport("__Internal", EntryPoint = "StaticVoidSession_PickUp")] internal static extern void PickUp(string gameObject, string itemId);
            [DllImport("__Internal", EntryPoint = "StaticVoidSession_MoveItem")] internal static extern void MoveItem(string gameObject, string itemId, string to);
            [DllImport("__Internal", EntryPoint = "StaticVoidSession_DropItem")] internal static extern void DropItem(string gameObject, string itemId);
            [DllImport("__Internal", EntryPoint = "StaticVoidSession_SetKit")] internal static extern void SetKit(string gameObject, int kit);
            [DllImport("__Internal", EntryPoint = "StaticVoidSession_SetViewDistance")] internal static extern void SetViewDistance(string gameObject, int cells);
            [DllImport("__Internal", EntryPoint = "StaticVoidSession_SetDrawn")] internal static extern void SetDrawn(string gameObject, int drawn);
            [DllImport("__Internal", EntryPoint = "StaticVoidSession_SetGrip")] internal static extern void SetGrip(string gameObject, int twoHanded);
            [DllImport("__Internal", EntryPoint = "StaticVoidSession_Shoot")] internal static extern void Shoot(string gameObject, uint sequence, int ax, int ay, int az);
            [DllImport("__Internal", EntryPoint = "StaticVoidSession_Use")] internal static extern void Use(string gameObject, uint sequence, int slot, string item, int ax, int ay, int az);
            [DllImport("__Internal", EntryPoint = "StaticVoidSession_Mount")] internal static extern void Mount(string gameObject, uint sequence, string ridable);
            [DllImport("__Internal", EntryPoint = "StaticVoidSession_Dismount")] internal static extern void Dismount(string gameObject, uint sequence);
            [DllImport("__Internal", EntryPoint = "StaticVoidSession_Bash")] internal static extern void Bash(string gameObject, uint sequence, int ax, int az);
            [DllImport("__Internal", EntryPoint = "StaticVoidSession_Gather")] internal static extern void Gather(string gameObject, uint sequence, int ax, int az);
            [DllImport("__Internal", EntryPoint = "StaticVoidSession_TradeWith")] internal static extern void TradeWith(string gameObject, uint sequence, string trader);
            [DllImport("__Internal", EntryPoint = "StaticVoidSession_Trade")] internal static extern void Trade(string gameObject, uint sequence, string what, string side, uint n, uint gold);
            [DllImport("__Internal", EntryPoint = "StaticVoidSession_SetBlocking")] internal static extern void SetBlocking(string gameObject, int blocking, int ax, int az);
            [DllImport("__Internal", EntryPoint = "StaticVoidSession_Swing")] internal static extern void Swing(string gameObject, uint sequence, int ax, int az, int strafe);
            [DllImport("__Internal", EntryPoint = "StaticVoidSession_WindUp")] internal static extern void WindUp(string gameObject, uint sequence, int ax, int az, int strafe);
            [DllImport("__Internal", EntryPoint = "StaticVoidSession_ReleaseAttack")] internal static extern void ReleaseAttack(string gameObject, uint sequence, int ax, int az, int strafe);
            [DllImport("__Internal", EntryPoint = "StaticVoidSession_CancelAttack")] internal static extern void CancelAttack(string gameObject);
            [DllImport("__Internal", EntryPoint = "StaticVoidSession_Disconnect")] internal static extern void Disconnect(string gameObject);
#else
            internal static void Connect(string gameObject, string uri, string database, string pageTemplate) { }
            internal static void JoinRoom(string gameObject, string room) { }
            internal static void MoveIntent(string gameObject, int dx, int dy) { }
            internal static void Walk(string gameObject, uint sequence, int mx, int mz) { }
            internal static void Step(string gameObject, uint sequence, int mx, int mz, int act) { }
            internal static void ActionIntent(string gameObject, uint sequence, uint choice) { }
            internal static void PickUp(string gameObject, string itemId) { }
            internal static void MoveItem(string gameObject, string itemId, string to) { }
            internal static void DropItem(string gameObject, string itemId) { }
            internal static void SetKit(string gameObject, int kit) { }
            internal static void SetViewDistance(string gameObject, int cells) { }
            internal static void SetDrawn(string gameObject, int drawn) { }
            internal static void SetGrip(string gameObject, int twoHanded) { }
            internal static void Shoot(string gameObject, uint sequence, int ax, int ay, int az) { }
            internal static void Use(string gameObject, uint sequence, int slot, string item, int ax, int ay, int az) { }
            internal static void Mount(string gameObject, uint sequence, string ridable) { }
            internal static void Dismount(string gameObject, uint sequence) { }
            internal static void Bash(string gameObject, uint sequence, int ax, int az) { }
            internal static void Gather(string gameObject, uint sequence, int ax, int az) { }
            internal static void TradeWith(string gameObject, uint sequence, string trader) { }
            internal static void Trade(string gameObject, uint sequence, string what, string side, uint n, uint gold) { }
            internal static void SetBlocking(string gameObject, int blocking, int ax, int az) { }
            internal static void Swing(string gameObject, uint sequence, int ax, int az, int strafe) { }
            internal static void WindUp(string gameObject, uint sequence, int ax, int az, int strafe) { }
            internal static void ReleaseAttack(string gameObject, uint sequence, int ax, int az, int strafe) { }
            internal static void CancelAttack(string gameObject) { }
            internal static void Disconnect(string gameObject) { }
#endif
        }
    }

    /// Displays the server's sender-scoped rows as capsules (or, through
    /// CreateAvatar, a game's characters) standing on the
    /// streamed ground. It is inert until a StaticVoidRoomSession receives an
    /// authoritative snapshot. One world cell is one Unity unit. Players the
    /// server reports between cells (motion rows) glide between those reports a
    /// little behind real time; the local player is left to
    /// StaticVoidFirstPerson once it walks.
    public sealed class StaticVoidReplicatedMovement : MonoBehaviour
    {
        public StaticVoidRoomSession session;
        public Transform localPlayer;
        public StreamedWorld world;
        public float eyeHeight = 1.6f;
        public float avatarHeight = 1f;
        /// How far behind the newest motion row other players are drawn, so
        /// there are two rows to move between.
        public float interpolationDelay = .1f;
        /// Optional: draws a player ("player"), the room's creature
        /// ("creature") or a spawned NPC ("npc:" and its creature name, keyed
        /// by its spawn) instead of a capsule. It gets the kind, the identity or
        /// room id, and how far above the ground the object will be placed;
        /// null keeps the capsule. While set, a defeated creature stays shown
        /// (StaticVoidCharacters plays its death) instead of vanishing.
        public static Func<string, string, float, GameObject> CreateAvatar;
        private readonly Dictionary<string, GameObject> avatars = new Dictionary<string, GameObject>();
        private readonly Dictionary<string, GameObject> creatures = new Dictionary<string, GameObject>();
        private readonly Dictionary<string, GameObject> npcs = new Dictionary<string, GameObject>();
        private readonly Dictionary<string, StaticVoidNpcState> npcCells = new Dictionary<string, StaticVoidNpcState>();
        // NPCs a game drew itself (CreateAvatar): placed like players, not scaled.
        private readonly HashSet<string> npcRigs = new HashSet<string>();
        /// Spawned NPCs are tinted by stance until a game draws its own.
        public Color friendlyColor = new Color(.35f, .78f, .32f, 1f);
        public Color neutralColor = new Color(.93f, .78f, .25f, 1f);
        public Color hostileColor = new Color(.86f, .27f, .22f, 1f);
        public float npcHeight = .8f;
        /// Optional: whether one rig draws an NPC of this creature name and a
        /// ridable of this kind together (CreateAvatar gets NpcKinds.Together).
        /// Otherwise each is drawn, the rider's head at the kind's tall.
        public static Func<string, string, bool> DrawsTogether;
        // Ridables by key (CreateAvatar's kind "ridable:" and its name), and the
        // NPCs drawn as one with theirs, by what each is drawn as.
        private readonly Dictionary<string, GameObject> ridables = new Dictionary<string, GameObject>();
        private readonly Dictionary<string, List<Sample>> ridableSamples = new Dictionary<string, List<Sample>>();
        private readonly HashSet<string> ridableRigs = new HashSet<string>();
        private readonly Dictionary<string, string> npcShapes = new Dictionary<string, string>();
        public Color ridableColor = new Color(.55f, .42f, .3f, 1f);
        private struct Sample { public float time; public double x, z, y; public uint jump; }
        private readonly Dictionary<string, List<Sample>> samples = new Dictionary<string, List<Sample>>();
        // The same for the NPCs that walk (StaticVoidNpcState.walks).
        private readonly Dictionary<string, List<Sample>> npcSamples = new Dictionary<string, List<Sample>>();
        private readonly Dictionary<string, List<Sample>> creatureSamples = new Dictionary<string, List<Sample>>();
        private const int KeptSamples = 8;

        private void OnEnable()
        {
            if (session == null) return;
            session.StateChanged += ApplySnapshot;
            session.MotionChanged += ApplyMotion;
            session.NpcsChanged += ApplyNpcs;
            session.RidablesChanged += ApplyRidables;
        }

        private void OnDisable()
        {
            if (session == null) return;
            session.StateChanged -= ApplySnapshot;
            session.MotionChanged -= ApplyMotion;
            session.NpcsChanged -= ApplyNpcs;
            session.RidablesChanged -= ApplyRidables;
            ridableSamples.Clear();
            samples.Clear();
            npcSamples.Clear();
            creatureSamples.Clear();
        }

        private bool Local(string identity) => identity == session.Identity;

        /// The capsule drawn for another player, for attaching what they hold.
        public bool TryAvatar(string identity, out Transform avatar)
        {
            avatar = null;
            if (string.IsNullOrEmpty(identity) || !avatars.TryGetValue(identity, out var shown) || shown == null) return false;
            avatar = shown.transform;
            return true;
        }

        private void ApplyMotion(StaticVoidMotionFrame frame)
        {
            var now = Time.time;
            var present = new HashSet<string>();
            foreach (var row in frame.rows)
            {
                if (string.IsNullOrEmpty(row.identity) || Local(row.identity)) continue;
                present.Add(row.identity);
                Keep(samples, row.identity, now, row.x, row.z, row.y, row.jump);
            }
            Forget(samples, present);
        }

        // Where a character, player or NPC, was reported to be, and when.
        private void Keep(Dictionary<string, List<Sample>> of, string key, float now, double x, double z, double y, uint jump)
        {
            if (!of.TryGetValue(key, out var list)) of.Add(key, list = new List<Sample>());
            if (list.Count > 0)
            {
                var last = list[list.Count - 1];
                if (last.jump != jump) list.Clear();
                else if (last.x == x && last.z == z && last.y == y) return;
                // Starting off after standing still: begin from rest one
                // tick ago, not from when it stopped.
                else if (now - last.time > interpolationDelay)
                    list.Add(new Sample { time = now - (float)StaticVoidWalk.TickSeconds, x = last.x, z = last.z, y = last.y, jump = last.jump });
            }
            list.Add(new Sample { time = now, x = x, z = z, y = y, jump = jump });
            if (list.Count > KeptSamples) list.RemoveAt(0);
        }

        private static void Forget(Dictionary<string, List<Sample>> of, HashSet<string> present)
        {
            var gone = new List<string>();
            foreach (var key in of.Keys) if (!present.Contains(key)) gone.Add(key);
            foreach (var key in gone) of.Remove(key);
        }

        // Where to draw it now: between the two reports around a moment ago.
        private Sample Between(List<Sample> list)
        {
            var at = Time.time - interpolationDelay;
            var b = list[list.Count - 1];
            for (int i = list.Count - 1; i > 0; i--)
            {
                var a = list[i - 1];
                b = list[i];
                if (at >= b.time) break;
                if (at >= a.time || i == 1)
                {
                    var t = Mathf.Clamp01((at - a.time) / Mathf.Max(b.time - a.time, 1e-4f));
                    double x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
                    b.y = Between(world, a.x, a.z, a.y, b.x, b.z, b.y, t, x, z);
                    b.x = x;
                    b.z = z;
                    break;
                }
            }
            return b;
        }

        /// The height of feet drawn at (x, z), t of the way from a to b, in the frame
        /// of the column there. A height is over the ground in the open and the
        /// world's own on a column of a tower, a town or an outpost, so from one to
        /// the other it goes by how high the feet are in the scene, not by the numbers.
        internal static double Between(StreamedWorld world, double ax, double az, double ay, double bx, double bz, double by, double t, double x, double z)
        {
            var even = ay + (by - ay) * t;
            if (world == null) return even;
            bool from = Open(world, ax, az), to = Open(world, bx, bz), here = Open(world, x, z);
            if (from == to && to == here) return even;
            float low, high, ground;
            if (!world.TryFeet(ax, az, ay, out low) || !world.TryFeet(bx, bz, by, out high) || !world.TryFeet(x, z, 0, out ground))
                return StaticVoidWalk.Reframe(world.Column, bx, bz, x, z, by);
            return low + ((double)high - low) * t - ground;
        }

        private static bool Open(StreamedWorld world, double x, double z)
        {
            return world.Column(StaticVoidWalk.CellOf(x), StaticVoidWalk.CellOf(z)) == null;
        }

        // NPCs stand on their cells, or walk between them as players do
        // (StaticVoidNpcState.walks). The room-wide rows can arrive before
        // this client has the ground under them (or for a cell only another
        // player has loaded), so an NPC stays hidden until its chunk is here
        // and hides again when the chunk leaves (Update).
        private void ApplyNpcs(StaticVoidNpcFrame frame)
        {
            var now = Time.time;
            var present = new HashSet<string>();
            // Somebody who has become something else, a townsperson with a job
            // now, is drawn again as that, in the same place.
            foreach (var row in frame.rows ?? Array.Empty<StaticVoidNpcState>())
            {
                if (string.IsNullOrEmpty(row.key) || !npcShapes.TryGetValue(row.key, out var was) || was == Shape(row)) continue;
                if (npcs.TryGetValue(row.key, out var old)) { Destroy(old); npcs.Remove(row.key); npcRigs.Remove(row.key); }
            }
            npcCells.Clear();
            npcShapes.Clear();
            foreach (var row in frame.rows ?? Array.Empty<StaticVoidNpcState>())
            {
                if (string.IsNullOrEmpty(row.key) || row.health == 0) continue;
                present.Add(row.key);
                npcCells[row.key] = row;
                var shape = npcShapes[row.key] = Shape(row);
                if (row.walks) Keep(npcSamples, row.key, now, row.px, row.pz, row.y, 0);
                var shown = npcs.ContainsKey(row.key);
                // A person's likeness stands as tall as one, and in their colour.
                var person = row.creature == NpcKinds.Person;
                var avatar = Avatar(npcs, "npc:" + shape, row.key, "Static Void NPC " + row.creature + " ", person ? playerColor : StanceColor(row.stance));
                if (!shown)
                {
                    if (person || avatar.transform.childCount > 0) npcRigs.Add(row.key);
                    else avatar.transform.localScale = new Vector3(.8f, npcHeight, .8f);
                }
                PlaceNpc(avatar, row);
            }
            Sweep(npcs, present);
            npcRigs.IntersectWith(present);
            Forget(npcSamples, present);
            if (session.TryCreature(out var creature)) Keep(creatureSamples, session.RoomId, now, creature.px, creature.pz, creature.y, 0);
            else creatureSamples.Clear();
        }

        // What an NPC is drawn as: its creature, with what it rides when one rig
        // draws both.
        private string Shape(StaticVoidNpcState row) =>
            session.TryRidden("npc:" + row.key, out var ridden, out _) && DrawsTogether != null && DrawsTogether(row.creature, ridden.kind)
                ? NpcKinds.Together(row.creature, ridden.kind) : row.creature;

        // How far up somebody is, unless they are drawn with what they ride: their
        // head where the two reach together, their feet on it or in its flanks.
        private float Seat(string rider) =>
            session.TryRidden(rider, out _, out var kind) && !(rider.StartsWith("npc:", StringComparison.Ordinal) && npcShapes.TryGetValue(rider.Substring(4), out var shape)
                && shape.EndsWith("+" + kind.kind, StringComparison.Ordinal)) ? Mathf.Max(0, (float)(kind.tall - StaticVoidWalk.Body)) : 0;

        // Ridables stand and walk as NPCs do. One with somebody up goes with
        // them (PlaceRidables), and isn't drawn when their rig shows it.
        private void ApplyRidables(StaticVoidRidableFrame frame)
        {
            // Somebody got on or off: drawn again as that.
            ApplyNpcs(new StaticVoidNpcFrame { roomId = frame.roomId, rows = session.Npcs });
            var now = Time.time;
            var present = new HashSet<string>();
            var together = new HashSet<string>();
            foreach (var pair in npcCells)
                if (npcShapes[pair.Key] != pair.Value.creature && session.TryRidden("npc:" + pair.Key, out var under, out _)) together.Add(under.key);
            foreach (var row in frame.rows ?? Array.Empty<StaticVoidRidable>())
            {
                if (string.IsNullOrEmpty(row.key) || row.health <= 0 || together.Contains(row.key)) continue;
                present.Add(row.key);
                Keep(ridableSamples, row.key, now, row.x, row.z, row.y, 0);
                if (ridables.ContainsKey(row.key)) continue;
                var avatar = Avatar(ridables, NpcKinds.RidablePrefix + row.kind, row.key, "Static Void Ridable " + row.kind + " ", ridableColor);
                if (avatar.transform.childCount > 0) ridableRigs.Add(row.key);
                else avatar.transform.localScale = new Vector3(1, SeatOf(row.kind) / 2, 1);
            }
            Sweep(ridables, present);
            ridableRigs.IntersectWith(present);
            Forget(ridableSamples, present);
            PlaceRidables();
        }

        private float SeatOf(string kind) => session.TryRidableKind(kind, out var k) && k.seat > 0 ? (float)k.seat : 1;

        private void PlaceRidables()
        {
            foreach (var row in session.Ridables)
            {
                if (string.IsNullOrEmpty(row.key) || !ridables.TryGetValue(row.key, out var avatar)) continue;
                if (world == null || !world.TryHeight((int)Math.Round(row.x), (int)Math.Round(row.z), out _))
                {
                    if (avatar.activeSelf) avatar.SetActive(false);
                    continue;
                }
                var at = new Sample { x = row.x, z = row.z, y = row.y };
                var rider = row.rider ?? string.Empty;
                List<Sample> way = null;
                if (rider == "player:" + session.Identity)
                {
                    // Under this player's own view, which is ahead of the server.
                    if (localPlayer != null && session.TryLocalMotion(out _))
                    {
                        var here = world.transform.InverseTransformPoint(localPlayer.position);
                        at.x = here.x;
                        at.z = here.z;
                    }
                }
                else if (rider.StartsWith("player:", StringComparison.Ordinal)) samples.TryGetValue(rider.Substring(7), out way);
                else if (rider.StartsWith("npc:", StringComparison.Ordinal)) npcSamples.TryGetValue(rider.Substring(4), out way);
                if (way == null && rider.Length == 0) ridableSamples.TryGetValue(row.key, out way);
                if (way != null && way.Count > 0) at = Between(way);
                avatar.transform.position = Ground(at.x, at.z, at.y, ridableRigs.Contains(row.key) ? avatarHeight : SeatOf(row.kind) / 2);
                if (!avatar.activeSelf) avatar.SetActive(true);
            }
        }

        private static readonly Color playerColor = new Color(.16f, .84f, .74f, 1f);
        private Color StanceColor(string stance)
        {
            if (stance == "friendly") return friendlyColor;
            if (stance == "hostile") return hostileColor;
            return neutralColor;
        }

        private void PlaceNpcs()
        {
            foreach (var pair in npcCells)
                if (npcs.TryGetValue(pair.Key, out var avatar)) PlaceNpc(avatar, pair.Value);
        }

        // Shown on the loaded ground under it, never at a fallback height.
        private void PlaceNpc(GameObject avatar, StaticVoidNpcState row)
        {
            if (world == null || !world.TryHeight(row.x, row.z, out var ground))
            {
                if (avatar.activeSelf) avatar.SetActive(false);
                return;
            }
            var lift = (npcRigs.Contains(row.key) ? avatarHeight : npcHeight) + Seat("npc:" + row.key);
            if (row.walks && npcSamples.TryGetValue(row.key, out var walked) && walked.Count > 0)
            {
                var at = Between(walked);
                avatar.transform.position = Ground(at.x, at.z, at.y, lift);
            }
            else avatar.transform.position = world.transform.TransformPoint(new Vector3(row.x, ground + lift, row.z));
            if (!avatar.activeSelf) avatar.SetActive(true);
        }

        private void Update()
        {
            if (npcCells.Count > 0) PlaceNpcs();
            if (ridables.Count > 0) PlaceRidables();
            foreach (var pair in creatureSamples)
            {
                if (!creatures.TryGetValue(pair.Key, out var creature)) continue;
                var at = Between(pair.Value);
                creature.transform.position = Ground(at.x, at.z, at.y, avatarHeight);
            }
            if (samples.Count == 0) return;
            foreach (var pair in samples)
            {
                if (!avatars.TryGetValue(pair.Key, out var avatar) || pair.Value.Count == 0) continue;
                var at = Between(pair.Value);
                avatar.transform.position = Ground(at.x, at.z, at.y, avatarHeight + Seat("player:" + pair.Key));
            }
        }

        // Feet under a position between cells: on a tower's cubes at height y,
        // else on the terrain, or zero before its chunk arrives.
        private Vector3 Ground(double x, double z, double y, float lift)
        {
            float ground = 0;
            if (world != null && !world.TryFeet(x, z, y, out ground)) ground = 0;
            var local = new Vector3((float)x, ground + lift, (float)z);
            return world != null ? world.transform.TransformPoint(local) : local;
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
                if (Local(player.identity))
                {
                    // Once the server reports where this player stands between
                    // cells, StaticVoidFirstPerson walks the camera.
                    if (localPlayer != null && !session.TryLocalMotion(out var walking))
                        localPlayer.position = Cell(player.x, player.z, eyeHeight);
                    continue;
                }
                var avatar = Avatar(avatars, "player", player.identity, "Static Void Player ", playerColor);
                if (!samples.ContainsKey(player.identity))
                    avatar.transform.position = Cell(player.x, player.z, avatarHeight);
            }
            Sweep(avatars, present);
            present.Clear();
            foreach (var entity in snapshot.entities ?? Array.Empty<StaticVoidEntityState>())
            {
                if (entity == null || string.IsNullOrEmpty(entity.roomId) || (entity.health == 0 && CreateAvatar == null)) continue;
                present.Add(entity.roomId);
                var avatar = Avatar(creatures, "creature", entity.roomId, "Static Void Creature ", new Color(.86f, .27f, .22f, 1f));
                // Once the server reports where it stands between cells, Update has it.
                if (!creatureSamples.ContainsKey(entity.roomId)) avatar.transform.position = Cell(entity.x, entity.z, avatarHeight);
            }
            Sweep(creatures, present);
        }

        private static void Sweep(Dictionary<string, GameObject> shown, HashSet<string> present)
        {
            var stale = new List<string>();
            foreach (var pair in shown) if (!present.Contains(pair.Key)) stale.Add(pair.Key);
            foreach (var key in stale) { Destroy(shown[key]); shown.Remove(key); }
        }

        private GameObject Avatar(Dictionary<string, GameObject> shown, string kind, string key, string label, Color color)
        {
            if (shown.TryGetValue(key, out var existing)) return existing;
            var drawn = CreateAvatar?.Invoke(kind, key, avatarHeight);
            if (drawn != null)
            {
                drawn.name = label + key;
                drawn.transform.SetParent(transform, true);
                shown.Add(key, drawn);
                return drawn;
            }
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
