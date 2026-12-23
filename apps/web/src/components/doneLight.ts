// doneLight.ts: the moment after something was done: the primary action then shines with the strongest light
// (data-sb-light="done"), and goes calm.
import { useEffect, useRef, useState } from "react";

// sebaro's --sb-x-sebaro-light-done-dwell
const DWELL_MS = 1200;

/** True for a moment after `key` has changed to something that counts as done. */
export function useDoneLight(key: string | number | boolean, done: boolean): boolean {
  const [lit, setLit] = useState(false);
  const last = useRef(key);
  useEffect(() => {
    if (last.current === key) return;
    last.current = key;
    setLit(done);
    const timer = setTimeout(() => setLit(false), DWELL_MS);
    return () => clearTimeout(timer);
  }, [key, done]);
  return lit;
}
