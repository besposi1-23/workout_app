const STORAGE_KEY = 'liftlog_offline_queue_v1';

const opKey = (op) => `${op.sessionId}:${op.slotId}:${op.exerciseId}:${op.setNumber}`;

function readQueue() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeQueue(queue) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(queue));
  } catch {
    // ignore storage quota errors
  }
}

export function isNetworkError(err) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (!err) return false;
  const msg = String(err.message ?? err);
  return (
    err.name === 'TypeError' ||
    /failed to fetch|networkerror|load failed|network request failed|fetch failed/i.test(msg)
  );
}

export function getPendingQueue() {
  return readQueue();
}

export function getPendingCount() {
  return readQueue().length;
}

export function enqueueMutation(op) {
  const queue = readQueue().filter((item) => opKey(item) !== opKey(op));
  queue.push({ ...op, queuedAt: Date.now() });
  writeQueue(queue);
  return queue.length;
}

export function clearQueueForSession(sessionId) {
  const queue = readQueue().filter((item) => item.sessionId !== sessionId);
  writeQueue(queue);
  return queue.length;
}

/**
 * Flush queued mutations sequentially.
 * handlers: { log: (op) => Promise, undo: (op) => Promise }
 */
export async function flushQueue(handlers) {
  const queue = readQueue();
  if (!queue.length) return { flushed: 0, remaining: 0 };

  let flushed = 0;
  const remaining = [];
  let blocked = false;

  for (const op of queue) {
    if (blocked) {
      remaining.push(op);
      continue;
    }
    try {
      const fn = handlers[op.type];
      if (fn) await fn(op);
      flushed += 1;
    } catch (err) {
      if (isNetworkError(err)) {
        blocked = true;
        remaining.push(op);
      } else {
        // Drop non-network/invalid ops so they don't permanently block the queue
        console.warn('Dropped invalid queued mutation:', op, err);
      }
    }
  }

  writeQueue(remaining);
  return { flushed, remaining: remaining.length };
}
