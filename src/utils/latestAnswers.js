/**
 * Keeps an answer that is late from undoing what has happened since it was asked for: an order list that was on its way
 * while an order was cancelled still shows that order as it was before.
 */
export function latestAnswers() {
  let changes = 0;
  return {
    /** Something has changed, or is about to: what was asked before this counts no more. */
    changed() {
      changes++;
    },
    /**
     * Asks, and hands the answer to `take` unless something has changed since. An error is the caller's.
     *
     * @template T
     * @param {() => Promise<T>} question
     * @param {(answer: T) => void} take
     */
    async ask(question, take) {
      const before = changes;
      const answer = await question();
      if (before === changes) take(answer);
    },
  };
}
