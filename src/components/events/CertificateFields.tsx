import React from 'react';
import { CertificateSettings, CertificateType } from '../../types';

const inputClass =
  'w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-lg text-white focus:outline-none focus:border-emerald-500';
const labelClass = 'block text-xs font-medium text-slate-300 mb-1';

/** Why these settings cannot be saved, or null if they are fine. */
export function certificateSettingsError(settings: CertificateSettings, sessionCount: number): string | null {
  if (!settings.enabled) return null;
  if (!settings.issuerName.trim()) return 'Enter the name of the person signing the certificates.';
  const { rule, minSessions, minPercentage } = settings.criteria;
  if (rule === 'MIN_SESSIONS') {
    if (!Number.isInteger(minSessions) || minSessions! < 1) return 'Certificates need at least 1 session.';
    if (minSessions! > sessionCount) {
      return `Certificates need ${minSessions} sessions, but this event has ${sessionCount}, so nobody would qualify.`;
    }
  }
  if (rule === 'PERCENTAGE' && !(minPercentage! >= 1 && minPercentage! <= 100)) {
    return 'Certificate attendance must be between 1% and 100%.';
  }
  return null;
}

/** Plain description of the rule, such as "at least 2 sessions attended". */
export function describeCertificateRule({ criteria }: CertificateSettings): string {
  switch (criteria.rule) {
    case 'MIN_SESSIONS':
      return `at least ${criteria.minSessions} session${criteria.minSessions === 1 ? '' : 's'} attended`;
    case 'PERCENTAGE':
      return `at least ${criteria.minPercentage}% of sessions attended`;
    case 'MANDATORY_BLOCKS':
      return 'every mandatory session attended';
    default:
      return 'organizer approval';
  }
}

interface CertificateFieldsProps {
  value: CertificateSettings;
  onChange: (value: CertificateSettings) => void;
  sessionCount: number;
}

/** Certificate settings, shared by the create and edit event forms. */
export const CertificateFields: React.FC<CertificateFieldsProps> = ({ value, onChange, sessionCount }) => {
  const set = (fields: Partial<CertificateSettings>) => onChange({ ...value, ...fields });
  const { criteria } = value;
  const error = certificateSettingsError(value, sessionCount);

  const changeRule = (rule: 'MIN_SESSIONS' | 'PERCENTAGE') =>
    set({
      criteria:
        rule === 'MIN_SESSIONS'
          ? { rule, minSessions: criteria.minSessions ?? Math.max(1, Math.min(2, sessionCount)) }
          : { rule, minPercentage: criteria.minPercentage ?? 75 },
    });

  return (
    <div className="space-y-4">
      <label className="flex items-center gap-2 cursor-pointer">
        <input
          type="checkbox"
          checked={value.enabled}
          onChange={(e) => set({ enabled: e.target.checked })}
          className="rounded accent-emerald-500"
        />
        <span className="text-xs font-medium text-white">Enable Verifiable E-Certificates</span>
      </label>

      {value.enabled && (
        <>
          <div>
            <label htmlFor="cert-type" className={labelClass}>Certificate Type</label>
            <select
              id="cert-type"
              value={value.type}
              onChange={(e) => set({ type: e.target.value as CertificateType })}
              className={inputClass}
            >
              <option value="COMPLETION">Completion</option>
              <option value="PARTICIPATION">Participation</option>
              <option value="WINNER">Winner / Merit</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="cert-rule" className={labelClass}>Who gets one</label>
              <select
                id="cert-rule"
                value={criteria.rule}
                onChange={(e) => changeRule(e.target.value as 'MIN_SESSIONS' | 'PERCENTAGE')}
                className={inputClass}
              >
                <option value="MIN_SESSIONS">By sessions attended</option>
                <option value="PERCENTAGE">By attendance percentage</option>
              </select>
            </div>
            {criteria.rule === 'PERCENTAGE' ? (
              <div>
                <label htmlFor="cert-min" className={labelClass}>Minimum attendance (%)</label>
                <input
                  id="cert-min"
                  type="number"
                  min={1}
                  max={100}
                  value={criteria.minPercentage || ''}
                  onChange={(e) => set({ criteria: { rule: 'PERCENTAGE', minPercentage: Number(e.target.value) } })}
                  className={inputClass}
                />
              </div>
            ) : (
              <div>
                <label htmlFor="cert-min" className={labelClass}>Minimum sessions (of {sessionCount})</label>
                <input
                  id="cert-min"
                  type="number"
                  min={1}
                  max={sessionCount}
                  value={criteria.minSessions || ''}
                  onChange={(e) => set({ criteria: { rule: 'MIN_SESSIONS', minSessions: Number(e.target.value) } })}
                  className={inputClass}
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="cert-issuer" className={labelClass}>Signed by</label>
              <input
                id="cert-issuer"
                type="text"
                value={value.issuerName}
                onChange={(e) => set({ issuerName: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="cert-designation" className={labelClass}>Their title</label>
              <input
                id="cert-designation"
                type="text"
                value={value.issuerDesignation}
                onChange={(e) => set({ issuerDesignation: e.target.value })}
                className={inputClass}
                placeholder="e.g. Event Coordinator"
              />
            </div>
          </div>

          {error && <p className="text-[11px] text-amber-400">{error}</p>}
        </>
      )}
    </div>
  );
};
