import { useRef } from 'react';
import type React from 'react';

/** Tips an element towards the finger or pointer, and moves its highlight. The movement itself is in `.tilt`. */
export function useTilt<T extends HTMLElement>(degrees = 7) {
  const ref = useRef<T>(null);
  const move = (e: React.PointerEvent) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    el.style.setProperty('--ry', `${(x - 0.5) * 2 * degrees}deg`);
    el.style.setProperty('--rx', `${(0.5 - y) * 2 * degrees}deg`);
    el.style.setProperty('--shine', `${x * 100}%`);
  };
  const rest = () => {
    for (const p of ['--rx', '--ry', '--shine']) ref.current?.style.removeProperty(p);
  };
  return { ref, onPointerMove: move, onPointerDown: move, onPointerLeave: rest, onPointerUp: rest, onPointerCancel: rest };
}
