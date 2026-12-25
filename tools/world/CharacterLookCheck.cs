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
        new ItemLookData { id = "shield", held = "shield", grip = 1, holsterOff = "back", offPose = "shieldRest" },
        new ItemLookData { id = "bow", held = "bow", grip = 2, socket = "grip.l", holster = "back", pose = "bowReady", offPose = "bowReady" },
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

        // A server with items: armour slots are worn, the active kit is held.
        var kv = (Func<string, string, KeyValuePair<string, string>>)((slot, id) => new KeyValuePair<string, string>(slot, id));
        var carried = new[] { kv("feet", "boots_leather"), kv("ammo", "quiver"), kv("kit0.mainHand", "sword"),
                              kv("kit0.offHand", "shield"), kv("kit1.mainHand", "bow"), kv("pack:0", "boots_iron") };
        var fromItems = CharacterLook.FromItems(carried, 0, true, false, "", items);
        Expect(fromItems.mainHand == "sword" && fromItems.offHand == "shield" && fromItems.drawn && fromItems.grip == 1,
               "the active kit is drawn in both hands");
        Expect(fromItems.worn.Length == 2 && fromItems.worn[0] == "quiver" && fromItems.worn[1] == "boots_leather",
               "armour slots are worn in slot order; the backpack and the other kit don't show");
        CharacterLookResolver.Resolve(rig, items, fromItems, parts, sockets);
        Expect(parts["foot.l"] == "boot_leather_l" && parts["foot.r"] == "boot_leather_r" && parts.Count == 4,
               "boots in the feet slot replace both feet, no extras");
        CharacterLookResolver.Resolve(rig, items, CharacterLook.FromItems(new[] { kv("kit0.mainHand", "sword") }, 0, true, false, "", items), parts, sockets);
        Expect(parts["foot.l"] == "foot_l" && parts["foot.r"] == "foot_r", "taking the boots out of the feet slot restores base feet");
        var other = CharacterLook.FromItems(carried, 1, true, true, "", items);
        Expect(other.mainHand == "bow" && other.offHand == "" && other.grip == 2, "switching kits holds the other kit, two-handed");
        var holstered = CharacterLook.FromItems(carried, 0, false, false, "", items);
        Expect(holstered.mainHand == "sword" && !holstered.drawn, "a holstered kit shows on the back");
        var loadout = CharacterLook.FromItems(carried, 0, false, false, "bow boots_leather", items);
        Expect(loadout.mainHand == "bow" && loadout.drawn && loadout.grip == 2, "holstered kit: the hands show the equipment string's weapon");
        Expect(loadout.worn.Length == 2 && loadout.worn[0] == "boots_leather" && loadout.worn[1] == "quiver",
               "the string's worn ids come first, and an item worn twice shows once");
        var drawnOverLoadout = CharacterLook.FromItems(carried, 0, true, false, "bow", items);
        Expect(drawnOverLoadout.mainHand == "sword" && drawnOverLoadout.drawn, "a drawn kit wins over the string's weapon, as on the server");
        var emptyKit = CharacterLook.FromItems(new[] { kv("feet", "boots_leather") }, 0, true, false, "bow", items);
        Expect(emptyKit.mainHand == "bow" && emptyKit.drawn, "an empty kit leaves the string's weapon in hand");
        Expect(CharacterLook.FromItems(null, 0, true, false, "bow boots_leather", items).SameAs(legacy), "no items: the string alone");

        // An NPC with items of its own: those alone, drawn, and bare once it dropped them.
        var fighter = CharacterLook.FromCarried(new[] { kv("feet", "boots_leather"), kv("kit0.mainHand", "sword"), kv("pack:0", "bow") }, items);
        Expect(fighter.mainHand == "sword" && fighter.drawn && fighter.grip == 1 && fighter.worn.Length == 1 && fighter.worn[0] == "boots_leather",
               "an NPC shows the items it carries, its weapon drawn");
        var climbing = CharacterLook.FromCarried(new[] { kv("feet", "boots_leather"), kv("kit0.mainHand", "sword") }, items, 1);
        Expect(climbing.mainHand == "" && climbing.offHand == "" && climbing.worn.Length == 1,
               "an NPC selecting its empty kit leaves the hands free, but retains armor");
        var bowman = CharacterLook.FromCarried(new[] { kv("kit0.mainHand", "bow") }, items);
        Expect(bowman.mainHand == "bow" && bowman.grip == 2, "an NPC holds a two-handed weapon in both hands");
        Expect(CharacterLook.FromCarried(new KeyValuePair<string, string>[0], items).SameAs(new CharacterLook()),
               "an NPC that dropped everything is bare");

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

        // Items shown by themselves (on the ground, in a slot): which models, which way up.
        Expect(string.Join(",", ItemDisplay.Models(items["sword"])) == "sword", "a held item shows its held model");
        Expect(string.Join(",", ItemDisplay.Models(items["boots_leather"])) == "boot_leather_l,boot_leather_r", "boots show both boots");
        Expect(string.Join(",", ItemDisplay.Models(items["hood"])) == "hood_hair", "a hidden part adds no model");
        Expect(ItemDisplay.Models(new ItemLookData { id = "rock" }).Length == 0 && ItemDisplay.Models(null).Length == 0,
               "an item with no art shows no model, so the engine keeps its block");
        ItemDisplay.Axes(3, 20, 1, out var along, out var up);
        Expect(along == 1 && up == 2, "a blade lies along its length, flat side up");
        ItemDisplay.Axes(10, 2, 12, out along, out up);
        Expect(along == 2 && up == 1, "a shield lies on its face");
        ItemDisplay.Axes(7, 7, 7.2f, out along, out up);
        Expect(up == 1 && along != 1, "a helmet with no clearly thin side keeps its own y up");
        ItemDisplay.Axes(1.2f, .14f, .14f, out along, out up);
        Expect(along == 0 && up == 1, "a long block lies along its length, its own top up");
        ItemDisplay.Axes(3, 12, 3, out along, out up);
        Expect(along == 1 && up != 1, "a mace lies down along its haft");
        ItemDisplay.Axes(9, 3, 6, out along, out up);
        Expect(along == 0 && up == 1, "a pair of boots stands on its soles");

        // Held poses: a drawn item's pose (main hand) or offPose (off hand).
        var poses = new List<string>();
        var held = Items();
        CharacterLookResolver.HeldPoses(held, new CharacterLook { mainHand = "sword", offHand = "shield" }, poses);
        Expect(poses.Count == 1 && poses[0] == "shieldRest", "a drawn shield in the off hand holds its rest pose");
        CharacterLookResolver.HeldPoses(held, new CharacterLook { mainHand = "sword", offHand = "shield", drawn = false }, poses);
        Expect(poses.Count == 0, "holstered, nothing is held");
        CharacterLookResolver.HeldPoses(held, new CharacterLook { mainHand = "shield" }, poses);
        Expect(poses.Count == 0, "a shield in the main hand names no main-hand pose");
        CharacterLookResolver.HeldPoses(held, new CharacterLook { mainHand = "bow", offHand = "shield", grip = 2 }, poses);
        Expect(poses.Count == 1 && poses[0] == "bowReady", "a two-handed bow holds its pose and the off hand none");
        CharacterLookResolver.HeldPoses(held, new CharacterLook { mainHand = "bow", offHand = "bow" }, poses);
        Expect(poses.Count == 1, "each pose once");
        CharacterLookResolver.HeldPoses(held, null, poses);
        Expect(poses.Count == 0, "no look, no pose");

        // Spawned NPCs: the creature's own kind, else the default NPC kind,
        // else nothing (the engine keeps its plain block).
        var npcSet = new HashSet<string> { "player", "npc:trader", "npc" };
        Func<string, bool> has = npcSet.Contains;
        Expect(NpcKinds.For("trader", has) == "npc:trader", "an NPC with its own kind uses it");
        Expect(NpcKinds.For("bandit", has) == "npc", "an NPC without its own kind uses the default NPC kind");
        Expect(NpcKinds.For("", has) == "npc" && NpcKinds.For(null, has) == "npc", "an unnamed NPC uses the default NPC kind");
        Func<string, bool> playersOnly = new HashSet<string> { "player", "creature", "viewmodel" }.Contains;
        Expect(NpcKinds.For("trader", playersOnly) == null, "a set with no NPC kinds keeps the plain block");
        Expect(NpcKinds.For("player", kind => kind == "npc" || kind == "player") == "player", "a person's likeness is drawn as a person");
        Expect(NpcKinds.For("player", kind => kind == "npc") == "npc" && NpcKinds.For("bandit", kind => kind == "player") == null, "and nobody else is");
        Expect(NpcKinds.For("trader", null) == null, "no character set keeps the plain block");
        Func<string, bool> ownOnly = new HashSet<string> { "npc:trader" }.Contains;
        Expect(NpcKinds.For("trader", ownOnly) == "npc:trader" && NpcKinds.For("bandit", ownOnly) == null,
               "without a default, only NPCs with their own kind get a rig");
        Expect(NpcKinds.Creature("npc:trader") == "trader" && NpcKinds.Creature("npc:") == "",
               "the creature name comes from the asked kind");
        Expect(NpcKinds.Creature("player") == null && NpcKinds.Creature("npc") == null && NpcKinds.Creature(null) == null,
               "other kinds are not NPCs");

        if (failures > 0) Environment.Exit(1);
        Console.WriteLine("PASS character looks: boots swap and restore, NPC rig parts, order, hiding, hands, holster, two-handed, legacy equipment, item slots and kits, an NPC's own items, confirmed swings, items shown by themselves, held poses, spawned NPC kinds");
    }
}
