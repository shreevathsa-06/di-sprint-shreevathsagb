import { TrendingUp, Calculator, ShieldCheck, Info, IndianRupee, Activity } from 'lucide-react';
import type { BusinessValueBreakdown } from '../../shared/businessValue';

interface BusinessValuePanelProps {
  value: BusinessValueBreakdown | null;
}

export function BusinessValuePanel({ value }: BusinessValuePanelProps) {
  if (!value) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">
        Loading business value calculations...
      </div>
    );
  }

  const actual = value.actualOperationalMetrics;

  return (
    <div className="space-y-8">
      {/* SECTION A: ACTUAL OPERATIONAL METRICS */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Activity className="h-5 w-5 text-indigo-600" aria-hidden="true" />
          <div>
            <h2 className="text-base font-bold text-slate-900">
              A. Actual Operational Metrics (Persisted Database Records)
            </h2>
            <p className="text-xs text-slate-600">
              Computed directly from accepted orders and stored unit-price snapshots.
            </p>
          </div>
        </div>

        {!actual ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
            Actual operational metrics are not yet available.
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-indigo-200 bg-white p-5 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">
                Selected Date ({actual.selectedDate.orderDate} IST)
              </p>
              <div className="mt-3 grid grid-cols-2 gap-4">
                <div>
                  <span className="text-xs text-slate-500">Accepted Orders</span>
                  <p className="text-2xl font-bold text-slate-900">
                    {actual.selectedDate.acceptedOrders}
                  </p>
                </div>
                <div>
                  <span className="text-xs text-slate-500">Boxes Prepared</span>
                  <p className="text-2xl font-bold text-slate-900">
                    {actual.selectedDate.totalBoxesPrepared}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {actual.selectedDate.vegBoxes} Veg • {actual.selectedDate.nonVegBoxes} Non-Veg
                  </p>
                </div>
              </div>
              <div className="mt-4 border-t border-slate-100 pt-3">
                <span className="text-xs text-slate-500">Actual Order Revenue</span>
                {actual.selectedDate.pricedOrdersCount > 0 ? (
                  <p className="flex items-center gap-1 text-xl font-bold text-emerald-700">
                    <IndianRupee className="h-4 w-4" aria-hidden="true" />
                    {actual.selectedDate.actualRevenueInr.toLocaleString('en-IN')}
                  </p>
                ) : (
                  <p className="text-xs font-medium text-slate-500">
                    No priced menu orders recorded for this date yet.
                  </p>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                Cumulative Summary ({actual.allRecorded.daysWithOrders}{' '}
                {actual.allRecorded.daysWithOrders === 1 ? 'day' : 'days'} recorded)
              </p>
              <div className="mt-3 grid grid-cols-2 gap-4">
                <div>
                  <span className="text-xs text-slate-500">Total Accepted Orders</span>
                  <p className="text-2xl font-bold text-slate-900">
                    {actual.allRecorded.acceptedOrders}
                  </p>
                </div>
                <div>
                  <span className="text-xs text-slate-500">Total Boxes Prepared</span>
                  <p className="text-2xl font-bold text-slate-900">
                    {actual.allRecorded.totalBoxesPrepared}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {actual.allRecorded.vegBoxes} Veg • {actual.allRecorded.nonVegBoxes} Non-Veg
                  </p>
                </div>
              </div>
              <div className="mt-4 border-t border-slate-100 pt-3">
                <span className="text-xs text-slate-500">Cumulative Actual Revenue</span>
                {actual.allRecorded.pricedOrdersCount > 0 ? (
                  <p className="flex items-center gap-1 text-xl font-bold text-emerald-700">
                    <IndianRupee className="h-4 w-4" aria-hidden="true" />
                    {actual.allRecorded.actualRevenueInr.toLocaleString('en-IN')}
                  </p>
                ) : (
                  <p className="text-xs font-medium text-slate-500">
                    No priced menu orders recorded yet.
                  </p>
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* SECTION B: ESTIMATED BUSINESS SAVINGS */}
      <section className="space-y-4">
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
          <p>{value.disclaimer}</p>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Potential Max Saving / Affected Day
            </p>
            <p className="mt-2 text-3xl font-bold text-rose-700">
              ₹{value.baseline.wasteCostPerWrongDayInr.toLocaleString('en-IN')}
            </p>
            <p className="mt-1 text-xs text-slate-600">
              {value.baseline.boxesWastedPerWrongDay} boxes × ₹{value.baseline.costPerWastedBoxInr}{' '}
              per box (occurs {value.baseline.wrongCountRateText})
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Estimated Monthly Potential Saving
            </p>
            <p className="mt-2 text-3xl font-bold text-emerald-700">
              ₹{value.projectedSavings.potentialMonthlySavingsInr.toLocaleString('en-IN')}
            </p>
            <p className="mt-1 text-xs text-slate-600">
              ₹{value.baseline.amortizedDailyWasteCostInr}/day expected ×{' '}
              {value.assumptions.workingDaysPerMonth} assumed working days
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Estimated Annual Potential Saving
            </p>
            <p className="mt-2 text-3xl font-bold text-amber-700">
              ₹{value.projectedSavings.potentialAnnualSavingsInr.toLocaleString('en-IN')}
            </p>
            <p className="mt-1 text-xs text-slate-600">
              ₹{value.projectedSavings.potentialMonthlySavingsInr.toLocaleString('en-IN')} × 12
              months (projection)
            </p>
          </div>
        </div>

        {/* Before vs After Table */}
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50 px-6 py-4">
            <TrendingUp className="h-5 w-5 text-amber-600" aria-hidden="true" />
            <h3 className="text-base font-bold text-slate-900">
              B. Before vs. After Operational Comparison (Projected)
            </h3>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-white text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-6 py-3.5">Operational Dimension</th>
                  <th className="px-6 py-3.5">Before (Manual WhatsApp)</th>
                  <th className="px-6 py-3.5">After (Digital System)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr>
                  <td className="px-6 py-4 font-semibold text-slate-900">10:00 AM Cutoff</td>
                  <td className="px-6 py-4 text-slate-600">
                    Inconsistent; late orders sometimes accepted/rejected, causing office complaints
                  </td>
                  <td className="px-6 py-4 font-medium text-emerald-800">
                    Enforced in backend code (Asia/Kolkata); consistent cutoff
                  </td>
                </tr>
                <tr>
                  <td className="px-6 py-4 font-semibold text-slate-900">Kitchen Counting</td>
                  <td className="px-6 py-4 text-slate-600">
                    Manager counts by hand &amp; phones kitchens; wrong ~1 day in 20
                  </td>
                  <td className="px-6 py-4 font-medium text-emerald-800">
                    Automatic, real-time Kitchen A &amp; Kitchen B Veg/Non-Veg totals
                  </td>
                </tr>
                <tr>
                  <td className="px-6 py-4 font-semibold text-slate-900">Box Shortages / Waste</td>
                  <td className="px-6 py-4 text-rose-700">
                    ~15 boxes wasted/short on error days (₹1,200/error day)
                  </td>
                  <td className="px-6 py-4 font-medium text-emerald-800">
                    Estimated ₹1,320/month potential saving if manual counting errors are eliminated
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Transparent Arithmetic & Assumptions */}
        <div className="grid gap-6 md:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-2">
              <Calculator className="h-5 w-5 text-indigo-600" aria-hidden="true" />
              <h3 className="text-sm font-bold text-slate-900">Working &amp; Arithmetic</h3>
            </div>
            <ul className="mt-3 space-y-2 text-xs leading-relaxed text-slate-700">
              <li>
                <strong>1. Potential max saving per affected day:</strong> 15 boxes × ₹80 ={' '}
                <strong>₹1,200</strong>.
              </li>
              <li>
                <strong>2. Expected average daily waste (1 in 20 days):</strong> ₹1,200 ÷ 20 ={' '}
                <strong>₹60/day</strong>.
              </li>
              <li>
                <strong>3. Estimated monthly saving (22 working days):</strong> ₹60 × 22 ={' '}
                <strong>₹1,320/month</strong>.
              </li>
              <li>
                <strong>4. Estimated annual projection:</strong> ₹1,320 × 12 ={' '}
                <strong>₹15,840/year</strong>.
              </li>
            </ul>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-emerald-600" aria-hidden="true" />
              <h3 className="text-sm font-bold text-slate-900">
                Baseline vs. Stated Assumptions
              </h3>
            </div>
            <ul className="mt-3 space-y-2 text-xs leading-relaxed text-slate-700">
              <li>
                <strong>Official Baseline:</strong> 250 boxes/day, 1 in 20 days wrong count, ~15
                boxes short/wasted, ₹80/box.
              </li>
              <li>
                <strong>Stated Assumption 1:</strong> 22 working lunch days per month.
              </li>
              <li>
                <strong>Stated Assumption 2:</strong> {value.assumptions.note} Actual savings depend on
                reducing counting errors in daily operations.
              </li>
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
}
