// The safety net under the webhook: a payment whose message never arrived would wait for ever, so Stripe is asked about
// every payment that has been silent for ten minutes, when the API starts and every ten minutes after that. A message
// that does not come raises no event, so it runs on a timer.

export const STUCK_AFTER_MS = 10 * 60 * 1000;
export const SWEEP_EVERY_MS = 10 * 60 * 1000;

/**
 * @param {object} options
 * @param {Pick<import("./checkout.js").Checkout, "askAboutStuck">} options.checkout
 * @param {(line: string) => void} options.log
 * @returns {() => void}  stops the runs
 */
export function startSweep({ checkout, log }) {
  let running = false;
  const run = async () => {
    // A slow Stripe must not pile runs on top of each other.
    if (running) return;
    running = true;
    try {
      const asked = await checkout.askAboutStuck(new Date(Date.now() - STUCK_AFTER_MS).toISOString());
      if (asked > 0) log(`sweep: asked about ${asked} payments`);
    } catch (error) {
      log(`sweep failed ${error instanceof Error ? error.name : "error"}`);
    } finally {
      running = false;
    }
  };
  run();
  const timer = setInterval(run, SWEEP_EVERY_MS);
  timer.unref();
  return () => clearInterval(timer);
}
