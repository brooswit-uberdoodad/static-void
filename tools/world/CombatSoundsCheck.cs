// The real StaticVoidCombatSounds and StaticVoidRoomSession: which clips really
// start for each blow, cut and kick, at whom, for this player, another one and an
// NPC, from the frames the page hands over. Run by session.sh. Exit code 1 on failure.
using System;
using System.Collections.Generic;
using System.Reflection;
using StaticVoid;
using UnityEngine;

namespace StaticVoid
{
    // Who is drawn in the room, and where.
    public class VoxelCharacter : MonoBehaviour { }
    public static class StaticVoidCharacters
    {
        public const string Player = "player", Creature = "creature", Npc = "npc";
        public static readonly Dictionary<string, VoxelCharacter> Drawn = new Dictionary<string, VoxelCharacter>();
        public static VoxelCharacter Find(string kind, string key)
        {
            VoxelCharacter c;
            return Drawn.TryGetValue(kind + " " + key, out c) ? c : null;
        }
    }
    public static class StaticVoidShots { public static float MinimumLaunchSeconds = .09f; }
    public static class StaticVoidSessionMenu
    {
        public static event Action<StaticVoidRoomSession, StreamedWorld> SessionStarted;
        public static void Start(StaticVoidRoomSession s) => SessionStarted?.Invoke(s, null);
    }
}

static class CombatSoundsCheck
{
    static int failures;
    static readonly List<string> heard = new List<string>();

    static void Expect(bool ok, string what)
    {
        if (ok) return;
        failures++;
        Console.Error.WriteLine("FAIL " + what);
    }

    // What started since the last look, once all that was still on its way has landed.
    static void Hears(string expected, string what)
    {
        Time.time += 1;
        Call("Update");
        var got = string.Join(", ", heard.ToArray());
        heard.Clear();
        Expect(got == expected, what + ": \"" + got + "\", not \"" + expected + "\"");
    }

    static StaticVoidRoomSession session;
    static StaticVoidCombatSounds sounds;
    // Unity's own messages: nothing else calls them here.
    static void Call(string message) =>
        typeof(StaticVoidCombatSounds).GetMethod(message, BindingFlags.Instance | BindingFlags.NonPublic).Invoke(sounds, null);

    static CombatSoundTable.Sound Sound(string kind, string weapon, params string[] clips) =>
        new CombatSoundTable.Sound { @event = kind, weapon = weapon, clips = clips, volume = 1, near = 100, far = 200 };

    // As a game has it: a blade's sounds for any weapon, fists' own, and the foot's if it has them.
    static CombatSoundTable Table(bool foot)
    {
        var all = new List<CombatSoundTable.Sound> { Sound("swing", "", "blade"), Sound("flesh", "", "cut"), Sound("block", "", "clang"), Sound("wall", "", "stone"),
            Sound("swing", "fists", "jab"), Sound("flesh", "fists", "smack"), Sound("block", "fists", "knock") };
        if (foot) all.AddRange(new[] { Sound("swing", "kick", "whoosh"), Sound("flesh", "kick", "thump"), Sound("block", "kick", "thud") });
        return new CombatSoundTable { format = 1, sounds = all.ToArray() };
    }

    static void Begin(bool foot, bool inRoom = true)
    {
        if (sounds != null) Call("OnDisable");
        session = new StaticVoidRoomSession { name = "Session", roomId = "alpha", databaseUri = "wss://example.invalid" };
        sounds = new StaticVoidCombatSounds { session = session, table = Table(foot) };
        Call("OnEnable");
        JsonUtility.Next = new StaticVoidConnectionInfo { identity = "me" };
        session.StaticVoidSession_OnConnected("");
        if (inRoom) Join("alpha");
        heard.Clear();
    }

    static void Join(string room, params StaticVoidBlow[] stood)
    {
        JsonUtility.Next = new StaticVoidRoomSnapshot { roomId = room, players = new[] { new StaticVoidPlayerState { identity = "me" }, new StaticVoidPlayerState { identity = "0xAB" } } };
        session.StaticVoidSession_OnSnapshot("");
        Swings(room, true); Attacks(room, true); Strikes(room, true); Blows(room, true, stood);
    }

    static void Swings(string room, bool initial, params StaticVoidSwing[] rows)
    {
        JsonUtility.Next = new StaticVoidSwingFrame { roomId = room, initial = initial, rows = rows };
        session.StaticVoidSession_OnSwings("");
    }
    static void Attacks(string room, bool initial, params StaticVoidAttack[] rows)
    {
        JsonUtility.Next = new StaticVoidAttackFrame { roomId = room, initial = initial, rows = rows };
        session.StaticVoidSession_OnAttacks("");
    }
    static void Strikes(string room, bool initial, params StaticVoidStrike[] rows)
    {
        JsonUtility.Next = new StaticVoidStrikeFrame { roomId = room, initial = initial, rows = rows };
        session.StaticVoidSession_OnStrikes("");
    }
    static void Blows(string room, bool initial, params StaticVoidBlow[] rows)
    {
        JsonUtility.Next = new StaticVoidBlowFrame { roomId = room, initial = initial, rows = rows };
        session.StaticVoidSession_OnBlows("");
    }

    // Somebody in the room, with their rows as the server writes them.
    sealed class Fighter
    {
        public string target, who, at;
        public bool Npc => target == "npc";

        public StaticVoidBlow Blow(uint seq, string part, string weapon, string outcome, uint swing = 0) => new StaticVoidBlow {
            id = target + ":" + who + "/" + seq % 2, key = target + ":" + who, roomId = "alpha", target = target, who = who, seq = seq, part = part, weapon = weapon, outcome = outcome, swing = swing };
        public StaticVoidBlow Kick(uint seq, string outcome) => Blow(seq, "kick", "kick", outcome);

        // One melee attack that met somebody: let go, its blow begun, and both told how it went.
        public void Strike(uint swing, uint blow, string part, string weapon, string outcome)
        {
            if (Npc) Attacks("alpha", false, new StaticVoidAttack { key = "npc:" + who, roomId = "alpha", target = "npc", who = who, seq = swing, phase = "strike", side = "rl", weapon = weapon });
            else Swings("alpha", false, new StaticVoidSwing { identity = who, roomId = "alpha", seq = swing, side = "rl", weapon = weapon, reason = "" });
            Blows("alpha", false, Blow(blow, part, weapon, "", swing));
            Strikes("alpha", false, new StaticVoidStrike { roomId = "alpha", by = Npc ? "npc:" + who : who, swing = swing, target = "npc:foe", outcome = outcome, x = 50, y = 0, z = 0 });
            Blows("alpha", false, Blow(blow, part, weapon, outcome, swing));
        }
    }

    static VoxelCharacter Stands(string who, float x)
    {
        var c = new VoxelCharacter();
        c.transform.position = new Vector3(x, 0, 0);
        return StaticVoidCharacters.Drawn[who] = c;
    }

    static int Main()
    {
        Resources.Holds = s => new AudioClip { name = s };
        // Each is over by the next, so voices never run out here.
        AudioSource.Played = s => { heard.Add(s.clip.name + "@" + Math.Round(s.transform.position.x)); s.isPlaying = false; };
        Camera.main = new Camera();
        Camera.main.transform.position = new Vector3(10, 0, 0);
        Stands("player 0xAB", 20);
        Stands("npc Town/7", 30);
        var everybody = new[] {
            new Fighter { target = "player", who = "me", at = "@10" },
            new Fighter { target = "player", who = "0xAB", at = "@20" },
            new Fighter { target = "npc", who = "Town/7", at = "@30" } };

        foreach (var f in everybody)
        {
            var name = f.target + " " + f.who;
            Begin(true);
            // A kick comes with its end, in one frame: one sound let go, one landed, at whoever kicks.
            Blows("alpha", false, f.Kick(1, "hit"));
            Hears("whoosh" + f.at + ", thump" + f.at, name + ": a kick that lands");
            Blows("alpha", false, f.Kick(1, "hit"));
            Blows("alpha", false, f.Kick(1, "hit"));
            Hears("", name + ": the same rows again");
            Blows("alpha", false, f.Kick(1, "hit"), f.Kick(2, "blocked"));
            Hears("whoosh" + f.at + ", thud" + f.at, name + ": a blocked kick");
            Blows("alpha", false, f.Kick(3, "miss"), f.Kick(2, "blocked"));
            Hears("whoosh" + f.at, name + ": a kick at nobody");
            Blows("alpha", false, f.Kick(3, "miss"), f.Kick(4, "kill"));
            Hears("whoosh" + f.at + ", thump" + f.at, name + ": a kick that kills");

            // A punch, a cut and the off hand's have both kinds of row, and are heard once, by the first.
            f.Strike(1, 5, "main", "fists", "hit");
            Hears("jab" + f.at + ", smack@50", name + ": a punch");
            f.Strike(2, 6, "off", "fists", "blocked");
            Hears("jab" + f.at + ", knock@50", name + ": a blocked punch");
            f.Strike(3, 7, "main", "sword", "hit");
            Hears("blade" + f.at + ", cut@50", name + ": a cut");
            f.Strike(4, 8, "off", "knife", "blocked");
            Hears("blade" + f.at + ", clang@50", name + ": a blocked cut");
            // A kick with the number of a swing takes nothing from that swing's own hit, told after it.
            if (f.Npc) Attacks("alpha", false, new StaticVoidAttack { key = "npc:" + f.who, roomId = "alpha", target = "npc", who = f.who, seq = 9, phase = "strike", side = "rl", weapon = "sword" });
            else Swings("alpha", false, new StaticVoidSwing { identity = f.who, roomId = "alpha", seq = 9, side = "rl", weapon = "sword", reason = "" });
            Blows("alpha", false, f.Kick(9, "hit"));
            Strikes("alpha", false, new StaticVoidStrike { roomId = "alpha", by = f.Npc ? "npc:" + f.who : f.who, swing = 9, target = "npc:foe", outcome = "hit", x = 50 });
            Hears("blade" + f.at + ", whoosh" + f.at + ", thump" + f.at + ", cut@50", name + ": a kick as a cut is on its way");
            // A bash is not a kick.
            Blows("alpha", false, f.Blow(10, "shield", "shield", "hit"));
            Hears("", name + ": a shield bash");

            // Joining, coming back and another room replay nothing; the next kick is new.
            Begin(true, false);
            Join("alpha", f.Kick(1, "hit"));
            Hears("", name + ": what stood in the room");
            Blows("alpha", false, f.Kick(1, "hit"), f.Kick(2, "hit"));
            Hears("whoosh" + f.at + ", thump" + f.at, name + ": the next");
            session.StaticVoidSession_OnDisconnected("");
            Blows("alpha", false, f.Kick(3, "hit"));
            JsonUtility.Next = new StaticVoidConnectionInfo { identity = "me" };
            session.StaticVoidSession_OnConnected("");
            Join("alpha", f.Kick(3, "hit"));
            Hears("", name + ": one made while cut off");
            Blows("alpha", false, f.Kick(3, "hit"), f.Kick(4, "hit"));
            Hears("whoosh" + f.at + ", thump" + f.at, name + ": the first once back");

            // Whoever makes no sound is heard only where the kick lands.
            JsonUtility.Next = new StaticVoidConditionsFrame { roomId = "alpha", rows = new[] { new StaticVoidCondition { who = f.Npc ? "npc:" + f.who : CombatEvents.Player(f.who), @is = "hushed" } } };
            session.StaticVoidSession_OnConditions("");
            Blows("alpha", false, f.Kick(5, "hit"));
            Hears("thump" + f.at, name + ": hushed");
            Call("OnDisable");
            Blows("alpha", false, f.Kick(6, "hit"));
            Hears("", name + ": switched off");
            sounds = null;

            // A game without sounds for it: silence, never a blade's.
            Begin(false);
            Blows("alpha", false, f.Kick(1, "hit"), f.Kick(2, "blocked"));
            Hears("", name + ": no sound of its own");
        }
        // Nobody drawn to hear it at.
        Begin(true);
        Blows("alpha", false, new Fighter { target = "npc", who = "Town/8" }.Kick(1, "hit"));
        Hears("", "somebody not drawn");

        // A clip that wasn't built in with the game is played as one that was, also in place of one.
        SoundClips.Give("blade", new AudioClip { name = "blade as it came" });
        Begin(true);
        everybody[0].Strike(1, 1, "main", "sword", "hit");
        Hears("blade as it came@10, cut@50", "a clip that was given");

        if (failures == 0) Console.WriteLine("PASS combat sounds: a kick is one swing and one hit or block at whoever kicks, this player, another or an NPC alike, nothing for a bash; punches and cuts are heard once; none replayed on joining or coming back; silent without sounds of its own; a clip that came with no build is played too");
        return failures == 0 ? 0 : 1;
    }
}
