import { useEffect, useState } from 'react';

/** The time in ms, read again every ms milliseconds while mounted: for relative times ("5 min ago"). */
export function useNow(ms: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}
