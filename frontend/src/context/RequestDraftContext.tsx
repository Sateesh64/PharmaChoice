import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Medicine, PrescriptionRule, RequestItem } from '../types/customer';
import { DRAFT_PREFIX } from '../utils/drafts';
import { useUser } from './AuthContext';

export type DraftItem = RequestItem & { key: string; prescriptionRule: PrescriptionRule; photoName?: string };
export interface DraftPrescription {
  fileId: string;
  fileName: string;
  patientName: string;
  prescriberName: string;
  issuedOn: string;
}

export interface Draft {
  /** Sent with the request, so repeating it never makes a second order. Every edit makes a new key. */
  key: string;
  items: DraftItem[];
  prescriptions: DraftPrescription[];
  allowSubstitutes: boolean;
  instructions: string;
  addressId: string | null;
  mode: 'nearby' | 'selected';
  pharmacy: { id: string; name: string } | null;
}

const emptyDraft = (): Draft => ({
  key: crypto.randomUUID(),
  items: [],
  prescriptions: [],
  allowSubstitutes: false,
  instructions: '',
  addressId: null,
  mode: 'nearby',
  pharmacy: null,
});

export const itemFromMedicine = (medicine: Medicine): Omit<DraftItem, 'key'> => ({
  medicineId: medicine.id,
  medicineName: medicine.brandName,
  strength: medicine.strength,
  dosageForm: medicine.dosageForm,
  unit: medicine.packSize,
  quantity: 1,
  allowSubstitute: false,
  prescriptionRule: medicine.prescriptionRule,
});

interface DraftStore {
  draft: Draft;
  update: (changes: Partial<Omit<Draft, 'key'>>) => void;
  addItem: (item: Omit<DraftItem, 'key'>) => void;
  changeItem: (key: string, changes: Partial<DraftItem>) => void;
  removeItem: (key: string) => void;
  clear: () => void;
}

const DraftContext = createContext<DraftStore | undefined>(undefined);

function load(place: string): Draft {
  try {
    const saved = sessionStorage.getItem(place);
    if (saved) return { ...emptyDraft(), ...(JSON.parse(saved) as Draft) };
  } catch {
    // Unreadable or blocked storage. Start with an empty list.
  }
  return emptyDraft();
}

/** The list being prepared. It lasts until this tab closes or the person signs out, because it says something about their health. */
export function RequestDraftProvider({ children }: { children: ReactNode }) {
  const place = DRAFT_PREFIX + useUser().id;
  const [draft, setDraft] = useState(() => load(place));

  useEffect(() => {
    try {
      sessionStorage.setItem(place, JSON.stringify(draft));
    } catch {
      // The list still works until the page is reloaded.
    }
  }, [place, draft]);

  const edit = useCallback((change: (current: Draft) => Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...change(current), key: crypto.randomUUID() }));
  }, []);

  const store = useMemo<DraftStore>(
    () => ({
      draft,
      update: (changes) => edit(() => changes),
      addItem: (item) =>
        edit(({ items }) =>
          item.medicineId && items.some((existing) => existing.medicineId === item.medicineId)
            ? {}
            : { items: [...items, { ...item, key: crypto.randomUUID() }] },
        ),
      changeItem: (key, changes) => edit(({ items }) => ({ items: items.map((item) => (item.key === key ? { ...item, ...changes } : item)) })),
      removeItem: (key) => edit(({ items }) => ({ items: items.filter((item) => item.key !== key) })),
      clear: () => setDraft(emptyDraft()),
    }),
    [draft, edit],
  );
  return <DraftContext value={store}>{children}</DraftContext>;
}

export function useRequestDraft(): DraftStore {
  const store = useContext(DraftContext);
  if (!store) throw new Error('useRequestDraft needs RequestDraftProvider');
  return store;
}
