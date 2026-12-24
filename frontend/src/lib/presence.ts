import { useEffect, useState } from 'react';

/** Keeps something mounted for a moment after it closes, so its closing animation can play. */
export function useLinger(open: boolean, ms = 220): boolean {
  const [linger, setLinger] = useState(open);
  useEffect(() => {
    if (open) {
      setLinger(true);
      return;
    }
    const t = setTimeout(() => setLinger(false), ms);
    return () => clearTimeout(t);
  }, [open, ms]);
  return open || linger;
}
