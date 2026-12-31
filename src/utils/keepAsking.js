// Asks again and again for as long as something can still change: soon at first, then slower and slower. A hidden tab
// asks nothing; one that is seen again asks at once and starts over at the first pace.

export const FIRST_WAIT_MS = 2000;
export const LONGEST_WAIT_MS = 30_000;

export const nextWait = (/** @type {number} */ wait) => Math.min(wait * 1.5, LONGEST_WAIT_MS);

/**
 * @param {() => Promise<unknown>} ask  one question; one that fails is asked again like any other
 * @param {Pick<Document, "hidden" | "addEventListener" | "removeEventListener">} [page]
 * @returns {() => void}  stops the asking
 */
export function keepAsking(ask, page = document) {
  let wait = FIRST_WAIT_MS;
  let stopped = false;
  let asking = false;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;

  const plan = () => {
    clearTimeout(timer);
    if (stopped || asking || page.hidden) return;
    timer = setTimeout(run, wait);
    wait = nextWait(wait);
  };
  const run = async () => {
    asking = true;
    try {
      await ask();
    } catch {
      // no answer this time
    }
    asking = false;
    plan();
  };
  const seenOrHidden = () => {
    clearTimeout(timer);
    wait = FIRST_WAIT_MS;
    if (!page.hidden && !asking) run();
  };

  page.addEventListener("visibilitychange", seenOrHidden);
  plan();
  return () => {
    stopped = true;
    clearTimeout(timer);
    page.removeEventListener("visibilitychange", seenOrHidden);
  };
}
