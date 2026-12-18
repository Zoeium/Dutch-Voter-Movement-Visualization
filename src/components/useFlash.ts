import {useCallback, useEffect, useState} from 'react';

/** How long a confirmation such as "Link copied" stays, in milliseconds. */
export const FLASH_DURATION = 2000;

/**
 * A flag that is on for a moment after `flash()`, for a confirmation after an action
 * ("Link copied"). Flashing again starts the moment over; it ends with the component.
 */
export function useFlash(duration = FLASH_DURATION): [on: boolean, flash: () => void] {
  // The flashes since it was last off: each one changes it, which restarts the timer.
  const [flashes, setFlashes] = useState(0);
  useEffect(() => {
    if (flashes === 0) return undefined;
    const timeout = setTimeout(() => setFlashes(0), duration);
    return () => clearTimeout(timeout);
  }, [flashes, duration]);
  const flash = useCallback(() => setFlashes((count) => count + 1), []);
  return [flashes > 0, flash];
}
