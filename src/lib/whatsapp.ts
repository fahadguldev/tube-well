/**
 * WhatsApp helpers: turn a saved phone number into the international form wa.me needs,
 * and build a clear, formatted bill message (WhatsApp shows *text* as bold).
 */

/**
 * Saved numbers are usually typed the local way (0300 1234567). wa.me needs the full
 * international number without + or leading zeros (923001234567), or WhatsApp cannot
 * open the chat and asks to pick a contact instead.
 */
export function toWhatsAppNumber(raw: string, countryCode: string): string {
  let n = (raw || '').trim().replace(/[^\d+]/g, '');
  if (!n) return '';
  const cc = (countryCode || '').replace(/\D/g, '');
  if (n.startsWith('+')) return n.slice(1).replace(/\D/g, '');
  n = n.replace(/\D/g, '');
  if (n.startsWith('00')) return n.slice(2);
  if (n.startsWith('0')) return cc ? cc + n.replace(/^0+/, '') : '';
  // Typed without the leading 0 (3001234567): add the country code.
  if (cc && !n.startsWith(cc) && n.length <= 10) return cc + n;
  return n;
}

export interface BillLabels {
  greeting: string; // e.g. "Assalam-o-Alaikum"
  title: string;
  totalTime: string;
  totalBill: string;
  paid: string;
  remaining: string;
  allClear: string;
  advance: string;
  recent: string;
  thanks: string;
}

export interface BillEntry {
  date: string;
  time: string;
  amount: string;
}

export interface BillData {
  name: string;
  date: string;
  time: string;
  billed: string;
  paid: string;
  /** Raw balance: > 0 owes, 0 clear, < 0 advance. */
  due: number;
  /** Absolute balance, already formatted as money. */
  dueText: string;
  recent: BillEntry[];
}

export function buildBillMessage(d: BillData, l: BillLabels): string {
  const lines: string[] = [
    `${l.greeting} *${d.name}*`,
    '',
    `💧 *${l.title}*`,
    `📅 ${d.date}`,
    '',
    `⏱️ ${l.totalTime}: *${d.time}*`,
    `🧾 ${l.totalBill}: *${d.billed}*`,
    `✅ ${l.paid}: *${d.paid}*`,
    '━━━━━━━━━━━━━━',
  ];
  if (d.due > 0) lines.push(`🔴 *${l.remaining}: ${d.dueText}*`);
  else if (d.due < 0) lines.push(`🔵 *${l.advance}: ${d.dueText}*`);
  else lines.push(`🟢 *${l.allClear}*`);

  if (d.recent.length) {
    lines.push('', `*${l.recent}:*`);
    for (const e of d.recent) lines.push(`• ${e.date} · ${e.time} · ${e.amount}`);
  }
  lines.push('', `${l.thanks} 🙏`);
  return lines.join('\n');
}
