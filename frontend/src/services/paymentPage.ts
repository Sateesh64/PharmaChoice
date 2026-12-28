import type { StartedPayment } from '../types/finance';

interface Cashfree {
  checkout: (options: { paymentSessionId: string; redirectTarget: '_self' }) => Promise<{ error?: { message?: string } }>;
}
type LoadedWindow = Window & { Cashfree?: (options: { mode: 'sandbox' | 'production' }) => Cashfree };

let loading: Promise<void> | undefined;

/** Loads Cashfree's own script once, and only when somebody pays. Card details never pass through this website. */
function loadCashfree(): Promise<void> {
  loading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://sdk.cashfree.com/js/v3/cashfree.js';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('The payment page could not be loaded. Check your connection and try again'));
    document.head.append(script);
  }).catch((error: unknown) => {
    loading = undefined; // allow another try
    throw error;
  });
  return loading;
}

/** Leaves this website for the payment page, which sends the customer back to /customer/payments/{id}. */
export async function openPaymentPage({ provider, providerSession, isTest }: StartedPayment): Promise<void> {
  if (provider === 'mock') return window.location.assign(providerSession);
  await loadCashfree();
  const cashfree = (window as LoadedWindow).Cashfree?.({ mode: isTest ? 'sandbox' : 'production' });
  if (!cashfree) throw new Error('The payment page could not be loaded. Please try again');
  const { error } = await cashfree.checkout({ paymentSessionId: providerSession, redirectTarget: '_self' });
  if (error) throw new Error(error.message ?? 'The payment page could not be opened. Please try again');
}
