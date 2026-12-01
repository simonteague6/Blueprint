import { useEffect } from 'react';

/** Discards the open editor on Escape from anywhere, but not while a save is busy. */
export function useEscape(onClose: () => void, enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [enabled, onClose]);
}
