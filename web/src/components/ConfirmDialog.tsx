// "Are you sure?" for anything that cannot be undone: the caller says exactly what will happen.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { t } from '../i18n';

export default function ConfirmDialog({ title, body, children, ok, busyText, onCancel, onConfirm }: {
  title: string;
  body: ReactNode;
  children?: ReactNode;
  ok: string;
  busyText: string;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const busyRef = useRef(false);
  const cancel = useRef(onCancel);
  cancel.current = onCancel;
  useEffect(() => {
    // Focus lands on Cancel: Enter right after the click must not confirm anything.
    cancelRef.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busyRef.current) cancel.current(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  // In the body: a panel with a transform of its own would otherwise clip it.
  return createPortal(
    <div className="confirm-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onCancel(); }}>
      <div className="confirm glass" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-body">
        <h2 id="confirm-title">{title}</h2>
        <p id="confirm-body">{body}</p>
        {children}
        <div className="confirm__actions">
          <button ref={cancelRef} type="button" className="btn" onClick={onCancel} disabled={busy}>{t('procs.confirm.cancel')}</button>
          <button
            type="button"
            className="btn btn--danger"
            disabled={busy}
            onClick={async () => { busyRef.current = true; setBusy(true); await onConfirm(); }}
          >
            {busy ? busyText : ok}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
