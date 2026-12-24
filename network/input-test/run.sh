#!/usr/bin/env bash
# Linux: bash network/input-test/run.sh /path/to/Editor/Data [engine-or-embedded-project-root]
set -eu
here=$(cd "$(dirname "$0")" && pwd)
runtime="${2:-$here/../..}/Packages/com.brooswit.staticvoid/Runtime"
mono="$1/MonoBleedingEdge"
tmp=$(mktemp -d)
trap 'rm -f -- "$tmp"/{Input.exe,Input.exe.config,libbridge.so}; rmdir -- "$tmp"' EXIT
cc -shared -fPIC "$here/bridge.c" -o "$tmp/libbridge.so"
cp "$here/bridge.config" "$tmp/Input.exe.config"
"$mono/bin/mono" "$mono/lib/mono/4.5/mcs.exe" -out:"$tmp/Input.exe" \
  -define:UNITY_WEBGL "$here"/{UnityStubs,WorldStub,Dispatch,WallLean,Corners}.cs \
  "$runtime"/{StaticVoidFirstPerson,StaticVoidWallLean,StaticVoidRoomSession,StaticVoidSessionContracts,StaticVoidWalk,StaticVoidBodies,CharacterLook,BrowserSessionAddress,QuickSlots,UseEvents,CombatEvents}.cs
"$mono/bin/mono" "$tmp/Input.exe"
