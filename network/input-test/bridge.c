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
static int steps, step_mx, step_mz, step_bits;
static unsigned int step_seq;
void StaticVoidSession_Step(const char *name, unsigned int seq, int mx, int mz, int act) {
    steps++; step_seq = seq; step_mx = mx; step_mz = mz; step_bits = act;
}
int step_count(void) { return steps; }
unsigned int step_sequence(void) { return step_seq; }
int step_x(void) { return step_mx; }
int step_z(void) { return step_mz; }
int step_act(void) { return step_bits; }
static int bashes, bx, bz, blocks, blocking, gx, gz;
static unsigned int bash_seq;
void StaticVoidSession_Bash(const char *name, unsigned int seq, int ax, int az) {
    bashes++; bash_seq = seq; bx = ax; bz = az;
}
void StaticVoidSession_SetBlocking(const char *name, int on, int ax, int az) { blocks++; blocking = on; gx = ax; gz = az; }
static int gathers, hx, hz;
static unsigned int gather_seq;
void StaticVoidSession_Gather(const char *name, unsigned int seq, int ax, int az) { gathers++; gather_seq = seq; hx = ax; hz = az; }
int gather_count(void) { return gathers; }
unsigned int gather_sequence(void) { return gather_seq; }
int gather_x(void) { return hx; }
int gather_z(void) { return hz; }
int bash_count(void) { return bashes; }
unsigned int bash_sequence(void) { return bash_seq; }
int bash_x(void) { return bx; }
int bash_z(void) { return bz; }
int block_count(void) { return blocks; }
int block_last(void) { return blocking; }
int block_x(void) { return gx; }
int block_z(void) { return gz; }
static int swings, sx, sz, sstrafe;
static unsigned int swing_seq;
void StaticVoidSession_Swing(const char *name, unsigned int seq, int ax, int az, int strafe) {
    swings++; swing_seq = seq; sx = ax; sz = az; sstrafe = strafe;
}
int swing_count(void) { return swings; }
unsigned int swing_sequence(void) { return swing_seq; }
static int mounts, dismounts, mounted_s1;
static unsigned int mount_seq, dismount_seq;
void StaticVoidSession_Mount(const char *name, unsigned int seq, const char *ridable) {
    mounts++; mount_seq = seq; mounted_s1 = ridable[0] == 's' && ridable[1] == '1' && !ridable[2];
}
void StaticVoidSession_Dismount(const char *name, unsigned int seq) { dismounts++; dismount_seq = seq; }
int mount_count(void) { return mounted_s1 ? mounts : -1; }
unsigned int mount_sequence(void) { return mount_seq; }
int dismount_count(void) { return dismounts; }
unsigned int dismount_sequence(void) { return dismount_seq; }
int swing_x(void) { return sx; }
int swing_z(void) { return sz; }
int swing_strafe(void) { return sstrafe; }
int moves(void) { return count; }
int last_x(void) { return x; }
int last_y(void) { return y; }
int walk_count(void) { return walks; }
unsigned int walk_sequence(void) { return sequence; }
int walk_x(void) { return wx; }
int walk_z(void) { return wz; }
static int windups, releases, cancels, wax, waz, wstrafe, rax, raz, rstrafe;
static unsigned int windup_seq, release_seq;
void StaticVoidSession_WindUp(const char *name, unsigned int seq, int ax, int az, int strafe) {
    windups++; windup_seq = seq; wax = ax; waz = az; wstrafe = strafe;
}
void StaticVoidSession_ReleaseAttack(const char *name, unsigned int seq, int ax, int az, int strafe) {
    releases++; release_seq = seq; rax = ax; raz = az; rstrafe = strafe;
}
void StaticVoidSession_CancelAttack(const char *name) { cancels++; }
int windup_count(void) { return windups; }
unsigned int windup_sequence(void) { return windup_seq; }
int windup_x(void) { return wax; }
int windup_z(void) { return waz; }
int windup_strafe(void) { return wstrafe; }
int release_count(void) { return releases; }
unsigned int release_sequence(void) { return release_seq; }
int release_x(void) { return rax; }
int release_z(void) { return raz; }
int release_strafe(void) { return rstrafe; }
int cancel_count(void) { return cancels; }
