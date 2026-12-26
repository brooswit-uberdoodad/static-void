#!/usr/bin/env python3
"""The engine's own source, said so that Mono's C# compiler can read it, for the
editor's checks. Unity never sees this; it compiles the files as they are.

Mono's compiler knows no local functions, no taking a pair apart in a foreach,
no `??=` and no `>>` after a pair, and it stumbles over pairs in other places too. Each is said in older words that mean the same (see
Older in AppStubs.cs), on the same line, so a line number is still right.
Anything else it can't read stays, and stops the check.

Usage: older.py NEW_FOLDER FILE.cs...
"""
import os
import re
import sys

FUNCTION = re.compile(r"^( {12,})(\w+) ([A-Z]\w*)\(([^()]*)\)( =>.*;)?$")

WORDS = [
    ("new Dictionary<Vector2Int,List<(float lo, float hi)>>()", "Older.Lists(default(Vector2Int), (lo: 0f, hi: 0f))"),
    # It can't write out a function that takes a pair.
    ("cut.Points.ConvertAll(p =>", "Older.Each(cut.Points, (a, b) =>"), ("[p.a]", "[a]"), ("[p.b]", "[b]"),
    (", parts = new (GameObject, Mesh)[(work.Blocks.Length + Lot - 1) / Lot] };",
     " }; Older.Row((work.Blocks.Length + Lot - 1) / Lot, out lots.parts);"),
]


def older(text):
    lines = text.split("\n")
    first = {}      # indentation -> where this block's first local function is
    closes = []     # the last lines of local functions that have a body
    for i, line in enumerate(lines):
        indent = len(line) - len(line.lstrip())
        if line.strip():
            first = {at: where for at, where in first.items() if at <= indent}
        if closes and line == closes[-1]:
            lines[i] = line + ";"
            closes.pop()
            continue
        found = FUNCTION.match(line)
        if found and found.group(2) not in ("return", "new", "else"):
            space, gives, name, takes, short = found.groups()
            types = [one.strip().split(" ")[0] for one in takes.split(",") if one.strip()]
            kind = "Action<%s>" % ", ".join(types) if gives == "void" else "Func<%s>" % ", ".join(types + [gives])
            at = first.setdefault(indent, i)
            declared = "%s %s = null; " % (kind, name)
            lines[i] = "%s%s = (%s) =>%s" % (space, name, takes, short[3:] if short else "")
            # All of a block's functions are there from its first one on.
            lines[at] = " " * indent + declared + lines[at].lstrip()
            if not short:
                closes.append(space + "}")
            continue
        line = re.sub(r"foreach \(var \((\w+), (\w+)\) in (.*)\)( if .*)?$",
                      r"foreach (var pair in \3) if (Older.Of(pair, out var \1, out var \2))\4", line)
        line = re.sub(r"^( *)([\w.]+) \?\?= ", r"\1\2 = \2 ?? ", line)
        for new, old in WORDS:
            line = line.replace(new, old)
        lines[i] = line
    return "\n".join(lines)


if __name__ == "__main__":
    folder, *files = sys.argv[1:]
    for path in files:
        with open(path, encoding="utf-8-sig") as file:
            text = older(file.read())
        with open(os.path.join(folder, os.path.basename(path)), "w", encoding="utf-8") as file:
            file.write(text)
