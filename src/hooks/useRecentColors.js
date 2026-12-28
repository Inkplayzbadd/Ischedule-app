import { useCallback, useEffect, useRef, useState } from 'react';
import { readRecentColors, writeRecentColors } from '../data/localStore';
import { isValidColorValue } from '../theme';

/**
 * The last 3 colours picked in any palette (event colour, assignment
 * colour, category colour), most recent first, persisted across
 * launches. `record(value)` remembers a pick; HSV drags fire onChange
 * continuously, so non-immediate records are debounced — only the
 * settled colour lands. Discrete taps (preset/recent swatches) pass
 * `{ immediate: true }`.
 */
export default function useRecentColors() {
  const [recents, setRecents] = useState([]);
  const recentsRef = useRef(recents);
  const timerRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    readRecentColors().then((loaded) => {
      if (!cancelled && loaded.length > 0) {
        recentsRef.current = loaded;
        setRecents(loaded);
      }
    });
    return () => {
      cancelled = true;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const apply = useCallback((value) => {
    if (!isValidColorValue(value)) return;
    const next = [value, ...recentsRef.current.filter((c) => c !== value)].slice(
      0,
      3,
    );
    recentsRef.current = next;
    setRecents(next);
    writeRecentColors(next);
  }, []);

  const record = useCallback(
    (value, { immediate = false } = {}) => {
      if (!isValidColorValue(value)) return;
      if (timerRef.current) clearTimeout(timerRef.current);
      if (immediate) {
        apply(value);
      } else {
        timerRef.current = setTimeout(() => apply(value), 350);
      }
    },
    [apply],
  );

  return { recents, record };
}
