import { useState, type FormEvent } from 'react';
import { toApiError, type ApiError } from '../../services/apiClient';
import type { Quotation } from '../../types/customer';
import type { InboxItem, QuotationBody } from '../../types/pharmacy';
import { discountRule } from '../../utils/validation';
import { Button } from '../common/Button';
import { ErrorState } from '../common/ErrorState';
import { SelectField } from '../forms/SelectField';
import { TextArea } from '../forms/TextArea';
import { TextField } from '../forms/TextField';
import { checkRow, pricesOf, startRow, toAnswer, type Row, type RowErrors } from './quotationRows';

interface LineFieldsProps {
  item: InboxItem;
  row: Row;
  errors: RowErrors;
  onChange: (row: Row) => void;
}

function LineFields({ item, row, errors, onChange }: LineFieldsProps) {
  const set = (changes: Partial<Row>) => onChange({ ...row, ...changes });
  const substitutes = item.substitutes ?? [];
  const field = (name: 'quantity' | 'mrp' | 'unitPrice' | 'taxPercent', label: string, inputMode: 'numeric' | 'decimal' = 'decimal') => (
    <TextField
      label={label}
      inputMode={inputMode}
      value={row[name]}
      {...(errors[name] ? { error: errors[name] } : {})}
      onChange={(event) => set({ [name]: event.target.value })}
    />
  );
  return (
    <fieldset className="flex flex-col gap-3 border-b border-line pb-5">
      <legend className="pb-2 font-semibold">
        {item.medicineName} {item.strength}: {item.quantity} × {item.unit}
      </legend>
      <SelectField
        label="Your answer"
        value={row.lineType}
        onChange={(event) => {
          const lineType = event.target.value as Row['lineType'];
          set({ lineType, medicineId: '', ...(lineType === 'requested' ? pricesOf(item.listing) : {}) });
        }}
      >
        {item.prescriptionRule === 'prohibited' ? null : <option value="requested">I have it</option>}
        {substitutes.length ? <option value="substitute">Offer a substitute</option> : null}
        <option value="unavailable">Not available</option>
      </SelectField>
      {row.lineType === 'substitute' ? (
        <>
          <SelectField
            label="Substitute"
            value={row.medicineId}
            error={errors.medicineId}
            onChange={(event) => {
              const chosen = substitutes.find(({ medicineId }) => medicineId === event.target.value);
              set({ medicineId: event.target.value, ...pricesOf(chosen?.listing) });
            }}
          >
            <option value="">Choose</option>
            {substitutes.map((substitute) => (
              <option key={substitute.medicineId} value={substitute.medicineId}>
                {substitute.medicineName}, {substitute.manufacturer}, {substitute.unit}
                {substitute.listing ? ` (${substitute.listing.stock} in stock)` : ''}
              </option>
            ))}
          </SelectField>
          <TextField
            label="Why do you suggest it?"
            hint="The customer reads this and decides"
            maxLength={300}
            value={row.substitutionReason}
            {...(errors.substitutionReason ? { error: errors.substitutionReason } : {})}
            onChange={(event) => set({ substitutionReason: event.target.value })}
          />
        </>
      ) : null}
      {row.lineType === 'unavailable' ? null : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {field('quantity', 'Quantity', 'numeric')}
          {field('mrp', 'MRP in ₹')}
          {field('unitPrice', 'Price in ₹')}
          {field('taxPercent', 'GST in %')}
        </div>
      )}
    </fieldset>
  );
}

interface QuotationFormProps {
  items: InboxItem[];
  /** The version to start from. */
  earlier?: Quotation | undefined;
  /** A sent quotation can be changed only with a reason. */
  isRevision?: boolean;
  onSave: (body: QuotationBody & { reason: string }) => Promise<unknown>;
  onCancel?: (() => void) | undefined;
}

export function QuotationForm({ items, earlier, isRevision = false, onSave, onCancel }: QuotationFormProps) {
  const [rows, setRows] = useState(() => items.map((item) => startRow(item, earlier)));
  const [discount, setDiscount] = useState(earlier && Number(earlier.discount) ? earlier.discount : '');
  const [notes, setNotes] = useState(earlier?.notes ?? '');
  const [reason, setReason] = useState('');
  const [isChecked, setIsChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError>();

  const rowErrors = rows.map((row, index) => checkRow(row, items[index]!));
  const discountError = discountRule.safeParse(discount).success ? undefined : 'Enter an amount such as 5.00';
  const reasonError = isRevision && !reason.trim() ? 'Tell the customer what changed' : undefined;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setIsChecked(true);
    setError(undefined);
    if (discountError || reasonError || rowErrors.some((errors) => Object.keys(errors).length)) return;
    setBusy(true);
    try {
      await onSave({ items: rows.map((row, index) => toAnswer(row, items[index]!.id)), discount: discount || '0', notes: notes.trim(), reason: reason.trim() });
    } catch (problem) {
      setError(toApiError(problem));
      setBusy(false);
    }
  };
  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-5">
      {items.map((item, index) => (
        <LineFields
          key={item.id}
          item={item}
          row={rows[index]!}
          errors={isChecked ? rowErrors[index]! : {}}
          onChange={(row) => setRows(rows.map((old, at) => (at === index ? row : old)))}
        />
      ))}
      <TextField
        label="Discount in ₹ (optional)"
        inputMode="decimal"
        value={discount}
        {...(isChecked && discountError ? { error: discountError } : {})}
        onChange={(event) => setDiscount(event.target.value)}
      />
      <TextArea label="Note for the customer (optional)" maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} />
      {isRevision ? (
        <TextField
          label="What changed?"
          maxLength={200}
          value={reason}
          {...(isChecked && reasonError ? { error: reasonError } : {})}
          onChange={(event) => setReason(event.target.value)}
        />
      ) : null}
      {error ? <ErrorState error={error} /> : null}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={busy}>
          {isRevision ? 'Send the new version' : 'Save and see the total'}
        </Button>
        {onCancel ? (
          <Button look="secondary" onClick={onCancel}>
            Go back
          </Button>
        ) : null}
      </div>
    </form>
  );
}
