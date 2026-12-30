const guessAgentLocks = new Map<string, Promise<unknown>>();

export async function withGuessAgentLock<T>(
  gameId: string,
  fn: () => Promise<T>,
): Promise<T> {
  const previous = guessAgentLocks.get(gameId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = previous.then(() => current);
  guessAgentLocks.set(gameId, chained);

  await previous;
  try {
    return await fn();
  } finally {
    release();
    if (guessAgentLocks.get(gameId) === chained) {
      guessAgentLocks.delete(gameId);
    }
  }
}
