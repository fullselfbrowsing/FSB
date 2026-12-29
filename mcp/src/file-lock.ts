import { randomBytes } from 'node:crypto';
import {
  closeSync,
  constants,
  fstatSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';

// The lock on a private file under ~/.fsb that several FSB processes write:
// each stdio server, a serve process, and the pairing commands. A write that
// reads the file, changes it and replaces it holds the lock from the read to
// the replacement, so no other write lands in between.
//
// The lock is a file beside the one it guards (phone-auth.json has
// phone-auth.lock), made with an exclusive create. A write waits a short while
// for another to finish, and a lock older than a write could ever take was
// left by a process that stopped, and is taken over. Each lock holds a random
// token of the write that made it, and a write removes only its own.
//
// It holds between processes that ask for it. An fsb-mcp-server from before
// this file writes bridge-auth.json without asking.
const DIRECTORY_MODE = 0o700;
const LOCK_MODE = 0o600;
const LOCK_WAIT_MS = 500;
const LOCK_RETRY_MS = 10;
const LOCK_STALE_MS = 5_000;

/** Blocks this thread for `ms`. The writes are synchronous, and so is their wait for the lock. */
function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** Whether a lock last written at `mtimeMs` is older than any write could take. */
function lockIsStale(mtimeMs: number): boolean {
  return Date.now() - mtimeMs >= LOCK_STALE_MS;
}

/**
 * Makes the lock with this writer's token in it, by an exclusive create.
 * False when a lock is there already. The token is a random value of this
 * write alone, so a writer can tell its own lock from one another writer
 * made after taking this one over.
 */
function makeLock(lockPath: string, token: string): boolean {
  let fd: number;
  try {
    fd = openSync(
      lockPath,
      constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW,
      LOCK_MODE,
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw new Error('Pairing state lock is unavailable');
  }
  try {
    writeSync(fd, token);
  } catch {
    closeSync(fd);
    // Made a moment ago and this writer's own: nothing else can have judged it stale.
    try {
      unlinkSync(lockPath);
    } catch {
      // Stale after LOCK_STALE_MS, and taken over then.
    }
    throw new Error('Pairing state lock is unavailable');
  }
  closeSync(fd);
  return true;
}

/** A name in the lock's own directory that no other writer uses, to move a lock to. */
function asideName(lockPath: string): string {
  return join(dirname(lockPath), `${basename(lockPath)}.${randomBytes(8).toString('hex')}.aside`);
}

/**
 * Puts a lock this writer moved aside, and that was not the one it meant to
 * remove, back where it was. A link fails when yet another lock is there by
 * now, and that one stays. Where links cannot be made the lock goes back by
 * rename. The name it was moved to is removed either way.
 */
function putLockBack(aside: string, lockPath: string): void {
  try {
    linkSync(aside, lockPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
      try {
        renameSync(aside, lockPath);
        return;
      } catch {
        // Nothing more can be done: the name it was moved to is removed below.
      }
    }
  }
  try {
    unlinkSync(aside);
  } catch {
    // Already gone.
  }
}

/**
 * Takes away a lock left by a process that stopped, or by a write that ran
 * past LOCK_STALE_MS. True when there is no lock there now, and the caller
 * may try to make its own.
 *
 * It is moved aside first and removed only then. A rename moves a file once,
 * so of two waiters that both judged the same lock stale, one moves it and the
 * other finds nothing there, or finds the fresh lock the first has made since.
 * That one is not stale, and it is put back as it was.
 */
function clearStaleLock(lockPath: string): boolean {
  let lock;
  try {
    lock = lstatSync(lockPath);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT';
  }
  if (!lockIsStale(lock.mtimeMs)) return false;
  const aside = asideName(lockPath);
  try {
    renameSync(lockPath, aside);
  } catch (error) {
    // Gone: another waiter moved it first.
    return (error as NodeJS.ErrnoException).code === 'ENOENT';
  }
  let moved;
  try {
    moved = lstatSync(aside);
  } catch {
    return true;
  }
  if (lockIsStale(moved.mtimeMs)) {
    try {
      unlinkSync(aside);
    } catch {
      // Already gone.
    }
    return true;
  }
  putLockBack(aside, lockPath);
  return false;
}

/** The token a lock holds and when it was last written, or null when no lock can be read there. */
function readLock(path: string): { token: string; mtimeMs: number } | null {
  let fd: number;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch {
    return null;
  }
  try {
    return { token: readFileSync(fd, 'utf8'), mtimeMs: fstatSync(fd).mtimeMs };
  } catch {
    return null;
  } finally {
    closeSync(fd);
  }
}

/**
 * Removes this writer's lock, and only that. A write that ran past
 * LOCK_STALE_MS may have had its lock taken over, and the lock there now is
 * another writer's: it holds another token and is left alone. A lock old
 * enough to be taken over at any moment is moved aside before its token is
 * read again, so a takeover between that look and the removal cannot lose
 * the new writer's lock: it is put back.
 */
function releaseLock(lockPath: string, token: string): void {
  const held = readLock(lockPath);
  if (held === null || held.token !== token) return;
  if (Date.now() - held.mtimeMs < LOCK_STALE_MS / 2) {
    try {
      unlinkSync(lockPath);
    } catch {
      // Nothing more can be done about a lock that cannot be removed: it is
      // stale after LOCK_STALE_MS and the next writer takes it over.
    }
    return;
  }
  const aside = asideName(lockPath);
  try {
    renameSync(lockPath, aside);
  } catch {
    return;
  }
  if (readLock(aside)?.token === token) {
    try {
      unlinkSync(aside);
    } catch {
      // Already gone.
    }
    return;
  }
  putLockBack(aside, lockPath);
}

/** Where a file's lock is: beside it, under the same name. */
function lockPathFor(path: string): string {
  return join(dirname(path), `${basename(path, '.json')}.lock`);
}

/**
 * Takes the lock of the file at `path` and returns the step that gives it
 * back. The lock is made in the private directory only: never through a link,
 * and a link or a non-directory there is refused. A lock another process
 * holds is waited on for a short while and then refused with `busyMessage`.
 * The lock holds a token of this write's own, and is removed only while it
 * still holds that token.
 */
export function takeFileLock(path: string, busyMessage: string): () => void {
  const directory = dirname(path);
  mkdirSync(directory, { recursive: true, mode: DIRECTORY_MODE });
  const directoryStat = lstatSync(directory);
  if (directoryStat.isSymbolicLink() || !directoryStat.isDirectory()) {
    throw new Error('Pairing state directory is unavailable');
  }
  const lockPath = lockPathFor(path);
  const token = randomBytes(16).toString('hex');
  const deadline = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    if (makeLock(lockPath, token)) break;
    if (clearStaleLock(lockPath)) continue;
    if (Date.now() >= deadline) throw new Error(busyMessage);
    sleepSync(LOCK_RETRY_MS);
  }
  return () => releaseLock(lockPath, token);
}

/** Runs `step` holding the file's lock, and gives the lock back when the step returns or throws. */
export function withFileLock<T>(path: string, busyMessage: string, step: () => T): T {
  const release = takeFileLock(path, busyMessage);
  try {
    return step();
  } finally {
    release();
  }
}
