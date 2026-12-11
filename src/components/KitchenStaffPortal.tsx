import { useCallback, useEffect, useState } from 'react';
import { ChefHat, RefreshCw, Play, CheckCircle2, Clock } from 'lucide-react';
import type { KitchenName, KitchenTotals, Order, PrepStatus } from '../../shared/types';
import { fetchKitchenOrders, updateKitchenPrepStatus } from '../lib/api';

interface KitchenStaffPortalProps {
  kitchenSlug: 'a' | 'b';
  selectedDate: string;
  token: string;
}

export function KitchenStaffPortal({ kitchenSlug, selectedDate, token }: KitchenStaffPortalProps) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [totals, setTotals] = useState<KitchenTotals | null>(null);
  const [kitchenName, setKitchenName] = useState<KitchenName>(
    kitchenSlug === 'a' ? 'Kitchen A' : 'Kitchen B'
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const loadKitchen = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchKitchenOrders(kitchenSlug, selectedDate, token);
      setOrders(res.orders);
      setTotals(res.totals);
      setKitchenName(res.kitchen);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load kitchen queue.');
    } finally {
      setLoading(false);
    }
  }, [kitchenSlug, selectedDate, token]);

  useEffect(() => {
    void loadKitchen();
  }, [loadKitchen]);

  async function handlePrepChange(orderId: string, nextStatus: PrepStatus) {
    setUpdatingId(orderId);
    setError(null);
    try {
      await updateKitchenPrepStatus(kitchenSlug, orderId, nextStatus, token);
      await loadKitchen();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update preparation status.');
    } finally {
      setUpdatingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <ChefHat className="h-6 w-6 text-amber-600" aria-hidden="true" />
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              {kitchenName} Preparation Portal — {selectedDate} (IST)
            </h2>
            <p className="text-xs text-slate-600">
              Restricted to accepted orders assigned to {kitchenName}.
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void loadKitchen()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {totals && (
        <div className="grid gap-4 sm:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <span className="text-xs font-semibold uppercase text-slate-500">Assigned Orders</span>
            <p className="mt-1 text-3xl font-bold text-slate-900">{totals.orderCount}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <span className="text-xs font-semibold uppercase text-slate-500">Veg Boxes</span>
            <p className="mt-1 text-3xl font-bold text-emerald-700">{totals.vegBoxes}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <span className="text-xs font-semibold uppercase text-slate-500">Non-Veg Boxes</span>
            <p className="mt-1 text-3xl font-bold text-rose-700">{totals.nonVegBoxes}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <span className="text-xs font-semibold uppercase text-slate-500">Total Boxes</span>
            <p className="mt-1 text-3xl font-bold text-slate-900">{totals.totalBoxes}</p>
          </div>
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {loading && orders.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">Loading assigned orders...</div>
        ) : orders.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No accepted orders assigned to {kitchenName} for {selectedDate}.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                <tr>
                  <th className="px-5 py-3">Office</th>
                  <th className="px-4 py-3">Time (IST)</th>
                  <th className="px-4 py-3 text-right">Veg</th>
                  <th className="px-4 py-3 text-right">Non-Veg</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3">Prep Status</th>
                  <th className="px-5 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orders.map((order) => (
                  <tr key={order.id} className="hover:bg-slate-50">
                    <td className="px-5 py-3.5">
                      <div className="font-semibold text-slate-900">{order.officeName}</div>
                      {order.items.length > 0 && (
                        <div className="mt-1 text-xs text-slate-500">
                          {order.items.map((i) => `${i.itemNameSnapshot} × ${i.quantity}`).join(', ')}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600">
                      {order.submittedTimeIst} IST
                    </td>
                    <td className="px-4 py-3.5 text-right font-medium text-emerald-700">
                      {order.vegQty}
                    </td>
                    <td className="px-4 py-3.5 text-right font-medium text-rose-700">
                      {order.nonVegQty}
                    </td>
                    <td className="px-4 py-3.5 text-right font-bold text-slate-900">
                      {order.totalQty}
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          order.prepStatus === 'COMPLETED'
                            ? 'bg-emerald-100 text-emerald-800'
                            : order.prepStatus === 'STARTED'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        {order.prepStatus}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      {order.prepStatus === 'PENDING' && (
                        <button
                          type="button"
                          disabled={updatingId === order.id}
                          onClick={() => void handlePrepChange(order.id, 'STARTED')}
                          className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                        >
                          <Play className="h-3 w-3" aria-hidden="true" />
                          Start Prep
                        </button>
                      )}
                      {order.prepStatus === 'STARTED' && (
                        <button
                          type="button"
                          disabled={updatingId === order.id}
                          onClick={() => void handlePrepChange(order.id, 'COMPLETED')}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          Mark Completed
                        </button>
                      )}
                      {order.prepStatus === 'COMPLETED' && (
                        <span className="text-xs font-medium text-emerald-700">Ready</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
