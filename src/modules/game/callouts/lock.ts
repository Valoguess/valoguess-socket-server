const calloutsLocks = new Map<string, Promise<unknown>>();

export async function withCalloutsLock<T>(
  gameId: string,
  fn: () => Promise<T>,
): Promise<T> {
  const previous = calloutsLocks.get(gameId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = previous.then(() => current);
  calloutsLocks.set(gameId, chained);

  await previous;
  try {
    return await fn();
  } finally {
    release();
    if (calloutsLocks.get(gameId) === chained) {
      calloutsLocks.delete(gameId);
    }
  }
}
