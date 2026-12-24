import React from 'react';
import { Mascot } from '../mascot/Mascot';

export const AuthLoadingScreen: React.FC = () => (
  <div className="flex-1 flex flex-col items-center justify-center py-24" role="status" aria-live="polite">
    <Mascot pose="sleep" className="w-36" />
    <p className="mt-2 text-soft">Signing you in…</p>
  </div>
);
