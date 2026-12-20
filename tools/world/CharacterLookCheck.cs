// What a rigged character shows for what it wears and holds
// (Runtime/CharacterLook.cs), checked without Unity. Exit code 1 on failure.
using System;
using System.Collections.Generic;
using StaticVoid;

static class CharacterLookCheck
{
    static int failures;

    static void Expect(bool ok, string what)
    {
        if (ok) return;
        failures++;
        Console.Error.WriteLine("FAIL " + what);
    }

    static RigData Humanoid() => new RigData {
        id = "humanoid",
        bones = new[] { new BoneData { name = "hips" }, new BoneData { name = "foot.l", parent = "hips" },
                        new BoneData { name = "foot.r", parent = "hips" }, new BoneData { name = "hand.r", parent = "hips" },
                        new BoneData { name = "hand.l", parent = "hips" }, new BoneData { name = "head", parent = "hips" } },
        parts = new[] { new PartData { name = "body", bone = "hips", model = "body" },
                        new PartData { name = "foot.l", bone = "foot.l", model = "foot_l" },
                        new PartData { name = "foot.r", bone = "foot.r", model = "foot_r" },
                        new PartData { name = "head", bone = "head", model = "head" } },
        sockets = new[] { new SocketData { name = "grip.r", bone = "hand.r" }, new SocketData { name = "grip.l", bone = "hand.l" },
                          new SocketData { name = "back", bone = "hips" } } };

    // A creature rig with feet but no head and no back socket.
    static RigData Beast() => new RigData {
        id = "beast",
        parts = new[] { new PartData { name = "body", bone = "hips", model = "beast_body" },
                        new PartData { name = "foot.l", bone = "hips", model = "paw_l" },
                        new PartData { name = "foot.r", bone = "hips", model = "paw_r" } },
        sockets = new[] { new SocketData { name = "grip.r", bone = "hips" } } };

    static Dictionary<string, ItemLookData> Items() => CharacterLookResolver.Index(new[] {
        new ItemLookData { id = "boots_leather", parts = new[] { new PartSwapData { part = "foot.l", model = "boot_leather_l" },
                                                                   new PartSwapData { part = "foot.r", model = "boot_leather_r" } } },
        new ItemLookData { id = "boots_iron", parts = new[] { new PartSwapData { part = "foot.l", model = "boot_iron_l" },
                                                                new PartSwapData { part = "foot.r", model = "boot_iron_r" } } },
        new ItemLookData { id = "hood", parts = new[] { new PartSwapData { part = "head", model = "" },
                                                          new PartSwapData { part = "hair", model = "hood_hair" } } },
        new ItemLookData { id = "sword", held = "sword", grip = 1, holster = "back" },
        new ItemLookData { id = "shield", held = "shield", grip = 1, holsterOff = "back" },
        new ItemLookData { id = "bow", held = "bow", grip = 2, socket = "grip.l", holster = "back" },
        new ItemLookData { id = "quiver", parts = new[] { new PartSwapData { part = "quiver", model = "quiver" } } } });

    static PlayerStep Step(string id, uint before, uint after, uint health = 3, bool look = false, bool known = true)
    {
        return new PlayerStep { identity = id, known = known, actionSeqBefore = before, actionSeq = after, health = health, lookChanged = look };
    }

    static void Main()
    {
        var parts = new Dictionary<string, string>();
        var sockets = new Dictionary<string, string>();
        var items = Items();
        var rig = Humanoid();

        CharacterLookResolver.Resolve(rig, items, new CharacterLook(), parts, sockets);
        Expect(parts.Count == 4 && parts["foot.l"] == "foot_l" && parts["foot.r"] == "foot_r", "bare rig shows its own feet");
        Expect(sockets.Count == 0, "bare rig holds nothing");

        // Boots: both feet replaced, nothing added; taking them off restores both.
        CharacterLookResolver.Resolve(rig, items, new CharacterLook { worn = new[] { "boots_leather" } }, parts, sockets);
        Expect(parts["foot.l"] == "boot_leather_l" && parts["foot.r"] == "boot_leather_r", "boots replace both feet");
        Expect(parts.Count == 4, "boots add no extra visible feet");
        Expect(parts["body"] == "body" && parts["head"] == "head", "boots leave other parts alone");
        CharacterLookResolver.Resolve(rig, items, new CharacterLook(), parts, sockets);
        Expect(parts["foot.l"] == "foot_l" && parts["foot.r"] == "foot_r", "unequipping boots restores base feet");

        // The same item on another rig: it changes only the parts that rig declares.
        CharacterLookResolver.Resolve(Beast(), items, new CharacterLook { worn = new[] { "boots_iron", "hood" } }, parts, sockets);
        Expect(parts["foot.l"] == "boot_iron_l" && parts["foot.r"] == "boot_iron_r", "NPC rig takes boots on its declared feet");
        Expect(!parts.ContainsKey("head") && !parts.ContainsKey("hair") && parts.Count == 3, "undeclared parts are ignored");

        // Order, hiding and unknown ids.
        CharacterLookResolver.Resolve(rig, items, new CharacterLook { worn = new[] { "boots_leather", "mystery", "boots_iron", "hood" } }, parts, sockets);
        Expect(parts["foot.l"] == "boot_iron_l", "a later worn item wins");
        Expect(parts["head"] == "", "an item can hide a part");
        Expect(parts.Count == 4, "unknown ids and undeclared parts change nothing");

        // Hands: drawn, holstered, two-handed.
        CharacterLookResolver.Resolve(rig, items, new CharacterLook { mainHand = "sword", offHand = "shield" }, parts, sockets);
        Expect(sockets.Count == 2 && sockets["grip.r"] == "sword" && sockets["grip.l"] == "shield", "sword and shield drawn");
        CharacterLookResolver.Resolve(rig, items, new CharacterLook { mainHand = "sword", offHand = "shield", drawn = false }, parts, sockets);
        Expect(sockets.Count == 1 && sockets["back"] == "sword", "holstered kit frees both hands; one item per socket");
        CharacterLookResolver.Resolve(rig, items, new CharacterLook { mainHand = "bow", offHand = "shield", grip = 2, worn = new[] { "quiver" } }, parts, sockets);
        Expect(sockets.Count == 1 && sockets["grip.l"] == "bow", "a two-handed bow fills its socket and nothing else");
        Expect(!parts.ContainsKey("quiver"), "a quiver is worn, never held");
        CharacterLookResolver.Resolve(Beast(), items, new CharacterLook { mainHand = "sword", drawn = false }, parts, sockets);
        Expect(sockets.Count == 0, "a rig without the holster socket shows nothing there");

        // What older servers send.
        var legacy = CharacterLook.FromEquipment("bow boots_leather", items);
        Expect(legacy.mainHand == "bow" && legacy.grip == 2 && legacy.drawn && legacy.worn.Length == 1 && legacy.worn[0] == "boots_leather",
               "one equipment string: first holdable id is drawn, the rest worn");
        var worn = CharacterLook.ParseWorn("feet:boots_leather quiver:quiver  ,hood");
        Expect(worn.Length == 3 && worn[0] == "boots_leather" && worn[1] == "quiver" && worn[2] == "hood", "slot:item tokens");
        Expect(legacy.SameAs(CharacterLook.FromEquipment("bow boots_leather", items)) &&
               !legacy.SameAs(CharacterLook.FromEquipment("bow", items)), "looks compare by value");

        // Attacks play only on a swing the server confirmed.
        Expect(CharacterEvents.ConfirmedSwing(new[] { Step("a", 4, 5), Step("b", 2, 2) }, creatureHit: true) == "a",
               "an accepted swing that hits plays the swinger's attack");
        Expect(CharacterEvents.ConfirmedSwing(new[] { Step("a", 5, 6), Step("b", 2, 2) }, creatureHit: false) == null,
               "a request refused during recovery plays nothing");
        Expect(CharacterEvents.ConfirmedSwing(new[] { Step("a", 5, 6), Step("b", 2, 3) }, creatureHit: true) == null,
               "two requests and one hit: can't tell whose landed, so neither plays");
        Expect(CharacterEvents.ConfirmedSwing(new[] { Step("a", 5, 6, look: true), Step("b", 2, 3) }, creatureHit: true) == "b",
               "a weapon switch in the same snapshot is not a swing");
        Expect(CharacterEvents.ConfirmedSwing(new[] { Step("a", 0, 6, known: false) }, creatureHit: true) == null &&
               CharacterEvents.ConfirmedSwing(new[] { Step("a", 5, 6, health: 0) }, creatureHit: true) == null,
               "a player seen for the first time, or down, plays nothing");

        if (failures > 0) Environment.Exit(1);
        Console.WriteLine("PASS character looks: boots swap and restore, NPC rig parts, order, hiding, hands, holster, two-handed, legacy equipment, confirmed swings");
    }
}
