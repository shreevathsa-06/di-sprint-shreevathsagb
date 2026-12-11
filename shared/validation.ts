import { getCutoffConfig, getMaxBoxesPerOrder, TIMEZONE, type CutoffConfig } from './config.js';
import type {
  CreateMenuItemInput,
  CreateOrderInput,
  MenuCategory,
  OrderItemRequest,
  UpdateMenuItemInput,
} from './types.js';

export interface IstDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  dateString: string; // YYYY-MM-DD
  formattedTime: string; // e.g. "9:12 AM"
}

export interface CutoffEvaluation {
  accepted: boolean;
  submittedTimeIst: string;
  cutoffTimeIst: string;
  reason: string | null;
}

export interface ValidateOrderOptions {
  /** When set, enforces same-day ordering by rejecting past and future dates. */
  expectedOrderDateIst?: string;
  /** Maximum total boxes allowed in a single order. */
  maxBoxesPerOrder?: number;
}

export type ValidationResult =
  | { valid: true; data: CreateOrderInput }
  | { valid: false; message: string; errors: Record<string, string> };

export type MenuValidationResult =
  | { valid: true; data: CreateMenuItemInput }
  | { valid: false; message: string; errors: Record<string, string> };

export type MenuUpdateValidationResult =
  | { valid: true; data: UpdateMenuItemInput }
  | { valid: false; message: string; errors: Record<string, string> };

/**
 * Formats an hour (0-23) and minute (0-59) into 12-hour AM/PM display text.
 */
export function formatTime12h(hour: number, minute: number): string {
  const period = hour >= 12 ? 'PM' : 'AM';
  const displayHour = hour % 12 === 0 ? 12 : hour % 12;
  const paddedMinute = String(minute).padStart(2, '0');
  return `${displayHour}:${paddedMinute} ${period}`;
}

/**
 * Extracts exact date and time components in Asia/Kolkata regardless of host OS timezone.
 */
export function getIstDateParts(date: Date): IstDateParts {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: TIMEZONE,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  const parts = formatter.formatToParts(date);
  const lookup = (type: Intl.DateTimeFormatPartTypes): number => {
    const val = parts.find((p) => p.type === type)?.value ?? '0';
    return Number.parseInt(val, 10);
  };

  const year = lookup('year');
  const month = lookup('month');
  const day = lookup('day');
  const rawHour = lookup('hour');
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = lookup('minute');
  const second = lookup('second');

  const dateString = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const formattedTime = formatTime12h(hour, minute);

  return { year, month, day, hour, minute, second, dateString, formattedTime };
}

/**
 * Enforces the strict daily order cutoff in Asia/Kolkata.
 * Orders strictly before cutoff (e.g. < 10:00 AM) are accepted;
 * orders at or after cutoff (e.g. >= 10:00 AM) are rejected.
 */
export function evaluateCutoff(
  submittedAt: Date,
  config: CutoffConfig = getCutoffConfig()
): CutoffEvaluation {
  const ist = getIstDateParts(submittedAt);
  const submittedMinutes = ist.hour * 60 + ist.minute;
  const cutoffMinutes = config.hour * 60 + config.minute;
  const cutoffTimeIst = formatTime12h(config.hour, config.minute);

  const accepted = submittedMinutes < cutoffMinutes;
  const reason = accepted
    ? null
    : `Order rejected: received at ${ist.formattedTime} IST, which is at or after the strict ${cutoffTimeIst} IST daily cutoff.`;

  return {
    accepted,
    submittedTimeIst: ist.formattedTime,
    cutoffTimeIst,
    reason,
  };
}

function parseStrictNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function isValidCalendarDate(rawDate: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) return false;
  const parsed = new Date(`${rawDate}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === rawDate;
}

/**
 * Validates and normalizes incoming order submission fields (both menu-item and legacy quantity modes).
 */
export function validateOrderInput(
  input: unknown,
  options: ValidateOrderOptions = {}
): ValidationResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {
      valid: false,
      message: 'Request body must be a JSON object.',
      errors: { form: 'Invalid request payload.' },
    };
  }

  const record = input as Record<string, unknown>;
  const errors: Record<string, string> = {};
  const maxBoxes = options.maxBoxesPerOrder ?? getMaxBoxesPerOrder();

  const rawOffice = typeof record.officeName === 'string' ? record.officeName.trim() : '';
  if (typeof record.officeName !== 'string' || !rawOffice) {
    errors.officeName = 'Office or organisation name is required.';
  } else if (rawOffice.length < 2) {
    errors.officeName = 'Office name must be at least 2 characters.';
  } else if (rawOffice.length > 120) {
    errors.officeName = 'Office name must be 120 characters or fewer.';
  }

  const rawDate = typeof record.orderDate === 'string' ? record.orderDate.trim() : '';
  if (typeof record.orderDate !== 'string' || !isValidCalendarDate(rawDate)) {
    errors.orderDate = 'Order date must be a valid YYYY-MM-DD calendar date.';
  } else if (options.expectedOrderDateIst && rawDate !== options.expectedOrderDateIst) {
    errors.orderDate = `Same-day ordering only: orders can only be placed for today (${options.expectedOrderDateIst} IST).`;
  }

  let validatedItems: OrderItemRequest[] | undefined;
  let vegQty = 0;
  let nonVegQty = 0;

  if (record.items !== undefined) {
    if (!Array.isArray(record.items) || record.items.length === 0) {
      errors.items = 'Select at least one menu item with a positive quantity.';
    } else {
      const merged = new Map<string, number>();
      let runningTotal = 0;

      for (const entry of record.items) {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
          errors.items = 'Each order item must be an object with menuItemId and quantity.';
          break;
        }
        const itemRecord = entry as Record<string, unknown>;
        const menuItemId =
          typeof itemRecord.menuItemId === 'string' ? itemRecord.menuItemId.trim() : '';
        const qty = parseStrictNumber(itemRecord.quantity);

        if (!menuItemId) {
          errors.items = 'Each order item must specify a valid menuItemId.';
          break;
        }
        if (qty === null || !Number.isInteger(qty) || qty < 1) {
          errors.items = 'Each selected item quantity must be a positive whole number.';
          break;
        }
        runningTotal += qty;
        merged.set(menuItemId, (merged.get(menuItemId) ?? 0) + qty);
      }

      if (!errors.items) {
        if (runningTotal < 1) {
          errors.quantity = 'Total order quantity must be at least 1 lunch box.';
        } else if (runningTotal > maxBoxes) {
          errors.quantity = `Combined order quantity cannot exceed ${maxBoxes} boxes per order.`;
        } else {
          validatedItems = Array.from(merged.entries()).map(([menuItemId, quantity]) => ({
            menuItemId,
            quantity,
          }));
        }
      }
    }
  } else {
    const parsedVeg = parseStrictNumber(record.vegQty);
    const parsedNonVeg = parseStrictNumber(record.nonVegQty);

    if (parsedVeg === null || !Number.isInteger(parsedVeg) || parsedVeg < 0) {
      errors.vegQty = 'Veg quantity must be a whole number (0 or greater).';
    } else if (parsedVeg > maxBoxes) {
      errors.vegQty = `Veg quantity cannot exceed ${maxBoxes} boxes per order.`;
    }

    if (parsedNonVeg === null || !Number.isInteger(parsedNonVeg) || parsedNonVeg < 0) {
      errors.nonVegQty = 'Non-Veg quantity must be a whole number (0 or greater).';
    } else if (parsedNonVeg > maxBoxes) {
      errors.nonVegQty = `Non-Veg quantity cannot exceed ${maxBoxes} boxes per order.`;
    }

    if (
      parsedVeg !== null &&
      parsedNonVeg !== null &&
      Number.isInteger(parsedVeg) &&
      Number.isInteger(parsedNonVeg) &&
      parsedVeg >= 0 &&
      parsedNonVeg >= 0
    ) {
      if (parsedVeg + parsedNonVeg < 1) {
        errors.quantity = 'Total order quantity must be at least 1 lunch box.';
      } else if (parsedVeg + parsedNonVeg > maxBoxes) {
        errors.quantity = `Combined order quantity cannot exceed ${maxBoxes} boxes per order.`;
      } else {
        vegQty = parsedVeg;
        nonVegQty = parsedNonVeg;
      }
    }
  }

  let idempotencyKey: string | undefined;
  if (record.idempotencyKey !== undefined && record.idempotencyKey !== null) {
    if (typeof record.idempotencyKey !== 'string' || record.idempotencyKey.trim().length > 128) {
      errors.idempotencyKey = 'Idempotency key must be a string of 128 characters or fewer.';
    } else if (record.idempotencyKey.trim().length > 0) {
      idempotencyKey = record.idempotencyKey.trim();
    }
  }

  let contactPerson = '';
  if (record.contactPerson !== undefined) {
    if (typeof record.contactPerson !== 'string') {
      errors.contactPerson = 'Contact person name must be text.';
    } else {
      contactPerson = record.contactPerson.trim();
      if (contactPerson.length > 0 && contactPerson.length < 2) {
        errors.contactPerson = 'Contact person name must be at least 2 characters.';
      } else if (contactPerson.length > 100) {
        errors.contactPerson = 'Contact person name must be 100 characters or fewer.';
      }
    }
  }

  let contactPhone = '';
  if (record.contactPhone !== undefined) {
    if (typeof record.contactPhone !== 'string') {
      errors.contactPhone = 'Contact phone number must be text.';
    } else {
      contactPhone = record.contactPhone.trim();
      if (contactPhone.length > 0 && !/^[+\d][\d\s-]{6,18}$/.test(contactPhone)) {
        errors.contactPhone = 'Enter a valid contact phone number (7–19 digits).';
      }
    }
  }

  if (Object.keys(errors).length > 0) {
    const firstError = Object.values(errors)[0];
    return {
      valid: false,
      message: firstError,
      errors,
    };
  }

  return {
    valid: true,
    data: {
      officeName: rawOffice,
      ...(contactPerson ? { contactPerson } : {}),
      ...(contactPhone ? { contactPhone } : {}),
      orderDate: rawDate,
      ...(validatedItems ? { items: validatedItems } : { vegQty, nonVegQty }),
      ...(idempotencyKey ? { idempotencyKey } : {}),
    },
  };
}

/**
 * Validates menu item creation payload.
 */
export function validateMenuItemInput(input: unknown): MenuValidationResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {
      valid: false,
      message: 'Request body must be a JSON object.',
      errors: { form: 'Invalid request payload.' },
    };
  }

  const record = input as Record<string, unknown>;
  const errors: Record<string, string> = {};

  const name = typeof record.name === 'string' ? record.name.trim() : '';
  if (!name || name.length < 2 || name.length > 100) {
    errors.name = 'Item name must be between 2 and 100 characters.';
  }

  const description = typeof record.description === 'string' ? record.description.trim() : '';
  if (record.description !== undefined && typeof record.description !== 'string') {
    errors.description = 'Description must be text.';
  } else if (description.length > 240) {
    errors.description = 'Description must be 240 characters or fewer.';
  }

  const category = record.category as MenuCategory;
  if (category !== 'VEG' && category !== 'NON_VEG') {
    errors.category = 'Category must be VEG or NON_VEG.';
  }

  const priceInr = parseStrictNumber(record.priceInr);
  if (priceInr === null || priceInr <= 0 || priceInr > 50000) {
    errors.priceInr = 'Price must be greater than ₹0 and at most ₹50,000.';
  }

  let isAvailable = true;
  if (record.isAvailable !== undefined) {
    if (typeof record.isAvailable !== 'boolean') {
      errors.isAvailable = 'Availability must be a boolean.';
    } else {
      isAvailable = record.isAvailable;
    }
  }

  let menuDate: string | null = null;
  if (record.menuDate !== undefined && record.menuDate !== null && record.menuDate !== '') {
    if (typeof record.menuDate !== 'string' || !isValidCalendarDate(record.menuDate.trim())) {
      errors.menuDate = 'Menu date must be a valid YYYY-MM-DD calendar date.';
    } else {
      menuDate = record.menuDate.trim();
    }
  }

  if (Object.keys(errors).length > 0) {
    return {
      valid: false,
      message: Object.values(errors)[0],
      errors,
    };
  }

  return {
    valid: true,
    data: {
      name,
      description,
      category,
      priceInr: Math.round((priceInr as number) * 100) / 100,
      isAvailable,
      menuDate,
    },
  };
}

/**
 * Validates partial menu item update payload.
 */
export function validateMenuItemUpdateInput(input: unknown): MenuUpdateValidationResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {
      valid: false,
      message: 'Request body must be a JSON object.',
      errors: { form: 'Invalid request payload.' },
    };
  }

  const record = input as Record<string, unknown>;
  const errors: Record<string, string> = {};
  const data: UpdateMenuItemInput = {};

  if (record.name !== undefined) {
    const name = typeof record.name === 'string' ? record.name.trim() : '';
    if (!name || name.length < 2 || name.length > 100) {
      errors.name = 'Item name must be between 2 and 100 characters.';
    } else {
      data.name = name;
    }
  }

  if (record.description !== undefined) {
    if (typeof record.description !== 'string' || record.description.trim().length > 240) {
      errors.description = 'Description must be 240 characters or fewer.';
    } else {
      data.description = record.description.trim();
    }
  }

  if (record.category !== undefined) {
    if (record.category !== 'VEG' && record.category !== 'NON_VEG') {
      errors.category = 'Category must be VEG or NON_VEG.';
    } else {
      data.category = record.category;
    }
  }

  if (record.priceInr !== undefined) {
    const priceInr = parseStrictNumber(record.priceInr);
    if (priceInr === null || priceInr <= 0 || priceInr > 50000) {
      errors.priceInr = 'Price must be greater than ₹0 and at most ₹50,000.';
    } else {
      data.priceInr = Math.round(priceInr * 100) / 100;
    }
  }

  if (record.isAvailable !== undefined) {
    if (typeof record.isAvailable !== 'boolean') {
      errors.isAvailable = 'Availability must be a boolean.';
    } else {
      data.isAvailable = record.isAvailable;
    }
  }

  if (record.menuDate !== undefined) {
    if (record.menuDate === null || record.menuDate === '') {
      data.menuDate = null;
    } else if (typeof record.menuDate !== 'string' || !isValidCalendarDate(record.menuDate.trim())) {
      errors.menuDate = 'Menu date must be a valid YYYY-MM-DD calendar date.';
    } else {
      data.menuDate = record.menuDate.trim();
    }
  }

  if (Object.keys(errors).length > 0) {
    return {
      valid: false,
      message: Object.values(errors)[0],
      errors,
    };
  }

  return { valid: true, data };
}
