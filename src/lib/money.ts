const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export function brl(cents: number) {
  const whole = Math.trunc(cents / 100);
  const fraction = String(Math.abs(cents % 100)).padStart(2, '0');
  return currency.formatToParts(whole)
    .map(part => part.type === 'fraction' ? fraction : part.value)
    .join('');
}

export function parseBrlCents(value: string) {
  const raw = value.trim().replace(/^R\$\s*/, '');
  const match = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/.exec(raw);
  if (!match) return 0;
  const cents = Number(match[1].replace(/\./g, '') + (match[2] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? cents : 0;
}
