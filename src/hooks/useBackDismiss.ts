import { useEffect, useRef } from 'react';

const stack: Array<() => void> = [];
export function dismissOverlay() {
  const close = stack.at(-1);
  close?.();
  return Boolean(close);
}

export function useBackDismiss(open: boolean, close: () => void) {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!open) return;
    const dismiss = () => latest.current();
    stack.push(dismiss);
    return () => { stack.splice(stack.indexOf(dismiss), 1); };
  }, [open]);
}
