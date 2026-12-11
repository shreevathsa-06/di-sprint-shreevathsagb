import type { KitchenName } from './types.js';

export interface CutoffConfig {
  hour: number;
  minute: number;
  timezone: string;
}

export const TIMEZONE = 'Asia/Kolkata';
export const DEFAULT_CUTOFF_HOUR = 10;
export const DEFAULT_CUTOFF_MINUTE = 0;
export const DAILY_CAPACITY_BOXES = 250;
export const DEFAULT_MAX_BOXES_PER_ORDER = 500;
export const KITCHENS: readonly KitchenName[] = ['Kitchen A', 'Kitchen B'] as const;

export const BASELINE_METRICS = {
  dailyBoxes: 250,
  wrongCountRate: 1 / 20,
  boxesWastedPerWrongDay: 15,
  costPerWastedBoxInr: 80,
  assumedWorkingDaysPerMonth: 22,
} as const;

/**
 * Returns true when running in a production runtime (Node or Vercel).
 */
export function isProductionEnvironment(): boolean {
  if (typeof process === 'undefined') return false;
  return process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';
}

/**
 * Reads the centrally configured order cutoff time.
 * Defaults to 10:00 AM Asia/Kolkata if environment overrides are not set.
 */
export function getCutoffConfig(): CutoffConfig {
  const env = typeof process !== 'undefined' ? process.env : {};
  const parsedHour = Number.parseInt(env.ORDER_CUTOFF_HOUR ?? '', 10);
  const parsedMinute = Number.parseInt(env.ORDER_CUTOFF_MINUTE ?? '', 10);

  const hour =
    Number.isInteger(parsedHour) && parsedHour >= 0 && parsedHour <= 23
      ? parsedHour
      : DEFAULT_CUTOFF_HOUR;
  const minute =
    Number.isInteger(parsedMinute) && parsedMinute >= 0 && parsedMinute <= 59
      ? parsedMinute
      : DEFAULT_CUTOFF_MINUTE;

  return {
    hour,
    minute,
    timezone: TIMEZONE,
  };
}

/**
 * Configurable upper bound per order to reject unreasonably large payloads.
 */
export function getMaxBoxesPerOrder(): number {
  const env = typeof process !== 'undefined' ? process.env : {};
  const parsed = Number.parseInt(env.MAX_BOXES_PER_ORDER ?? '', 10);
  if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 10000) {
    return parsed;
  }
  return DEFAULT_MAX_BOXES_PER_ORDER;
}
