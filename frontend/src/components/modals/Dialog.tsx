import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';

interface DialogProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
}

/** Uses the browser's own dialog, which keeps the keyboard inside and closes with Escape. */
export function Dialog({ title, onClose, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // A layout effect closes the dialog while it is still on the page, so the browser can return the focus.
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        if (event.target !== ref.current) return; // a file picker inside was closed
        event.preventDefault(); // the parent removes the dialog, which also returns the focus
        onClose();
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-md panel p-5 sm:p-6 text-ink backdrop:bg-deep/60"
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <h2 id={titleId} className="section-title">
            {title}
          </h2>
          <button type="button" onClick={onClose} className="-mt-2 -mr-2 min-h-11 cursor-pointer px-2 text-link">
            Close
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
