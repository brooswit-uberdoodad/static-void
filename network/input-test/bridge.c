// Mono maps only the test executable's __Internal calls here. No sockets.
static int count, x, y;
void StaticVoidSolo_Connect(const char *name) {}
void StaticVoidSession_JoinRoom(const char *name, const char *room) {}
void StaticVoidSession_Disconnect(const char *name) {}
void StaticVoidSession_MoveIntent(const char *name, int dx, int dy) {
    count++; x = dx; y = dy;
}
int moves(void) { return count; }
int last_x(void) { return x; }
int last_y(void) { return y; }
