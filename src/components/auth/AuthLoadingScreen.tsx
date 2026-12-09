import React from 'react';
import { Loader2 } from 'lucide-react';

export const AuthLoadingScreen: React.FC = () => (
  <div className="flex-1 flex items-center justify-center py-32" role="status" aria-live="polite">
    <div className="flex items-center gap-3 text-sm text-slate-400">
      <Loader2 className="w-5 h-5 animate-spin text-emerald-400" />
      Checking your session…
    </div>
  </div>
);
