# The Static Void Editor

It opens a game's directory, shows everything in it, and changes what people
make by hand. It is a Static Void app: the engine's own client draws it and
the engine's own rules decide what is valid. It knows no game.

**Now there is** a start screen that asks which game to open, and for that game
its data, saving, the whole window with its lists, forms and pickers, a picture
to drag boxes in, one to paint the tiles of buildings and towns in, one for the walls along their sides, one for what lies where in a structure, and beside it the tile, character or item as the engine draws it. In the desktop
app **Load** plays a game in the same window. Elsewhere what it saved
can be played by a command of its own (below).

## Starting it

With Unity 6000.3.30f1 in `UNITY`, build it once. The build knows no game:

    tools/build-editor.sh /abs/new/folder

**As a desktop app**, which is how people get it, for Windows:

    packaging/static-void/build.sh win32 x64 /abs/new/folder/unity/out PLAYER_WEB SERVER static-void-windows-x64.zip

([packaging](../packaging/README.md) says how the other two are made, once for every game.)
What is in that archive runs on a computer that has nothing else: no checkout of
the engine, Node, npm or SDK. Started alone it shows the start screen.
Started with a game's directory and what to do with it, it does that at once:

    "Static Void.exe" "C:\My Games\pocket yard" --edit

| | |
| --- | --- |
| `--load` | Plays it. |
| `--edit` | Edits the game itself. The files that a save changes are kept as they were. |
| `--edit-copy` | Makes a new copy each time and edits that. |

With a directory alone the start screen has it in place and asks what to do.

A file named `static-void.start.json` beside the program says the same, so a
game can be handed out in one folder with the program as it is:

    {"directory": "my game", "mode": "load"}

`mode` is `load`, `edit` or `edit-copy`. The directory counts from the program's
folder, wherever it is started from. What the command line says goes before what
the file says, each of the two on its own. If either is missing or something is
wrong with them, the start screen says what, and asks.

**Game > Play** (F5) goes from the editor to playing the game as it was saved, and
**Game > Edit** (Shift+F5) back. Changes that aren't saved are asked about first. **Game > Another
game…** goes to the start screen from either. A game that was only loaded isn't open to
edit, so from there Shift+F5 goes to the start screen too, with its folder in place.

Playing a game runs its rules, a program that can do anything the user can. So the app
asks before it does, also with `--load` or that file, once in each window for exactly
those rules. Without a yes nothing of the game runs.

Another start while it runs is another window, and **File > New window** too.
More on it is in [packaging](../packaging/README.md).

**From a checkout**, for work on the editor:

    node project/host.cjs --app /abs/new/folder/unity/out

It answers with one line. The `link` in it opens the editor in a browser on this
computer, for as long as that program runs. It asks which game to open. One that
is named is opened without asking:

    node project/host.cjs GAME --app ...                    # the game itself
    node project/host.cjs GAME --copy NEWFOLDER --app ...   # a copy, made there

In Unity's own editor there is no page: set `SV_EDITOR_LINK` to that link before
Unity starts, put an `EditorApp` on an empty object in an empty scene, and play.

## Which game

Static Void starts by asking for a game's folder, and whether to load that game
or to edit it. The path can be typed or pasted, and **Choose a folder…** opens
the computer's own window for that, where whoever started the host has one
(`pick` of `host.cjs`). Elsewhere **Look for a folder…** goes through the folders
in the start screen itself. Below are the games that were loaded or edited
lately: a click puts the folder of one in place.

- **Load** plays the game, where whoever started the host can (`load` of
  `host.cjs`), as the desktop app does. The folder is only read, and what can't be played
  says why. Started from a checkout as above it only edits, and says so.
- **Edit** opens it in the editor. Unless **Change the game itself** is picked
  that is a copy, made then, and the game is only read. Otherwise what is saved
  goes into the game's own files, and the ones that change are kept as they were
  before. A copy that was made here is gone on with as it is.

A folder that isn't there, isn't a game or has something missing is said in
words, with what is missing. **Games** in the window goes back to the start
screen, and the game that was open stays as it is until another is picked.

What the editor remembers is in `.static-void` in the user's home, or in the
folder that `STATIC_VOID_HOME` names, and never in a game's directory:
`recents.json`, `copies`, `backups` and `goes.json`, which has what went where in
the last games that were saved (see below). The editor never deletes a copy or a
backup. Taking a game off the list leaves its folder alone too.

## Playing what it saved

In the desktop app that is F5. As an app of the game's own, build the player once. It knows no game either:

    tools/build-player.sh /abs/new/player

Then, for any game's directory, an edited copy or not:

    NODE_PATH="$STATIC_VOID_SDK_ROOT" node project/play.cjs GAME --player /abs/new/player/unity/out --out NEWFOLDER --trust-rules
    npx electron@45.8.2 NEWFOLDER

and **Play solo** in the window that opens. `NEWFOLDER` is the desktop app that
every game gets (`packaging/desktop`), with the world server built from the game's
rules, world and tiles, and its tiles, characters, items, sounds and every list
of playtest goals beside the page. It
needs what the server's build needs ([its README](../network/world/README.md)):
Linux, `bwrap`, `SPACETIMEDB_283` and `STATIC_VOID_SDK_ROOT`. The game's directory
is only read. As with every new version of a game, each edit starts in a new
world of its own, apart from those of the game as it was released.

It is the engine's runtime and the same server as in the game's own build, but
only what the engine does with data by itself. What a game does with code or
Unity files of its own isn't in it: tiles without a `shape`, its models, materials
and music, and controls such as its attacks.

**Sounds** are played by the engine as in the game's own build: its four files of
them (moving, fighting, gear and used items) as they were saved, with the clips
that they name. Those have to be `.wav`, `.mp3` or `.ogg`, which a page can play,
and no two may have the same name. Data may spell a name with other capitals than
the file has, as Unity finds it either way. The editor's picker shows any other last, with
why it can't be used and what to do about it, and no sound that is changed can be
saved with it. One that was in the data before stays as it is: the player leaves
such a clip out and says which it is. What nothing in the engine does by itself, such
as an attack that only a game's own controls make, isn't heard from this player.

**Goals** (G) shows a game's playtest goals as they were saved: with several
lists it asks which, by their titles. Progress is kept for the game as it is, so
after an edit of it they begin again. Goals that wait for an event that only a
game's own code raises can be read there, and never get done.

## Saving

**Tiles, playtest goals, sounds, and what players see of items can be saved.** Every other kind of data can be
looked at and no more, until there is a way to tell whether a change to it is
right. See "What can be saved" below.

## The parts

| Part | Where | Does |
| --- | --- | --- |
| Host | `project/host.cjs`, with `games.cjs` and what that uses | Finds and opens a directory, copies it, remembers it, runs the engine's check, saves |
| Data | `ProjectData` and what it uses, in `Authoring/` in the package | Records, forms, references, search, undo |
| Window | `EditorScreen` and what it uses, there too | Start screen (`GamePicker`), browser, forms, dialogs, pictures to work in |
| Player | `Packages/com.brooswit.staticvoid.player`, and `project/play.cjs` | Plays any game's directory with the data that it finds beside its page |
| Desktop app | `packaging/static-void` | Electron windows for the App, each with a host of its own, and the folder window |
| App | `Packages/com.brooswit.staticvoid.editor`, and its page in `project/app/` | An `ISurface` that Unity draws, an `IHost` that asks over HTTP, and tiles, characters and items as the engine draws them |

Nothing in `Authoring/` uses Unity or files. The window draws on an `ISurface`
(boxes, lines of text, where to type) and reaches the host through an `IHost`, so
the app has to give it only those two. The app is a package of its own that a
game doesn't get with the engine.

A tile's picture is not a second way to draw tiles: `TileView` gives a real
`StreamedWorld` a world of level ground with that one tile, as the server would
send it. It has the engine's plain colours and not the materials of the game.
A tile without a shape has no such picture, as the engine leaves it to the game
to draw it, and shows its boxes only.

`LookView` does the same for the art of characters and items, with the engine's
own `CharacterLibrary`: a voxel model, a skeleton with what is on it by itself, a
kind of character with what it wears and holds, standing there as in the game, and
what an item looks like, also beside the item itself. An item without art has no
picture. This is only to look at: none of that art can be changed here yet.
Both are a `Likeness`, which has the camera and the turning.

The host gives the editor one thing, what `openProject` says of a directory,
and the text of the files it names. It gets back the text of the files that
changed. So the editor can't write a file, and the one place that can
(`saveProject`) checks what kind of record it is, who owns it, every field of
it and what the engine thinks of the game, whatever the editor did.

The host runs beside the editor and is asked over HTTP, on this computer only
and only with the key that it made as it started, so a web page can't read a
game through it. A window says which game each save is for, so two windows with
two games don't mix them up, and only a game that was opened can be saved to.

Saving runs the game's rules in the engine's check. The window shows them first
and asks, once for exactly those rules.

A save takes seconds, as the engine checks the whole game each time. Until its
answer is there, the window says that it is saving and for how long, and takes
no other change. `tools/authoring/save-time.cjs` measures it for any game. For
one as large as Prototype Night it was 4 seconds for the first save after the
start and 2 for each later one, on 4 processors with nothing else to do. A
computer that is busy with other work takes several times that.

### Towns that saved rooms would lose

A server that starts with other data goes on with a saved town only where that
lies as it did. Else it founds it anew, and what was built, stored and learned
there is gone. Many things can move a town: its size and distance, its wall, how
wide a plan is, the ground. A save that touches any of them saves nothing yet if
([`standing.cjs`](standing.cjs)):

- **towns go:** the server's own code says so of a town that the game has, in any
  world that its rooms have, by today's order or by any from before. The window
  names them.
- **nobody can tell:** the change isn't one that surely moves none. A town that went
  over from one order to the next as it was built can stand in too many ways to
  look at each, so none of these counts as looked at.
- **the game as it was can't be looked through:** the server refuses it, or doesn't
  get all of its towns laid out. Its rooms may be from before it was so.

The window then asks, and `Save anyway` saves, if it is still the same change. What
surely moves none, and isn't asked about: anything that no town lies by, such as a
price or a stock; one more plan, building or name; and another order of building, if
the one so far goes to the former ones.

It doesn't know which rooms there are, so it asks for a game that was never
played, too. It goes by towns with all that they can have, so it may name one
that no room had come as far with. It is about towns alone, and only about a save
made here: what is changed in the files by hand isn't asked about.

For Prototype Night on 4 processors, finding out took 8 seconds more for the first
such save and 5 for each later one. Other saves take no longer than before.

## What nobody touched stays as it was

A file is kept as text and a change replaces just the piece that it is about
(`JsonText`). Opening and saving gives the same bytes, and changing a tile's
colour changes one number in one line. Fields that the editor doesn't know are
kept, and shown.

Nothing here can tell what a field is for that nobody described, so it can't be
taken out, changed or put in, however deep it is, and a number in it can't even
be written another way. What it is in has to stay too: a box, a ledge or a whole
list goes only if all of it is described, and a record that holds such a field
can't be duplicated. Boxes can be reordered, and others beside it added, changed
or taken out. The save refuses all else with nothing written
([`untouched.cjs`](untouched.cjs)), for every kind that can be saved. The editor
refuses the same sooner and in the same words (`Untouched.cs`), and
[`cases/untouched.json`](cases/untouched.json) holds both to it.

## What can be saved

A kind of data can be saved once [`validate.cjs`](validate.cjs) has a
validator for it. That has to know everything that the server and the client
make of each field. The engine's own check isn't enough by itself: it is what
the server does with the tiles, world and rules when it starts, so it doesn't
see sounds, characters or what players see of items at all, and says nothing of a tile's colours.

| Kind | Can be saved | Why |
| --- | --- | --- |
| Tile | yes, where the game says it is made by hand | each field is checked by its description, and shapes, ledges, beams and paint by the server as well |
| Playtest goal, and what a list of them says of itself | yes, the same | `PlaytestRun.cs` refuses a list for one goal that is wrong, and their descriptions have all that it asks and more. So every goal in a list is checked when it is saved, also one that was wrong before, which the editor then goes to. Which events there are only a game's code knows, so a misspelt one isn't found |
| World settings, structures, spawn lists, mounts and where they stand | yes, the same | the server refuses what it can't run, and every save asks it. It says so of the first thing only, and lets by what does nothing or not what it seems to, so their descriptions have each limit as well and say it at the field. [`cases/world.json`](cases/world.json) has what is left to the server, such as a structure that is a part of itself. What a creature is, only the game's rules and models know, so a misspelt one isn't found |
| Building tilesets and their tiles | yes, the same | the server leaves out what a drawing has a sign for that nothing says anything of, and heights where there are no storeys. So here each sign has to stand for something, a drawing is as large as the tileset's tiles, and what only towers have needs the height of a storey. Which tiles fit beside each other, and whether any building at all comes of them, only the server finds out, and it says nothing of a structure that it can't build: it isn't there. Load shows that |
| What a town studies, and the units that are called there | yes, the same | the server refuses a town that couldn't live, and every save asks it: a study that comes before the one it is after or changes nothing, a price that no town can come by, one that is called by nobody. It says nothing of a title that is empty or of an item that there isn't, so their descriptions do. [`cases/town.json`](cases/town.json) has which is whose. What a creature looks like, only the game's models know |
| Who lives in a town | yes, the same | the server checks all that a town lives by: who can be trained where and for what, who takes up which job from whom, stalls, calls. What it says nothing of, their descriptions do: a title that is empty, an item that there isn't. And whether a set of gear fits together, a sword on a head or two hands' work beside a shield, `project/check.cjs` asks the engine's own rule for what somebody can wear, as a server would only find out when it hands the set to somebody. [`cases/town.json`](cases/town.json) has which is whose. Which items go in which place of their gear only the game's rules know. A save asks them anyway, so the first one brings that along, and from then on the editor offers what goes there first and the rest greyed, until the rules, the engine's or the world's usable things are others. Opening a game never runs its rules |
| Town buildings, deposits | yes, the same | the server checks what a building is built as, what it makes, from what and where in its rooms, who works in it, what it keeps and sells, and that what is dug stands in one cell. Names that nothing goes by, their descriptions check: an empty title, no such unit. What a script makes of a building, as a shop's `wares` in Prototype Night, is only shown, and the rest of it can be changed. [`cases/folk.json`](cases/folk.json) has which is whose, in a world whose towns have folk |
| What a town's buildings are built from: their plans, and the price and strength of each block | yes, the same | the server checks a plan's sizes, floors and doors, that its tileset has the groups, rooms, walls and stairs it names, and that a block can be come by. It finds out only while people play that a plan can't be laid out, and says nothing: that building never comes. So `project/check.cjs` lays each plan out before a save, with the engine's own code, and sees that it would stand in every town, with its cellar and without. [`cases/plans.json`](cases/plans.json) has which is whose |
| Town tilesets, their tiles, and stairs and ladders | yes, the same | the server checks every tile's drawing, sides and places to work at, and that people can get through where a side says so. It says nothing of a word that no tile has on a side, which is most likely a slip: their descriptions do. What a plan calls for by a word is found by that word, so the last tile of a group, the last side with a word and the last stairs of a kind can't go while a plan needs them. [`cases/town-tiles.json`](cases/town-tiles.json) has which is whose |
| Town wall patterns | yes, the same | the server checks that each side has as many columns as a tile is wide, and that what stands in them are blocks. It says nothing of a side that no tile has, nor of text in place of a number: their descriptions do. A pattern that a plan uses can't be renamed or go. It isn't tried out how a wall looks in a town, or whether people get through its doors. [`cases/wall-patterns.json`](cases/wall-patterns.json) has which is whose |
| Towns: their names, whom each is at war with and its own look | yes, the same | the server checks all of it: names, that a look has a tile of the same shape and height, which others there are, and that somebody can live there. What it lets by is a title that is empty or a number, and a word that it doesn't know: their descriptions refuse those |
| What all towns go by: the order they build in, their walls, roads, outposts, prices and folk | yes, the same | the server checks nearly all of it, and every save asks it. It knows nothing of what a game had before, and saved rooms count on that: a town goes on from the order it was begun by, and roads find their fences by their places. So those stay, and an order that is changed goes to the end of the ones from before, which the editor does at a press. Some numbers can't be held like that: with another size or distance the towns of saved rooms are founded anew. Then [the save asks first](#towns-that-saved-rooms-would-lose). [`cases/town-rules.json`](cases/town-rules.json) has which is whose |
| Camps, and creatures that an item can call | yes, the same | the server checks who comes, with what and how fast, that one creature is the same wherever it comes, and that they come within the structure that the camp stands on; every save asks it. It says so of the first thing only, so their descriptions have each limit as well, and offer only structures that a camp can stand on. A game whose rules have no `sweepHit` can only have creatures that shoot: the save says so. [`cases/camps.json`](cases/camps.json) has which is whose. What a creature looks like, only the game's models know |
| The rest of the world pack: usable things that stand in the world and all else that is in it | no | the server refuses much that is wrong with it, but nobody has gone through what it lets by |
| Sounds of moving, fighting, gear and used items, and the settings of the first | yes, the same | the client reads them with something in place of what is missing and never says that one is wrong: it is silent, or as loud from anywhere. So their descriptions have which events there are, what each may be for, and that it ends further away than it starts to fade. Each clip has to be a `.wav`, `.mp3` or `.ogg` in a folder called `Resources`, and the only one there of its name. Whether it is the right clip only ears can tell: the editor doesn't play it, but Load in the desktop app does |
| What players see of items: their names, colours and tooltips, equipment slots, conditions, gathering spots, traders, looks of areas on the ground, default keys, and the settings of the inventory | yes, the same | only the client reads them, and it never says that one is wrong: a colour that it can't read is grey, a key that there isn't is the engine's own, and of two things in one place it takes one. So their descriptions have which keys, actions and slots there are, how a colour is written, what a number is cut to, and what only one of a kind can have. Whether the game's rules have such an item, slot or condition, and give the backpack as many places, isn't looked at |
| Usable items, characters, props | no | nothing checks them |
| A kind that a game adds in its own `types` | no | the same, and a game can't say otherwise |

The save holds to this by itself. A changed file must be the same as it was in
everything but its records of these kinds, or nothing is saved (`no-validator`).
Such a record can be added, but not taken out or get another number or name, as
saved worlds and a game's code may go by it. Its form shows it, says so and has
nothing to type it in. A new one can until it is saved: a
mount or a spawn list has its name at the top of its form for as long, if
nothing goes by it yet. So can one of several that shared a number when
they were saved, or one without, so that this can be put right. What is in one
other record goes by its name there only, as each town has its own studies, and
a new one that is given the name of one that was there doesn't free that one:
the editor follows each record from the last save through every change, undo and redo, and never
goes by what it looks like. Sounds have neither, and nothing
goes by which they are, so they can be taken out as well, but never all of one
kind. A building's tiles are told apart in their own tileset only: two may each
have a wall. One can be taken out unless the stairs go by it or it is the last,
and a sign as soon as nothing is drawn with it. A tile that is wrong because its
tileset changed is found when that is saved, and the other way round, though
nobody touched it. Default keys and looks of areas can all go, as the engine has its own for
them. That counts when one is checked: with Pick up on X and nothing said of Drop,
which the engine has on X, a new player would do both at once, so X is refused
until Drop has another. So is taking Drop's out again after that, and a quick
slot more whose key is in use. Nor can one be a key that the engine itself
listens to in that game: those to walk, jump, crouch and sprint in every game, G
where there are playtest goals, and O, P, - and = where the view distance can be
changed. Nothing in a project sets those, so another key is the only way out:
the picker has the free ones first, says who has each of the others, and doesn't
give out the engine's. One that a game had before stops nobody from saving
something else. What a game's own code listens to, the editor can't know. An equipment slot has to be one of the five by
five places that fit beside the backpack. Two sounds for the same event and
thing are refused where the game would only ever hear one of them. The editor is told which kinds can
be saved and locks the others, but that is only to say so sooner.

A change to the world pack can change worlds that people play in: their land
and structures are worked out from it and from the number of each world. The
form says so. What must never change is only shown there (`fixed`): the numbers
that worlds had before each room kept its own, and which databases have the
playtest room.

The first of a kind is made as the next one is: "New ..." is under the list of
every kind that there can be another of, also where a game has none or not even
a list for them: a world pack without `ridables` gets that with its first mount,
and loses it again if that is deleted before it is saved. It gets what it can't be without, and its form says what is
left to fill in. There is no such button where a script writes all of a kind,
nor for what is in a record that can't be changed yet: a study is made from
another of its town, with Duplicate, and one more unit to call only once a unit
can get it to call. The price of a block is for a tile, so that is picked first, and
there is no Duplicate. A new plan has no words yet for its doors and outer sides, which
are those that its tileset's tiles have: Duplicate has them already. A new record never gets a name that a script gives to one of its own. The
save reads a list that isn't there as one with nothing in it.

To make another kind savable, describe all of its fields, add its validator
and a file of [`cases`](cases/tile.json) with what each field may not be. The
save and the editor are both held to the same cases, and so is `PlaytestRun.cs`
for goals (`tools/authoring/GoalCheck.cs`).

## Adding to it

Most of what a new kind of data needs is data:

- **A kind**, its fields and what it refers to: an entry in
  [`resource-types.json`](resource-types.json), or in a game's own `types`
  file. The list, the form, the pickers, "used by", search and checks of
  numbers and choices follow from it. A kind that nobody described still has a
  form, by what is in it. All of that is for looking at it: saving it takes a
  validator.
- **Whose it is**: `authored` and `generated` in the game's `static-void.json`.
  What a script makes can be looked at, and says which script.

The rest is code, by the name the data gives:

- **A picture to work in**: a type or a field has a `view`, and code gives
  `Views` an `IView` under that name, such as `BoxesView` for `boxes`. Without
  one it is a plain form. `cells` (`CellsView`) is for a list of places with an
  `x` and a `z` in a structure: the parts of one, where creatures come in it, and
  where a camp's do, whose list names the field with the structure (`stands`). One that needs Unity is given by the app, such as
  `TileView` for `tile` and `LookView` for `look`.
- **A check** that a description can't say: in `validate.cjs`, for the save, and
  as one of `ProjectData.Rules` to show it while editing. The engine's check
  has the last word all the same.

None of it goes by a game's name or by a path.

## A first way through

Tiles come first. They are what the world is made of, other data refers to
them by number, the server sends them and the client draws them, so one edit
shows whether the whole way works. The way is: copy the game, change a tile,
save, open again, check, and play the copy. `check.sh` does all but the last
through the window, on the small game and on any other it is given. With `PAGES`
set to a folder it leaves what each step looked like there, and
`tools/authoring/picture.py` draws that. Those pictures are of what the window
asked to have drawn, in another font than Unity's: they show the layout, not how
Unity draws it.

`check.sh` runs the app too, without Unity: the app's own code and the engine's
own `StreamedWorld`, on a small stand-in for Unity (`AppStubs.cs`) that has its
events, its web requests and a camera that draws a mesh's colours. That shows
that the app asks Unity for the right things, as far as the stand-in is right
about Unity. Whether Unity compiles it, and what it looks like there, only Unity
can say. The player runs on it in the same way, with the page that `play.cjs`
makes: what is made up there (`pretend.cjs`) is the player's build, the server's
and its client's. So that shows that a game's own tiles, the ones that its server
has, reach the engine, and not that anybody can walk on them. The goals are shown
by the engine's own panel there, and one that has to be met twice since an edit
that was saved and opened again is met there in just that way. A sound that was
edited is played there by the engine's own voices, with the game's own clip and as
quiet as it was saved. That it can be heard, only Unity in a real window can say.

`KeysCheck.cs` asks the engine's own lines (`keys.py` takes them out of
`StaticVoidInventory.cs`) which keys somebody gets who never played before, in
some ten thousand small games and in those it is given, and holds the editor to
that: something is wrong with the default keys just where one key does two things
or the engine has to move one. What a player chose is not in it. What else in the
engine listens to a key, `keys.py` finds in its source and in Unity's axes. It
stops if that is in a file it doesn't know, and the editor has to know the same
keys, for the same games.
