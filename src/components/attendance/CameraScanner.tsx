import React, { useEffect, useRef, useState } from 'react';
import QrScanner from 'qr-scanner';
import { Camera, CameraOff } from 'lucide-react';

/** A pass has to leave the picture for this long before it counts as a new scan. */
const SAME_PASS_GAP_MS = 2500;

function describeCameraError(err: unknown): string {
  const text = `${(err as Error)?.name ?? ''} ${(err as Error)?.message ?? err}`;
  if (/NotAllowed|Permission/i.test(text)) {
    return 'Camera access is blocked. Allow the camera for this site in your browser settings, then try again.';
  }
  if (!window.isSecureContext) return 'The camera only works on a secure (https) address.';
  if (/NotFound|not found/i.test(text)) return 'No camera was found on this device.';
  return 'The camera could not start. Close other apps using it and try again.';
}

interface CameraScannerProps {
  /** Handles one scanned code. Further codes wait until it finishes. */
  onScan: (text: string) => Promise<void>;
}

export const CameraScanner: React.FC<CameraScannerProps> = ({ onScan }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [on, setOn] = useState(false);
  const [error, setError] = useState('');
  // The scanner outlives renders, so it calls the latest handler through a ref.
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  useEffect(() => {
    if (!on || !videoRef.current) return;
    let cancelled = false;
    let busy = false;
    let lastText = '';
    let lastSeen = 0;

    const scanner = new QrScanner(
      videoRef.current,
      async ({ data }) => {
        const now = Date.now();
        const samePass = data === lastText && now - lastSeen < SAME_PASS_GAP_MS;
        if (busy && data !== lastText) return;
        lastText = data;
        lastSeen = now;
        if (busy || samePass) return;
        busy = true;
        try {
          await onScanRef.current(data);
          navigator.vibrate?.(80);
        } finally {
          busy = false;
          lastSeen = Date.now();
        }
      },
      {
        preferredCamera: 'environment',
        maxScansPerSecond: 6,
        // Signed passes are dense codes, so read nearly the whole picture at a higher resolution than the default.
        calculateScanRegion: ({ videoWidth, videoHeight }) => {
          const size = Math.round(Math.min(videoWidth, videoHeight) * 0.95);
          const scaled = Math.min(size, 800);
          return {
            x: Math.round((videoWidth - size) / 2),
            y: Math.round((videoHeight - size) / 2),
            width: size,
            height: size,
            downScaledWidth: scaled,
            downScaledHeight: scaled,
          };
        },
        highlightScanRegion: true,
        returnDetailedScanResult: true,
        onDecodeError: () => {}, // fired for every frame without a code
      }
    );
    scanner.start().catch((err) => {
      if (cancelled) return;
      console.error('Camera failed:', err);
      setError(describeCameraError(err));
      setOn(false);
    });

    return () => {
      cancelled = true;
      scanner.destroy();
    };
  }, [on]);

  return (
    <div className="mb-4">
      <button
        type="button"
        onClick={() => {
          setError('');
          setOn(!on);
        }}
        className={`w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg transition-colors ${
          on ? 'text-slate-200 bg-slate-800 hover:bg-slate-700' : 'text-slate-950 bg-emerald-400 hover:bg-emerald-300'
        }`}
      >
        {on ? <CameraOff className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
        {on ? 'Stop camera' : 'Scan with camera'}
      </button>
      {on && (
        <div className="mt-3 rounded-lg overflow-hidden border border-slate-800 bg-black">
          <video ref={videoRef} className="w-full max-h-80 object-cover" muted playsInline />
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-xs text-rose-300">{error}</p>}
    </div>
  );
};
