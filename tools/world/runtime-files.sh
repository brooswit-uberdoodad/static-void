# Sourced by prediction.sh, live/check.sh and live/prepare.sh, so all three compile the same receiver:
# GridReplay and StreamedWorld, and every runtime file those two need to compile, without .cs.
runtimeFiles=(GridReplay StreamedWorld StreamedTowns TileShapes TownBlocks GroundCut FarMesh OwnedMesh
              StaticVoidAim StaticVoidWalk StaticVoidSessionContracts)
