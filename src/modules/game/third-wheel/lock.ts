const thirdWheelLocks = new Map<string, Promise<unknown>>();

export async function withThirdWheelLock<T>(
  gameId: string,
  fn: () => Promise<T>,
): Promise<T> {
  const previous = thirdWheelLocks.get(gameId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = previous.then(() => current);
  thirdWheelLocks.set(gameId, chained);

  await previous;
  try {
    return await fn();
  } finally {
    release();
    if (thirdWheelLocks.get(gameId) === chained) {
      thirdWheelLocks.delete(gameId);
    }
  }
}
