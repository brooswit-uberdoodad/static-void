// Opt-in, main process only. No imports from a launcher, preload or renderer.
// There is intentionally NO implementation of these ports in Solo.2.
import { confirmOwner, firstEnrollment, validTarget, type Proof, type Target } from './enrollment';
import { validScope, type Scope } from './slot';

type SafeStorage = {
  isEncryptionAvailable(): boolean;
  getSelectedStorageBackend?(): string;
  encryptString(value: string): Uint8Array;
  decryptString(value: Uint8Array): string;
};
type Headers = Readonly<{ Authorization: string }>;
const endpoint = Object.freeze({host:'127.0.0.1', port:3000} as const);
const deadline = 15_000;

type Lease = {
  // From the exclusive developer profile lock, not inferred from a missing file.
  // Existing generation/writer must come from an independently committed suspend.
  state: {kind:'fresh'} | {kind:'existing'; blob:Uint8Array; generation:bigint; writer:string};
  current(connection?: string): boolean;
  // Main-local direct transports only. Recheck owned peer on each connected
  // socket BEFORE sending; no proxy, redirect, child RPC, logs or ticket URL.
  postIdentity(path:'/v1/identity', signal:AbortSignal): Promise<{identity:string; token:string}>;
  putModule(path:string, headers:Headers, bytes:Uint8Array, signal:AbortSignal): Promise<boolean>;
  // SDK withWSFn authenticated upgrade; return the sender-scoped applied view.
  confirmedSubscription(path:string, headers:Headers, signal:AbortSignal): Promise<Proof>;
  // CAS under this exact live connection. Only unpromoted fresh staging.
  stageNew(blob:Uint8Array, connection:string): boolean;
  end(): void; // invalidate attempts; supervisor retains child lock through exit
};
type DeveloperMain = {
  enabled?: boolean;
  processType: string;
  platform: string;
  safeStorage: SafeStorage; // genuine app-ready Electron main safeStorage only
  pins: Target & {protocol:'private-owner-v1'}; // reviewed private manifest, never IPC
  moduleBytes: Uint8Array;
  claim(profile:string, address:typeof endpoint): Lease | undefined;
};

export function vault(main: Pick<DeveloperMain,'platform'|'safeStorage'>) {
  const storage = main.safeStorage;
  if (storage.isEncryptionAvailable() !== true) throw Error();
  if (main.platform === 'linux') {
    const backend = storage.getSelectedStorageBackend?.();
    if (!backend || !['gnome_libsecret','kwallet','kwallet5','kwallet6'].includes(backend))
      throw Error();
  } else if (main.platform !== 'darwin' && main.platform !== 'win32') throw Error();
  return storage;
}

export function authorization(token: string): Headers {
  if (typeof token !== 'string' || !/^[a-zA-Z0-9._~-]{32,8192}$/.test(token)) throw Error();
  return Object.freeze({Authorization:'Bearer ' + token});
}

export async function openDeveloperOwner(main: DeveloperMain, mode:'create'|'reopen'): Promise<Readonly<Scope>> {
  try {
    if (arguments.length !== 2 || main.enabled !== true || main.processType !== 'browser' ||
        (mode !== 'create' && mode !== 'reopen') || main.pins.protocol !== 'private-owner-v1')
      throw Error();
    const { database, moduleSha256, roomId, seed } = main.pins;
    const target = Object.freeze({database, moduleSha256, roomId, seed});
    if (!validTarget(target)) throw Error();
    vault(main);
    if (!(main.moduleBytes instanceof Uint8Array) || !main.moduleBytes.length ||
        main.moduleBytes.length >= 8388608) throw Error();
    const bytes = new Uint8Array(main.moduleBytes);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    if (Array.from(digest, n=>n.toString(16).padStart(2,'0')).join('') !== moduleSha256) throw Error();

    const profile = 'solo-owner-dev-v1-' + moduleSha256;
    const context = JSON.stringify([profile,database,roomId,seed]);
    const lease = main.claim(profile, endpoint);
    if (!lease) throw Error();
    try {
      const state = lease.state;
      if (lease.current() !== true) throw Error();
      if (mode === 'create') {
        if (state.kind !== 'fresh') throw Error();
        return await firstEnrollment(target, {claimFresh:()=>({
          current:()=>lease.current(),
          dispose() { /* end both paths in the outer finally */ },
          async issue(path, signal) {
            const { identity, token } = await lease.postIdentity(path,signal);
            const headers = authorization(token);
            return {
              identity,
              async publishAuthenticated(url, expected, abort) {
                if (expected !== moduleSha256 || await lease.putModule(url,headers,bytes,abort) !== true)
                  throw Error();
                return {published:true, moduleSha256};
              },
              confirmedReceipt:(url,abort)=>lease.confirmedSubscription(url,headers,abort),
              stageOwner(scope, connection) {
                if (lease.current(connection) !== true) throw Error();
                const record = JSON.stringify([context,scope.boundOwner,token]);
                const blob = vault(main).encryptString(record);
                if (!(blob instanceof Uint8Array) || !blob.length || blob.length > 65536 ||
                    new TextDecoder().decode(blob).includes(token) ||
                    vault(main).decryptString(blob) !== record) throw Error();
                return lease.current(connection) === true && lease.stageNew(blob,connection);
              }
            };
          }
        })}, deadline)();
      }

      if (state.kind !== 'existing') throw Error();
      const { blob, generation, writer } = state;
      if (!(blob instanceof Uint8Array) || !blob.length || blob.length > 65536 ||
          typeof generation !== 'bigint' || generation < 2n || generation > 0xffffffffffffffffn ||
          typeof writer !== 'string' || !/^[a-f0-9]{32}$/.test(writer) || /^0+$/.test(writer)) throw Error();
      const data = JSON.parse(vault(main).decryptString(blob));
      if (!Array.isArray(data) || data.length !== 3 || data[0] !== context) throw Error();
      const scope = Object.freeze({moduleSha256, roomId, seed, boundOwner:data[1]});
      if (!validScope(scope) || /^0+$/.test(scope.boundOwner) || lease.current() !== true) throw Error();
      const path = '/v1/database/'+database+'/subscribe?compression=None&confirmed=true';
      const control = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const proof = await Promise.race([
          lease.confirmedSubscription(path,authorization(data[2]),control.signal),
          new Promise<never>((_,reject)=>{ timer=setTimeout(()=>reject(Error()),deadline); })
        ]);
        const id = confirmOwner(proof,database,scope.boundOwner,generation,writer);
        if (lease.current(id) !== true) throw Error();
        return scope; // only a binding for soloSupervisor, NOT a resumed encounter
      } finally {
        clearTimeout(timer);
        control.abort();
      }
    } finally {
      lease.end();
    }
  } catch {
    throw Error('Private Solo owner unavailable');
  }
}
