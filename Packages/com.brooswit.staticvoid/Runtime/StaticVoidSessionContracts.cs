using System;
using UnityEngine;

namespace StaticVoid
{
    /// What the engine and the editor can time or count. Telemetry.cs names each
    /// one and says its unit; nothing else about the game is ever passed on.
    public enum Probe
    {
        FrameTime, FrameBusy, RenderCamera,
        WorldWindow, WorldChunk, WorldGround, WorldTownMesh, WorldFarMesh,
        NetConnect, NetJoin, NetFirstWindow, NetAck,
        PredictionReplay, PredictionError,
        EditorMount, EditorLoad, EditorValidate, EditorSave, EditorPreview,
        ProcessCpu, MemoryManaged, MemoryUnity, GcCollections,
        Skipped, Dropped
    }

    /// Whatever keeps the figures. Telemetry.cs is the engine's own; a game or a
    /// host can put another in its place.
    public interface IProbeSink { void Record(Probe what, double value); }

    /// The engine's side of performance telemetry. With no sink, which is how
    /// every game starts, a probe is one look at an empty field: no clock is read
    /// and nothing is kept or sent. In this file because every check that compiles
    /// the engine's runtime by name has it already.
    public static class Probes
    {
        static volatile IProbeSink sink;
        static readonly long[] started = new long[Enum.GetValues(typeof(Probe)).Length];
        static readonly double perTick = 1000.0 / System.Diagnostics.Stopwatch.Frequency;

        public static bool On => sink != null;
        public static IProbeSink Sink
        {
            get => sink;
            set { sink = value; Array.Clear(started, 0, started.Length); }
        }

        /// For something that ends where it began: long began = Probes.Begin(); … Probes.End(what, began);
        public static long Begin() => sink == null ? 0 : System.Diagnostics.Stopwatch.GetTimestamp();
        public static void End(Probe what, long began)
        {
            var to = sink;
            if (to != null && began != 0) to.Record(what, (System.Diagnostics.Stopwatch.GetTimestamp() - began) * perTick);
        }
        public static void Record(Probe what, double value) { sink?.Record(what, value); }
        /// The same for a using block, whichever way it is left: using (Probes.Time(Probe.EditorSave)) { … }
        public static Span Time(Probe what) => new Span(what, Begin());
        public struct Span : IDisposable
        {
            readonly Probe what;
            long began;
            internal Span(Probe what, long began) { this.what = what; this.began = began; }
            public void Dispose() { End(what, began); began = 0; }
        }

        /// For something that ends in another place, one at a time, on the main thread.
        public static void Start(Probe what) { started[(int)what] = Begin(); }
        public static void Finish(Probe what)
        {
            long began = started[(int)what];
            if (began == 0) return;
            started[(int)what] = 0;
            End(what, began);
        }
        public static void Forget(Probe what) { started[(int)what] = 0; }
    }

    [Serializable]
    public struct StaticVoidPlayerState
    {
        public string identity;
        public string roomId;
        // World cells: x east, z north, one Unity unit each.
        public int x;
        public int z;
        public uint loadout, actionSeq, health;
        public string equipment;
        public bool manualEquipment;
    }

    [Serializable]
    public sealed class StaticVoidEntityState
    {
        public string roomId;
        public int x, z;
        public uint health, revision;
    }

    [Serializable]
    public sealed class StaticVoidRoomSnapshot
    {
        public string roomId;
        public StaticVoidPlayerState[] players;
        public StaticVoidEntityState[] entities;
    }

    /// Where one player stands between cells (x east, z north, cells centred
    /// on whole numbers), with the last walk input the server applied for them
    /// and a counter that changes when the server moves them in a jump.
    [Serializable]
    public struct StaticVoidMotionState
    {
        public string identity;
        public string roomId;
        public double x, z;
        /// Height of the feet on a tower's cubes, in cells; 0 on open terrain
        /// (network/world/walk.ts climb). An older server sends none.
        public double y;
        public uint sequence, jump;
        /// Vertical speed in cells per second (0 standing) and whether the
        /// walker is crouched (walk.ts move). An older server sends none.
        public double vy;
        public bool crouch;
        /// What the walker's hands hold onto: 0 nothing, 1 to 4 mantling,
        /// 5 a spent mantle (walk.ts). An older server sends none.
        public int grip;
        /// Ticks of wallrunning used since this walker last stood on stable
        /// ground (walk.ts wallran). Only this player's own row tells; 0 in
        /// the others' and from an older server.
        public int wallran;
        /// Where this walker is with leaping off a wall (walk.ts kick), told
        /// the same way.
        public int kick;
        /// What this walker does on a wall (walk.ts rideOf), for everybody in
        /// the room: 0 nothing, 1 running, 2 sliding down it, or on no wall 3
        /// sliding along the ground, crouched; rideWall the way
        /// to that wall, 1 to 4 for +x, -x, +z and -z, or 0; leaps goes up with
        /// each leap off one until it stands on stable ground. An older server
        /// sends none.
        public int ride, rideWall, leaps;
        /// Ticks of feathering used (walk.ts feathered), for everybody in the room
        /// (feathers_in_my_room). An older server tells only this player's own.
        public int feathered;
        /// How fast this walker sprints, in millionths of its walking speed,
        /// and where to, in thousandths of a degree, while it builds up speed
        /// (walk.ts pace and way), told the same way. 0 when it isn't.
        public int pace, way;
        /// How fast and where to its last tick took it on its feet, in the same
        /// units (walk.ts speed and course), told the same way: what a slide
        /// along the ground goes on with. 0 when it stood.
        public int speed, course;
    }

    [Serializable]
    public sealed class StaticVoidMotionFrame
    {
        public string roomId;
        public StaticVoidMotionState[] rows;
    }

    /// How one character moves at one moment, whoever it is: the numbers of its
    /// motion row (StaticVoidMotionState), or of a predicted tick.
    public struct StaticVoidMovementState
    {
        public double x, z, y, vy;
        public bool crouch;
        public int grip;
        /// Along a wall: 0 not, WallRun covering ground beside it, WallSlide
        /// coming down it. GroundSlide: along the ground, crouched, or carried
        /// by a leap while it is in the air (Skids tells them apart). leaps: goes up by one with each leap off a wall, and
        /// back to 0 on the ground.
        public int ride, leaps;
        public const int WallRun = 1, WallSlide = 2, GroundSlide = 3;
        /// Whether it slides along the ground.
        public bool Skids => ride == GroundSlide && vy == 0;
        /// Ticks of feathering used since it last stood (walk.ts feathered): one
        /// more for each tick of it, so it feathers while this goes up.
        public int feathered;
    }

    /// One NPC in the room: placed in a structure by a world pack's spawn list,
    /// or sent out by one of its camps. The server owns it; key stays the same
    /// for a spawn point in every session on the same seed. creature is the
    /// game's own name; stance is friendly, neutral or hostile. One that walks
    /// (walks) is a character like a player: px, pz and y are where it really
    /// is, as StaticVoidMotionState has players (x, z is the cell that is in),
    /// fx, fz the way it faces, unit length, faction whose side it is on and
    /// foe whom it is after: "npc:KEY", "player:IDENTITY" or empty. For one that
    /// keeps to its post these are empty and zero.
    [Serializable]
    public struct StaticVoidNpcState
    {
        public string key;
        public string roomId;
        public string creature;
        public string stance;
        public int x, z;
        public uint health, revision;
        public bool walks;
        public double px, pz, y, fx, fz;
        public string faction, foe;
        /// As StaticVoidMotionState has players: the speed up or down in cells
        /// per second (0 standing), whether it is crouched, what its hands
        /// hold on to and what it does on a wall. An older server sends none.
        public double vy;
        public bool crouch;
        public int grip, ride, rideWall, leaps, feathered;
        /// Actual selected NPC weapon set; older frames default to kit 0.
        public int activeKit;
        public bool kitDisarmed;
    }

    [Serializable]
    public sealed class StaticVoidNpcFrame
    {
        public string roomId;
        public StaticVoidNpcState[] rows;
        /// Where the room's creature stands, or lies, by the fields a walking
        /// NPC has for that (walks, px, pz, y, vy, crouch, grip); the
        /// rest of it is its StaticVoidEntityState. An older server sends none:
        /// walks is false, and it fills the cell it is on.
        public StaticVoidNpcState creature;
    }

    /// One item the server lets this player see: on the ground in the room
    /// (owner empty, slot empty, at x,z), worn or held by someone in the room
    /// (an armour slot or kitK.mainHand / kitK.offHand), or in this player's
    /// own backpack (pack:N). id is the server's u64 in decimal; owner is a
    /// player's identity, or "npc:KEY" for an NPC's (key: its NPC row's).
    [Serializable]
    public struct StaticVoidItemState
    {
        public string id, roomId, def, owner, slot;
        public double x, z;
        /// How many units of a resource it is, 0 for what is one piece.
        public int amount;
        public bool OnGround => string.IsNullOrEmpty(owner);
    }

    /// A player's weapon stance: the active kit (0 or 1), whether it is drawn,
    /// each kit's two-handed grip (bit K), and what that leaves free. Holstered
    /// weapons stay equipped but free both hands.
    [Serializable]
    public struct StaticVoidStanceState
    {
        public string identity, roomId;
        public uint activeKit, gripMask;
        public bool drawn, twoHanded, handsFree;
        /// A blocking item (a shield) is raised: the Bash control is a shield bash.
        public bool blocking;
    }

    [Serializable]
    public sealed class StaticVoidItemsFrame
    {
        public string roomId;
        public StaticVoidItemState[] items;
        public StaticVoidStanceState[] stances;
    }

    /// One shot in flight (an arrow), as the server launched it: launch point
    /// and velocity in world cells (y up, absolute height) and gravity in
    /// cells/s². Where it is at flight time t is launch + v t - ½ g t² on y
    /// (ShotFlight.Pose). stopped is the flight time in microseconds at
    /// which it hit a wall, the ground, its last target or its range, and 0
    /// while it flies; stuck says it stopped in a wall or the ground and
    /// stays shown there. hits counts the targets it struck. until is the
    /// longest it can fly, in microseconds (0: no bound), so a melee crescent
    /// is held at its reach, or at a wall, until its stop arrives.
    [Serializable]
    public struct StaticVoidShotState
    {
        public string id;
        public string owner;
        public string roomId;
        public string kind;
        public double x, y, z, vx, vy, vz, gravity;
        public double stopped, until;
        public bool stuck;
        public uint hits;
    }

    [Serializable]
    public sealed class StaticVoidShotFrame
    {
        public string roomId;
        public StaticVoidShotState[] rows;
    }

    /// One target's latest hit reaction, as the server rolled it. target is
    /// "creature" (who is its room id) or "player" (who is its identity); by
    /// is the identity that landed it, if a player did. state is normal,
    /// flinch, stagger or knockdown; cause is swing, shot, bash, kick,
    /// counter, landing (somebody came down on it), collision (somebody was
    /// thrown against it) or fall. seq goes up with each new or harder one, so play it
    /// when it changes, not when a row first shows up (it may be over).
    /// duration is how long it lasts in microseconds; fromX, fromZ is where
    /// the hit came from, in world cells. A lethal hit is a death, not a row.
    [Serializable]
    public struct StaticVoidHitState
    {
        public string key, roomId, target, who, by, state, cause;
        public uint seq;
        public double duration, fromX, fromZ;
    }

    [Serializable]
    public sealed class StaticVoidHitFrame
    {
        public string roomId;
        public StaticVoidHitState[] rows;
        /// The room's first frame (or one after leaving): its rows are where
        /// things stand, not new reactions to play.
        public bool initial;
    }

    /// A player's latest confirmed melee swing (the front-arc sweep). side:
    /// "rl" (right to left) or "lr"; arc: its width in degrees (wider with
    /// Cleave); stop: how far it swept, in degrees, before it stopped (arc when
    /// it swept all the way); reason: "pierce" (on the last target it could
    /// hit), "wall" or "end"; fx, fz: the facing it swept around, in the
    /// world frame; hits: how many targets it met (a raised shield that took
    /// the blade shows as a StaticVoidBlock naming this swing's seq).
    [Serializable]
    public struct StaticVoidSwing
    {
        public string identity, roomId, side, reason, weapon;
        public uint seq, hits;
        public double arc, stop, fx, fz;
    }

    /// A player's latest melee strike their raised shield took (a game with
    /// melee blocking): no damage and no reaction, only the shield's recoil.
    /// by: the attacker's identity ("" for the room's creature); cause:
    /// "swing" or "counter"; swing: the attacker's StaticVoidSwing seq it took
    /// (0 for a counter); fromX, fromZ: where the strike came from, in world
    /// cells. seq goes up with each block, so play one when it changes.
    [Serializable]
    public struct StaticVoidBlock
    {
        public string identity, roomId, by, cause;
        public uint seq, swing;
        public double fromX, fromZ;
    }

    /// One thing a character's latest confirmed swing met (sweep order), for
    /// impact effects. by: the swinger: a player's identity, "npc:KEY" or ""
    /// (the room's creature); swing: the seq of the StaticVoidSwing it belongs
    /// to (an NPC's or the creature's: of its StaticVoidAttack); place: its
    /// order along the blade, from 0; target: "creature" (the room's
    /// creature), "npc:KEY", "player:IDENTITY" or "" for a wall; outcome:
    /// "hit" (it took the blow and lived), "kill" (the blow took its last
    /// health), "blocked" (a raised shield, or a ward by them, took it) or
    /// "wall" (ground, a wall or a building stopped the swing there); x, z:
    /// where the target stood or the wall was met, in world cells, and y the
    /// target's feet height (a wall's: the swinger's), so an effect lands on
    /// the right floor with no model to anchor it. A swing that met nothing has no rows.
    [Serializable]
    public struct StaticVoidStrike
    {
        public string roomId, by, target, outcome;
        public uint swing, place;
        public double x, y, z;
    }

    /// A fighter's current or latest telegraphed melee attack (a game whose
    /// sweep has a wind-up): its tell, played before the strike on the shared
    /// rig. target: "player", "creature" (the room's creature) or "npc", as
    /// for hits; who: the player's identity, the room id or the NPC's key.
    /// phase: "windup" (the creature's tell; an older server's held press),
    /// "release" (a player's press: it lands by itself once the wind-up has
    /// run), "strike" (it landed; a player's swing arrives as a
    /// StaticVoidSwing), "loaded" (a shot that has to be loaded is, and waits for
    /// a press of its own) or "cancel" (dropped: a reaction, a holster, a lost
    /// focus, a buffered press let go). delay: how long, in
    /// microseconds, until the wind-up begins (a press buffered during the
    /// last swing's recovery waits that long); windup: the wind-up's length in
    /// microseconds; side: "rl" or "lr", the way the swing will go, or "shot"
    /// for one that shoots; arc: its width in degrees (0 for a shot). seq
    /// goes up with each new attack.
    [Serializable]
    public struct StaticVoidAttack
    {
        public string key, roomId, target, who, phase, weapon, side;
        public uint seq;
        public double delay, windup, arc;
    }

    /// A character's latest gear change, a player's or an NPC's alike. key,
    /// target and who are as a StaticVoidAttack's; seq goes up with each.
    /// kind: draw, stow or swap (what is in its hands), equip or unequip (an
    /// item put on or taken off, a weapon in a kit among them) or move. item is
    /// the one it is about, "" where only its owner may know; other is what it
    /// took the place of, if anything; takes is how long, in microseconds, its
    /// hands are busy with it: until then it neither attacks, blocks nor climbs.
    [Serializable]
    public struct StaticVoidGear
    {
        public string key, roomId, target, who, kind, item, other;
        public uint seq;
        public long takes;
    }

    /// A melee attack as it was let go, a player's, an NPC's or the creature's
    /// alike, whether or not it meets anybody. id is its place, one of its
    /// attacker's latest two; key, target and who are as a StaticVoidAttack's; seq
    /// goes up with each of its attacker's blows. part: main, off, kick, shield
    /// or mount. outcome: "" while it flies, then hit, kill, blocked, wall or
    /// miss. swing: the seq of its swing row (an NPC's: its attack row), 0 for a
    /// kick or a shield's. BlowEvents tells each of them once.
    [Serializable]
    public struct StaticVoidBlow
    {
        public string id, key, roomId, target, who, part, weapon, outcome;
        public uint seq, swing;
    }

    /// Something a usable item left on a character, a player or an NPC. who is as
    /// a StaticVoidUse's ("player:IDENTITY", "npc:KEY"); is the condition's name
    /// in the server's list; until the server's time, in microseconds, at which
    /// it ends (the clock of StaticVoidUseAnswer.now, not this computer's), 0 for
    /// one of this player's own that lasts as long as they wear what gives it; left
    /// how many more times it acts, 0 for one that isn't counted.
    [Serializable]
    public struct StaticVoidCondition
    {
        public string who, @is;
        public double until;
        public int left;
    }

    [Serializable]
    public sealed class StaticVoidConditionsFrame
    {
        public string roomId;
        public StaticVoidCondition[] rows;
    }

    /// An NPC that is somebody's likeness: its key as in StaticVoidNpcState, and
    /// whom it is of, as in StaticVoidCondition.who. Gone, it is a likeness no more.
    [Serializable]
    public struct StaticVoidLikeness
    {
        public string key, of;
    }

    [Serializable]
    public sealed class StaticVoidLikenessesFrame
    {
        public string roomId;
        public StaticVoidLikeness[] rows;
    }

    /// A trap lying in the room, as far as this player is told: their own and
    /// their side's, a foe's only from close by. def is the item it came from,
    /// who laid it (as in StaticVoidCondition); x, y and z are where its layer's
    /// feet were, in world cells (y an absolute height, as a shot's); arms is the server's time, in microseconds, from
    /// which it goes off.
    [Serializable]
    public struct StaticVoidTrap
    {
        public string id, def, who;
        public double x, y, z;
        public double arms;
    }

    [Serializable]
    public sealed class StaticVoidTrapsFrame
    {
        public string roomId;
        public StaticVoidTrap[] rows;
    }

    /// An area an item made, as the server goes by it. kind: spot goes off once
    /// where it is, at the server's time at, in microseconds (0 for any other
    /// kind); line lies along dx, dz, half of length to either side; aura goes
    /// where who goes; zone stays where it was thrown. radius is how far it
    /// reaches from its middle, for a line from the strip's, to the nearest side
    /// of a body; until is when it is over. def and who as in StaticVoidTrap; x,
    /// y and z are its middle, on the floor (a zone's up to half a cell over it).
    [Serializable]
    public struct StaticVoidField
    {
        public string id, kind, def, who;
        public double x, y, z, dx, dz;
        public double radius, length;
        public double at, until;
    }

    [Serializable]
    public sealed class StaticVoidFieldsFrame
    {
        public string roomId;
        public StaticVoidField[] rows;
    }

    /// Two that an item has tied together: who used it and the other one, both
    /// as in StaticVoidTrap.who; until is when it lets go by itself.
    [Serializable]
    public struct StaticVoidTie
    {
        public string id, def, who, other;
        public double until;
    }

    [Serializable]
    public sealed class StaticVoidTiesFrame
    {
        public string roomId;
        public StaticVoidTie[] rows;
    }

    /// How long a weapon's swing takes, in microseconds: its wind-up (the
    /// tell after the press), its active cut (the blade crossing the arc) and
    /// its recovery (until the next wind-up may begin). weapon: the name a
    /// swing row carries (StaticVoidSwing.weapon); "*" is the default for a
    /// weapon with no timing of its own, "" the room creature's strike. Fixed
    /// by the world's item data; a server from before swing timings sends
    /// none.
    [Serializable]
    public struct StaticVoidMeleeTiming
    {
        public string weapon;
        public double windup, active, recovery;
        public float WindupSeconds => (float)(windup / 1e6);
        public float ActiveSeconds => (float)(active / 1e6);
        public float RecoverySeconds => (float)(recovery / 1e6);
    }

    [Serializable]
    public sealed class StaticVoidMeleeTimingFrame
    {
        public StaticVoidMeleeTiming[] rows;
    }

    /// How sprinting works in this world: its speed in cells per second and
    /// how long a character recovers after it, in microseconds, before it can
    /// act again. One row, or none where nobody sprints; a server from before
    /// sprinting sends none.
    [Serializable]
    public struct StaticVoidSprintRule
    {
        public double speed, recovery;
        /// Whether a sprint builds up speed here and loses some in a turn, by
        /// the player's skills and the game's turnRate (walk.ts paced): speed is then what it starts
        /// at. From an older server it doesn't.
        public bool builds;
        public double sprint, acceleration, juke, turnRate;
        public float RecoverySeconds => (float)(recovery / 1e6);
    }

    [Serializable]
    public sealed class StaticVoidSprintFrame
    {
        public StaticVoidSprintRule[] rows;
    }

    /// How a player wallruns in this world: for how many seconds in the air,
    /// and the part of its falling speed a tick beside a wall takes off (0 to
    /// 1). One row, or none where players don't; a server from before
    /// wallrunning sends none. leapUp and leapOut: the speeds, in cells per
    /// second, of a leap up from a run and out from a slide; leapPush and
    /// leapGrace the ticks the one out goes on, and those after the wall in which a press of jump still
    /// leaps. A leapPush of 0: nobody leaps, as on a server from before that.
    [Serializable]
    public struct StaticVoidWallrunRule
    {
        public double seconds, damper, leapUp, leapOut;
        public int leapPush, leapGrace;
    }

    [Serializable]
    public sealed class StaticVoidWallrunFrame
    {
        public StaticVoidWallrunRule[] rows;
    }

    /// For how many seconds in the air a player can feather in this world: half
    /// the gravity with jump held (walk.ts featherTicks). One row, or none where
    /// players don't; a server from before it sends none.
    [Serializable]
    public struct StaticVoidFeatherRule
    {
        public double seconds;
    }

    [Serializable]
    public sealed class StaticVoidFeatherFrame
    {
        public StaticVoidFeatherRule[] rows;
    }

    /// What a landing takes in this world (impact.ts Fall): nothing up to safe
    /// cells per second, all of damage from full on, and by curve between. One
    /// row, or none where falls take nothing; a server from before it sends none.
    [Serializable]
    public struct StaticVoidFallRule
    {
        public double safe, full, damage, curve;

        /// The health a landing at that speed takes, before it is rounded.
        public double Hurts(double speed)
        {
            double part = Math.Min(1, (speed - safe) / (full - safe));
            return damage > 0 && part > 0 ? damage * Math.Pow(part, curve) : 0;
        }

        /// The health it takes: impact.ts fallDamage, to the point.
        public int Takes(double speed) => (int)Math.Floor(Hurts(speed) + .5);

        /// How near it comes to killing somebody with that much health left: 0
        /// where it first takes any, 1 where it takes all of it, and between them
        /// with the damage before rounding, so it grows without a jump. A world
        /// whose worst fall leaves them alive never gets to 1.
        public double Deadly(double speed, uint health) =>
            Takes(speed) == 0 ? 0 : health <= 1 ? 1 : Math.Min(1, (Hurts(speed) - .5) / (health - 1));
    }

    [Serializable]
    public sealed class StaticVoidFallFrame
    {
        public StaticVoidFallRule[] rows;
    }

    /// What this player has in hand that has to be loaded before it shoots
    /// (arrow.ts loads), if anything: its weapon, as an attack row names it; the
    /// part of their speed they walk at while they load it, without sprinting
    /// (StaticVoidWalk.Laden); how long that takes and how long after a shot it
    /// can be loaded again, in microseconds; and whether they are loading it or
    /// have. One row or none; a server from before it sends none.
    [Serializable]
    public struct StaticVoidLoading
    {
        public string weapon;
        public double part, takes, cools;
        public bool loading, loaded;
    }

    [Serializable]
    public sealed class StaticVoidLoadingFrame
    {
        public StaticVoidLoading[] rows;
    }

    /// A kind of ridable of this world (ridables.ts): how fast it goes against
    /// walking, how high its rider sits and how tall the two are together, its
    /// health, and the weapon it fights with instead of its rider's hands
    /// (empty: they keep their own).
    [Serializable]
    public struct StaticVoidRidableKind
    {
        public string kind, weapon;
        public double pace, seat, tall;
        public int health;
    }

    /// One ridable near this player. rider is who is up ("player:IDENTITY" or
    /// "npc:KEY", empty for nobody), and then x, z and y are theirs. mine: it is
    /// kept for this player. refuses is why this player couldn't get on now
    /// (dead, taken, kept or locked), empty when they could.
    [Serializable]
    public struct StaticVoidRidable
    {
        public string key, kind, rider, faction, refuses;
        public double x, z, y, fx, fz;
        public int health;
        public bool mine;
        public uint revision;
    }

    /// The kinds and everything near, whole each time.
    [Serializable]
    public sealed class StaticVoidRidableFrame
    {
        public string roomId;
        public StaticVoidRidableKind[] kinds;
        public StaticVoidRidable[] rows;
    }

    /// One coarse square of distant land (network/world/horizon.ts farPayload;
    /// FarMesh.cs draws it).
    [Serializable]
    public sealed class StaticVoidLandTile
    {
        public string key;
        public StaticVoidLandShape tile;
    }

    [Serializable]
    public sealed class StaticVoidLandShape
    {
        public int format, level, x, z, step;
        public long seed;
        public float sea;
        public int[] heights;
        public string land;
        /// The buildings on it; none from a server from before them.
        public StaticVoidFarBoxes built;
    }

    /// Distant buildings as plain boxes, seven whole numbers each
    /// (network/world/silhouette.ts packBoxes; FarBuilt.cs draws them).
    [Serializable]
    public sealed class StaticVoidFarBoxes
    {
        public int[] colors, boxes;
    }

    /// What stands of one work of a town, for a player who sees it from afar:
    /// boxes from the cell x, z (network/world/survey.ts workBoxes).
    [Serializable]
    public sealed class StaticVoidFarWork
    {
        public int format, x, z;
        public long seed;
        public int[] colors, boxes;
    }

    [Serializable]
    public sealed class StaticVoidFarWorkRow
    {
        public string key;
        public StaticVoidFarWork work;
    }

    /// keys names every work in this player's view; add holds the ones that are
    /// new or look different now, over several frames when there are many.
    [Serializable]
    public sealed class StaticVoidFarWorksFrame
    {
        public string[] keys;
        public StaticVoidFarWorkRow[] add;
    }

    /// This player's view past the chunks: cells is how far (0 none), most how
    /// far this world lets it go, tiles how many squares that takes. keys names
    /// every square now in view; add holds the ones not sent before, over
    /// several frames when there are many.
    [Serializable]
    public sealed class StaticVoidLandFrame
    {
        public long seed;
        public int cells, most, tiles;
        public string[] keys;
        public StaticVoidLandTile[] add;
    }

    /// One thing a town builds, as planned: blocks holds five numbers a block
    /// (object, x, y, z, quarter turns) in building order, full a base 36 digit
    /// each for the blows it takes (network/world/masonry.ts).
    [Serializable]
    public sealed class StaticVoidWork
    {
        public string key, town, name, full;
        public int index;
        public int[] blocks;
    }

    /// What stands of 128 blocks of a work: a digit each, 0 for not there. A
    /// text shorter than its section has nothing there past its end.
    [Serializable]
    public sealed class StaticVoidMasonry
    {
        public string work, state;
        public int section;
    }

    /// The stump of a felled tree: a block (object) on ground at a height.
    [Serializable]
    public sealed class StaticVoidStump
    {
        public int @object, x, z;
        public double @base;
    }

    /// How one town of the room is doing (index.ts townsInMyRoom): what it has
    /// in stock and put by for soldiers (war), its people, those out on a raid, how
    /// many of its works have been finished, the one going up now, and the
    /// blocks it has missing or damaged. x, z is its middle. score is what it
    /// makes of this player (index.ts myReputation), hostile below 0, and goes
    /// from least to most; all three are 0 where towns keep no scores.
    /// All stock but gold and wood (index.ts storesInMyRoom) is 0 and not
    /// stocked while the server says nothing of it: an older one, or a game
    /// whose towns have no townsfolk. deals names those there is a use for in
    /// this game: one of them at 0 has run out, any other there never is.
    [Serializable]
    public sealed class StaticVoidTown
    {
        public string key, name, label, building;
        public int x, z, gold, wood, warGold, warWood, workers, soldiers, away, raids, built, works, missing, hurt;
        public int stone, ore, metal, gems, food, fiber, cloth, warStone, warOre, warMetal, warGems, warFood, warFiber, warCloth;
        public bool stocked;
        public string[] deals;
        public int score, least, most;
        public bool Scored => least < most;
        public bool Hostile => score < 0;
    }

    /// The towns of this room, and their blocks near this player: keys names
    /// every work near, add holds the blueprints not sent before, over several
    /// frames when there are many, masonry the sections that changed.
    [Serializable]
    public sealed class StaticVoidTownsFrame
    {
        public string[] keys;
        public StaticVoidWork[] add;
        public StaticVoidMasonry[] masonry;
        public StaticVoidStump[] stumps;
        public StaticVoidTown[] towns;
    }

    /// One thing to be done with whoever this player is dealing with (network/world/stalls.ts):
    /// side is "buy" or "sell", the player's; kind "resource" or "gear"; what
    /// names it to the server and def is the item it is, to show it by. n of it go
    /// for gold. have is how many are for sale, or how many the player has of
    /// what they could sell. want is what the town makes of a unit now, in hundredths of what
    /// one is worth: 200 when it has none, 50 when it has twice what it needs. why
    /// is empty when it can be done, else why not: none, short of gold, no room,
    /// town short of gold, fence full or too few; of what a shop always has a place
    /// for and is out of also being made, or waits for and what the town lacks.
    [Serializable]
    public struct StaticVoidTradeLine
    {
        public string key, trader, side, kind, what, def, why;
        public uint n, gold, have, want;
        public bool Buys => side == "buy";
        public bool Can => string.IsNullOrEmpty(why);
    }

    /// All there is to deal in, whole each time; no lines: with nobody.
    [Serializable]
    public sealed class StaticVoidTradeFrame
    {
        public StaticVoidTradeLine[] lines;
    }

    [Serializable]
    public sealed class StaticVoidAttackFrame
    {
        public string roomId;
        public StaticVoidAttack[] rows;
        /// The room's first frame: where attacks stand, not new ones.
        public bool initial;
    }

    [Serializable]
    public sealed class StaticVoidGearFrame
    {
        public string roomId;
        public StaticVoidGear[] rows;
        /// The room's first frame: what was already done, not new changes.
        public bool initial;
    }

    [Serializable]
    public sealed class StaticVoidBlowFrame
    {
        public string roomId;
        public StaticVoidBlow[] rows;
        /// The room's first frame: blows already struck, not new ones.
        public bool initial;
    }

    [Serializable]
    public sealed class StaticVoidStrikeFrame
    {
        public string roomId;
        public StaticVoidStrike[] rows;
        /// The room's first frame: its strikes already happened, not new ones.
        public bool initial;
    }

    [Serializable]
    public sealed class StaticVoidBlockFrame
    {
        public string roomId;
        public StaticVoidBlock[] rows;
        /// The room's first frame: its blocks already happened, not new ones.
        public bool initial;
    }

    [Serializable]
    public sealed class StaticVoidSwingFrame
    {
        public string roomId;
        public StaticVoidSwing[] rows;
        /// The room's first frame: its swings already happened, not new ones.
        public bool initial;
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
        public StaticVoidPlayerState[] Players { get; private set; } = Array.Empty<StaticVoidPlayerState>();
        public StaticVoidEntityState[] Entities { get; private set; } = Array.Empty<StaticVoidEntityState>();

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
            Players = snapshot.players ?? Array.Empty<StaticVoidPlayerState>();
            Entities = snapshot.entities ?? Array.Empty<StaticVoidEntityState>();
            return true;
        }

        public void MarkDisconnected()
        {
            IsConnected = false;
            Identity = RoomId = string.Empty;
            Players = Array.Empty<StaticVoidPlayerState>();
            Entities = Array.Empty<StaticVoidEntityState>();
        }
    }
}
