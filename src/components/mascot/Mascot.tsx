import React, { useEffect, useRef, useState } from 'react';
import hero from '../../assets/mascot/hero.webp';
import sleep from '../../assets/mascot/sleep.webp';
import wave from '../../assets/mascot/wave.webp';

interface MascotProps {
  /** sleep is for waiting and empty screens. */
  pose?: 'wave' | 'sleep';
  /** Moves, follows the finger or pointer, and hops when tapped. Use at most one per screen. */
  live?: boolean;
  /** Floating shapes around the book. */
  shapes?: boolean;
  className?: string;
}

/**
 * EasyBook's 3D book. A small picture shows at once; when `live`, the moving version loads after the page
 * and takes its place. Phones without WebGL, and people who ask for less motion, keep the picture.
 */
export const Mascot: React.FC<MascotProps> = ({ pose = 'wave', live = false, shapes = false, className = '' }) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [moving, setMoving] = useState(false);

  useEffect(() => {
    if (!live || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let stop: (() => void) | undefined;
    let cancelled = false;
    import('./scene')
      .then(({ startMascot }) => {
        if (!cancelled && canvas.current) {
          stop = startMascot(canvas.current, { pose, shapes, onReady: () => setMoving(true) });
        }
      })
      .catch(() => setMoving(false));
    return () => {
      cancelled = true;
      stop?.();
      setMoving(false);
    };
  }, [live, pose, shapes]);

  return (
    <div className={`relative aspect-[11/10] ${className}`} aria-hidden="true">
      <img
        src={pose === 'sleep' ? sleep : shapes ? hero : wave}
        alt=""
        width={880}
        height={800}
        className={`absolute inset-0 w-full h-full ${moving ? 'opacity-0' : live ? '' : 'float'}`}
      />
      {live && <canvas ref={canvas} className={`absolute inset-0 w-full h-full cursor-pointer ${moving ? '' : 'opacity-0'}`} />}
    </div>
  );
};
