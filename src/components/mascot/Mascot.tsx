import React from 'react';

type Pose = 'ticket' | 'search' | 'sleep';

interface MascotProps {
  /** ticket: holding up a ticket. search: magnifying glass, for empty lists. sleep: eyes closed, while loading. */
  pose?: Pose;
  className?: string;
}

const SKIN = '#6f8df5';
const SHADE = '#5270dc';
const INK = '#1f1a3d';
const PINK = '#ff9fba';

const Eyes: React.FC<{ closed?: boolean }> = ({ closed }) =>
  closed ? (
    <g fill="none" stroke={INK} strokeWidth="4" strokeLinecap="round">
      <path d="M78 87q7 7 14 0" />
      <path d="M128 87q7 7 14 0" />
    </g>
  ) : (
    <g>
      <ellipse cx="85" cy="86" rx="6" ry="7.5" fill={INK} />
      <ellipse cx="135" cy="86" rx="6" ry="7.5" fill={INK} />
      <circle cx="87.2" cy="83" r="2.3" fill="#fff" />
      <circle cx="137.2" cy="83" r="2.3" fill="#fff" />
    </g>
  );

const Head: React.FC<{ closed?: boolean }> = ({ closed }) => (
  <g>
    {/* Ears */}
    <path d="M70 56C40 34 10 48 10 82c0 32 26 48 56 36z" fill={SHADE} />
    <path d="M66 66C46 52 24 60 24 83c0 20 18 30 40 23z" fill={PINK} />
    <path d="M150 56c30-22 60-8 60 26 0 32-26 48-56 36z" fill={SHADE} />
    <path d="M154 66c20-14 42-6 42 17 0 20-18 30-40 23z" fill={PINK} />
    {/* Head and hair tuft */}
    <path d="M104 34c-4-10-12-12-16-10M110 33c0-10 2-15 8-18M116 34c5-7 10-8 15-6" fill="none" stroke={INK} strokeWidth="4" strokeLinecap="round" />
    <path d="M110 30c34 0 53 24 53 55 0 29-21 47-53 47S57 114 57 85c0-31 19-55 53-55z" fill={SKIN} />
    <Eyes closed={closed} />
    <ellipse cx="72" cy="103" rx="9" ry="6" fill={PINK} />
    <ellipse cx="148" cy="103" rx="9" ry="6" fill={PINK} />
  </g>
);

/** EasyBook's elephant. Decorative, so it is hidden from screen readers. */
export const Mascot: React.FC<MascotProps> = ({ pose = 'ticket', className }) => (
  <svg viewBox="0 0 250 232" className={className} aria-hidden="true" focusable="false">
    {/* Body */}
    <path d="M66 224c-4 0-7-3-7-7 0-46 14-92 51-92s51 46 51 92c0 4-3 7-7 7h-26c-4 0-6-3-6-7v-8h-24v8c0 4-2 7-6 7z" fill={SHADE} />
    <path d="M110 136c22 0 31 26 31 47 0 14-12 20-31 20s-31-6-31-20c0-21 9-47 31-47z" fill="#a9bcff" />
    <g fill="#fff">
      <path d="M65 224c0-6 4-9 8-9s8 3 8 9zM81 224c0-6 4-9 8-9s8 3 8 9zM123 224c0-6 4-9 8-9s8 3 8 9zM139 224c0-6 4-9 8-9s8 3 8 9z" />
    </g>
    <Head closed={pose === 'sleep'} />

    {pose === 'sleep' ? (
      <>
        <path d="M110 104c0 22-2 34 0 46 2 11 16 12 20 3" fill="none" stroke={SHADE} strokeWidth="25" strokeLinecap="round" />
        <path d="M110 104c0 22-2 34 0 46 2 11 16 12 20 3" fill="none" stroke={SKIN} strokeWidth="20" strokeLinecap="round" />
        <g fill="none" stroke={INK} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M176 34h13l-13 15h13M200 12h17l-17 20h17" />
        </g>
      </>
    ) : (
      <>
        {/* What the trunk is holding */}
        {pose === 'ticket' ? (
          <g transform="rotate(12 206 112)">
            <path d="M178 70h56a5 5 0 0 1 5 5v15a7 7 0 0 0 0 14v28a5 5 0 0 1-5 5h-56a5 5 0 0 1-5-5v-28a7 7 0 0 0 0-14V75a5 5 0 0 1 5-5z" fill="#fff" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
            <path d="M183 97h47" stroke={INK} strokeWidth="3" strokeDasharray="4 5" />
            <path d="M206 105l3.6 7.4 8.1 1.1-5.900 5.700 1.500 8-7.300-3.900-7.300 3.900 1.500-8-5.900-5.700 8.100-1.100z" fill={INK} />
            <path d="M188 82h36" stroke={INK} strokeWidth="5" strokeLinecap="round" />
          </g>
        ) : (
          <g>
            <path d="M193 124l-8 22" stroke={INK} strokeWidth="9" strokeLinecap="round" />
            <circle cx="204" cy="98" r="27" fill="#fff" fillOpacity=".9" stroke={INK} strokeWidth="7" />
            <path d="M190 92c3-7 9-10 15-10" fill="none" stroke={PINK} strokeWidth="5" strokeLinecap="round" />
          </g>
        )}
        <path d="M110 106c-2 34 10 56 40 56 22 0 34-10 38-24" fill="none" stroke={SHADE} strokeWidth="25" strokeLinecap="round" />
        <path d="M110 104c-2 34 10 56 40 56 22 0 34-10 38-24" fill="none" stroke={SKIN} strokeWidth="21" strokeLinecap="round" />
        <g fill="none" stroke={SHADE} strokeWidth="3" strokeLinecap="round">
          <path d="M103 124l13-3M108 139l11-7M119 151l7-10" />
        </g>
      </>
    )}
  </svg>
);

/** Just the face, for the logo. */
export const MascotFace: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="4 8 212 160" className={className} aria-hidden="true" focusable="false">
    <Head />
    <path d="M110 104c0 24-3 34 2 44 4 8 16 8 20 0" fill="none" stroke={SHADE} strokeWidth="25" strokeLinecap="round" />
    <path d="M110 102c0 24-3 34 2 44 4 8 16 8 20 0" fill="none" stroke={SKIN} strokeWidth="21" strokeLinecap="round" />
  </svg>
);
