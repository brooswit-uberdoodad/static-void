// What a melee fight sounds like and when (Runtime/CombatEvents.cs), checked
// without Unity from the frames the server sends. Exit code 1 on failure.
using System;
using System.Collections.Generic;
using StaticVoid;

namespace UnityEngine { }

static class CombatEventsCheck
{
    static int failures;

    static void Expect(bool ok, string what)
    {
        if (ok) return;
        failures++;
        Console.Error.WriteLine("FAIL " + what);
    }

    static CombatEvents events;
    static readonly List<string> heard = new List<string>();
    static CombatEvent last;

    // A page that has just loaded the room, and whatever stood in it.
    static void Join(string room, StaticVoidSwing[] swings = null, StaticVoidAttack[] attacks = null, StaticVoidStrike[] strikes = null)
    {
        Swings(true, room, swings ?? new StaticVoidSwing[0]);
        Attacks(true, room, attacks ?? new StaticVoidAttack[0]);
        Strikes(true, room, strikes ?? new StaticVoidStrike[0]);
    }
    static void Swings(bool initial, string room, params StaticVoidSwing[] rows) =>
        events.Swings(new StaticVoidSwingFrame { roomId = room, rows = rows, initial = initial });
    static void Attacks(bool initial, string room, params StaticVoidAttack[] rows) =>
        events.Attacks(new StaticVoidAttackFrame { roomId = room, rows = rows, initial = initial });
    static void Strikes(bool initial, string room, params StaticVoidStrike[] rows) =>
        events.Strikes(new StaticVoidStrikeFrame { roomId = room, rows = rows, initial = initial });

    static StaticVoidSwing Swing(string who, uint seq, string reason = "", uint hits = 0) =>
        new StaticVoidSwing { identity = who, roomId = "a", seq = seq, side = "rl", arc = 60, stop = 60, reason = reason, hits = hits, weapon = "sword" };
    static StaticVoidAttack Attack(string target, string who, uint seq, string phase, string side = "rl", string weapon = "mace") =>
        new StaticVoidAttack { key = target + ":" + who, roomId = "a", target = target, who = who, seq = seq, phase = phase, side = side, weapon = weapon };
    static StaticVoidStrike Strike(string by, uint swing, uint place, string target, string outcome) =>
        new StaticVoidStrike { roomId = "a", by = by, swing = swing, place = place, target = target, outcome = outcome, x = 3, y = 2, z = 1 };

    // What was heard since the last look.
    static string Heard()
    {
        var all = string.Join(", ", heard.ToArray());
        heard.Clear();
        return all;
    }
    static void Hears(string expected, string what)
    {
        var got = Heard();
        Expect(got == expected, what + ": \"" + got + "\", not \"" + expected + "\"");
    }

    static void Start()
    {
        events = new CombatEvents();
        events.Happened += e => { last = e; heard.Add(e.kind + " " + e.by + (e.target == "" ? "" : ">" + e.target) + " " + e.weapon + " " + e.seq); };
        heard.Clear();
    }

    static int Main()
    {
        // A player, this one or another: nothing as it winds up, one swing as
        // it lets go, nothing as the same swing's row fills in or repeats.
        Start(); Join("a");
        Attacks(false, "a", Attack("player", "aa", 1, "release"));
        Hears("", "a player winding up");
        Attacks(false, "a", Attack("player", "aa", 1, "strike"));
        Swings(false, "a", Swing("0xAA", 1));
        Hears("swing player:aa sword 1", "a player lets go, by one row of the two");
        Swings(false, "a", Swing("0xAA", 1, "end", 1));
        Swings(false, "a", Swing("0xAA", 1, "end", 1), Swing("bb", 1));
        Hears("swing player:bb sword 1", "its row filling in is no second swing");
        Swings(false, "a", Swing("aa", 2), Swing("bb", 1));
        Hears("swing player:aa sword 2", "the next one is");

        // An NPC and the creature, from their attack rows; an archer lets no swing go.
        Start(); Join("a");
        Attacks(false, "a", Attack("npc", "Camp/1", 4, "release"), Attack("creature", "a", 1, "windup", ""), Attack("npc", "bow", 1, "strike", "shot"));
        Hears("", "winding up, or shooting");
        Attacks(false, "a", Attack("npc", "Camp/1", 4, "strike"), Attack("creature", "a", 1, "windup", ""));
        Hears("swing npc:Camp/1 mace 4", "an NPC lets go");
        Attacks(false, "a", Attack("npc", "Camp/1", 4, "strike"), Attack("creature", "a", 1, "strike", "", ""));
        Hears("swing creature  1", "the creature does");
        Attacks(false, "a", Attack("npc", "Camp/1", 5, "release"), Attack("creature", "a", 2, "windup", ""));
        Attacks(false, "a", Attack("npc", "Camp/1", 5, "cancel"), Attack("creature", "a", 2, "cancel", ""));
        Hears("", "an interrupted swing is never let go");

        // Impacts: each once, as its row arrives, for whoever swung.
        Start(); Join("a");
        Swings(false, "a", Swing("aa", 1));
        Strikes(false, "a", Strike("aa", 1, 0, "npc:x", "hit"));
        Expect(last.kind == CombatEvent.Flesh && last.x == 3 && last.y == 2 && last.z == 1, "an impact is where the server says");
        Strikes(false, "a", Strike("aa", 1, 0, "npc:x", "hit"), Strike("aa", 1, 1, "player:0xBB", "blocked"));
        Strikes(false, "a", Strike("aa", 1, 0, "npc:x", "hit"), Strike("aa", 1, 1, "player:0xBB", "blocked"), Strike("aa", 1, 2, "", "wall"));
        Hears("swing player:aa sword 1, flesh player:aa>npc:x sword 1, block player:aa>player:bb sword 1, wall player:aa sword 1", "through a body and a shield to a wall");
        Swings(false, "a", Swing("aa", 2));
        Strikes(false, "a");
        Hears("swing player:aa sword 2", "a miss is only its swing");
        Strikes(false, "a", Strike("aa", 2, 0, "npc:x", "kill"));
        Hears("flesh player:aa>npc:x sword 2", "a killing blow lands too");
        Attacks(false, "a", Attack("npc", "x", 1, "strike"), Attack("creature", "a", 1, "strike", "", ""));
        Heard();
        Strikes(false, "a", Strike("npc:x", 1, 0, "", "wall"), Strike("", 1, 0, "player:aa", "hit"));
        Hears("wall npc:x mace 1, flesh creature>player:aa  1", "an NPC's and the creature's land as a player's do");
        Strikes(false, "a", Strike("npc:x", 2, 0, "", "tickled"));
        Hears("", "an outcome from a newer server is no known sound");

        // Joining late, and coming back: what stands in the room is over.
        Start();
        var standing = new[] { Swing("aa", 7, "end", 1) };
        var fought = new[] { Attack("npc", "x", 3, "strike"), Attack("npc", "y", 9, "release") };
        var struck = new[] { Strike("aa", 7, 0, "npc:x", "hit") };
        Join("a", standing, fought, struck);
        Swings(false, "a", standing); Attacks(false, "a", fought); Strikes(false, "a", struck);
        Hears("", "a late joiner hears nothing old, nor from the frame repeated");
        Attacks(false, "a", fought[0], Attack("npc", "y", 9, "strike"));
        Hears("swing npc:y mace 9", "but the swing that was winding up as they came");
        Join("a"); Join("a", standing, fought, struck);
        Hears("", "a dropped connection that comes back, twice over");
        Strikes(false, "a", Strike("aa", 8, 0, "npc:x", "hit"));
        Hears("flesh player:aa>npc:x sword 8", "and the next blow is heard");
        Swings(false, "b", Swing("cc", 2)); Strikes(false, "b", Strike("cc", 2, 0, "", "wall"));
        Hears("", "another room's first frame, marked or not");

        // Someone who left counts from 1 again.
        Start(); Join("a", new[] { Swing("aa", 1) });
        Swings(false, "a"); Swings(false, "a", Swing("aa", 1));
        Hears("swing player:aa sword 1", "back in the room, a first swing is new");

        // What a game plays for them.
        var any = new CombatSoundTable.Sound { @event = "swing", clips = new[] { "a", "b" } };
        var own = new CombatSoundTable.Sound { @event = "swing", weapon = "mace", clips = new[] { "m" } };
        var empty = new CombatSoundTable.Sound { @event = "swing", weapon = "pike" };
        var table = new CombatSoundTable { sounds = new[] { any, own, empty } };
        Expect(table.For("swing", "sword") == any && table.For("swing", "mace") == own && table.For("swing", "pike") == any, "a weapon's own sound, else any weapon's");
        Expect(table.For("wall", "mace") == null, "nothing named, nothing played");
        Expect(CombatSoundTable.Clip(any, new CombatEvent { seq = 3 }) == "b" && CombatSoundTable.Clip(any, new CombatEvent { seq = 4 }) == "a"
            && CombatSoundTable.Clip(any, new CombatEvent { seq = uint.MaxValue, place = 1 }) == "a", "clips in turn");

        // Quieter further off, silent from far on, with no step anywhere.
        Expect(CombatSoundTable.Falloff(0, 1, 30) == 1 && CombatSoundTable.Falloff(1, 1, 30) == 1, "all of it close by");
        Expect(CombatSoundTable.Falloff(30, 1, 30) == 0 && CombatSoundTable.Falloff(900, 1, 30) == 0, "nothing from far on");
        for (double d = 0; d < 32; d += .01)
        {
            float here = CombatSoundTable.Falloff(d, 1, 30), next = CombatSoundTable.Falloff(d + .01, 1, 30);
            if (next > here || here - next > .02f) { Expect(false, "falls smoothly at " + d); break; }
        }
        Expect(CombatSoundTable.Falloff(3, 5, 5) == 1 && CombatSoundTable.Falloff(6, 5, 5) == 0, "a hard edge is allowed");

        // In step with the crescent as drawn: at its reach after the whole launch.
        Expect(CombatSoundTable.ContactSeconds(1.5, .16) == .16 && CombatSoundTable.ContactSeconds(9, .16) == .16
            && CombatSoundTable.ContactSeconds(0, .16) == 0 && Math.Abs(CombatSoundTable.ContactSeconds(.75, .16) - .08) < 1e-9, "heard as the crescent gets there");

        if (failures == 0) Console.WriteLine("PASS combat events: one per swing let go and per confirmed impact, players, NPCs and the creature alike; none for a wind-up, a repeat, a late join or a reconnect");
        return failures == 0 ? 0 : 1;
    }
}
