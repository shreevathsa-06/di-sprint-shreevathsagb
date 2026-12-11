import { describe, expect, it } from 'vitest';
import { validateOrderInput } from '../shared/validation';
import { InMemoryOrderRepository } from '../server/db/repository';
import { DuplicateOrderError, OrderService } from '../server/services/orderService';
import { istTimeToUtcDate } from '../server/db/seed';

describe('Input, Date Policy & Duplicate Submission Validation', () => {
  const sampleDate = '2026-12-11';

  it('rejects empty office name', () => {
    const res = validateOrderInput({
      officeName: '   ',
      orderDate: sampleDate,
      vegQty: 10,
      nonVegQty: 0,
    });
    expect(res.valid).toBe(false);
    if (!res.valid) {
      expect(res.errors.officeName).toBeDefined();
    }
  });

  it('rejects missing fields and non-object payloads', () => {
    expect(validateOrderInput(null).valid).toBe(false);
    expect(validateOrderInput([]).valid).toBe(false);
    expect(validateOrderInput({}).valid).toBe(false);
  });

  it('rejects invalid types for quantities (booleans, empty strings, null)', () => {
    expect(
      validateOrderInput({
        officeName: 'Valid Office',
        orderDate: sampleDate,
        vegQty: true,
        nonVegQty: 5,
      }).valid
    ).toBe(false);

    expect(
      validateOrderInput({
        officeName: 'Valid Office',
        orderDate: sampleDate,
        vegQty: '',
        nonVegQty: 5,
      }).valid
    ).toBe(false);

    expect(
      validateOrderInput({
        officeName: 'Valid Office',
        orderDate: sampleDate,
        vegQty: null,
        nonVegQty: 5,
      }).valid
    ).toBe(false);
  });

  it('rejects zero total quantity', () => {
    const res = validateOrderInput({
      officeName: 'Mysuru Tech Park',
      orderDate: sampleDate,
      vegQty: 0,
      nonVegQty: 0,
    });
    expect(res.valid).toBe(false);
    if (!res.valid) {
      expect(res.errors.quantity).toBeDefined();
    }
  });

  it('rejects negative quantities', () => {
    const res = validateOrderInput({
      officeName: 'Mysuru Tech Park',
      orderDate: sampleDate,
      vegQty: -5,
      nonVegQty: 10,
    });
    expect(res.valid).toBe(false);
    if (!res.valid) {
      expect(res.errors.vegQty).toBeDefined();
    }
  });

  it('rejects decimal / non-integer quantities', () => {
    const res = validateOrderInput({
      officeName: 'Mysuru Tech Park',
      orderDate: sampleDate,
      vegQty: 12.5,
      nonVegQty: 0,
    });
    expect(res.valid).toBe(false);
  });

  it('rejects excessively large quantities above configurable limit', () => {
    const res = validateOrderInput(
      {
        officeName: 'Mega Corp',
        orderDate: sampleDate,
        vegQty: 300,
        nonVegQty: 250,
      },
      { maxBoxesPerOrder: 500 }
    );
    expect(res.valid).toBe(false);
    if (!res.valid) {
      expect(res.errors.quantity).toContain('500');
    }
  });

  it('rejects invalid calendar dates', () => {
    expect(
      validateOrderInput({
        officeName: 'Mysuru Tech Park',
        orderDate: '2026-02-30',
        vegQty: 10,
        nonVegQty: 0,
      }).valid
    ).toBe(false);

    expect(
      validateOrderInput({
        officeName: 'Mysuru Tech Park',
        orderDate: 'not-a-date',
        vegQty: 10,
        nonVegQty: 0,
      }).valid
    ).toBe(false);
  });

  it('rejects past and future dates under same-day-only policy', () => {
    const pastRes = validateOrderInput(
      {
        officeName: 'Mysuru Tech Park',
        orderDate: '2026-12-10',
        vegQty: 10,
        nonVegQty: 0,
      },
      { expectedOrderDateIst: sampleDate }
    );
    expect(pastRes.valid).toBe(false);

    const futureRes = validateOrderInput(
      {
        officeName: 'Mysuru Tech Park',
        orderDate: '2026-12-12',
        vegQty: 10,
        nonVegQty: 0,
      },
      { expectedOrderDateIst: sampleDate }
    );
    expect(futureRes.valid).toBe(false);
  });

  it('rejects duplicate submissions for the same office, date, and quantities', async () => {
    const repo = new InMemoryOrderRepository();
    const service = new OrderService(repo);
    const morningTime = istTimeToUtcDate(sampleDate, 9, 15);

    await service.submitOrder(
      {
        officeName: 'Hebbal software office',
        orderDate: sampleDate,
        vegQty: 40,
        nonVegQty: 20,
      },
      { now: morningTime }
    );

    await expect(
      service.submitOrder(
        {
          officeName: '  hebbal   software office ',
          orderDate: sampleDate,
          vegQty: 40,
          nonVegQty: 20,
        },
        { now: morningTime }
      )
    ).rejects.toThrow(DuplicateOrderError);
  });
});
