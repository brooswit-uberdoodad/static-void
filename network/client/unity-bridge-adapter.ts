// Compiled beside the world server's generated client (network/world/build.sh
// writes it to <build>/client with observe.ts); tools/build-network-overlay.mjs
// puts the two together. No bindings are committed here.
import { DbConnection, type SubscriptionHandle } from './index';
import { observe } from './observe';

type UnityCallbacks = {
  gameObject: string;
  uri: string;
  database: string;
  pageTemplate?: string;
  onlineAction?: 'host' | 'join';
  onDisconnected?: () => void;
  onConnected: (info: { identity: string }) => void;
  onSnapshot: (snapshot: { roomId: string; players: unknown[]; entities: unknown[] }) => void;
  // Where everyone in the room stands between cells, and my last applied walk input.
  onMotion?: (frame: { roomId: string; rows: unknown[] }) => void;
  // NPCs the world pack's spawn lists placed in the room's resident chunks.
  onNpcs?: (frame: { roomId: string; rows: unknown[] }) => void;
  // The streamed terrain around this player: StreamedWorld.ApplyWindow / ClearWorld.
  onWindow?: (frame: string) => void;
  onClearWorld?: () => void;
  onError: (error: unknown) => void;
};

type Session = {
  connection: DbConnection;
  roomId: string;
  subscription?: SubscriptionHandle;
  // Optional: a world server from before continuous walking has no motion view.
  motion?: SubscriptionHandle;
  // Optional: a world server from before spawn lists has no NPC view.
  npcs?: SubscriptionHandle;
  stopWindow?: () => void;
  callbacks: UnityCallbacks;
  watched?: boolean;
  motionQueued?: boolean;
  npcsQueued?: boolean;
  live: () => boolean;
  identity: string;
  ready?: (kind: 'movement' | 'action') => boolean;
  resumed: boolean;
  joined: () => void;
  rejected: (error: unknown) => void;
};

const identityText = (value: unknown) => typeof value === 'string' ? value : String((value as { toHexString?: () => string })?.toHexString?.() ?? value);

function emit(session: Session) {
  if (!session.live()) return;
  const players = [...session.connection.db.playersInMyRoom.iter()].map(row => ({
    identity: identityText(row.identity), roomId: row.roomId, x: row.x, z: row.z,
    loadout: row.loadout, equipment: row.equipment, manualEquipment: row.manualEquipment,
    actionSeq: row.actionSeq, health: row.health,
  }));
  const entities = [...session.connection.db.entityInMyRoom.iter()].map(row => ({
    roomId: row.roomId, x: row.x, z: row.z, health: row.health, revision: row.revision,
  }));
  session.callbacks.onSnapshot({ roomId: session.roomId, players, entities });
}

// Motion rows change on every walk tick. Send one frame per committed
// transaction, not one per row event.
function emitMotion(session: Session) {
  if (!session.live() || session.motionQueued || !session.callbacks.onMotion) return;
  session.motionQueued = true;
  queueMicrotask(() => {
    session.motionQueued = false;
    if (!session.live()) return;
    const rows = [...session.connection.db.motionInMyRoom.iter()].map(row => ({
      identity: identityText(row.identity), roomId: row.roomId, x: row.x, z: row.z,
      sequence: row.sequence, jump: row.jump,
    }));
    session.callbacks.onMotion?.({ roomId: session.roomId, rows });
  });
}

// The motion view arrived with continuous walking. Subscribe to it on its own
// so a world server without it fails only this query set: admission, terrain
// and cell steps still run on the required players/entities subscription, and
// Unity keeps its legacy cell movement until a motion row appears.
function unsubscribeMotion(session?: Session) {
  const handle = session?.motion;
  if (!session || !handle) return;
  session.motion = undefined;
  try { if (!handle.isEnded()) handle.unsubscribe(); } catch { /* already ended */ }
}

function subscribeMotion(session: Session, current: () => boolean) {
  unsubscribeMotion(session);
  try {
    session.motion = session.connection.subscriptionBuilder()
      .onApplied(() => { if (current()) emitMotion(session); })
      .onError(() => { /* older world server: stay on cell steps */ })
      .subscribe(['SELECT * FROM motion_in_my_room']);
  } catch { session.motion = undefined; }
}

// NPC rows change in batches as chunks arrive and leave: one frame per
// committed transaction.
function emitNpcs(session: Session) {
  if (!session.live() || session.npcsQueued || !session.callbacks.onNpcs) return;
  session.npcsQueued = true;
  queueMicrotask(() => {
    session.npcsQueued = false;
    const table = session.connection.db.npcsInMyRoom;
    if (!session.live() || !table) return;
    const rows = [...table.iter()].map(row => ({
      key: row.key, roomId: row.roomId, creature: row.creature, stance: row.stance,
      x: row.x, z: row.z, health: row.health, revision: row.revision,
    }));
    session.callbacks.onNpcs?.({ roomId: session.roomId, rows });
  });
}

// Spawned NPCs arrived after continuous walking. Like motion, they have their
// own query set, so a world server without the view fails only this one.
function unsubscribeNpcs(session?: Session) {
  const handle = session?.npcs;
  if (!session || !handle) return;
  session.npcs = undefined;
  try { if (!handle.isEnded()) handle.unsubscribe(); } catch { /* already ended */ }
}

function subscribeNpcs(session: Session, current: () => boolean) {
  unsubscribeNpcs(session);
  if (!session.connection.db.npcsInMyRoom || !session.callbacks.onNpcs) return;
  try {
    session.npcs = session.connection.subscriptionBuilder()
      .onApplied(() => { if (current()) emitNpcs(session); })
      .onError(() => { /* older world server: no spawned NPCs */ })
      .subscribe(['SELECT * FROM npcs_in_my_room']);
  } catch { session.npcs = undefined; }
}

// One window stream per session, started once the room subscription applies.
function stream(session: Session) {
  if (!session.live() || session.stopWindow) return;
  const { onWindow, onClearWorld } = session.callbacks;
  session.stopWindow = observe(session.connection, (method, json) => {
    if (!session.live() && method === 'ApplyWindow') return;
    if (method === 'ApplyWindow') onWindow?.(json); else onClearWorld?.();
  });
}

function unstream(session?: Session) {
  const stop = session?.stopWindow;
  if (!session || !stop) return;
  session.stopWindow = undefined;
  stop();
}

function watch(session: Session) {
  if (!session.live() || session.watched) return;
  session.watched = true;
  const { playersInMyRoom, entityInMyRoom } = session.connection.db;
  const refresh = () => emit(session);
  for (const table of [playersInMyRoom, entityInMyRoom]) {
    table.onInsert(refresh);
    table.onDelete(refresh);
    table.onUpdate?.(refresh);
  }
  const { motionInMyRoom } = session.connection.db;
  const moved = () => emitMotion(session);
  motionInMyRoom.onInsert(moved);
  motionInMyRoom.onDelete(moved);
  motionInMyRoom.onUpdate?.(moved);
  const { npcsInMyRoom } = session.connection.db;
  if (npcsInMyRoom) {
    const spawned = () => emitNpcs(session);
    npcsInMyRoom.onInsert(spawned);
    npcsInMyRoom.onDelete(spawned);
    npcsInMyRoom.onUpdate?.(spawned);
  }
}

export function createStaticVoidSpacetimeBridge(ConnectionType: typeof DbConnection) {
  const sessions = new Map<string, Session>();
  const active = new Map<string, () => void>();
  function connect(options: UnityCallbacks) {
    const key = options.gameObject;
    if (active.has(key)) return;
    // Only the dedicated, same-origin hosted game, or the desktop app's own page,
    // may persist an anonymous session. On the web the path scopes reuse, not
    // access: no untrusted scripts on this origin. On the desktop the server
    // address scopes it, so each local or LAN server keeps its own player.
    const parts = (options.pageTemplate ?? '').split('{revision}');
    const version = (path: string) => parts.length === 2 && parts[0].startsWith('/') &&
      parts[1].startsWith('/') && path.startsWith(parts[0]) && path.endsWith(parts[1]) &&
      /^[0-9a-f]{40}$/.test(path.slice(parts[0].length, -parts[1].length));
    const desktop = location.protocol === 'staticvoid:' && location.host === 'app' &&
      location.pathname === '/index.html' && /^ws:\/\/[a-z0-9.-]+:[1-9][0-9]{0,4}$/.test(options.uri);
    const prefix = 'sv.session.1:' + options.database + ':';
    const storageKey = prefix + (desktop ? options.uri : location.pathname);
    const persist = (desktop || (location.protocol === 'https:' && options.uri === 'wss://' + location.host &&
      version(location.pathname))) && /^[a-z0-9-]+$/.test(options.database) &&
      (options.onlineAction === 'host' || options.onlineAction === 'join');
    const windowMs = 600_000, tick = 30_000;
    type Saved = { owner: string; token: string; until: number };
    let saved: Saved | undefined, stored: string | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let retried = false;
    let checking: AbortController | undefined;
    function read(name: string) {
      const raw = localStorage.getItem(name);
      if (raw === null) return;
      try {
        const v = JSON.parse(raw);
        if (v && typeof v.owner === 'string' && v.owner && typeof v.token === 'string' &&
            v.token && v.token.length <= 4096 && Number.isSafeInteger(v.until) && v.until > Date.now()) {
          if (name === storageKey) { stored = raw; saved = v; }
          return;
        }
      } catch {}
      if (localStorage.getItem(name) === raw) localStorage.removeItem(name);
    }
    if (persist) try {
      read(storageKey);
      for (let i = localStorage.length - 1; i >= 0; --i) {
        const name = localStorage.key(i);
        if (!desktop && name && name !== storageKey && name.startsWith(prefix) && version(name.slice(prefix.length))) read(name);
      }
    } catch {} // Storage denied: only in-memory retry is possible.
    function write(value?: Saved) {
      saved = value;
      if (!persist) return;
      try {
        // A superseded tab must not overwrite or remove a newer browser session.
        if (localStorage.getItem(storageKey) !== stored) return;
        if (value) {
          const next = JSON.stringify(value);
          localStorage.setItem(storageKey, next);
          stored = next;
        } else if (stored !== null) {
          localStorage.removeItem(storageKey);
          stored = null;
        }
      } catch {}
    }
    function renew() {
      // Allow one heartbeat of slack on an abrupt crash; the server decides expiry.
      if (saved) write({...saved, until: Date.now() + windowMs + tick});
    }
    function departed() {
      if (heartbeat === undefined) return;
      clearInterval(heartbeat);
      heartbeat = undefined;
      globalThis.removeEventListener('pagehide', departed);
      if (saved) write({...saved, until: Date.now() + windowMs});
    }
    function remember(owner: string, token: string) {
      saved = {owner, token, until: 0};
      if (!persist) return;
      renew();
      heartbeat = setInterval(renew, tick);
      globalThis.addEventListener('pagehide', departed);
    }
    function notice(text: string) {
      if (!persist || typeof document === 'undefined') return;
      const dialog = document.createElement('dialog');
      dialog.textContent = text + ' ';
      const back = document.createElement('button');
      back.textContent = 'Return to menu';
      back.onclick = () => location.replace('../');
      dialog.append(back);
      document.body.append(dialog);
      dialog.showModal();
    }
    function invalid() {
      write();
      notice('Saved player no longer valid. Local resume data cleared. Choose Host or Join again.');
    }
    let socket: DbConnection | undefined;
    function stop() {
      clearTimeout(retry);
      checking?.abort();
      departed();
      active.delete(key);
      const session = sessions.get(key);
      sessions.delete(key);
      try { unstream(session); unsubscribeMotion(session); unsubscribeNpcs(session); session?.subscription?.unsubscribe(); }
      finally { socket?.disconnect(); }
    }
    active.set(key, stop);
    function open() {
      const prior = saved;
      let closed = false, joined = false;
      const live = () => !closed && active.get(key) === stop;
      function end() {
        if (!live()) return;
        closed = true;
        departed();
        try { unstream(sessions.get(key)); } catch { /* the socket is already gone */ }
        sessions.delete(key);
        socket = undefined;
        options.onDisconnected?.();
        if (active.get(key) !== stop) return;
        if (joined && saved && !retried) {
          retried=true;
          retry=setTimeout(open,1000);
          return;
        }
        active.delete(key);
        options.onError('Room connection closed');
      }
      async function failedResume() {
        if (!live() || checking) return;
        if (!persist || !prior || joined || sessions.has(key)) { end(); return; }
        // SDK 2.8.3 hides HTTP headers. Ask the same signer once, without
        // following redirects, issuing another ticket or trusting status text.
        const check = checking = new AbortController();
        const timeout = setTimeout(() => check.abort(), 2000);
        let reset = false;
        try {
          const response = await fetch(new URL('/v1/identity/websocket-token', 'https://' + location.host), {
            method: 'POST', mode: 'same-origin', credentials: 'omit', cache: 'no-store',
            redirect: 'error', signal: check.signal,
            headers: {Authorization: 'Bearer ' + prior.token, 'X-StaticVoid-Check': 'room-v1'},
          });
          if (live() && !check.signal.aborted && response.status === 401 &&
              response.headers.get('X-StaticVoid-Identity') === 'invalid-room-v1' &&
              stored !== null && localStorage.getItem(storageKey) === stored) {
            localStorage.removeItem(storageKey);
            stored = null;
            saved = undefined;
            reset = true;
          }
        } catch { /* Unconfirmed, unavailable or superseded: retain the saved player. */ }
        finally { clearTimeout(timeout); checking = undefined; }
        if (!live()) return;
        if (!reset || retried) { end(); return; }
        // Share the existing single retry budget with a post-join disconnect.
        retried = true;
        closed = true;
        socket?.disconnect();
        socket = undefined;
        open();
      }
      try {
        const builder = ConnectionType.builder().withUri(options.uri).withDatabaseName(options.database)
          .onConnect((connection, identity, issued) => {
            if (!live()) { connection.disconnect(); return; }
            const id = identityText(identity);
            if (prior && id !== prior.owner) { invalid(); connection.disconnect(); end(); return; }
            socket = connection;
            sessions.set(key, { connection, roomId: '', callbacks: options, live, identity: id,
              resumed: !!prior, joined() { joined=true; remember(id,issued); },
              rejected(error) {
                if (!prior && persist) {
                  // Only a fresh, explicit browser entry can infer availability
                  // from this reducer. Never echo arbitrary server error text.
                  const reason = error instanceof Error && error.name === 'SenderError' ? error.message : '';
                  const hosting = options.onlineAction === 'host';
                  // The world server says only 'Unavailable': for Host, a game is
                  // already running; for Join, none is running or the room is full.
                  const message = reason === 'Unavailable'
                    ? (hosting ? 'A game is already running. Choose Join from the menu.'
                               : 'No game is running, or it is full. Ask your host, or choose Host yourself.')
                    : (hosting ? 'Could not host this game.' : 'Could not join this game.') + ' Try again from the menu.';
                  // A missing dialog API must not prevent Unity's disconnect.
                  try { notice(message); } catch { /* Unity retains its failure panel. */ }
                  return;
                }
                if (!prior || !(error instanceof Error) || error.name !== "SenderError") return;
                if (error.message === "Unavailable") invalid();
                else if (error.message === "Already active") notice("Player already active in another tab. Close it before retrying.");
              } });
            options.onConnected({ identity: id });
          })
          .onConnectError(() => { void failedResume(); }).onDisconnect(end);
        if (prior) builder.withToken(prior.token);
        const pending = builder.build();
        if (live() && !socket) socket = pending;
      } catch { end(); }
    }
    open();
  }
  return {
    connect,
    joinRoom(gameObject: string, roomId: string) {
      const session = sessions.get(gameObject); if (!session) return;
      if (session.roomId === roomId) return;
      session.roomId = roomId;
      let applied = false, joined = false;
      const current = () => session.live() && session.ready === ready;
      const ready = (kind: 'movement' | 'action'): boolean => applied && joined && current() &&
        [...session.connection.db.playersInMyRoom.iter()].some(row =>
          identityText(row.identity) === session.identity && row.roomId === roomId &&
          (kind === 'action' || row.health > 0));
      session.ready = ready;
      unstream(session);
      unsubscribeMotion(session);
      unsubscribeNpcs(session);
      session.subscription?.unsubscribe();
      session.subscription = session.connection.subscriptionBuilder().onApplied(() => {
        if (!current()) return;
        applied = true;
        watch(session);
        emit(session);
        stream(session);
      })
        .subscribe(['SELECT * FROM players_in_my_room', 'SELECT * FROM entity_in_my_room']);
      subscribeMotion(session, current);
      subscribeNpcs(session, current);
      const intent = session.resumed ? 'resume' : session.callbacks.onlineAction ?? 'join';
      session.connection.reducers.joinRoom({ roomId, intent }).then(() => {
        if (current()) { joined = true; session.joined(); }
      }, error => {
        if (current()) {
          session.rejected(error);
          session.callbacks.onError(session.resumed ? 'Resume unavailable' : 'Room intent rejected');
        }
      });
    },
    moveIntent(gameObject: string, dx: number, dy: number) {
      const session = sessions.get(gameObject); if (!session?.ready?.('movement')) return;
      session.connection.reducers.moveIntent({ dx, dy }).catch(error => {
        // A refused step (blocked, too soon, downed) leaves the player where the
        // server has them; only a failed call ends the session.
        if (error instanceof Error && error.name === 'SenderError') return;
        if (sessions.get(gameObject) === session) session.callbacks.onError('Room intent rejected');
      });
    },
    // One 50 ms tick of continuous walking: a world-frame direction scaled to
    // 1000. The server applies it in order and publishes where it put us.
    walkIntent(gameObject: string, sequence: number, mx: number, mz: number) {
      const session = sessions.get(gameObject); if (!session?.ready?.('movement')) return;
      session.connection.reducers.walkIntent({ sequence, mx, mz }).catch(error => {
        // A refused input (malformed, not in the room) leaves us where the
        // server has us; only a failed call ends the session.
        if (error instanceof Error && error.name === 'SenderError') return;
        if (sessions.get(gameObject) === session) session.callbacks.onError('Room intent rejected');
      });
    },
    actionIntent(gameObject: string, sequence: number, choice = 0) {
      const session = sessions.get(gameObject);
      if (!session?.ready?.('action')) return;
      session.connection.reducers.actionIntent({ sequence, choice }).catch(() => {
        if (session.live()) session.callbacks.onError('Action unavailable');
      });
    },
    disconnect(gameObject: string) {
      active.get(gameObject)?.();
    },
  };
}

export function installStaticVoidSpacetimeBridge(target: Record<string, unknown> = globalThis as unknown as Record<string, unknown>, ConnectionType: typeof DbConnection = DbConnection) {
  target.StaticVoidSpacetimeBridge = createStaticVoidSpacetimeBridge(ConnectionType);
}
