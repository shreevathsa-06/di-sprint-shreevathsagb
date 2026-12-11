import { BASELINE_METRICS } from './config.js';
import type { ActualOperationalMetrics } from './types.js';

export interface BusinessValueBreakdown {
  actualOperationalMetrics?: ActualOperationalMetrics;
  baseline: {
    dailyBoxes: number;
    wrongCountRateText: string;
    boxesWastedPerWrongDay: number;
    costPerWastedBoxInr: number;
    wasteCostPerWrongDayInr: number;
    amortizedDailyWasteCostInr: number;
  };
  assumptions: {
    workingDaysPerMonth: number;
    wrongDaysPerMonth: number;
    note: string;
  };
  projectedSavings: {
    baselineMonthlyWasteCostInr: number;
    potentialMonthlySavingsInr: number;
    potentialAnnualSavingsInr: number;
  };
  disclaimer: string;
}

/**
 * Computes transparent, auditable before-and-after business value estimates
 * based on the official brief's baseline numbers and explicitly stated assumptions,
 * optionally paired with live actual operational metrics from the database.
 */
export function calculateBusinessValue(
  workingDaysPerMonth: number = BASELINE_METRICS.assumedWorkingDaysPerMonth,
  actualOperationalMetrics?: ActualOperationalMetrics
): BusinessValueBreakdown {
  const wasteCostPerWrongDayInr =
    BASELINE_METRICS.boxesWastedPerWrongDay * BASELINE_METRICS.costPerWastedBoxInr;

  const amortizedDailyWasteCostInr = wasteCostPerWrongDayInr * BASELINE_METRICS.wrongCountRate;
  const wrongDaysPerMonth = Number((workingDaysPerMonth * BASELINE_METRICS.wrongCountRate).toFixed(2));
  const baselineMonthlyWasteCostInr = Math.round(amortizedDailyWasteCostInr * workingDaysPerMonth);
  const potentialMonthlySavingsInr = baselineMonthlyWasteCostInr;
  const potentialAnnualSavingsInr = potentialMonthlySavingsInr * 12;

  return {
    ...(actualOperationalMetrics ? { actualOperationalMetrics } : {}),
    baseline: {
      dailyBoxes: BASELINE_METRICS.dailyBoxes,
      wrongCountRateText: '1 in 20 days (5%)',
      boxesWastedPerWrongDay: BASELINE_METRICS.boxesWastedPerWrongDay,
      costPerWastedBoxInr: BASELINE_METRICS.costPerWastedBoxInr,
      wasteCostPerWrongDayInr,
      amortizedDailyWasteCostInr,
    },
    assumptions: {
      workingDaysPerMonth,
      wrongDaysPerMonth,
      note: 'Assumes 22 working office lunch days/month and that digital counting eliminates manual arithmetic errors.',
    },
    projectedSavings: {
      baselineMonthlyWasteCostInr,
      potentialMonthlySavingsInr,
      potentialAnnualSavingsInr,
    },
    disclaimer:
      'Estimated savings are projections derived from the internship brief baseline, not measured actual results or actual revenue. Actual operational metrics above are computed solely from persisted orders.',
  };
}
