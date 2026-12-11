import { useMemo, useState } from 'react';
import {
  Search,
  Download,
  CheckCircle2,
  XCircle,
  Ban,
  Eye,
  ArrowUpDown,
  X,
} from 'lucide-react';
import type { Order, OrderAuditLog } from '../../shared/types';
import { cancelOrder, fetchOrderDetails } from '../lib/api';

interface OrderManagementProps {
  orders: Order[];
  selectedDate: string;
  loading: boolean;
  token: string;
  onOrderUpdated: () => Promise<void>;
}

const SOURCE_BADGES: Record<Order['source'], { label: string; className: string }> = {
  OFFICIAL_SAMPLE: {
    label: 'Official Sample',
    className: 'bg-amber-100 text-amber-800 border-amber-200',
  },
  DEMO_EXTRA: {
    label: 'Demo',
    className: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  LIVE: {
    label: 'Live Order',
    className: 'bg-sky-100 text-sky-800 border-sky-200',
  },
};

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function OrderManagement({
  orders,
  selectedDate,
  loading,
  token,
  onOrderUpdated,
}: OrderManagementProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED'>('ALL');
  const [kitchenFilter, setKitchenFilter] = useState<'ALL' | 'Kitchen A' | 'Kitchen B' | 'UNASSIGNED'>('ALL');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [auditLogs, setAuditLogs] = useState<OrderAuditLog[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const filteredOrders = useMemo(() => {
    const query = search.trim().toLowerCase();
    const list = orders.filter((order) => {
      if (
        query &&
        !order.officeName.toLowerCase().includes(query) &&
        !order.contactPerson.toLowerCase().includes(query) &&
        !order.contactPhone.toLowerCase().includes(query)
      ) {
        return false;
      }
      if (statusFilter !== 'ALL' && order.status !== statusFilter) {
        return false;
      }
      if (kitchenFilter === 'UNASSIGNED' && order.assignedKitchen !== null) {
        return false;
      }
      if (
        (kitchenFilter === 'Kitchen A' || kitchenFilter === 'Kitchen B') &&
        order.assignedKitchen !== kitchenFilter
      ) {
        return false;
      }
      return true;
    });

    return [...list].sort((a, b) =>
      sortOrder === 'asc'
        ? a.submittedAt.localeCompare(b.submittedAt)
        : b.submittedAt.localeCompare(a.submittedAt)
    );
  }, [orders, search, statusFilter, kitchenFilter, sortOrder]);

  function handleExportCsv() {
    const headers = [
      'Order ID',
      'Office Name',
      'Contact Person',
      'Contact Phone',
      'Order Date',
      'Submitted Time (IST)',
      'Veg Boxes',
      'Non-Veg Boxes',
      'Total Boxes',
      'Grand Total (INR)',
      'Status',
      'Prep Status',
      'Assigned Kitchen',
      'Source',
      'Items',
      'Reason',
    ];

    const rows = filteredOrders.map((o) => [
      o.id,
      o.officeName,
      o.contactPerson,
      o.contactPhone,
      o.orderDate,
      o.submittedTimeIst,
      o.vegQty,
      o.nonVegQty,
      o.totalQty,
      o.grandTotalInr,
      o.status,
      o.prepStatus,
      o.assignedKitchen ?? 'Excluded',
      o.source,
      o.items.map((i) => `${i.itemNameSnapshot} x${i.quantity} (₹${i.subtotalInr})`).join('; '),
      o.cancellationReason ?? o.rejectionReason ?? '',
    ]);

    const csv = [headers, ...rows]
      .map((row) => row.map(escapeCsvCell).join(','))
      .join('\r\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `annapoorna-orders-${selectedDate}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  async function openDetails(order: Order) {
    setSelectedOrder(order);
    setAuditLogs([]);
    setCancelReason('');
    setModalError(null);
    setDetailLoading(true);
    try {
      const details = await fetchOrderDetails(order.id, token);
      setSelectedOrder(details.order);
      setAuditLogs(details.auditLogs);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Failed to load order details.');
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleCancelOrder() {
    if (!selectedOrder) return;
    setModalError(null);
    if (cancelReason.trim().length < 3) {
      setModalError('Please enter a cancellation reason (at least 3 characters).');
      return;
    }

    if (!window.confirm(`Cancel order ${selectedOrder.id} for "${selectedOrder.officeName}"?`)) {
      return;
    }

    setCancelling(true);
    try {
      await cancelOrder(selectedOrder.id, cancelReason.trim(), token);
      await onOrderUpdated();
      const updatedDetails = await fetchOrderDetails(selectedOrder.id, token);
      setSelectedOrder(updatedDetails.order);
      setAuditLogs(updatedDetails.auditLogs);
      setCancelReason('');
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Failed to cancel order.');
    } finally {
      setCancelling(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <div className="relative min-w-[200px] flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search office, contact person, or phone..."
              className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-200"
            />
          </div>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'ALL' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED')
            }
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-amber-500 focus:outline-none"
          >
            <option value="ALL">All Statuses</option>
            <option value="ACCEPTED">Accepted Only</option>
            <option value="REJECTED">Rejected Only</option>
            <option value="CANCELLED">Cancelled Only</option>
          </select>

          <select
            aria-label="Filter by kitchen"
            value={kitchenFilter}
            onChange={(e) =>
              setKitchenFilter(
                e.target.value as 'ALL' | 'Kitchen A' | 'Kitchen B' | 'UNASSIGNED'
              )
            }
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-amber-500 focus:outline-none"
          >
            <option value="ALL">All Kitchens</option>
            <option value="Kitchen A">Kitchen A</option>
            <option value="Kitchen B">Kitchen B</option>
            <option value="UNASSIGNED">Unassigned (Rejected)</option>
          </select>

          <button
            type="button"
            onClick={() => setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
            {sortOrder === 'asc' ? 'Oldest First' : 'Newest First'}
          </button>
        </div>

        <button
          type="button"
          disabled={filteredOrders.length === 0}
          onClick={handleExportCsv}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          Generate CSV
        </button>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {loading && orders.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500">Loading orders...</div>
        ) : filteredOrders.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500">
            No orders match your current filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                <tr>
                  <th className="px-5 py-3.5">Office &amp; Contact</th>
                  <th className="px-4 py-3.5">Date &amp; Time (IST)</th>
                  <th className="px-4 py-3.5 text-right">Veg</th>
                  <th className="px-4 py-3.5 text-right">Non-Veg</th>
                  <th className="px-4 py-3.5 text-right">Total</th>
                  <th className="px-4 py-3.5 text-right">Bill</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-4 py-3.5">Kitchen / Prep</th>
                  <th className="px-4 py-3.5 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filteredOrders.map((order) => {
                  const sourceBadge = SOURCE_BADGES[order.source];
                  return (
                    <tr key={order.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-4">
                        <div className="font-semibold text-slate-900">{order.officeName}</div>
                        {(order.contactPerson || order.contactPhone) && (
                          <div className="text-xs text-slate-600">
                            {order.contactPerson || '—'}
                            {order.contactPhone ? ` • ${order.contactPhone}` : ''}
                          </div>
                        )}
                        <span
                          className={`mt-1 inline-block rounded border px-2 py-0.5 text-[11px] font-medium ${sourceBadge.className}`}
                        >
                          {sourceBadge.label}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-slate-700">
                        <div>{order.orderDate}</div>
                        <div className="text-xs text-slate-500">{order.submittedTimeIst} IST</div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-right font-medium text-emerald-700">
                        {order.vegQty}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-right font-medium text-rose-700">
                        {order.nonVegQty}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-right font-bold text-slate-900">
                        {order.totalQty}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-right font-semibold text-slate-900">
                        {order.grandTotalInr > 0
                          ? `₹${order.grandTotalInr.toLocaleString('en-IN')}`
                          : '—'}
                      </td>
                      <td className="px-4 py-4">
                        {order.status === 'ACCEPTED' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-800">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Accepted
                          </span>
                        )}
                        {order.status === 'REJECTED' && (
                          <div>
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-1 text-xs font-semibold text-rose-800">
                              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              Rejected (Late)
                            </span>
                            {order.rejectionReason && (
                              <p className="mt-1 max-w-xs text-xs text-rose-700">
                                {order.rejectionReason}
                              </p>
                            )}
                          </div>
                        )}
                        {order.status === 'CANCELLED' && (
                          <div>
                            <span className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700">
                              <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                              Cancelled
                            </span>
                            {order.cancellationReason && (
                              <p className="mt-1 max-w-xs text-xs text-slate-600">
                                {order.cancellationReason}
                              </p>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4">
                        {order.assignedKitchen ? (
                          <div>
                            <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-800">
                              {order.assignedKitchen}
                            </span>
                            <div className="mt-1 text-[11px] text-slate-500">
                              Prep: {order.prepStatus}
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs italic text-slate-400">Excluded</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-right">
                        <button
                          type="button"
                          onClick={() => void openDetails(order)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          View
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Order Details & Authorized Cancellation Modal */}
      {selectedOrder && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between border-b border-slate-100 pb-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900">{selectedOrder.officeName}</h3>
                <p className="text-xs text-slate-500">
                  Order ID: {selectedOrder.id} • {selectedOrder.orderDate} at{' '}
                  {selectedOrder.submittedTimeIst} IST
                </p>
                {(selectedOrder.contactPerson || selectedOrder.contactPhone) && (
                  <p className="mt-0.5 text-xs text-slate-600">
                    Contact: {selectedOrder.contactPerson || '—'} •{' '}
                    {selectedOrder.contactPhone || '—'}
                  </p>
                )}
              </div>
              <button
                type="button"
                aria-label="Close order details"
                onClick={() => setSelectedOrder(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 space-y-4 text-sm">
              <div className="grid grid-cols-3 gap-3 rounded-xl bg-slate-50 p-3 text-center text-xs">
                <div>
                  <span className="text-slate-500">Status</span>
                  <p className="mt-0.5 font-bold text-slate-900">{selectedOrder.status}</p>
                </div>
                <div>
                  <span className="text-slate-500">Kitchen</span>
                  <p className="mt-0.5 font-bold text-slate-900">
                    {selectedOrder.assignedKitchen ?? 'Excluded'}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Grand Total</span>
                  <p className="mt-0.5 font-bold text-slate-900">
                    {selectedOrder.grandTotalInr > 0
                      ? `₹${selectedOrder.grandTotalInr.toLocaleString('en-IN')}`
                      : `${selectedOrder.totalQty} boxes`}
                  </p>
                </div>
              </div>

              <div>
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Order Items (Price Snapshots)
                </h4>
                {selectedOrder.items.length === 0 ? (
                  <p className="mt-1 text-xs text-slate-600">
                    Summary-only order: {selectedOrder.vegQty} Veg, {selectedOrder.nonVegQty}{' '}
                    Non-Veg ({selectedOrder.totalQty} total boxes).
                  </p>
                ) : (
                  <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {selectedOrder.items.map((item) => (
                      <li key={item.id} className="flex items-center justify-between px-3 py-2 text-xs">
                        <div>
                          <span className="font-semibold text-slate-900">
                            {item.itemNameSnapshot}
                          </span>
                          <span className="ml-2 text-slate-500">
                            ({item.categorySnapshot === 'VEG' ? 'Veg' : 'Non-Veg'} • ₹
                            {item.unitPriceSnapshot.toLocaleString('en-IN')} × {item.quantity})
                          </span>
                        </div>
                        <span className="font-bold text-slate-900">
                          ₹{item.subtotalInr.toLocaleString('en-IN')}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Audit History
                </h4>
                {detailLoading ? (
                  <p className="mt-1 text-xs text-slate-500">Loading audit history...</p>
                ) : auditLogs.length === 0 ? (
                  <p className="mt-1 text-xs text-slate-500">No audit entries recorded.</p>
                ) : (
                  <ul className="mt-2 space-y-1.5 text-xs text-slate-600">
                    {auditLogs.map((log) => (
                      <li key={log.id} className="rounded-lg bg-slate-50 px-3 py-2">
                        <strong>{log.action}</strong> by {log.actor} •{' '}
                        {new Date(log.createdAt).toLocaleString('en-IN', {
                          timeZone: 'Asia/Kolkata',
                        })}
                        {log.reason ? ` — ${log.reason}` : ''}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {selectedOrder.status === 'ACCEPTED' && (
                <div className="border-t border-slate-200 pt-4">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-rose-700">
                    Authorized Order Cancellation
                  </h4>
                  <p className="mt-1 text-xs text-slate-600">
                    Cancelling excludes this order from kitchen preparation totals and revenue.
                  </p>

                  {modalError && (
                    <p className="mt-2 text-xs font-medium text-rose-600">{modalError}</p>
                  )}

                  <div className="mt-3 space-y-2.5">
                    <input
                      type="text"
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      placeholder="Cancellation reason (e.g., Office requested cancellation)"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-rose-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={cancelling}
                      onClick={() => void handleCancelOrder()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                    >
                      <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                      {cancelling ? 'Cancelling...' : 'Cancel Order'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
