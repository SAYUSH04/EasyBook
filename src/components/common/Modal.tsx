import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  /** An event cover colour. The sheet then opens like that event's book. */
  cover?: string;
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '4xl';
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  children,
  cover,
  maxWidth = 'lg',
}) => {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) {
      document.body.style.overflow = 'hidden';
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.body.style.overflow = 'unset';
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const maxWidthClasses = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
    xl: 'max-w-xl',
    '2xl': 'max-w-2xl',
    '4xl': 'max-w-4xl',
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-ink/60">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      {/* A sheet from the bottom edge on phones, a centred panel on larger screens. */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`relative w-full ${maxWidthClasses[maxWidth]} bg-white text-ink rounded-t-3xl sm:rounded-3xl z-10 overflow-hidden sheet-up flex flex-col max-h-[94dvh] sm:max-h-[90vh]`}
      >
        {cover && <div className={`opening-cover ${cover}`} aria-hidden="true" />}
        <div className="flex items-start justify-between gap-3 px-5 sm:px-6 pt-5 pb-3">
          <div className="min-w-0">
            <h2 className="text-xl font-bold leading-tight break-words">{title}</h2>
            {subtitle && <p className="text-[15px] text-soft mt-0.5">{subtitle}</p>}
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="shrink-0 w-11 h-11 -mt-1 -mr-1 flex items-center justify-center rounded-full bg-tint hover:bg-line transition-colors"
          >
            <X className="w-5 h-5" strokeWidth={2.5} />
          </button>
        </div>

        <div className="px-5 sm:px-6 pt-2 pb-6 overflow-y-auto flex-1">{children}</div>
      </div>
    </div>
  );
};
