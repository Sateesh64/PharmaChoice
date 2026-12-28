import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../common/Icon';

const ToastContext = createContext<(text: string, link?: string) => void>(() => undefined);
const SECONDS = 5;
const SECONDS_WITH_LINK = 10;

/** Short messages about something that has just worked, or that just happened elsewhere. Problems are shown beside what caused them instead. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<{ id: number; text: string; link?: string | undefined }[]>([]);
  const next = useRef(0);
  const show = useCallback((text: string, link?: string) => {
    const id = (next.current += 1);
    setToasts((current) => [...current.slice(-2), { id, text, link }]);
    setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), (link ? SECONDS_WITH_LINK : SECONDS) * 1000);
  }, []);
  return (
    <ToastContext value={show}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-20 z-30 lg:bottom-6 flex flex-col items-center gap-2 px-4">
        {toasts.map((toast) => (
          <p key={toast.id} className="flex items-center gap-2.5 rounded-xl bg-deep px-4 py-3 font-semibold text-white shadow-raised">
            <Icon name={toast.link ? 'bell' : 'check'} className="size-5 text-accent" />
            {toast.link ? (
              <Link to={toast.link} className="pointer-events-auto underline" onClick={() => setToasts((current) => current.filter(({ id }) => id !== toast.id))}>
                {toast.text}
              </Link>
            ) : (
              toast.text
            )}
          </p>
        ))}
      </div>
    </ToastContext>
  );
}

export const useToast = () => useContext(ToastContext);
