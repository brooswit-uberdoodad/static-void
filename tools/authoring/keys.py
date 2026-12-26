#!/usr/bin/env python3
"""Takes the inventory's keys and what loads them out of the engine's own source,
for KeysCheck.cs, as they are. Stops where they can't be found.

Usage: keys.py RESOURCE-TYPES.json StaticVoidInventory.cs > NEW_FILE.cs
"""
import json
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
source = open(sys.argv[2], encoding="utf-8").read()
found = [re.findall(part, source, re.S | re.M) for part in PARTS]
for part, one in zip(PARTS, found):
    if len(one) != 1:
        sys.exit(f"{len(one)} of {part} in {sys.argv[2]}")
print("using System;\nusing System.Collections.Generic;\nusing UnityEngine;")
print("namespace UnityEngine { public enum KeyCode { None, Escape, Mouse0, Mouse1, Mouse2, Mouse3, Mouse4, Mouse5, Mouse6, %s } }" % ", ".join(key["options"]))
print("namespace StaticVoid\n{\n    public sealed partial class StaticVoidInventory\n    {\n" + "\n".join(one[0] for one in found) + "    }\n}")
