// Clerk's script can be blocked, or Clerk can be down: the sign-in then reads "loading" for ever. After this long the
// pages stop waiting and say so.
import { useEffect, useState } from "react";
import { useAppAuth } from "./appAuth";

export const SIGN_IN_WAIT_MS = 10_000;

/** True once the sign-in has been loading for too long. */
export function useSignInStalled() {
  const { status } = useAppAuth();
  const [stalled, setStalled] = useState(false);

  useEffect(() => {
    if (status !== "loading") return undefined;
    const timer = setTimeout(() => setStalled(true), SIGN_IN_WAIT_MS);
    return () => {
      clearTimeout(timer);
      setStalled(false);
    };
  }, [status]);

  return stalled && status === "loading";
}
