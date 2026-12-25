# The Static Void Editor

It opens a game's directory, shows everything in it, and changes what people
make by hand. It is a Static Void app: the engine's own client draws it and
the engine's own rules decide what is valid. It knows no game.

**Now there is** the part without a screen, checked by
`tools/authoring/check.sh`: the data, its forms, undo, and saving. There is
no window yet, no picture of a tile, and nothing to start.

**Only tiles can be saved.** Every other kind of data can be looked at and no
more, until there is a way to tell whether a change to it is right. See "What
can be saved" below.

## The parts

| Part | Where | Does |
| --- | --- | --- |
| Host | `project/` | Finds and opens a directory, copies it, runs the engine's check, saves |
| Data | `Authoring/` in the package | Records, forms, references, search, undo. No Unity, no files |
| Window | next | Browser, forms and pictures, drawn by the engine |
| App | after that | Asks which game to open, and hands both the game and the editor its data |

The host gives the editor one thing, what `openProject` says of a directory,
and the text of the files it names. It gets back the text of the files that
changed. So the editor can't write a file, and the one place that can
(`saveProject`) checks what kind of record it is, who owns it, every field of
it and what the engine thinks of the game, whatever the editor did.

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
see sounds, items or characters at all, and says nothing of a tile's colours.

| Kind | Can be saved | Why |
| --- | --- | --- |
| Tile | yes, where the game says it is made by hand | each field is checked by its description, and shapes, ledges, beams and paint by the server as well |
| The world pack: structures, buildings, towns, camps and so on | no | the server refuses much that is wrong with it, but nobody has gone through what it lets by |
| Items, conditions, usable items, characters, props, sounds, goals | no | nothing checks them |
| A kind that a game adds in its own `types` | no | the same, and a game can't say otherwise |

The save holds to this by itself. A changed file must be the same as it was in
everything but its tiles, or nothing is saved (`no-validator`). A tile can be added, but not
taken out or get another number, as saved worlds and a game's code may go by
it. The editor is told which kinds can be saved and locks the others, but
that is only to say so sooner.

To make another kind savable, describe all of its fields, add its validator
and a file of [`cases`](cases/tile.json) with what each field may not be. The
save and the editor are both held to the same cases.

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

- **A picture to work in**: a type or a field has a `view`, and the window
  has an editor registered under that name. Without one it is a plain form.
- **A check** that a description can't say: in `validate.cjs`, for the save, and
  as one of `ProjectData.Rules` to show it while editing. The engine's check
  has the last word all the same.

None of it goes by a game's name or by a path.

## A first way through

Tiles come first. They are what the world is made of, other data refers to
them by number, the server sends them and the client draws them, so one edit
shows whether the whole way works. The way is: copy the game, change a tile,
save, open again, check, and play the copy. `check.sh` does all but the
last, on the small game and on any other it is given.
