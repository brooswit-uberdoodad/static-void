// Whether the browser has the mouse locked. It ends a lock by itself (Esc), and
// Unity goes on saying that there is one (GamePlayer.cs).
mergeInto(LibraryManager.library, {
  StaticVoidPlayer_MouseLocked: function () { return document.pointerLockElement ? 1 : 0; }
});
