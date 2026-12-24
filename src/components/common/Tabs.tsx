import React from 'react';

interface TabsProps<T extends string> {
  tabs: { id: T; label: string; count?: number }[];
  active: T;
  onChange: (id: T) => void;
}

/** Underlined tabs. On a narrow screen the row scrolls sideways. */
export function Tabs<T extends string>({ tabs, active, onChange }: TabsProps<T>) {
  return (
    <div className="border-b border-line overflow-x-auto overflow-y-hidden -mx-4 px-4 sm:mx-0 sm:px-0">
      <div className="flex gap-5 w-max">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => onChange(t.id)}
            aria-current={active === t.id ? 'true' : undefined}
            className={`min-h-11 border-b-2 whitespace-nowrap font-medium transition-colors ${
              active === t.id ? 'border-brand text-ink' : 'border-transparent text-soft hover:text-ink'
            }`}
          >
            {t.label}
            {!!t.count && <span className="ml-1.5 text-soft tabular-nums">{t.count}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}
