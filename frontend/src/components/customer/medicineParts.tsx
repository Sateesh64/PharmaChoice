import { itemFromMedicine, useRequestDraft } from '../../context/RequestDraftContext';
import type { Medicine, PrescriptionRule } from '../../types/customer';
import { Button } from '../common/Button';
import { Icon, IconTile, type IconName, type IconTone } from '../common/Icon';
import { StatusBadge } from '../common/StatusBadge';
import { useToast } from '../notifications/Toasts';

export function RuleBadge({ rule }: { rule: PrescriptionRule }) {
  if (rule === 'required') return <StatusBadge tone="wait">Prescription needed</StatusBadge>;
  if (rule === 'prohibited') return <StatusBadge tone="bad">Not sold online</StatusBadge>;
  return null;
}

/** By a word in the form of the medicine. The first that fits is used. */
const forms: [word: RegExp, icon: IconName, tone: IconTone][] = [
  [/capsule/i, 'capsule', 'aqua'],
  [/syrup|suspension|solution|liquid/i, 'bottle', 'violet'],
  [/drops/i, 'drops', 'sky'],
  [/gel|cream|ointment|lotion|spray/i, 'drops', 'mint'],
  [/inhaler/i, 'inhaler', 'sky'],
  [/dressing|bandage/i, 'bandage', 'rose'],
  [/powder|sachet/i, 'bottle', 'leaf'],
];

/** The name of the medicine is always beside it, so the picture needs no words of its own. Without a photo, a drawing shows the form. */
export function MedicinePicture({ medicine, isLarge = false }: { medicine: Pick<Medicine, 'imageUrl' | 'dosageForm'>; isLarge?: boolean }) {
  if (medicine.imageUrl) {
    return <img src={medicine.imageUrl} alt="" loading="lazy" className={`${isLarge ? 'size-32' : 'size-12'} shrink-0 rounded-xl border border-line bg-white object-contain`} />;
  }
  const [, icon, tone] = forms.find(([word]) => word.test(medicine.dosageForm)) ?? [undefined, 'tablet' as const, 'leaf' as const];
  return <IconTile name={icon} tone={tone} />;
}

export function AddMedicineButton({ medicine }: { medicine: Medicine }) {
  const { draft, addItem } = useRequestDraft();
  const toast = useToast();
  if (medicine.prescriptionRule === 'prohibited') return null;
  const isAdded = draft.items.some((item) => item.medicineId === medicine.id);
  return (
    <Button
      look="soft"
      disabled={isAdded}
      aria-label={isAdded ? `${medicine.brandName} is in your list` : `Add ${medicine.brandName} ${medicine.strength}`}
      onClick={() => {
        addItem(itemFromMedicine(medicine));
        toast(`${medicine.brandName} added to your list`);
      }}
    >
      <Icon name={isAdded ? 'tick' : 'plus'} className="size-4.5" />
      {isAdded ? 'Added' : 'Add'}
    </Button>
  );
}
