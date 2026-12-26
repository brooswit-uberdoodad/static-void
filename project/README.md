# Games as directories

A game is to be a directory that Static Void opens. [`open.cjs`](open.cjs) finds
the files of the game in one. Nothing here knows any game by name, and opening
one only reads: it runs nothing that is in it.

```sh
node project/inventory.cjs DIRECTORY               # what data it has, by kind, and who makes it
node project/check.cjs DIRECTORY --trust-rules     # whether the engine takes it: RUNS THE GAME'S RULES (needs typescript)
```

```sh
node project/host.cjs [DIRECTORY]                  # gives the editor the games that it asks for (EDITOR.md)
node project/play.cjs DIRECTORY --player PLAYER --out NEWFOLDER --trust-rules   # makes it playable (EDITOR.md): RUNS THE GAME'S RULES
```

What uses `open.cjs` today is those four and their tests, and no more:

| | Today | To be |
| --- | --- | --- |
| Listing and checking a game | through `open.cjs` | |
| Which game to open | the editor asks, with the recent ones and folders to go through ([EDITOR.md](EDITOR.md)) | the desktop app asks as well |
| World server's build | `network/world/build.sh`, given the three files by name; `play.cjs` gives it an opened game's | from an opened game |
| Playing a game from its directory | `play.cjs`, with one player for all games that shows what the engine draws by itself | from the desktop app |
| The game people play | its data is baked into its own Unity build | opens a directory |
| Editor | opens the directory it is started with, or asks | |

## What makes a directory a game

A `static-void.json` at its root:

```json
{
  "name": "Pocket Yard",
  "tiles": "data/tiles.json",
  "world": "data/world.json",
  "rules": "rules.ts"
}
```

`tiles`, `world` and `rules` are files inside the directory, written with
forward slashes. They are the same three the server's build takes
(`network/world/build.sh`). The rest may be left out:

| Key | What it says |
| --- | --- |
| `name` | What to call the game. Without it, its Unity `productName`, or else the folder's name |
| `data` | Files by kind of document, such as `{"goals": ["a.json", "b.json"]}`, for those that can't be told by their contents |
| `types` | A file with kinds of data of the game's own, in the form of `resource-types.json` |
| `authored` | The data files that people edit as they are |
| `generated` | Records that a script of the game's writes, in those files or others |

A game that already pins the engine with a `static-void-package.lock.json`, at
its root or one folder down, opens by that file as it is. If it has a
`static-void.json` too, that may leave out all of `tiles`, `world` and `rules`,
and they are the pin's.

Other data is found by what is in it (`looks` in `resource-types.json`), not by
its name or place. Folders that start with a dot, and those Unity and npm
make, are not looked in.

## Who makes a record

An edit to a record that a script writes is lost when the script next runs, so
a game says which are whose, and `ownership.cjs` answers for any record:

* in an `authored` file and no script's: **by hand**, and it may be edited;
* in `generated`: **a script's**. It may not, and the answer names the script
  and what it reads;
* neither: **unknown**, which may not be edited either. A game that says
  nothing, as those made before this do, can be looked at and not changed.

One entry of `generated`:

```json
{"file": "data/tiles.json", "type": "tile", "keys": [1, 3], "by": "tools/tiles.py", "from": "art/tiles.json"}
```

`by` is what makes those records and `from` what it makes them from. Without
`keys` it is every record of that type, and without `type` the whole file. With
`fields`, such as `["boxes"]`, only those fields are the script's and the rest
of the record is as its file has it. `inventory.cjs` fails when an entry names a
record that isn't there. It can't tell whether what a game says is true.

## Kinds of data

[`resource-types.json`](resource-types.json) says what kinds of records there
are, which file each is in and where, and which fields it has. That a kind is
in it doesn't mean that it can be saved. The editor is to
make its lists and forms from it, so a new kind takes an entry and no code. A field
that isn't described is to show by the kind of value it has. A few kinds are to
have a picture as well (`view`), which will be code in the editor.

A type is a `list` of records, a `map` of them by name, or one `record` with the
`keys` that are its own. `at` is the path to it, where `*` is every entry.
`refs` says where in a record there are keys of other records: for pickers, for
what uses a record, and for references to nothing. Where something else may
stand there as well, `other` lists it, whatever `where` says, and `none` is what to call it if that is
nothing at all. `by` is for a reference that may also be to what a record has in
one of those fields. `many` is for a list whose `key` is only what its records
are listed by, so that several may have the same: they are told apart by where
they stand and can be taken out. `spare` is for a kind that the game has
something of its own in place of and nothing else goes by, so that any of its
records can be taken out, the last one too. `with` is the kind that there must
be one of before there can be any of this. `once` is what no two of them may
have the same of (`fields`), and what to say of it (`says`). Where such a field
is a list, that goes for each entry of it. With `unsaid` the engine has
something of its own for every choice of that field that no record is for, which
is what a new one starts with (`start`), and those count too: a game's default
keys are checked as a new player gets them. Of the choices in `among` only as
many count as the file has in that list. `held` is what the engine itself has
some of them for (`keys`, and `by` what), in no file, so that nobody else can
have them: in every game, or with `where` in those that have a kind of
`document`, and in it something other than nothing `at` a place. A save looks
at all the files as it would leave them, so a world that gets a view of far
land is refused for an inventory that opens with its key, and both can change
in one save. `min` and `max` are how many there can be in one place. A kind of
file may have a `format`, the only one that its records can be saved in. It is
`whole` if the game takes nothing of it for one record that is wrong: then a
save checks every record in it, also those that nobody changed. Its `note` is
what to know of all that is in it, on every form. The `name` of a
`map` is what may stand there for a new record: its `label` and `help`, and
`filled` or a `pattern` as a field has them. The records of a map with `keyTo` go
by the keys of that other kind, as the price of a block does by its tile. A new one
is for one of those that has none yet, and with `keyHas` only for one with that field.

Of a field, `required` is that it has to be there and `filled` that its text
can't be empty. `start` is what a new record has there at first, by what it has
in another field of its own. `when` is for which records it is: there it is
needed if it is `required`, and anywhere else it may not be. `min`, `max` and
`above` are for numbers, `over` is another field that a number has to be more
than, and `long` is for text of a few lines. A number may only go by `step`,
from 0. A text may have a `pattern`, and `says` is then what is wrong with one
that hasn't. `not` is for other fields that this one can't be there with,
also when it is `required` without them. `only` is for a yes or no that can
only be a yes, or not be there. A `ref` holds the key of a record, or with `as`
what the record has in that field: a structure is a part of another by its
name. What it has there may be a list, as the sides of a tile are, and with `split`
each of those may be several with that between them (`open|door`). Where several records make up one thing by having the same there, as tiles do
a group, `what` is what to call that, and it is picked by its name, once. `here` is for one that can only be to a record beside it, as the stairs of
a tileset are two of its own tiles. `in` names the field of the same record that says in which
one it has to be, as a plan's rooms are its `tileset`'s: only those are offered, and one of another
tileset is refused. `where` has what the record has to have in some of its fields to be picked at all, and
`fits` is what is wrong with any other: stairs begin and end on tiles that can be turned. There `"*"` is for
whatever a field has, as long as it is there: a camp stands on a structure that has a `landmark`. `or` has the other kinds that it can be to
as well, and `free` is for one that may be any name in a game that has none of
those at all. With `another` it can't be to the record that it is in: a town is not at war with itself. With `fixed` a field is only shown, and that is why. `said` is what the editor calls an
option or a value whose own name doesn't say enough. A `colour` is a number,
unless it is `written` as `text`, such as `#a0c040`, and a choice is a text unless it
is `written` as a `number`: 2 is South in the file, by what is `said` of it. An `asset` is the name of a
file of the game's that isn't data, as Unity's `Resources.Load` has it. So far
that is `sound`, and `openProject` lists those there are (`assets`), and those
that nothing should name, with why (`unusable`): one that can't be played, or a
name that several files have. `needs` is for other fields that have to be there
too, and `given` for one (`key`) that the record this one is in has to have, with
what to say where it doesn't (`says`). `first` is what a new one has at first, also
of several parts (`{"wood": 1}`),
`names` what the entries of a list are called by where they stand, as the floors of
a building, and
with `nothing` a `record` may be `null` as well.

Records can be in others, with a `*` in their `at`: a tileset has its tiles. There
the field with them is of kind `records`, and `named` if it is a map of them, and they have forms and checks of their
own. A kind may have a `body` in place of `fields`: then the whole record is that one field, as a
wall pattern is only a map from each side to what stands along it. The `view` `wall` paints such a map, one side at a time. `signs` is for an object with a field for each sign, one character, and `of`
says what each holds. With `keys` its fields are named after records instead, those
of the kind in `to`, or after the `options` there: a set of gear has an item for
each place that something is worn or held in, and `min` is how many it has at least. With `goes`
what it holds goes by the game's rules: once a save has asked them which of these go in which place, the editor offers those first.
Each place that has nothing yet is there to be filled. Without `options` there can be
hundreds, as for how many of each item a recipe makes, and one more is picked from a list.
A `where` with its `fits` is there as in a `ref`: only a floor has a block to stand in for it.
They can go by what the records have in a field too, with `as` and `split`. What
such a field holds may be a key as well that has to be `like` the one that it is named after: the
`same` in some fields, or in those of a part of them (`ledge.base`), a list in any order, and with
or without the ones in `has` as that is. A field that means nothing for a record, by its `when`,
doesn't count. So a town's own look has a tile of the same shape in place of another, with the same
ledge or beam to the number, as the engine's `alike` (`tower.ts`) wants them. The
editor starts a new one with the record itself. A list of text that is `drawn` is rows of those signs, as
many each way as the field `size` of the record it is in says, by the `signs` in
another field there. The `view` `drawing` paints them, and shows what the engine has as
`objects`, `void`, `stations` and `sockets` with them. A list with `asMany` has as many
entries as that field of the record it is in says, as a wall has a column for each cell of a tile. A type that is of use only beside
another says so by `with`: a town's tiles are not offered in a game without towns.

Saved rooms may go by what a game had before, so some of it has to stay. With `kept` the
entries of a list keep their places and what they are, or with `by` only that field of
theirs, and more can be put after them. `says` is why. With `past` (`in`, `says`) a
field can be changed if what it was becomes the last entry of the list next to it, as the
order in which towns build: the editor offers to put it there. Both are held against what the
file has, so what was added and not saved yet can go again. `lost` in `untouched.cjs` is
the one for the save, and `Untouched.Lost` the editor's.

What moves a town can't be held like that, so a save asks. `check` says in `loses`
which towns of saved rooms the server would found anew, or that nobody can tell, and `saveProject` answers
`{ok: false, code: 'loses', problem, agree}` and writes nothing, unless it got that
very `agree` ([EDITOR.md](EDITOR.md#towns-that-saved-rooms-would-lose)).

What several kinds have alike is written once, in `parts` at the top of the file:
a price, somebody's skills, a set of gear, a recipe. A `record` then gives the name of one as
its `fields` or among them, and a list as its `of`. [RESOURCES.md](RESOURCES.md) is where each stands.

`inventory.cjs` fails when a game has data that no kind covers, so a new part
of the world pack can't go unseen.

## The check

`check.cjs` puts a game's tiles, world and rules through what the world server
does with them when it starts, with the server's own code. An error it gives is
the error the server would. Two things it looks for that the server says nothing
of, or only once somebody plays: gear that can't be worn together, and a town's
building that can't be laid out by its plan or would fall in. It lays each plan out
as a town would, up to four times, and one that it can't in a minute is too large.

**It runs the game's rules.** They are a program, and it can do anything that
whoever runs the check can: read and write their files, use the network. It
runs in a process of its own that gets none of the environment but where
typescript is. That keeps passwords in the environment out of its reach. It is
not a sandbox and doesn't protect from rules that mean harm.

So `check` runs nothing until its caller passes the hash of the very rules that
the user said they trust (`rulesOf`), and refuses (`untrusted`) once those
change. From a shell, `--trust-rules` says it for that one run. Opening a game,
listing its data and the list of recent games never run any of it.

It is not a build. It doesn't check the types of `rules.ts`, and it doesn't
look at what only the game's client reads, such as sounds and character art.

## Working copies and saving

`save.cjs` copies an opened game to a new folder, without its history or what
tools make again, and saves what the editor changed in one. It writes only files
of data the game has, refuses a file that something else changed since it was
read, puts the game with the changes through the check first, and saves all of
the files or none. It also refuses a save that loses, changes or puts in a field
that nobody described, wherever that is ([`untouched.cjs`](untouched.cjs)).

**It saves only the kinds that have a validator, so far.** A
kind of data that has no validator in [`validate.cjs`](validate.cjs) is refused, whoever
asks. [EDITOR.md](EDITOR.md)
has what can be saved and why, and is about the editor itself.

## Recent games

`recents.cjs` keeps the last twelve games opened in a file of the player's own,
never in a game's directory. [`games.cjs`](games.cjs) says where. One that can't be opened right now isn't listed,
and comes back when it can.

## Tests

```sh
NODE_PATH="$STATIC_VOID_SDK_ROOT" node project/test.cjs [--trust-rules] [ANOTHER_GAME...]
```

Another game's rules run only with `--trust-rules`.

[`examples/pocket-yard`](examples/pocket-yard) is a small game of its own, with
its files in other places than any other game has them.
