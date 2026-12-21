import { type ReactNode, useId, useLayoutEffect, useRef } from 'react';

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

/**
 * A modal dialog on the native <dialog> (R-CN14; P-10: no popover).
 * showModal gives the focus trap, the backdrop and Esc (the cancel
 * event). The content exists only while open, so closing a dialog clears
 * whatever it held (R-CN9). On close, focus returns to the element that
 * had it when the dialog opened (R-CN16), or to main#content when that
 * element is no longer in the document.
 */
export function Dialog(p: {
  open: boolean;
  onClose(): void;
  title: string;
  children: ReactNode;
  /** The actions row, under the content. */
  footer?: ReactNode;
  /** xl: a wide dialog, for a side-by-side comparison. */
  size?: 'xl';
}) {
  if (!p.open) return null;
  return <OpenDialog {...p} />;
}

function OpenDialog({
  onClose,
  title,
  children,
  footer,
  size,
}: {
  onClose(): void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'xl';
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const close = useRef(onClose);
  close.current = onClose;
  const native = useRef(false);

  useLayoutEffect(() => {
    const d = ref.current;
    if (d === null) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    native.current = typeof d.showModal === 'function';
    if (native.current) d.showModal();
    else d.setAttribute('open', '');
    // The first field or action of the content, unless one asks for focus.
    const first =
      d.querySelector<HTMLElement>('[data-autofocus]') ??
      d.querySelector<HTMLElement>(`.modal-body :is(${FOCUSABLE})`) ??
      d.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus();
    // Esc fires cancel: the parent decides, so the dialog stays in step with its open prop.
    const onCancel = (e: Event) => {
      e.preventDefault();
      close.current();
    };
    // A browser may still close it on its own (a repeated Esc); follow it. A close event
    // that arrives while the dialog is open again (our own close() and showModal() in a
    // StrictMode remount) is stale and ignored.
    const onNativeClose = () => {
      if (!d.open) close.current();
    };
    d.addEventListener('cancel', onCancel);
    d.addEventListener('close', onNativeClose);
    return () => {
      // Before our own close(): its close event would tell the parent to close whatever
      // dialog has taken this one's place.
      d.removeEventListener('cancel', onCancel);
      d.removeEventListener('close', onNativeClose);
      if (native.current && d.open) d.close();
      // The opener can be gone (a menu that closed with its item): then the page's main, not <body>.
      if (opener?.isConnected) opener.focus();
      else document.getElementById('content')?.focus();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className={size === 'xl' ? 'os-dialog os-dialog--xl' : 'os-dialog'}
      aria-labelledby={titleId}
      aria-modal="true"
      onKeyDown={(e) => {
        // Without showModal there is no cancel event; Esc is ours to handle.
        if (!native.current && e.key === 'Escape') {
          e.preventDefault();
          close.current();
        }
      }}
    >
      {/* Tabler's modal classes go on wrappers, never on the <dialog>: .modal-content is display:flex, which would show a closed one. */}
      <div className="modal-content">
        <div className="modal-header">
          <h2 id={titleId} className="modal-title">
            {title}
          </h2>
          <button type="button" className="btn-close" aria-label="Close" onClick={() => close.current()} />
        </div>
        <div className="modal-body">{children}</div>
        {footer !== undefined && <div className="modal-footer">{footer}</div>}
      </div>
    </dialog>
  );
}
