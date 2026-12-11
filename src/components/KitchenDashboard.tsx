import {
  ChefHat,
  CheckCircle2,
  XCircle,
  Leaf,
  Drumstick,
  PackageCheck,
  Info,
  RefreshCw,
  AlertTriangle,
  IndianRupee,
  TrendingUp,
} from 'lucide-react';
import type { DailySummary, DailyTrendPoint, KitchenTotals } from '../../shared/types';

interface KitchenDashboardProps {
  summary: DailySummary | null;
  trends: DailyTrendPoint[];
  lastUpdatedIst: string | null;
  loading: boolean;
  onRefresh: () => Promise<void>;
}

function KitchenCard({
  totals,
  accent,
  subtitle,
}: {
  totals: KitchenTotals;
  accent: 'indigo' | 'teal';
  subtitle: string;
}) {
  const styles =
    accent === 'indigo'
      ? {
          border: 'border-indigo-200',
          headerBg: 'bg-indigo-50',
          badge: 'bg-indigo-100 text-indigo-800',
          icon: 'text-indigo-600',
        }
      : {
          border: 'border-teal-200',
          headerBg: 'bg-teal-50',
          badge: 'bg-teal-100 text-teal-800',
          icon: 'text-teal-600',
        };

  return (
    <div className={`overflow-hidden rounded-2xl border ${styles.border} bg-white shadow-sm`}>
      <div className={`flex items-center justify-between border-b border-slate-100 ${styles.headerBg} px-6 py-4`}>
        <div className="flex items-center gap-3">
          <ChefHat className={`h-6 w-6 ${styles.icon}`} aria-hidden="true" />
          <div>
            <h3 className="text-lg font-bold text-slate-900">{totals.kitchen}</h3>
            <p className="text-xs text-slate-600">{subtitle}</p>
          </div>
        </div>
        <span className={`rounded-full px-3 py-1 text-xs font-semibold ${styles.badge}`}>
          {totals.orderCount} {totals.orderCount === 1 ? 'order' : 'orders'}
        </span>
      </div>

      <div className="grid grid-cols-2 divide-x divide-slate-100 p-6 text-center sm:grid-cols-4">
        <div className="px-2">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Veg Boxes</p>
          <p className="mt-1.5 text-2xl font-bold text-emerald-700">{totals.vegBoxes}</p>
        </div>
        <div className="px-2">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Non-Veg Boxes</p>
          <p className="mt-1.5 text-2xl font-bold text-rose-700">{totals.nonVegBoxes}</p>
        </div>
        <div className="px-2">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Total to Prep</p>
          <p className="mt-1.5 text-2xl font-bold text-slate-900">{totals.totalBoxes}</p>
        </div>
        <div className="px-2">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Revenue</p>
          <p className="mt-1.5 text-2xl font-bold text-indigo-700">
            ₹{totals.revenueInr.toLocaleString('en-IN')}
          </p>
        </div>
      </div>
    </div>
  );
}

export function KitchenDashboard({
  summary,
  trends,
  lastUpdatedIst,
  loading,
  onRefresh,
}: KitchenDashboardProps) {
  if (loading && !summary) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">
        Loading kitchen preparation counts...
      </div>
    );
  }

  if (!summary) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">
        No summary data available for the selected date.
      </div>
    );
  }

  const utilizationPct = Math.min(
    100,
    Math.round((summary.totalAcceptedBoxes / summary.dailyCapacity) * 100)
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Kitchen Preparation Summary — {summary.orderDate} (IST)
          </h2>
          <p className="text-xs text-slate-600">
            Live backend counts (auto-refreshes every 10s
            {lastUpdatedIst ? ` • Last updated: ${lastUpdatedIst} IST` : ''})
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void onRefresh()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          {loading ? 'Refreshing...' : 'Refresh Counts'}
        </button>
      </div>

      {summary.overCapacityBy > 0 && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" aria-hidden="true" />
          <div>
            <p className="font-semibold">
              Above Indicative Daily Capacity (+{summary.overCapacityBy} boxes)
            </p>
            <p className="mt-0.5 text-xs text-amber-900">
              Accepted orders ({summary.totalAcceptedBoxes} boxes) exceed the{' '}
              {summary.dailyCapacity}-box indicative daily reference. Coordinate extra prep across
              Kitchen A and Kitchen B.
            </p>
          </div>
        </div>
      )}

      {summary.totalOrdersReceived === 0 && (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-600">
          No lunch orders have been received yet for <strong>{summary.orderDate}</strong>.
        </div>
      )}

      {/* Top KPI Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Total Boxes
            </span>
            <PackageCheck className="h-4 w-4 text-amber-600" aria-hidden="true" />
          </div>
          <p className="mt-2 text-3xl font-bold text-slate-900">{summary.totalAcceptedBoxes}</p>
          <p className="mt-1 text-xs text-slate-600">
            {summary.overCapacityBy > 0
              ? `${summary.overCapacityBy} above ${summary.dailyCapacity} ref`
              : `${summary.remainingCapacity} left of ${summary.dailyCapacity} ref`}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Veg / Non-Veg
            </span>
            <div className="flex items-center gap-1">
              <Leaf className="h-4 w-4 text-emerald-600" aria-hidden="true" />
              <Drumstick className="h-4 w-4 text-rose-600" aria-hidden="true" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-emerald-700">
              {summary.acceptedVegBoxes}V
            </span>
            <span className="text-slate-300">/</span>
            <span className="text-2xl font-bold text-rose-700">
              {summary.acceptedNonVegBoxes}NV
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-600">Accepted orders only</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Accepted
            </span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
          </div>
          <p className="mt-2 text-3xl font-bold text-emerald-700">
            {summary.acceptedOrdersCount}
          </p>
          <p className="mt-1 text-xs text-slate-600">
            Of {summary.totalOrdersReceived} received
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Rejected / Cancelled
            </span>
            <XCircle className="h-4 w-4 text-rose-600" aria-hidden="true" />
          </div>
          <p className="mt-2 text-3xl font-bold text-rose-700">
            {summary.rejectedOrdersCount + summary.cancelledOrdersCount}
          </p>
          <p className="mt-1 text-xs text-slate-600">
            {summary.rejectedOrdersCount} late • {summary.cancelledOrdersCount} cancelled
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Order Revenue
            </span>
            <IndianRupee className="h-4 w-4 text-indigo-600" aria-hidden="true" />
          </div>
          <p className="mt-2 text-3xl font-bold text-slate-900">
            ₹{summary.actualRevenueInr.toLocaleString('en-IN')}
          </p>
          <p className="mt-1 text-xs text-slate-600">From priced menu orders</p>
        </div>
      </div>

      {/* 250-box Daily Reference Capacity Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Indicative Daily Production Volume ({summary.orderDate})
            </h3>
            <p className="text-xs text-slate-600">
              Comparing accepted boxes ({summary.totalAcceptedBoxes}) against the{' '}
              {summary.dailyCapacity}-box indicative reference (does not auto-reject valid orders)
            </p>
          </div>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
            {utilizationPct}% of indicative volume
          </span>
        </div>

        <div className="mt-4 h-3.5 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              summary.overCapacityBy > 0 ? 'bg-rose-500' : 'bg-amber-500'
            }`}
            style={{ width: `${utilizationPct}%` }}
          />
        </div>
      </div>

      {/* Dual Kitchen Separation */}
      <div className="grid gap-6 md:grid-cols-2">
        <KitchenCard
          totals={summary.kitchens['Kitchen A']}
          accent="indigo"
          subtitle="Primary Kitchen • North Mysuru Dispatch"
        />
        <KitchenCard
          totals={summary.kitchens['Kitchen B']}
          accent="teal"
          subtitle="Secondary Kitchen • South Mysuru Dispatch"
        />
      </div>

      {/* Daily Order Trends (shown when data is available) */}
      {trends.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50 px-6 py-3.5">
            <TrendingUp className="h-4 w-4 text-amber-600" aria-hidden="true" />
            <h3 className="text-sm font-bold text-slate-900">Daily Order Trends</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-white font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-3">Date</th>
                  <th className="px-4 py-3 text-right">Accepted</th>
                  <th className="px-4 py-3 text-right">Rejected</th>
                  <th className="px-4 py-3 text-right">Cancelled</th>
                  <th className="px-4 py-3 text-right">Veg</th>
                  <th className="px-4 py-3 text-right">Non-Veg</th>
                  <th className="px-4 py-3 text-right">Total Boxes</th>
                  <th className="px-5 py-3 text-right">Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {trends.map((point) => (
                  <tr key={point.orderDate} className="hover:bg-slate-50">
                    <td className="px-5 py-3 font-semibold text-slate-900">{point.orderDate}</td>
                    <td className="px-4 py-3 text-right text-emerald-700">
                      {point.acceptedOrdersCount}
                    </td>
                    <td className="px-4 py-3 text-right text-rose-700">
                      {point.rejectedOrdersCount}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-600">
                      {point.cancelledOrdersCount}
                    </td>
                    <td className="px-4 py-3 text-right">{point.vegBoxes}</td>
                    <td className="px-4 py-3 text-right">{point.nonVegBoxes}</td>
                    <td className="px-4 py-3 text-right font-bold text-slate-900">
                      {point.totalBoxes}
                    </td>
                    <td className="px-5 py-3 text-right font-semibold text-slate-900">
                      ₹{point.revenueInr.toLocaleString('en-IN')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Documented Allocation Rule */}
      <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-600 shadow-sm">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
        <div>
          <span className="font-semibold text-slate-800">Kitchen Allocation Rule:</span> Each
          accepted order is atomically assigned to whichever kitchen currently has fewer total
          accepted boxes for that date (ties go to Kitchen A). Rejected and cancelled orders are
          excluded from all preparation totals and revenue.
        </div>
      </div>
    </div>
  );
}
