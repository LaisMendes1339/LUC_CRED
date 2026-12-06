'use client';

import { useState } from 'react';
import { brl, parseBrlCents } from '@/lib/money';

export function MoneyInput({
  name,
  required,
  placeholder = brl(0),
  initialCents = 0,
  value,
  onValueChange,
}: {
  name: string;
  required?: boolean;
  placeholder?: string;
  initialCents?: number;
  value?: string;
  onValueChange?: (value: string) => void;
}) {
  const [text, setText] = useState(initialCents ? brl(initialCents) : '');
  const update = onValueChange ?? setText;

  return <input
    name={name}
    value={value ?? text}
    onChange={event => {
      const digits = event.target.value.replace(/\D/g, '');
      const cents = Number(digits);
      if (Number.isSafeInteger(cents)) update(digits ? brl(cents) : '');
    }}
    onPaste={event => {
      const { selectionStart, selectionEnd, value: current } = event.currentTarget;
      if (selectionStart !== 0 || selectionEnd !== current.length) return;
      event.preventDefault();
      const cents = parseBrlCents(event.clipboardData.getData('text'));
      if (cents) update(brl(cents));
    }}
    inputMode="numeric"
    placeholder={placeholder}
    required={required}
  />;
}
