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
static int shots, sx, sy, sz;
static unsigned int shot_seq;
void StaticVoidSession_Shoot(const char *name, unsigned int seq, int ax, int ay, int az) {
    shots++; shot_seq = seq; sx = ax; sy = ay; sz = az;
}
int shot_count(void) { return shots; }
unsigned int shot_sequence(void) { return shot_seq; }
int shot_x(void) { return sx; }
int shot_y(void) { return sy; }
int shot_z(void) { return sz; }
void StaticVoidSession_Step(const char *name, unsigned int seq, int mx, int mz, int act) {}
static int bashes, bx, bz, blocks, blocking;
static unsigned int bash_seq;
void StaticVoidSession_Bash(const char *name, unsigned int seq, int ax, int az) {
    bashes++; bash_seq = seq; bx = ax; bz = az;
}
void StaticVoidSession_SetBlocking(const char *name, int on) { blocks++; blocking = on; }
int bash_count(void) { return bashes; }
unsigned int bash_sequence(void) { return bash_seq; }
int bash_x(void) { return bx; }
int bash_z(void) { return bz; }
int block_count(void) { return blocks; }
int block_last(void) { return blocking; }
int moves(void) { return count; }
int last_x(void) { return x; }
int last_y(void) { return y; }
int walk_count(void) { return walks; }
unsigned int walk_sequence(void) { return sequence; }
int walk_x(void) { return wx; }
int walk_z(void) { return wz; }
