@SLUG@ stand-alone server

Start it:
  Linux or macOS: ./start.sh [port]
  Windows:        double-click start.cmd (or: start.cmd -Port 3000)

It listens on port 3000 unless you give another port, keeps its data in the
data folder next to this file, and loads the game's module the first time it
starts and after each update. Players on your network join through the
desktop app's LAN option using this computer's address.

macOS may say the server is from an unidentified developer. Allow it in
System Settings > Privacy & Security, or run:
  xattr -dr com.apple.quarantine .
