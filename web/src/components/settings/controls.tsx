// Building blocks of the settings sections: the switch, a row, a section.
import type { ReactNode } from 'react';

/** The switch: a planet that moves along a short orbit and lights up. */
export function Orbit({ on, onChange, label, disabled, color }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; color?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      title={label}
      disabled={disabled}
      className="orb"
      style={color ? { ['--acc' as string]: color } : undefined}
      onClick={() => onChange(!on)}
    >
      <span className="orb__track" aria-hidden />
      <span className="orb__planet" aria-hidden />
    </button>
  );
}

export function Row({ title, desc, children, id }: { title: string; desc?: ReactNode; children: ReactNode; id?: string }) {
  return (
    <div className="set-row">
      <div className="set-row__text">
        <span className="set-row__title" id={id}>{title}</span>
        {desc && <span className="set-row__desc">{desc}</span>}
      </div>
      <div className="set-row__ctl">{children}</div>
    </div>
  );
}

export function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className="set-sec" aria-labelledby={`set-${id}`}>
      <h3 className="set-sec__title" id={`set-${id}`}>{title}</h3>
      {children}
    </section>
  );
}
