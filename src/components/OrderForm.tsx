import { useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  Send,
  Clock,
  Building2,
  Calculator,
  Leaf,
  Drumstick,
  Minus,
  Plus,
  User,
  Phone,
  Printer,
  Receipt,
} from 'lucide-react';
import { submitOrder, type SubmitOrderResponse } from '../lib/api';
import type { MenuItem, ServerClockInfo } from '../../shared/types';

interface OrderFormProps {
  selectedDate: string;
  clock: ServerClockInfo | null;
  menuItems: MenuItem[];
  menuLoading: boolean;
  defaultOfficeName?: string | null;
  onOrderProcessed: () => Promise<void>;
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `key-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function OrderForm({
  selectedDate,
  clock,
  menuItems,
  menuLoading,
  defaultOfficeName,
  onOrderProcessed,
}: OrderFormProps) {
  const [officeName, setOfficeName] = useState(defaultOfficeName ?? '');
  const [contactPerson, setContactPerson] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [result, setResult] = useState<{ status: number; data: SubmitOrderResponse } | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => generateIdempotencyKey());

  const activeOrderDate = clock?.serverDateIst ?? selectedDate;
  const maxBoxes = clock?.maxBoxesPerOrder ?? 500;
  const isCutoffClosed = clock ? !clock.isOrderingOpen : false;

  const totalsPreview = useMemo(() => {
    let vegBoxes = 0;
    let nonVegBoxes = 0;
    let estimatedAmountInr = 0;

    for (const item of menuItems) {
      const qty = quantities[item.id] ?? 0;
      if (qty > 0) {
        if (item.category === 'VEG') vegBoxes += qty;
        else nonVegBoxes += qty;
        estimatedAmountInr += item.priceInr * qty;
      }
    }

    return {
      vegBoxes,
      nonVegBoxes,
      totalBoxes: vegBoxes + nonVegBoxes,
      estimatedAmountInr: Math.round(estimatedAmountInr * 100) / 100,
    };
  }, [menuItems, quantities]);

  function resetAttemptKey() {
    setIdempotencyKey(generateIdempotencyKey());
  }

  function updateItemQty(itemId: string, nextQty: number) {
    const clean = Number.isInteger(nextQty) && nextQty >= 0 ? nextQty : 0;
    setQuantities((prev) => ({ ...prev, [itemId]: clean }));
    setFieldErrors((prev) => ({ ...prev, items: '', quantity: '' }));
    resetAttemptKey();
  }

  function validateForm(): boolean {
    const errors: Record<string, string> = {};
    const trimmedOffice = officeName.trim();
    if (!trimmedOffice) {
      errors.officeName = 'Office or organisation name is required.';
    } else if (trimmedOffice.length < 2) {
      errors.officeName = 'Office name must be at least 2 characters.';
    } else if (trimmedOffice.length > 120) {
      errors.officeName = 'Office name must be 120 characters or fewer.';
    }

    const trimmedPerson = contactPerson.trim();
    if (!trimmedPerson) {
      errors.contactPerson = 'Contact person name is required.';
    } else if (trimmedPerson.length < 2) {
      errors.contactPerson = 'Contact person name must be at least 2 characters.';
    }

    const trimmedPhone = contactPhone.trim();
    if (!trimmedPhone) {
      errors.contactPhone = 'Contact phone number is required.';
    } else if (!/^[+\d][\d\s-]{6,18}$/.test(trimmedPhone)) {
      errors.contactPhone = 'Enter a valid phone number (7–19 digits).';
    }

    if (totalsPreview.totalBoxes < 1) {
      errors.quantity = 'Select at least 1 lunch box from the menu below.';
    } else if (totalsPreview.totalBoxes > maxBoxes) {
      errors.quantity = `Combined order quantity cannot exceed ${maxBoxes} boxes per order.`;
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting || isCutoffClosed || menuItems.length === 0) return;
    setResult(null);

    if (!validateForm()) return;

    const selectedItems = menuItems
      .map((item) => ({
        menuItemId: item.id,
        quantity: quantities[item.id] ?? 0,
      }))
      .filter((entry) => entry.quantity > 0);

    setSubmitting(true);
    try {
      const response = await submitOrder(
        {
          officeName: officeName.trim(),
          contactPerson: contactPerson.trim(),
          contactPhone: contactPhone.trim(),
          orderDate: activeOrderDate,
          items: selectedItems,
          idempotencyKey,
        },
        idempotencyKey
      );
      setResult(response);
      if (response.data.errors) {
        setFieldErrors(response.data.errors);
      }
      if (response.data.order) {
        await onOrderProcessed();
        if (response.data.accepted) {
          if (!defaultOfficeName) setOfficeName('');
          setContactPerson('');
          setContactPhone('');
          setQuantities({});
        }
        resetAttemptKey();
      }
    } catch (err) {
      setResult({
        status: 500,
        data: {
          accepted: false,
          error: err instanceof Error ? err.message : 'Unable to submit order.',
        },
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {clock && isCutoffClosed && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-950"
        >
          <Clock className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" aria-hidden="true" />
          <div>
            <p className="font-semibold">
              Ordering Closed – {clock.cutoffTimeIst} IST Cutoff Passed
            </p>
            <p className="mt-0.5 text-rose-800">
              Current authoritative server time is <strong>{clock.serverTimeIst} IST</strong>. New
              lunch orders for today ({clock.serverDateIst}) are disabled and will be rejected by
              the backend.
            </p>
          </div>
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="mb-6 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <Building2 className="h-5 w-5 text-amber-600" aria-hidden="true" />
            <h2 className="text-xl font-bold text-slate-900">Place Office Lunch Order</h2>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Enter your office and contact details, then select items from today&apos;s menu. Orders
            are accepted until <strong>10:00 AM IST</strong> sharp.
          </p>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-6">
          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <label htmlFor="officeName" className="block text-sm font-medium text-slate-700">
                Office / Organisation Name <span className="text-rose-600">*</span>
              </label>
              <input
                id="officeName"
                type="text"
                value={officeName}
                readOnly={Boolean(defaultOfficeName)}
                disabled={isCutoffClosed || submitting}
                onChange={(e) => {
                  setOfficeName(e.target.value);
                  setFieldErrors((prev) => ({ ...prev, officeName: '' }));
                  resetAttemptKey();
                }}
                placeholder="e.g., Hebbal software office"
                className={`mt-1.5 w-full rounded-lg border px-3.5 py-2.5 text-sm shadow-sm transition focus:outline-none focus:ring-2 disabled:bg-slate-100 disabled:text-slate-500 ${
                  fieldErrors.officeName
                    ? 'border-rose-400 focus:ring-rose-200'
                    : 'border-slate-300 focus:border-amber-500 focus:ring-amber-200'
                }`}
              />
              {fieldErrors.officeName && (
                <p className="mt-1 text-xs font-medium text-rose-600">{fieldErrors.officeName}</p>
              )}
            </div>

            <div>
              <label htmlFor="orderDate" className="block text-sm font-medium text-slate-700">
                Order Date (IST Same-Day Only)
              </label>
              <input
                id="orderDate"
                type="date"
                value={activeOrderDate}
                readOnly
                aria-readonly="true"
                className="mt-1.5 w-full cursor-not-allowed rounded-lg border border-slate-200 bg-slate-100 px-3.5 py-2.5 text-sm font-medium text-slate-700"
              />
              <p className="mt-1 text-xs text-slate-500">
                Orders apply strictly to today ({activeOrderDate} IST).
              </p>
            </div>

            <div>
              <label htmlFor="contactPerson" className="block text-sm font-medium text-slate-700">
                Contact Person Name <span className="text-rose-600">*</span>
              </label>
              <div className="relative mt-1.5">
                <User
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="contactPerson"
                  type="text"
                  value={contactPerson}
                  disabled={isCutoffClosed || submitting}
                  onChange={(e) => {
                    setContactPerson(e.target.value);
                    setFieldErrors((prev) => ({ ...prev, contactPerson: '' }));
                    resetAttemptKey();
                  }}
                  placeholder="e.g., Ramesh Kumar"
                  className={`w-full rounded-lg border py-2.5 pl-9 pr-3.5 text-sm shadow-sm focus:outline-none focus:ring-2 disabled:bg-slate-100 ${
                    fieldErrors.contactPerson
                      ? 'border-rose-400 focus:ring-rose-200'
                      : 'border-slate-300 focus:border-amber-500 focus:ring-amber-200'
                  }`}
                />
              </div>
              {fieldErrors.contactPerson && (
                <p className="mt-1 text-xs font-medium text-rose-600">
                  {fieldErrors.contactPerson}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="contactPhone" className="block text-sm font-medium text-slate-700">
                Contact Phone Number <span className="text-rose-600">*</span>
              </label>
              <div className="relative mt-1.5">
                <Phone
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="contactPhone"
                  type="tel"
                  value={contactPhone}
                  disabled={isCutoffClosed || submitting}
                  onChange={(e) => {
                    setContactPhone(e.target.value);
                    setFieldErrors((prev) => ({ ...prev, contactPhone: '' }));
                    resetAttemptKey();
                  }}
                  placeholder="e.g., 9876543210"
                  className={`w-full rounded-lg border py-2.5 pl-9 pr-3.5 text-sm shadow-sm focus:outline-none focus:ring-2 disabled:bg-slate-100 ${
                    fieldErrors.contactPhone
                      ? 'border-rose-400 focus:ring-rose-200'
                      : 'border-slate-300 focus:border-amber-500 focus:ring-amber-200'
                  }`}
                />
              </div>
              {fieldErrors.contactPhone && (
                <p className="mt-1 text-xs font-medium text-rose-600">
                  {fieldErrors.contactPhone}
                </p>
              )}
            </div>
          </div>

          {/* Menu Items Selection */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-800">Today&apos;s Available Menu</h3>
              <span className="text-xs text-slate-500">
                {menuItems.length} {menuItems.length === 1 ? 'item' : 'items'} available
              </span>
            </div>

            {menuLoading ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-sm text-slate-500">
                Loading menu items...
              </div>
            ) : menuItems.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-600">
                No menu items are currently available for {activeOrderDate}. Please ask an
                administrator to configure today&apos;s menu.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200">
                {menuItems.map((item) => {
                  const qty = quantities[item.id] ?? 0;
                  const subtotal = Math.round(item.priceInr * qty * 100) / 100;
                  const isVeg = item.category === 'VEG';

                  return (
                    <div
                      key={item.id}
                      className="flex flex-col gap-4 bg-white p-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              isVeg
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {isVeg ? (
                              <Leaf className="h-3 w-3" aria-hidden="true" />
                            ) : (
                              <Drumstick className="h-3 w-3" aria-hidden="true" />
                            )}
                            {isVeg ? 'Veg' : 'Non-Veg'}
                          </span>
                          <span className="font-semibold text-slate-900">{item.name}</span>
                          {item.source === 'DEMO' && (
                            <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                              Demo Item
                            </span>
                          )}
                          {item.menuDate && (
                            <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700">
                              Daily Special ({item.menuDate})
                            </span>
                          )}
                        </div>
                        {item.description && (
                          <p className="text-xs text-slate-600">{item.description}</p>
                        )}
                        <p className="text-xs font-semibold text-slate-800">
                          ₹{item.priceInr.toLocaleString('en-IN')} / box
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-4 sm:justify-end">
                        <div className="flex items-center rounded-lg border border-slate-300 bg-slate-50">
                          <button
                            type="button"
                            aria-label={`Decrease quantity for ${item.name}`}
                            disabled={isCutoffClosed || submitting || qty <= 0}
                            onClick={() => updateItemQty(item.id, qty - 1)}
                            className="p-2 text-slate-600 hover:bg-slate-200 disabled:opacity-40"
                          >
                            <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <input
                            type="number"
                            aria-label={`Quantity for ${item.name}`}
                            min={0}
                            max={maxBoxes}
                            step={1}
                            disabled={isCutoffClosed || submitting}
                            value={qty}
                            onChange={(e) => updateItemQty(item.id, Number(e.target.value))}
                            className="w-14 bg-white py-1.5 text-center text-sm font-semibold text-slate-900 focus:outline-none"
                          />
                          <button
                            type="button"
                            aria-label={`Increase quantity for ${item.name}`}
                            disabled={isCutoffClosed || submitting}
                            onClick={() => updateItemQty(item.id, qty + 1)}
                            className="p-2 text-slate-600 hover:bg-slate-200 disabled:opacity-40"
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>

                        <div className="w-24 text-right">
                          <p className="text-[11px] text-slate-500">Subtotal</p>
                          <p className="text-sm font-bold text-slate-900">
                            ₹{subtotal.toLocaleString('en-IN')}
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {fieldErrors.quantity && (
            <p className="text-xs font-medium text-rose-600">{fieldErrors.quantity}</p>
          )}
          {fieldErrors.items && (
            <p className="text-xs font-medium text-rose-600">{fieldErrors.items}</p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50 px-5 py-4">
            <div className="flex flex-wrap items-center gap-4 text-sm text-slate-700">
              <span className="flex items-center gap-1.5">
                <Calculator className="h-4 w-4 text-amber-600" aria-hidden="true" />
                Total Boxes: <strong className="text-slate-900">{totalsPreview.totalBoxes}</strong>
              </span>
              <span className="text-xs text-emerald-700">({totalsPreview.vegBoxes} Veg</span>
              <span className="text-xs text-rose-700">/ {totalsPreview.nonVegBoxes} Non-Veg)</span>
            </div>
            <div className="text-right">
              <span className="text-xs text-slate-500">Order Total (verified by server)</span>
              <p className="text-lg font-bold text-slate-900">
                ₹{totalsPreview.estimatedAmountInr.toLocaleString('en-IN')}
              </p>
            </div>
          </div>

          <div>
            <button
              type="submit"
              disabled={submitting || isCutoffClosed || menuItems.length === 0}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-amber-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-amber-700 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              {submitting
                ? 'Submitting Order...'
                : isCutoffClosed
                  ? 'Ordering Closed (After 10:00 AM IST)'
                  : 'Submit Lunch Order'}
            </button>
          </div>
        </form>
      </div>

      {/* Confirmation / Printable Bill Receipt or Rejection Banner */}
      {result && result.data.accepted && result.data.order && (
        <div
          role="status"
          className="rounded-2xl border-2 border-emerald-300 bg-white p-6 shadow-md print:border-slate-400"
        >
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" aria-hidden="true" />
              <div>
                <div className="flex items-center gap-2">
                  <Receipt className="h-4 w-4 text-amber-600" aria-hidden="true" />
                  <h3 className="text-lg font-bold text-slate-900">
                    Annapoorna Tiffin Centre — Order Bill
                  </h3>
                </div>
                <p className="text-xs font-medium text-emerald-700">{result.data.message}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 print:hidden"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              Print Bill
            </button>
          </div>

          <div className="mt-4 grid gap-3 rounded-xl bg-slate-50 p-4 text-xs sm:grid-cols-2">
            <div>
              <span className="text-slate-500">Order ID:</span>{' '}
              <strong className="text-slate-900">{result.data.order.id}</strong>
            </div>
            <div>
              <span className="text-slate-500">Date &amp; Time:</span>{' '}
              <strong className="text-slate-900">
                {result.data.order.orderDate} at {result.data.order.submittedTimeIst} IST
              </strong>
            </div>
            <div>
              <span className="text-slate-500">Office:</span>{' '}
              <strong className="text-slate-900">{result.data.order.officeName}</strong>
            </div>
            <div>
              <span className="text-slate-500">Assigned Kitchen:</span>{' '}
              <strong className="text-slate-900">{result.data.order.assignedKitchen}</strong>
            </div>
            <div>
              <span className="text-slate-500">Contact Person:</span>{' '}
              <strong className="text-slate-900">
                {result.data.order.contactPerson || '—'}
              </strong>
            </div>
            <div>
              <span className="text-slate-500">Contact Phone:</span>{' '}
              <strong className="text-slate-900">
                {result.data.order.contactPhone || '—'}
              </strong>
            </div>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Item</th>
                  <th className="px-3 py-2">Category</th>
                  <th className="px-3 py-2 text-right">Unit Price</th>
                  <th className="px-3 py-2 text-right">Qty</th>
                  <th className="px-3 py-2 text-right">Subtotal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {result.data.order.items.map((oi) => (
                  <tr key={oi.id}>
                    <td className="px-3 py-2 font-medium text-slate-900">{oi.itemNameSnapshot}</td>
                    <td className="px-3 py-2 text-slate-600">
                      {oi.categorySnapshot === 'VEG' ? 'Veg' : 'Non-Veg'}
                    </td>
                    <td className="px-3 py-2 text-right text-slate-700">
                      ₹{oi.unitPriceSnapshot.toLocaleString('en-IN')}
                    </td>
                    <td className="px-3 py-2 text-right text-slate-700">{oi.quantity}</td>
                    <td className="px-3 py-2 text-right font-semibold text-slate-900">
                      ₹{oi.subtotalInr.toLocaleString('en-IN')}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50 font-bold text-slate-900">
                  <td colSpan={3} className="px-3 py-2.5">
                    Total ({result.data.order.vegQty} Veg, {result.data.order.nonVegQty} Non-Veg)
                  </td>
                  <td className="px-3 py-2.5 text-right">{result.data.order.totalQty}</td>
                  <td className="px-3 py-2.5 text-right text-sm text-emerald-700">
                    ₹{result.data.order.grandTotalInr.toLocaleString('en-IN')}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {result && !result.data.accepted && (
        <div
          role="status"
          className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-rose-950 shadow-sm"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" aria-hidden="true" />
            <div className="space-y-1 text-sm">
              <p className="font-bold">
                {result.data.duplicate ? 'Duplicate Order Prevented' : 'Order Rejected'}
              </p>
              <p>{result.data.error}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
