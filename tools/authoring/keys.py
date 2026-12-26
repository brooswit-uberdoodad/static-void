#!/usr/bin/env python3
"""Takes the inventory's keys and what loads them out of the engine's own source,
for KeysCheck.cs, as they are, and which keys the rest of the engine listens to.
Stops where they can't be found, or where more of it listens than is known here.

Usage: keys.py RESOURCE-TYPES.json RUNTIME InputManager.asset > NEW_FILE.cs
"""
import json
import pathlib
import re
import sys

PARTS = [
    r"^        public static readonly string\[\] Actions = .*?^        \};\n",
    r"^        bool Used\(string action\) =>.*?;\n",
    r"^        void LoadKeys\(\)\n        \{.*?^        \}\n",
    r"^        bool Quick\(string action\) =>.*?;\n",
    r"^        static bool TryKey\(string name, out KeyCode code\)\n        \{.*?^        \}\n",
]

types = json.load(open(sys.argv[1], encoding="utf-8"))["types"]
key = next(f for t in types if t["id"] == "key-binding" for f in t["fields"] if f["key"] == "key")
runtime = {p.name: p.read_text(encoding="utf-8-sig") for p in sorted(pathlib.Path(sys.argv[2]).glob("*.cs"))}
source = runtime["StaticVoidInventory.cs"]
found = [re.findall(part, source, re.S | re.M) for part in PARTS]
for part, one in zip(PARTS, found):
    if len(one) != 1:
        sys.exit(f"{len(one)} of {part} in StaticVoidInventory.cs")

# Keys that a field of a component starts with, and those that code names itself.
KEYS = r"KeyCode \w+ = KeyCode\.(\w+)|GetKey\w*\(KeyCode\.(\w+)\)"
listens = {name: [k for pair in re.findall(KEYS, text) for k in pair if k and k not in ("None", "Escape")] for name, text in runtime.items()}
listens = {name: keys for name, keys in listens.items() if keys}
WHEN = {"StaticVoidFirstPerson.cs": "always", "PlaytestGoals.cs": "goals", "ViewDistanceMeter.cs": "view"}
if set(listens) != set(WHEN):
    sys.exit(f"these listen to keys, and not {list(WHEN)}: {list(listens)}")
# Walking goes by two of Unity's axes.
if set(re.findall(r'GetAxisRaw\("(\w+)"\)', runtime["StaticVoidFirstPerson.cs"])) != {"Horizontal", "Vertical"}:
    sys.exit("walking goes by other axes")
AXES = {"left": "LeftArrow", "right": "RightArrow", "down": "DownArrow", "up": "UpArrow"}
for name, buttons in re.findall(r"m_Name: (Horizontal|Vertical)\n(.*?)gravity:", open(sys.argv[3], encoding="utf-8").read(), re.S):
    listens["StaticVoidFirstPerson.cs"] += [AXES.get(k, k.upper()) for k in re.findall(r"(?:egative|ositive)Button: *(\S+)", buttons)]
print("using System;\nusing System.Collections.Generic;\nusing UnityEngine;")
print("namespace UnityEngine { public enum KeyCode { None, Escape, Mouse0, Mouse1, Mouse2, Mouse3, Mouse4, Mouse5, Mouse6, %s } }" % ", ".join(key["options"]))
print("namespace StaticVoid\n{\n    public sealed partial class StaticVoidInventory\n    {\n" + "\n".join(one[0] for one in found)
      + "        // What else listens to keys, and when it does.\n        static readonly Dictionary<string, string[]> Engine = new Dictionary<string, string[]>\n        {\n"
      + "".join('            { "%s", new[] { %s } },\n' % (WHEN[name], ", ".join('"%s"' % k for k in keys)) for name, keys in listens.items()) + "        };\n    }\n}")
