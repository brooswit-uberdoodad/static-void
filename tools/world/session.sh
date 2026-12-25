#!/usr/bin/env bash
# Runs the real StaticVoidRoomSession, as a WebGL build compiles it, through
# SessionCheck.cs: what SendUse asks the page, and which frames about usable
# items and blows it takes, over room changes and lost connections; then what the
# real StaticVoidCombatSounds plays of it (CombatSoundsCheck.cs). SessionStubs.cs
# stands in for Unity and session-bridge.c (cc) for the page. With UNITY_DATA
# set it uses Unity's own Mono, else mcs and mono on the PATH.
set -euo pipefail
cd "$(dirname "$0")/../.."
if [[ -n "${UNITY_DATA:-}" ]]; then
  mono=("$UNITY_DATA/MonoBleedingEdge/bin/mono")
  mcs=("${mono[@]}" "$UNITY_DATA/MonoBleedingEdge/lib/mono/4.5/mcs.exe")
else
  mono=(mono) mcs=(mcs)
fi
rt=Packages/com.brooswit.staticvoid/Runtime
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
"${CC:-cc}" -shared -fPIC tools/world/session-bridge.c -o "$out/libsession.so"
printf '<configuration><dllmap dll="__Internal" target="%s" /><dllmap dll="session" target="%s" /></configuration>\n' \
  "$out/libsession.so" "$out/libsession.so" > "$out/SessionCheck.exe.config"
session=("$rt"/{StaticVoidRoomSession,StaticVoidSessionContracts,BrowserSessionAddress,StaticVoidWalk,StaticVoidBodies,CharacterLook,QuickSlots,UseEvents,CombatEvents}.cs)
"${mcs[@]}" -nologo -nowarn:0067,0169,0414,0649 -langversion:7.2 -define:UNITY_WEBGL -out:"$out/SessionCheck.exe" \
  tools/world/SessionCheck.cs tools/world/SessionStubs.cs \
  "${session[@]}"
"${mono[@]}" "$out/SessionCheck.exe"
cp "$out/SessionCheck.exe.config" "$out/CombatSoundsCheck.exe.config"
"${mcs[@]}" -nologo -nowarn:0067,0169,0414,0649 -langversion:7.2 -define:UNITY_WEBGL -out:"$out/CombatSoundsCheck.exe" \
  tools/world/CombatSoundsCheck.cs tools/world/SessionStubs.cs "${session[@]}" "$rt"/{StaticVoidCombatSounds,SoundVoices,Conditions}.cs
"${mono[@]}" "$out/CombatSoundsCheck.exe"
