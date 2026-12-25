# Games as directories

Static Void opens a directory with a game in it. The game, the editor, the
world server's build and the checks all find a game's files through
[`open.cjs`](open.cjs), so a directory that opens in one opens in all. Nothing
here knows any game by name, and opening one only reads.

```sh
node project/inventory.cjs DIRECTORY   # what data it has, by kind
node project/check.cjs DIRECTORY       # whether the engine takes it (needs typescript)
```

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
| `generated` | Records that something else makes, so that nobody edits what would be overwritten |

A game that already pins the engine with a `static-void-package.lock.json`, at
its root or one folder down, opens by that file as it is.

Other data is found by what is in it (`looks` in `resource-types.json`), not by
its name or place. Folders that start with a dot, and those Unity and npm
make, are not looked in.

One entry of `generated`:

```json
{"file": "data/tiles.json", "type": "tile", "keys": [1, 3], "by": "tools/tiles.py"}
```

`by` is what makes those records. Without `keys` it is every record of that
type, and without `type` the whole file.

## Kinds of data

[`resource-types.json`](resource-types.json) says what kinds of records there
are, which file each is in and where, and which fields it has. The editor makes
its lists and forms from it, so a new kind takes an entry and no code. A field
that isn't described still shows, by the kind of value it has. A few kinds
have a picture as well (`view`), which is code in the editor.

A type is a `list` of records, a `map` of them by name, or one `record` with
the `keys` that are its own. `at` is the path to it, where `*` is every
entry. [RESOURCES.md](RESOURCES.md) is where each stands.

`inventory.cjs` fails when a game has data that no kind covers, so a new part
of the world pack can't go unseen.

## The check

`check.cjs` puts a game's tiles, world and rules through what the world server
does with them when it starts, with the server's own code. An error it gives is
the error the server would. It runs the game's rules, which are code, in a
process of their own; opening a game and listing its data never do.

It is not a build. It doesn't check the types of `rules.ts`, and it doesn't
look at what only the game's client reads, such as sounds and character art.

## Recent games

`recents.cjs` keeps the last twelve games opened in a file of the player's own,
never in a game's directory. One that can't be opened right now isn't listed,
and comes back when it can.

## Tests

```sh
NODE_PATH="$STATIC_VOID_SDK_ROOT" node project/test.cjs [ANOTHER_GAME...]
```

[`examples/pocket-yard`](examples/pocket-yard) is a small game of its own, with
its files in other places than any other game has them.
