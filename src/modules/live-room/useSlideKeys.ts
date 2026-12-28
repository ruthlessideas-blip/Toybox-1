import { useEffect, useRef } from 'react';

/** Arrow keys, space and presentation clickers (PageUp/PageDown). */
export function useSlideKeys(step: ((delta: 1 | -1) => void) | undefined): void {
  const latest = useRef(step);
  latest.current = step;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!latest.current || event.metaKey || event.ctrlKey || event.altKey) return;
      const delta = ['ArrowRight', 'PageDown', ' '].includes(event.key)
        ? 1
        : ['ArrowLeft', 'PageUp'].includes(event.key)
          ? -1
          : 0;
      if (!delta) return;
      if (event.key === ' ' && event.target instanceof HTMLButtonElement) return; // space presses the focused button
      event.preventDefault();
      latest.current(delta);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
