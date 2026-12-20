import { describe, expect, it } from 'vitest';
import { buildBillMessage, toWhatsAppNumber } from './whatsapp';

describe('toWhatsAppNumber', () => {
  it('turns local Pakistani numbers into international form', () => {
    expect(toWhatsAppNumber('0300 1234567', '92')).toBe('923001234567');
    expect(toWhatsAppNumber('0300-1234567', '92')).toBe('923001234567');
    expect(toWhatsAppNumber('3001234567', '92')).toBe('923001234567');
  });
  it('keeps numbers that already have a country code', () => {
    expect(toWhatsAppNumber('+92 300 1234567', '92')).toBe('923001234567');
    expect(toWhatsAppNumber('0092 300 1234567', '92')).toBe('923001234567');
    expect(toWhatsAppNumber('923001234567', '92')).toBe('923001234567');
    expect(toWhatsAppNumber('+971 50 1234567', '92')).toBe('971501234567');
  });
  it('returns empty when there is no number', () => {
    expect(toWhatsAppNumber('', '92')).toBe('');
    expect(toWhatsAppNumber('   ', '92')).toBe('');
  });
});

describe('buildBillMessage', () => {
  const labels = {
    greeting: 'Assalam-o-Alaikum', title: 'Tube-Well Hisaab', totalTime: 'Total time', totalBill: 'Total bill',
    paid: 'Paid', remaining: 'Remaining', allClear: 'All clear', advance: 'Advance', recent: 'Recent', thanks: 'Thank you',
  };
  const base = { name: 'Ahmed Ali', date: '20 Dec 2026', time: '2 hr 10 min', billed: 'Rs 1,083', paid: 'Rs 500', recent: [] };

  it('uses line breaks and bold, and shows what is remaining', () => {
    const msg = buildBillMessage({ ...base, due: 583, dueText: 'Rs 583' }, labels);
    expect(msg.split('\n').length).toBeGreaterThan(8);
    expect(msg).toContain('*Ahmed Ali*');
    expect(msg).toContain('Total bill: *Rs 1,083*');
    expect(msg).toContain('*Remaining: Rs 583*');
  });
  it('shows all clear and advance', () => {
    expect(buildBillMessage({ ...base, due: 0, dueText: 'Rs 0' }, labels)).toContain('*All clear*');
    expect(buildBillMessage({ ...base, due: -100, dueText: 'Rs 100' }, labels)).toContain('*Advance: Rs 100*');
  });
  it('lists recent entries', () => {
    const msg = buildBillMessage(
      { ...base, due: 583, dueText: 'Rs 583', recent: [{ date: '18 Dec 2026', time: '1 hr 5 min', amount: 'Rs 542' }] },
      labels,
    );
    expect(msg).toContain('• 18 Dec 2026 · 1 hr 5 min · Rs 542');
  });
});
