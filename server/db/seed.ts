import { getIstDateParts } from '../../shared/validation.js';
import type { CreateMenuItemInput, OrderSource } from '../../shared/types.js';

export interface SeedOrderSpec {
  officeName: string;
  vegQty: number;
  nonVegQty: number;
  istHour: number;
  istMinute: number;
  source: OrderSource;
}

/**
 * Exact Official Sample Orders from DI Sprint Pack 2027 - Brief 3 (Pages 3-4).
 * Ordered chronologically to reflect realistic morning arrival.
 */
export const OFFICIAL_SAMPLE_SPECS: readonly SeedOrderSpec[] = [
  {
    officeName: 'Hospital admin',
    vegQty: 30,
    nonVegQty: 0,
    istHour: 8,
    istMinute: 40,
    source: 'OFFICIAL_SAMPLE',
  },
  {
    officeName: 'Hebbal software office',
    vegQty: 40,
    nonVegQty: 20,
    istHour: 9,
    istMinute: 12,
    source: 'OFFICIAL_SAMPLE',
  },
  {
    officeName: 'Saraswathipuram bank branch',
    vegQty: 15,
    nonVegQty: 0,
    istHour: 9,
    istMinute: 58,
    source: 'OFFICIAL_SAMPLE',
  },
  {
    officeName: 'Law college office',
    vegQty: 0,
    nonVegQty: 10,
    istHour: 10,
    istMinute: 4,
    source: 'OFFICIAL_SAMPLE',
  },
];

/**
 * Additional realistic Mysuru demo orders (clearly tagged DEMO_EXTRA)
 * to demonstrate higher daily volume closer to the 250-box kitchen capacity.
 */
export const EXTRA_DEMO_SPECS: readonly SeedOrderSpec[] = [
  {
    officeName: 'Infosys Mysuru Campus - Block B',
    vegQty: 45,
    nonVegQty: 25,
    istHour: 8,
    istMinute: 55,
    source: 'DEMO_EXTRA',
  },
  {
    officeName: 'Vijayanagar Co-op Bank',
    vegQty: 22,
    nonVegQty: 8,
    istHour: 9,
    istMinute: 24,
    source: 'DEMO_EXTRA',
  },
  {
    officeName: 'JSS Tech Park Unit 2',
    vegQty: 18,
    nonVegQty: 12,
    istHour: 9,
    istMinute: 45,
    source: 'DEMO_EXTRA',
  },
  {
    officeName: 'Kuvempunagar Coaching Centre',
    vegQty: 12,
    nonVegQty: 6,
    istHour: 10,
    istMinute: 11,
    source: 'DEMO_EXTRA',
  },
];

/**
 * Explicitly marked demo menu entries for local development/testing only.
 * Never auto-seeded in production; prices and names are generic demo placeholders.
 */
export const DEMO_MENU_SPECS: readonly CreateMenuItemInput[] = [
  {
    name: 'Demo Veg Lunch Box',
    description: 'Sample vegetarian meal box for local demonstration (configurable by admin).',
    category: 'VEG',
    priceInr: 80,
    isAvailable: true,
    menuDate: null,
  },
  {
    name: 'Demo Non-Veg Lunch Box',
    description: 'Sample non-vegetarian meal box for local demonstration (configurable by admin).',
    category: 'NON_VEG',
    priceInr: 100,
    isAvailable: true,
    menuDate: null,
  },
];

/**
 * Converts an IST wall-clock time (YYYY-MM-DD + HH:MM) into a UTC Date object.
 * IST is fixed at UTC+05:30 with no daylight saving time.
 */
export function istTimeToUtcDate(orderDate: string, istHour: number, istMinute: number): Date {
  const hh = String(istHour).padStart(2, '0');
  const mm = String(istMinute).padStart(2, '0');
  return new Date(`${orderDate}T${hh}:${mm}:00+05:30`);
}

export function getTodayIstDate(): string {
  return getIstDateParts(new Date()).dateString;
}
