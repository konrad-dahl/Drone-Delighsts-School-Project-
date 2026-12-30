// How long orders are kept: 12 months, the time the privacy page gives. The job deletes older orders, and the user rows
// of that age that have no order left, when the API starts and once a day after that. It also removes the copy of the
// database from before the encryption (db.js) once that is a week old. Age is the only thing that sets it off, so it
// runs on a timer.
import { rmSync, statSync } from "node:fs";

export const RETENTION_MONTHS = 12;
export const BACKUP_DAYS = 7;
export const RUN_EVERY_MS = 24 * 60 * 60 * 1000;

/** The moment 12 months before `now`, as the created_at columns write a time: what is older is deleted. */
export function retentionCutoff(/** @type {Date} */ now) {
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - RETENTION_MONTHS);
  return cutoff.toISOString();
}

/**
 * Removes the file when it was written more than BACKUP_DAYS before `now`. Answers whether it did.
 *
 * @param {string} file
 * @param {Date} now
 */
function removeOldBackup(file, now) {
  const written = statSync(file, { throwIfNoEntry: false })?.mtimeMs;
  if (written === undefined || now.getTime() - written < BACKUP_DAYS * 24 * 60 * 60 * 1000) return false;
  rmSync(file);
  return true;
}

/**
 * Runs the job now and every day. A run that fails is logged and the next one tries again.
 *
 * @param {object} options
 * @param {Pick<ReturnType<import("./data.js").createData>, "deleteExpired">} options.data
 * @param {(line: string) => void} options.log  counts only, never anything about a person
 * @param {string} [options.backup]  the copy from before the encryption, where there is one
 * @returns {() => void}  stops the daily runs
 */
export function startRetention({ data, log, backup }) {
  const run = () => {
    try {
      const { orders, users } = data.deleteExpired(retentionCutoff(new Date()));
      log(`retention: deleted ${orders} orders and ${users} users`);
      if (backup && removeOldBackup(backup, new Date())) log("retention: deleted the copy from before the encryption");
    } catch (error) {
      log(`retention failed ${error instanceof Error ? error.name : "error"}`);
    }
  };
  run();
  const timer = setInterval(run, RUN_EVERY_MS);
  timer.unref();
  return () => clearInterval(timer);
}
