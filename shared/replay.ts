import { applyOp, isRejected, type Op } from "./ops";
import type { Layout } from "./schema";

export interface Snapshot<T = Layout> {
  layout: T;
  revision: string;
}

/** A revision-checked store. `write` returns false on a revision conflict or a transport failure. */
export interface Backend<T = Layout> {
  read(): Promise<Snapshot<T>>;
  write(layout: T, revision: string): Promise<boolean>;
}

export type CommitResult = { ok: true; attempts: number } | { ok: false; attempts: number; rejected?: true };

class Rejected extends Error {}

export const MAX_ATTEMPTS = 3;

/**
 * Apply one operation to the freshest document. On a conflict, read again and apply the same
 * operation again, up to MAX_ATTEMPTS writes in total.
 */
export function commit(
  backend: Backend,
  op: Op,
  start?: Snapshot,
  maxAttempts: number = MAX_ATTEMPTS,
): Promise<CommitResult> {
  return commitWith(
    backend,
    (layout) => {
      if (isRejected(layout, op)) throw new Rejected();
      return applyOp(layout, op);
    },
    start,
    maxAttempts,
  );
}

/** The same loop for any document: `change` must be a pure function of the freshest document. */
export async function commitWith<T>(
  backend: Backend<T>,
  change: (document: T) => T,
  start?: Snapshot<T>,
  maxAttempts: number = MAX_ATTEMPTS,
): Promise<CommitResult> {
  let snapshot = start ?? (await backend.read());
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    let next: T;
    try {
      next = change(snapshot.layout);
    } catch (error) {
      if (error instanceof Rejected) return { ok: false, attempts: attempt, rejected: true };
      throw error;
    }
    if (await backend.write(next, snapshot.revision)) return { ok: true, attempts: attempt };
    if (attempt === maxAttempts) break;
    snapshot = await backend.read();
  }
  return { ok: false, attempts: maxAttempts };
}

/** Runs tasks one after another so a user's rapid actions never race each other. */
export function createQueue() {
  let tail: Promise<unknown> = Promise.resolve();
  return function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = tail.then(task, task);
    tail = run.catch(() => undefined);
    return run;
  };
}
