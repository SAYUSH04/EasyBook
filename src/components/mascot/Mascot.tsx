import React from 'react';

type Pose = 'wave' | 'search' | 'sleep';

interface MascotProps {
  /** wave: saying hello. search: magnifying glass, for empty lists. sleep: eyes closed, while loading. */
  pose?: Pose;
  className?: string;
}

const COVER = '#6f8df5';
const SPINE = '#3454d1';
const BACK = '#2540a8';
const INK = '#1f1a3d';
const PINK = '#ff9fba';
const RIBBON = '#ff7f9f';

const Limb: React.FC<{ d: string; width?: number }> = ({ d, width = 9 }) => (
  <path d={d} fill="none" stroke={INK} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" />
);

const Book: React.FC<{ asleep?: boolean }> = ({ asleep }) => (
  <g>
    {/* Back cover and pages */}
    <path d="M62 34h112a10 10 0 0 1 10 10v148a10 10 0 0 1-10 10H62z" fill={BACK} />
    <path d="M66 42h108v150H66z" fill="#fff" />
    <path d="M178 52v132M172 52v132" stroke="#b4c4fb" strokeWidth="2.5" strokeLinecap="round" />
    {/* Front cover, spine and ribbon */}
    <path d="M58 26h100a12 12 0 0 1 12 12v142a12 12 0 0 1-12 12H58a14 14 0 0 1-14-14V40a14 14 0 0 1 14-14z" fill={COVER} />
    <path d="M58 26h8v166h-8a14 14 0 0 1-14-14V40a14 14 0 0 1 14-14z" fill={SPINE} />
    <path d="M128 26h20v42l-10-9-10 9z" fill={RIBBON} />
    <rect x="84" y="142" width="66" height="26" rx="8" fill="#e6ecff" />
    <path d="M96 155h42" stroke={SPINE} strokeWidth="5" strokeLinecap="round" />
    {/* Face */}
    {asleep ? (
      <>
        <Limb d="M86 97q7 7 14 0M136 97q7 7 14 0" width={4.5} />
        <ellipse cx="118" cy="117" rx="5" ry="6" fill={INK} />
      </>
    ) : (
      <>
        <ellipse cx="93" cy="98" rx="6.5" ry="8" fill={INK} />
        <ellipse cx="143" cy="98" rx="6.5" ry="8" fill={INK} />
        <circle cx="95.3" cy="95" r="2.5" fill="#fff" />
        <circle cx="145.3" cy="95" r="2.5" fill="#fff" />
        <path d="M105 113c4 15 22 15 26 0z" fill={INK} stroke={INK} strokeWidth="4" strokeLinejoin="round" />
        <path d="M113 122q5-4 10 0" fill="none" stroke={RIBBON} strokeWidth="4" strokeLinecap="round" />
      </>
    )}
    <ellipse cx="78" cy="115" rx="9" ry="6" fill={PINK} />
    <ellipse cx="158" cy="115" rx="9" ry="6" fill={PINK} />
  </g>
);

/** EasyBook's mascot, a small book. Decorative, so it is hidden from screen readers. */
export const Mascot: React.FC<MascotProps> = ({ pose = 'wave', className }) => (
  <svg viewBox="0 0 250 232" className={className} aria-hidden="true" focusable="false">
    <Limb d="M92 196v29H80M134 196v29h12" />
    <Limb d="M52 128c-24 0-34 16-32 34" />
    {pose === 'wave' && (
      <>
        <Limb d="M178 118c18-2 28-18 30-38" />
        <Limb d="M208 80l-9-13M208 80l2-17M208 80l12-10" width={7} />
      </>
    )}
    {pose === 'sleep' && <Limb d="M182 128c20 2 28 16 26 34" />}
    <Book asleep={pose === 'sleep'} />
    {pose === 'search' && (
      <>
        <Limb d="M202 126l-9 25" width={9} />
        <circle cx="212" cy="100" r="26" fill="#fff" fillOpacity=".9" stroke={INK} strokeWidth="7" />
        <path d="M199 94c3-7 8-10 14-10" fill="none" stroke={PINK} strokeWidth="5" strokeLinecap="round" />
        <Limb d="M180 136c4 10 8 14 14 14" />
      </>
    )}
    {pose === 'sleep' && <Limb d="M194 44h13l-13 15h13M218 18h17l-17 20h17" width={4.5} />}
  </svg>
);

/** The mascot without arms and legs, for the logo. */
export const MascotFace: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="40 22 148 184" className={className} aria-hidden="true" focusable="false">
    <Book />
  </svg>
);
