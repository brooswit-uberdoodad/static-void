// Mono maps only the test executable's __Internal calls here. No sockets.
static int count, x, y, walks, wx, wz;
static unsigned int sequence;
void StaticVoidSession_JoinRoom(const char *name, const char *room) {}
void StaticVoidSession_Disconnect(const char *name) {}
void StaticVoidSession_MoveIntent(const char *name, int dx, int dy) {
    count++; x = dx; y = dy;
}
void StaticVoidSession_Walk(const char *name, unsigned int seq, int mx, int mz) {
    walks++; sequence = seq; wx = mx; wz = mz;
}
int moves(void) { return count; }
int last_x(void) { return x; }
int last_y(void) { return y; }
int walk_count(void) { return walks; }
unsigned int walk_sequence(void) { return sequence; }
int walk_x(void) { return wx; }
int walk_z(void) { return wz; }
