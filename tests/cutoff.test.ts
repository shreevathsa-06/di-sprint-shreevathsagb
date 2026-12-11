import { describe, expect, it } from 'vitest';
import { evaluateCutoff, getIstDateParts } from '../shared/validation';
import { istTimeToUtcDate } from '../server/db/seed';
import { InMemoryOrderRepository } from '../server/db/repository';
import { OrderService } from '../server/services/orderService';

describe('10:00 AM IST Order Cutoff Validation', () => {
  const sampleDate = '2026-12-11';

  it('accepts 8:40 AM IST order (Hospital admin)', () => {
    const timestamp = istTimeToUtcDate(sampleDate, 8, 40);
    const result = evaluateCutoff(timestamp);
    expect(result.accepted).toBe(true);
    expect(result.submittedTimeIst).toBe('8:40 AM');
    expect(result.reason).toBeNull();
  });

  it('accepts 9:12 AM IST order (Hebbal software office)', () => {
    const timestamp = istTimeToUtcDate(sampleDate, 9, 12);
    const result = evaluateCutoff(timestamp);
    expect(result.accepted).toBe(true);
    expect(result.submittedTimeIst).toBe('9:12 AM');
  });

  it('accepts 9:58 AM IST order (Saraswathipuram bank branch)', () => {
    const timestamp = istTimeToUtcDate(sampleDate, 9, 58);
    const result = evaluateCutoff(timestamp);
    expect(result.accepted).toBe(true);
    expect(result.submittedTimeIst).toBe('9:58 AM');
  });

  it('accepts 9:59 AM IST order (1 minute before cutoff)', () => {
    const timestamp = istTimeToUtcDate(sampleDate, 9, 59);
    const result = evaluateCutoff(timestamp);
    expect(result.accepted).toBe(true);
    expect(result.submittedTimeIst).toBe('9:59 AM');
  });

  it('rejects order submitted at exactly 10:00 AM IST', () => {
    const timestamp = istTimeToUtcDate(sampleDate, 10, 0);
    const result = evaluateCutoff(timestamp);
    expect(result.accepted).toBe(false);
    expect(result.submittedTimeIst).toBe('10:00 AM');
    expect(result.reason).toContain('10:00 AM IST');
  });

  it('rejects 10:01 AM IST order', () => {
    const timestamp = istTimeToUtcDate(sampleDate, 10, 1);
    const result = evaluateCutoff(timestamp);
    expect(result.accepted).toBe(false);
    expect(result.submittedTimeIst).toBe('10:01 AM');
  });

  it('rejects 10:04 AM IST order (Law college office)', () => {
    const timestamp = istTimeToUtcDate(sampleDate, 10, 4);
    const result = evaluateCutoff(timestamp);
    expect(result.accepted).toBe(false);
    expect(result.submittedTimeIst).toBe('10:04 AM');
    expect(result.reason).toContain('10:04 AM IST');
  });

  it('converts UTC timestamps accurately to Asia/Kolkata (+05:30)', () => {
    const beforeUtc = new Date('2026-12-11T04:29:00.000Z'); // 09:59 AM IST
    const beforeIst = getIstDateParts(beforeUtc);
    expect(beforeIst.hour).toBe(9);
    expect(beforeIst.minute).toBe(59);
    expect(evaluateCutoff(beforeUtc).accepted).toBe(true);

    const atCutoffUtc = new Date('2026-12-11T04:30:00.000Z'); // 10:00 AM IST
    const atCutoffIst = getIstDateParts(atCutoffUtc);
    expect(atCutoffIst.hour).toBe(10);
    expect(atCutoffIst.minute).toBe(0);
    expect(evaluateCutoff(atCutoffUtc).accepted).toBe(false);
  });

  it('handles midnight IST boundary accurately across UTC date rollover', () => {
    // 2026-12-10T18:30:00Z == 2026-12-11 00:00 IST (accepted)
    const midnightIstUtc = new Date('2026-12-10T18:30:00.000Z');
    const parts = getIstDateParts(midnightIstUtc);
    expect(parts.dateString).toBe('2026-12-11');
    expect(parts.hour).toBe(0);
    expect(parts.minute).toBe(0);
    expect(evaluateCutoff(midnightIstUtc).accepted).toBe(true);

    // 2026-12-11T18:29:00Z == 2026-12-11 23:59 IST (rejected)
    const lateNightIstUtc = new Date('2026-12-11T18:29:00.000Z');
    expect(evaluateCutoff(lateNightIstUtc).accepted).toBe(false);
  });

  it('remains daylight-saving-independent across summer and winter dates in IST', () => {
    const juneBefore = new Date('2026-06-15T04:29:00.000Z'); // 9:59 AM IST
    const juneAt = new Date('2026-06-15T04:30:00.000Z'); // 10:00 AM IST
    expect(evaluateCutoff(juneBefore).accepted).toBe(true);
    expect(evaluateCutoff(juneAt).accepted).toBe(false);
  });

  it('prevents browser clock spoofing from bypassing the server cutoff', async () => {
    const repo = new InMemoryOrderRepository();
    const service = new OrderService(repo);
    const lateServerTime = istTimeToUtcDate(sampleDate, 10, 15);

    const result = await service.submitOrder(
      {
        officeName: 'Spoof Attempt Office',
        orderDate: sampleDate,
        vegQty: 10,
        nonVegQty: 0,
        submittedAt: istTimeToUtcDate(sampleDate, 8, 0).toISOString(),
      },
      { now: lateServerTime }
    );

    expect(result.accepted).toBe(false);
    expect(result.order.status).toBe('REJECTED');
    expect(result.order.submittedTimeIst).toBe('10:15 AM');
  });
});
