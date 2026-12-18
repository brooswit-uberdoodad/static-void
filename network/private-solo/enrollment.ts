// Private Electron-main contract only; deliberately not wired to any launcher.
import { validScope, type Scope } from './slot';

export type Target = Readonly<Omit<Scope, 'boundOwner'> & { database: string }>;
export type Proof = {
  // From the fresh SDK connection, NOT caller claims or cached rows.
  database: string; identity: string; connection: string;
  confirmed: true; applied: true;
  rows: readonly { publisher: string; generation: bigint; writer: string }[];
};

// A single main-only capability, bound to the identity returned by the owned
// server. The implementation retains the credential privately, never in the
// result, renderer, subprocess args/env/IPC, URL, logging or exception details.
// Direct 127.0.0.1:3000 only; verify the connected peer against the owned child
// before each send. No redirects, proxies, CLI, ticket URL or anonymous retry.
type Publisher = {
  readonly identity: string;
  // PUT with Authorization header only. Hash the actual pinned bytes before
  // sending; resolve only on success, returning that measured digest.
  publishAuthenticated(path: string, expected: string, signal: AbortSignal):
    Promise<{ published: true; moduleSha256: string }>;
  // Same authority via SDK 2.8.3 withWSFn header upgrade + confirmed reads.
  // Resolve after receipt subscription onApplied, normalizing generation to bigint.
  confirmedReceipt(path: string, signal: AbortSignal): Promise<Proof>;
  // Synchronous create-only handoff into protected, unpromoted staging under
  // the current lease iff this exact SDK connection is still active.
  // Not a save write, slot creation or durable commit.
  stageOwner(scope: Readonly<Scope>, connection: string): boolean;
};
type Attempt = {
  current(): boolean; // exclusive staging lease and pinned child still owned
  issue(path: '/v1/identity', signal: AbortSignal): Promise<Publisher>; // POST
  // Revoke ephemeral authority and pending I/O, including late completions.
  // Supervisor retains child/lock until confirmed exit; never promote on error.
  dispose(): void;
};
type Main = {
  // Consume once across coordinators. Only a new, empty, verified stage under
  // the supervisor lock qualifies. Missing/corrupt owner data is NOT fresh.
  claimFresh(target: Target): Attempt | undefined;
};

function identity(raw: string): string {
  if (typeof raw !== 'string' || !/^(?:0x)?[a-fA-F0-9]{64}$/.test(raw)) throw Error();
  const id = raw.replace(/^0x/, '').toLowerCase();
  if (/^0+$/.test(id)) throw Error();
  return id;
}

export function validTarget({ database, moduleSha256, roomId, seed }: Target): boolean {
  return typeof database === 'string' && /^[a-z0-9-]{1,64}$/.test(database) &&
    typeof moduleSha256 === 'string' && /^[a-f0-9]{64}$/.test(moduleSha256) &&
    typeof roomId === 'string' && !!roomId && Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff;
}

export function confirmOwner(proof: Proof, database: string, boundOwner: string,
                             generation: bigint, writer: string): string {
  if (proof.database !== database || proof.confirmed !== true || proof.applied !== true ||
      identity(proof.identity) !== boundOwner || typeof proof.connection !== 'string' ||
      !/^[a-f0-9]{32}$/.test(proof.connection) || /^0+$/.test(proof.connection) ||
      !Array.isArray(proof.rows) || proof.rows.length !== 1) throw Error();
  const row = proof.rows[0];
  if (identity(row.publisher) !== boundOwner || row.generation !== generation ||
      row.writer !== writer) throw Error();
  return proof.connection;
}

export function firstEnrollment(input: Target, main: Main, timeoutMs: number) {
  const { database, moduleSha256, roomId, seed } = input;
  const target = Object.freeze({ database, moduleSha256, roomId, seed });
  let used = false;

  return async function enroll(): Promise<Readonly<Scope>> {
    try {
      if (used || arguments.length || !Number.isSafeInteger(timeoutMs) ||
          timeoutMs < 1 || timeoutMs > 60_000 || !validTarget(target)) throw Error();
      used = true;
      const controller = new AbortController();
      const { signal } = controller;
      const attempt = main.claimFresh(target);
      if (!attempt) throw Error();
      const deadline = performance.now() + timeoutMs;
      const check = () => {
        if (signal.aborted || performance.now() >= deadline || attempt.current() !== true)
          throw Error();
      };
      const confirm = async () => {
        check();
        const publisher = await attempt.issue('/v1/identity', signal);
        check();
        const boundOwner = identity(publisher.identity);
        const scope = Object.freeze({ moduleSha256, roomId, seed, boundOwner });
        if (!validScope(scope)) throw Error();
        const path = '/v1/database/' + database;
        const publication = await publisher.publishAuthenticated(path+'?host_type=Js', moduleSha256, signal);
        check();
        if (publication.published !== true || publication.moduleSha256 !== moduleSha256) throw Error();
        const proof = await publisher.confirmedReceipt(path+'/subscribe?compression=None&confirmed=true', signal);
        check();
        return { publisher, scope, connection:confirmOwner(proof, database, boundOwner, 0n, '') };
      };

      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const timeout = new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(Error()), timeoutMs);
        });
        const { publisher, scope, connection } = await Promise.race([confirm(), timeout]);
        check();
        if (publisher.stageOwner(scope, connection) !== true) throw Error();
        return scope;
      } finally {
        clearTimeout(timer);
        controller.abort();
        attempt.dispose();
      }
    } catch {
      // Neither forward SDK errors nor retry ambiguous writes.
      throw Error('Solo enrollment unconfirmed');
    }
  };
}
