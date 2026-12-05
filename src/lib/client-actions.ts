'use client';

import { getSupabaseBrowserClient } from '@/lib/supabase-browser';

const fail = (key: string) => window.location.assign(`/admin?error=${key}`);
const succeed = (key: string) => window.location.assign(`/admin?saved=${key}`);
const money = (value: string) => {
  const raw = value.trim();
  const normalized = raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw;
  const amount = Number(normalized);
  const cents = Math.round(amount * 100);
  return Number.isSafeInteger(cents) && cents > 0 ? cents : 0;
};
const dateValue = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);
const field = (form: FormData, name: string) => String(form.get(name) ?? '').trim();

function validCpf(value: string) {
  if (!/^\d{11}$/.test(value) || /^(\d)\1{10}$/.test(value)) return false;
  const digits = value.split('').map(Number);
  for (let pos = 9; pos < 11; pos++) {
    let sum = 0;
    for (let i = 0; i < pos; i++) sum += digits[i] * (pos + 1 - i);
    if (digits[pos] !== ((sum * 10) % 11) % 10) return false;
  }
  return true;
}

export async function createCustomer(form: FormData) {
  const fullName = field(form, 'full_name');
  const cpf = field(form, 'cpf').replace(/\D/g, '');
  if (fullName.length < 2 || fullName.length > 140 || !validCpf(cpf)) return fail('customer');
  const { error } = await getSupabaseBrowserClient().rpc('create_customer', {
    p_full_name: fullName,
    p_cpf: cpf,
    p_address: field(form, 'address'),
    p_phone: field(form, 'phone'),
  });
  if (error) return fail(error.code === '23505' ? 'cpf' : 'customer');
  succeed('customer');
}

export async function createLoan(form: FormData) {
  const customerId = field(form, 'customer_id');
  const principal = money(field(form, 'principal'));
  const lentOn = field(form, 'lent_on');
  const rate = Number(field(form, 'interest_rate'));
  const mode = field(form, 'interest_mode');
  const frequency = field(form, 'frequency');
  const count = Number(field(form, 'count'));
  const firstDue = field(form, 'first_due_on');
  if (!/^[0-9a-f-]{36}$/i.test(customerId) || !principal || !dateValue(lentOn) || !dateValue(firstDue) || !Number.isFinite(rate) || rate < 0 || rate > 1000 || !['fixed_monthly', 'custom_amount'].includes(mode) || !['weekly', 'fortnightly', 'monthly', 'custom'].includes(frequency) || !Number.isInteger(count) || count < 1 || count > 600) return fail('loan');

  const custom = field(form, 'custom_values').split(/[\n;]+/).map(value => money(value.trim())).filter(Boolean);
  if (custom.length && custom.length !== count) return fail('installments');
  let value = money(field(form, 'installment_value'));
  if (!custom.length && mode === 'fixed_monthly') {
    const months = frequency === 'weekly' ? count / 4.345 : frequency === 'fortnightly' ? count / 2.172 : frequency === 'monthly' ? count : 0;
    value = Math.round((principal * (1 + rate / 100 * months)) / count);
  }
  if (!custom.length && !value) return fail('loan');
  const start = new Date(`${firstDue}T12:00:00`);
  const installments = (custom.length ? custom : Array.from({ length: count }, () => value)).map((amount_cents, i) => {
    const due = new Date(start);
    if (frequency === 'weekly') due.setDate(due.getDate() + i * 7);
    else if (frequency === 'fortnightly') due.setDate(due.getDate() + i * 14);
    else if (frequency === 'monthly') {
      const day = due.getDate();
      due.setDate(1);
      due.setMonth(due.getMonth() + i);
      due.setDate(Math.min(day, new Date(due.getFullYear(), due.getMonth() + 1, 0).getDate()));
    } else due.setDate(due.getDate() + i * 30);
    return { amount_cents, due_on: due.toISOString().slice(0, 10) };
  });
  const { error } = await getSupabaseBrowserClient().rpc('create_loan', {
    p_customer_id: customerId,
    p_principal_cents: principal,
    p_lent_on: lentOn,
    p_interest_rate: rate,
    p_interest_mode: mode,
    p_payment_frequency: frequency,
    p_first_due_on: firstDue,
    p_notes: field(form, 'notes'),
    p_installments: installments,
  });
  if (error) return fail('loan');
  succeed('loan');
}

export async function registerPayment(form: FormData) {
  const loanId = field(form, 'loan_id');
  const receivedOn = field(form, 'received_on');
  const amount = money(field(form, 'amount'));
  if (!/^[0-9a-f-]{36}$/i.test(loanId) || !dateValue(receivedOn) || !amount) return fail('payment');
  const { error } = await getSupabaseBrowserClient().rpc('register_payment', {
    p_loan_id: loanId,
    p_received_on: receivedOn,
    p_amount_cents: amount,
    p_note: field(form, 'note'),
  });
  if (error) return fail(error.message.includes('EXCEEDS') ? 'overpay' : 'payment');
  succeed('payment');
}

export async function changeAccessCode(form: FormData) {
  const currentCode = field(form, 'current_code');
  const newCode = field(form, 'new_code');
  const confirmCode = field(form, 'confirm_code');
  if (!/^\d{4,12}$/.test(currentCode) || !/^\d{4,12}$/.test(newCode) || newCode !== confirmCode) {
    return window.location.assign('/admin?error=code_change&modal=settings');
  }
  const { data, error } = await getSupabaseBrowserClient().rpc('change_access_code', {
    p_current_code: currentCode,
    p_new_code: newCode,
  });
  if (error || data !== true) return window.location.assign('/admin?error=code_change&modal=settings');
  window.location.assign('/admin?saved=code&modal=settings');
}

export async function logout() {
  await getSupabaseBrowserClient().auth.signOut();
  window.location.assign('/login');
}
