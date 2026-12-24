// What the page's bridge would be asked, kept for SessionCheck.cs. Mono maps
// the session's __Internal calls here (session.sh). No sockets.
#include <string.h>
static int uses, joins, leaves, slot, aim[3];
static unsigned int sequence;
static char object[64], item[64], room[64];
static void keep(char *to, const char *from) { strncpy(to, from ? from : "", 63); to[63] = 0; }
int sent_uses(void) { return uses; }
int sent_joins(void) { return joins; }
int sent_leaves(void) { return leaves; }
int sent_slot(void) { return slot; }
int sent_aim(int axis) { return aim[axis]; }
unsigned int sent_sequence(void) { return sequence; }
const char *sent_object(void) { return object; }
const char *sent_item(void) { return item; }
const char *sent_room(void) { return room; }
void StaticVoidSession_JoinRoom(const char *o, const char *r) { joins++; keep(object, o); keep(room, r); }
void StaticVoidSession_Disconnect(const char *o) { leaves++; keep(object, o); }
void StaticVoidSession_Use(const char *o, unsigned int n, int s, const char *i, int ax, int ay, int az) {
    uses++; keep(object, o); keep(item, i);
    sequence = n; slot = s; aim[0] = ax; aim[1] = ay; aim[2] = az;
}
