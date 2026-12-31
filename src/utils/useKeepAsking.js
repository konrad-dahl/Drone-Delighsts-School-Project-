import { useEffect, useRef } from "react";
import { keepAsking } from "./keepAsking";

/**
 * Asks the server at the pace of keepAsking.js while `active`, always with the `ask` of the latest render.
 *
 * @param {() => Promise<unknown>} ask
 * @param {boolean} active
 */
export function useKeepAsking(ask, active) {
  const latest = useRef(ask);
  useEffect(() => {
    latest.current = ask;
  });
  useEffect(() => (active ? keepAsking(() => latest.current()) : undefined), [active]);
}
