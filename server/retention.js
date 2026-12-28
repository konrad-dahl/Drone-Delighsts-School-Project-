// How long orders are kept: 12 months, the time the privacy page gives. The job deletes older orders, and the user rows
// of that age that have no order left, when the API starts and once a day after that. Age is the only thing that sets it
// off, so it runs on a timer.

export const RETENTION_MONTHS = 12;
export const RUN_EVERY_MS = 24 * 60 * 60 * 1000;

/** The moment 12 months before `now`, as the created_at columns write a time: what is older is deleted. */
export function retentionCutoff(/** @type {Date} */ now) {
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - RETENTION_MONTHS);
  return cutoff.toISOString();
}

/**
 * Runs the job now and every day. A run that fails is logged and the next one tries again.
 *
 * @param {object} options
 * @param {Pick<ReturnType<import("./data.js").createData>, "deleteExpired">} options.data
 * @param {(line: string) => void} options.log  counts only, never anything about a person
 * @returns {() => void}  stops the daily runs
 */
export function startRetention({ data, log }) {
  const run = () => {
    try {
      const { orders, users } = data.deleteExpired(retentionCutoff(new Date()));
      log(`retention: deleted ${orders} orders and ${users} users`);
    } catch (error) {
      log(`retention failed ${error instanceof Error ? error.name : "error"}`);
    }
  };
  run();
  const timer = setInterval(run, RUN_EVERY_MS);
  timer.unref();
  return () => clearInterval(timer);
}
