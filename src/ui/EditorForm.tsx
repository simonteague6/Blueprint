import { useId, useLayoutEffect, useRef, type FormEvent, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useEscape } from './useEscape.js';
import './editor.css';

interface EditorFormProps {
  title: string;
  busy: boolean;
  onSubmit(event: FormEvent<HTMLFormElement>): void;
  onCancel(): void;
  children: ReactNode;
  /** The commitment inspector already owns focus and its close button. */
  embedded?: boolean;
}

export function EditorForm({
  title,
  busy,
  onSubmit,
  onCancel,
  children,
  embedded,
}: EditorFormProps) {
  const heading = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const submitted = useRef(false);
  useEscape(onCancel, !busy);

  useLayoutEffect(() => {
    const panel = dialog.current;
    if (!panel) return;
    panel.showModal();
    panel.querySelector<HTMLElement>('input, select, textarea')?.focus();
    return () => panel.close();
  }, []);

  useLayoutEffect(() => {
    if (!submitted.current || busy) return;
    submitted.current = false;
    const failed = form.current?.querySelector<HTMLElement>(
      '[aria-invalid="true"], [role="alert"]',
    );
    failed?.focus();
    failed?.scrollIntoView({ block: 'nearest' });
  });

  const content = (
    <form
      className="editor-form"
      ref={form}
      aria-labelledby={heading}
      onSubmit={(event) => {
        submitted.current = true;
        onSubmit(event);
      }}
      noValidate
    >
      <header>
        <h2 id={heading}>{title}</h2>
        {!embedded && (
          <button type="button" aria-label="Close" disabled={busy} onClick={onCancel}>
            <X size={18} aria-hidden="true" />
          </button>
        )}
      </header>
      <div className="editor-fields">{children}</div>
      <footer>
        <button type="button" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <button type="submit" disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </footer>
    </form>
  );

  return embedded ? (
    content
  ) : (
    <dialog
      ref={dialog}
      className="editor-dialog"
      aria-labelledby={heading}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
    >
      {content}
    </dialog>
  );
}
