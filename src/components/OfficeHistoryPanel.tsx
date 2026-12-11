import { useCallback, useEffect, useState } from 'react';
import { Building2, RefreshCw } from 'lucide-react';
import type { Order } from '../../shared/types';
import { fetchOfficeOrders } from '../lib/api';

interface OfficeHistoryPanelProps {
  token: string;
}

export function OfficeHistoryPanel({ token }: OfficeHistoryPanelProps) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [officeName, setOfficeName] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchOfficeOrders(token);
      setOrders(res.orders);
      setOfficeName(res.officeName);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load office order history.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <Building2 className="h-5 w-5 text-amber-600" aria-hidden="true" />
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              My Office Order History {officeName ? `(${officeName})` : ''}
            </h2>
            <p className="text-xs text-slate-600">
              Verified office accounts can view only their own submitted orders.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadHistory()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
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

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {loading && orders.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">Loading your orders...</div>
        ) : orders.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No orders found for your office yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                <tr>
                  <th className="px-5 py-3">Order ID</th>
                  <th className="px-4 py-3">Date &amp; Time (IST)</th>
                  <th className="px-4 py-3">Contact</th>
                  <th className="px-4 py-3 text-right">Veg</th>
                  <th className="px-4 py-3 text-right">Non-Veg</th>
                  <th className="px-4 py-3 text-right">Bill</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orders.map((order) => (
                  <tr key={order.id}>
                    <td className="px-5 py-3.5 font-mono text-xs text-slate-700">{order.id}</td>
                    <td className="px-4 py-3.5 text-xs text-slate-700">
                      {order.orderDate} • {order.submittedTimeIst} IST
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600">
                      {order.contactPerson || '—'} {order.contactPhone ? `(${order.contactPhone})` : ''}
                    </td>
                    <td className="px-4 py-3.5 text-right text-emerald-700">{order.vegQty}</td>
                    <td className="px-4 py-3.5 text-right text-rose-700">{order.nonVegQty}</td>
                    <td className="px-4 py-3.5 text-right font-semibold text-slate-900">
                      {order.grandTotalInr > 0
                        ? `₹${order.grandTotalInr.toLocaleString('en-IN')}`
                        : '—'}
                    </td>
                    <td className="px-4 py-3.5 text-xs font-semibold">{order.status}</td>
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
