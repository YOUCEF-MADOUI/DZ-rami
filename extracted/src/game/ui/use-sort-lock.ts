import { useCallback, useState } from 'react';

const KEY = 'dz-rami:sort-locked';
function read(): boolean {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

/** 1.8.5: « Trier » stays on, remembered on this device. */
export function useSortLock(): [boolean, () => void] {
  const [locked, setLocked] = useState(read);
  const toggle = useCallback(() => {
    const next = !locked;
    setLocked(next);
    try { localStorage.setItem(KEY, next ? '1' : '0'); } catch { /* private mode: kept for this game only */ }
  }, [locked]);
  return [locked, toggle];
}
