'use client';

import { getSupabaseBrowserClient } from '@/lib/supabase-browser';

import { parseBrlCents as money } from '@/lib/money';
const dateValue = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);
const field = (form: FormData, name: string) => String(form.get(name) ?? '').trim();

function customerFailure(error?: { code?: string; message?: string }): string {
  if (!error) return 'customer';
  console.error('Luc Cred: falha ao salvar cliente', { code: error.code, message: error.message });
  if (error.code === '23505') return 'cpf';
  const message = error.message?.toUpperCase() ?? '';
  if (message.includes('INVALID_CPF')) return 'cpf_invalid';
  if (message.includes('NOT_AUTHORIZED')) return 'access';
  if (message.includes('INVALID_CUSTOMER')) return 'customer';
  return 'customer_save';
}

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
  const phoneDigits = field(form, 'phone').replace(/\D/g, '');
  if (fullName.length < 2 || fullName.length > 140) return 'customer';
  if (!validCpf(cpf)) return 'cpf_invalid';
  if (phoneDigits && !/^\d{10,11}$/.test(phoneDigits)) return 'phone';
  const phone = phoneDigits.length === 11
    ? `(${phoneDigits.slice(0, 2)}) ${phoneDigits.slice(2, 7)}-${phoneDigits.slice(7)}`
    : phoneDigits.length === 10
      ? `(${phoneDigits.slice(0, 2)}) ${phoneDigits.slice(2, 6)}-${phoneDigits.slice(6)}`
      : '';
  const { error } = await getSupabaseBrowserClient().rpc('create_customer', {
    p_full_name: fullName,
    p_cpf: cpf,
    p_address: field(form, 'address'),
    p_phone: phone,
  });
  if (error) return customerFailure(error);
  return null;
}

export async function updateCustomer(form: FormData) {
  const id = field(form, 'id');
  const fullName = field(form, 'full_name');
  const cpf = field(form, 'cpf').replace(/\D/g, '');
  const phoneDigits = field(form, 'phone').replace(/\D/g, '');
  if (!/^[0-9a-f-]{36}$/i.test(id) || fullName.length < 2 || fullName.length > 140) return 'customer';
  if (!validCpf(cpf)) return 'cpf_invalid';
  if (phoneDigits && !/^\d{10,11}$/.test(phoneDigits)) return 'phone';
  const phone = phoneDigits.length === 11 ? `(${phoneDigits.slice(0,2)}) ${phoneDigits.slice(2,7)}-${phoneDigits.slice(7)}` : phoneDigits.length === 10 ? `(${phoneDigits.slice(0,2)}) ${phoneDigits.slice(2,6)}-${phoneDigits.slice(6)}` : '';
  const { error } = await getSupabaseBrowserClient().rpc('update_customer', { p_id:id,p_full_name:fullName,p_cpf:cpf,p_address:field(form,'address'),p_phone:phone });
  if (error) return customerFailure(error);
  return null;
}

export async function updateVehicleInventory(form: FormData) {
  const id=field(form,'id'),vehicleType=field(form,'vehicle_type'),model=field(form,'model'),year=Number(field(form,'model_year'));
  const purchasedOn=field(form,'purchased_on'),purchasePrice=money(field(form,'purchase_price')),plate=field(form,'plate').toUpperCase();
  if(!/^[0-9a-f-]{36}$/i.test(id)||!['car','motorcycle'].includes(vehicleType)||model.length<2||model.length>140||!Number.isInteger(year)||year<1886||year>2100||!dateValue(purchasedOn)||!purchasePrice||plate.length>12)return 'vehicle';
  const {error}=await getSupabaseBrowserClient().rpc('update_vehicle_inventory',{p_vehicle_id:id,p_vehicle_type:vehicleType,p_model:model,p_model_year:year,p_purchased_on:purchasedOn,p_purchase_price_cents:purchasePrice,p_plate:plate,p_notes:field(form,'notes')});
  if(error)return 'vehicle';return null;
}

async function runMutation(rpc:string,args:Record<string,unknown>):Promise<string|null> {
  const {error}=await getSupabaseBrowserClient().rpc(rpc,args);
  if(error){
    console.error(`Luc Cred: falha em ${rpc}`,{code:error.code,message:error.message});
    const message=error.message.toUpperCase();
    if(error.code==='23505')return 'cpf';
    if(message.includes('CUSTOMER_HAS_LOANS'))return 'customer_has_loans';
    if(message.includes('RECEIVABLE_ARCHIVED'))return 'receivable_archived';
    if(message.includes('RECEIVABLE_NOT_ACTIVE'))return 'receivable_closed';
    if(message.includes('RECEIVABLE_BALANCE_CHANGED'))return 'receivable_balance_changed';
    if(message.includes('NOT_AUTHORIZED'))return 'access';
    return 'action';
  }
  return null;
}
function paymentFailure(message: string) {
  if (message.includes('RECEIVABLE_ARCHIVED')) return 'receivable_archived';
  return message.includes('EXCEEDS') ? 'overpay' : 'payment';
}

const validId=(id:string)=>/^[0-9a-f-]{36}$/i.test(id);

export async function closeReceivable(
  form: FormData,
  target: { id: string; kind: 'loan' | 'vehicle'; action: 'cancel' | 'settle'; balance: number },
) {
  const receivedOn = field(form, 'received_on');
  if (target.action === 'settle' && !dateValue(receivedOn)) return 'payment';
  return runMutation('close_receivable', {
    p_id: target.id,
    p_kind: target.kind,
    p_action: target.action,
    p_balance_cents: target.balance,
    p_received_on: target.action === 'settle' ? receivedOn : null,
  });
}
export async function deleteCustomer(id:string){return validId(id)?runMutation('delete_customer',{p_id:id}):'action';}
export async function updateLoanNotes(form:FormData){const id=field(form,'id');return validId(id)?runMutation('update_loan_notes',{p_id:id,p_notes:field(form,'notes')}):'action';}
export async function deleteLoan(id:string){return validId(id)?runMutation('delete_loan',{p_id:id}):'action';}
export async function deleteVehicleInventory(id:string){return validId(id)?runMutation('delete_vehicle_inventory',{p_vehicle_id:id}):'action';}
export async function updateVehicleSaleNotes(form:FormData){const id=field(form,'id');return validId(id)?runMutation('update_vehicle_sale_notes',{p_id:id,p_notes:field(form,'notes')}):'action';}
export async function deleteVehicleSale(id:string){return validId(id)?runMutation('delete_vehicle_sale',{p_id:id}):'action';}
export async function updatePaymentDetails(form:FormData){const id=field(form,'id'),receivedOn=field(form,'received_on');if(!validId(id)||!dateValue(receivedOn))return 'payment';return runMutation('update_payment_details',{p_id:id,p_received_on:receivedOn,p_note:field(form,'note')});}
export async function deletePayment(id:string){return validId(id)?runMutation('delete_payment',{p_id:id}):'action';}
export async function updateVehiclePaymentDetails(form:FormData){const id=field(form,'id'),receivedOn=field(form,'received_on');if(!validId(id)||!dateValue(receivedOn))return 'payment';return runMutation('update_vehicle_payment_details',{p_id:id,p_received_on:receivedOn,p_note:field(form,'note')});}
export async function deleteVehiclePayment(id:string){return validId(id)?runMutation('delete_vehicle_payment',{p_id:id}):'action';}
export async function markInstallmentLate(id:string){return validId(id)?runMutation('mark_installment_late',{p_installment_id:id}):'action';}
export async function markVehicleInstallmentLate(id:string){return validId(id)?runMutation('mark_vehicle_installment_late',{p_installment_id:id}):'action';}
export async function registerInstallmentPayment(form:FormData){
  const installmentId=field(form,'installment_id'),receivedOn=field(form,'received_on'),amount=money(field(form,'amount'));
  if(!validId(installmentId)||!dateValue(receivedOn)||!amount)return 'payment';
  const {error}=await getSupabaseBrowserClient().rpc('register_installment_payment',{p_installment_id:installmentId,p_received_on:receivedOn,p_amount_cents:amount,p_note:field(form,'note')});
  if(error){console.error('Luc Cred: falha ao registrar recebimento da parcela',{code:error.code,message:error.message});return paymentFailure(error.message);}
  return null;
}
export async function registerVehicleInstallmentPayment(form:FormData){
  const installmentId=field(form,'installment_id'),receivedOn=field(form,'received_on'),amount=money(field(form,'amount'));
  if(!validId(installmentId)||!dateValue(receivedOn)||!amount)return 'payment';
  const {error}=await getSupabaseBrowserClient().rpc('register_vehicle_installment_payment',{p_installment_id:installmentId,p_received_on:receivedOn,p_amount_cents:amount,p_note:field(form,'note')});
  if(error){console.error('Luc Cred: falha ao registrar recebimento da parcela de veículo',{code:error.code,message:error.message});return paymentFailure(error.message);}
  return null;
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
  if (!/^[0-9a-f-]{36}$/i.test(customerId) || !principal || !dateValue(lentOn) || !dateValue(firstDue) || !Number.isFinite(rate) || rate < 0 || rate > 1000 || !['fixed_monthly', 'custom_amount'].includes(mode) || !['weekly', 'fortnightly', 'monthly', 'custom'].includes(frequency) || !Number.isInteger(count) || count < 1 || count > 600) return 'loan';

  const custom = form.getAll('custom_values').map(value => money(String(value)));
  if (custom.length && custom.length !== count) return 'installments';
  let value = money(field(form, 'installment_value'));
  if (!custom.length && mode === 'fixed_monthly' && !value) {
    const months = frequency === 'weekly' ? count / 4.345 : frequency === 'fortnightly' ? count / 2.172 : frequency === 'monthly' ? count : 0;
    value = Math.round((principal * (1 + rate / 100 * months)) / count);
  }
  let values = custom;
  if (!custom.length && mode === 'custom_amount') {
    const total = money(field(form, 'combined_total'));
    if (!total || total < count) return 'loan';
    const base = Math.floor(total / count);
    values = Array.from({ length: count }, (_, i) => base + (i < total % count ? 1 : 0));
  }
  if (!values.length) values = Array.from({ length: count }, () => value);
  if (values.some(amount => !amount)) return 'installments';
  const installments = schedule(values, firstDue, frequency);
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
  if (error) return 'loan';
  return null;
}

function schedule(values: number[], firstDue: string, frequency: string) {
  const start = new Date(`${firstDue}T00:00:00Z`);
  return values.map((amount_cents, i) => {
    const due = new Date(start);
    if (frequency === 'weekly') due.setUTCDate(due.getUTCDate() + i * 7);
    else if (frequency === 'fortnightly') due.setUTCDate(due.getUTCDate() + i * 14);
    else if (frequency === 'monthly') {
      const day = due.getUTCDate();
      due.setUTCDate(1);
      due.setUTCMonth(due.getUTCMonth() + i);
      due.setUTCDate(Math.min(day, new Date(Date.UTC(due.getUTCFullYear(), due.getUTCMonth() + 1, 0)).getUTCDate()));
    } else due.setUTCDate(due.getUTCDate() + i * 30);
    return { amount_cents, due_on: due.toISOString().slice(0, 10) };
  });
}

export async function createVehicleInventory(form: FormData) {
  const vehicleType = field(form, 'vehicle_type');
  const model = field(form, 'model');
  const modelYear = Number(field(form, 'model_year'));
  const purchasedOn = field(form, 'purchased_on');
  const purchasePrice = money(field(form, 'purchase_price'));
  const plate = field(form, 'plate').toUpperCase();
  if (!['car', 'motorcycle'].includes(vehicleType) || model.length < 2 || model.length > 140 || !Number.isInteger(modelYear) || modelYear < 1886 || modelYear > 2100 || !dateValue(purchasedOn) || !purchasePrice || plate.length > 12) return 'vehicle';
  const { error } = await getSupabaseBrowserClient().rpc('create_vehicle_inventory', {
    p_vehicle_type: vehicleType,
    p_model: model,
    p_model_year: modelYear,
    p_purchased_on: purchasedOn,
    p_purchase_price_cents: purchasePrice,
    p_plate: plate,
    p_notes: field(form, 'notes'),
  });
  if (error) return 'vehicle';
  return null;
}

export async function createVehicleSale(form: FormData) {
  const vehicleId = field(form, 'vehicle_id');
  const soldOn = field(form, 'sold_on');
  const salePrice = money(field(form, 'sale_price'));
  const rate = Number(field(form, 'interest_rate'));
  const mode = field(form, 'interest_mode');
  const frequency = field(form, 'frequency');
  const count = Number(field(form, 'count'));
  const firstDue = field(form, 'first_due_on');
  if (!/^[0-9a-f-]{36}$/i.test(vehicleId) || !dateValue(soldOn) || !salePrice || !Number.isFinite(rate) || rate < 0 || rate > 1000 || !['fixed_monthly', 'custom_amount'].includes(mode) || !['weekly', 'fortnightly', 'monthly', 'custom'].includes(frequency) || !Number.isInteger(count) || count < 1 || count > 600 || !dateValue(firstDue)) return 'vehicle';

  const custom = form.getAll('custom_values').map(value => money(String(value)));
  if (custom.length && custom.length !== count) return 'installments';
  let values = custom;
  if (!values.length && mode === 'custom_amount') {
    const total = money(field(form, 'combined_total'));
    if (!total || total < count) return 'vehicle';
    const base = Math.floor(total / count);
    values = Array.from({ length: count }, (_, i) => base + (i < total % count ? 1 : 0));
  }
  if (!values.length) {
    const months = frequency === 'weekly' ? count / 4.345 : frequency === 'fortnightly' ? count / 2.172 : frequency === 'monthly' ? count : 0;
    const installment = Math.round((salePrice * (1 + rate / 100 * months)) / count);
    if (!installment) return 'vehicle';
    values = Array.from({ length: count }, () => installment);
  }
  if (values.some(amount => !amount)) return 'installments';

  const { error } = await getSupabaseBrowserClient().rpc('create_vehicle_sale_from_inventory', {
    p_vehicle_id: vehicleId,
    p_sold_on: soldOn,
    p_sale_price_cents: salePrice,
    p_interest_rate: mode === 'fixed_monthly' ? rate : 0,
    p_interest_mode: mode,
    p_payment_frequency: frequency,
    p_first_due_on: firstDue,
    p_notes: field(form, 'notes'),
    p_installments: schedule(values, firstDue, frequency),
  });
  if (error) return 'vehicle';
  return null;
}

export async function registerVehiclePayment(form: FormData) {
  const vehicleSaleId = field(form, 'vehicle_sale_id');
  const receivedOn = field(form, 'received_on');
  const amount = money(field(form, 'amount'));
  if (!/^[0-9a-f-]{36}$/i.test(vehicleSaleId) || !dateValue(receivedOn) || !amount) return 'payment';
  const { error } = await getSupabaseBrowserClient().rpc('register_vehicle_payment', {
    p_vehicle_sale_id: vehicleSaleId,
    p_received_on: receivedOn,
    p_amount_cents: amount,
    p_note: field(form, 'note'),
  });
  if (error) return paymentFailure(error.message);
  return null;
}

export async function registerPayment(form: FormData) {
  const loanId = field(form, 'loan_id');
  const receivedOn = field(form, 'received_on');
  const amount = money(field(form, 'amount'));
  if (!/^[0-9a-f-]{36}$/i.test(loanId) || !dateValue(receivedOn) || !amount) return 'payment';
  const { error } = await getSupabaseBrowserClient().rpc('register_payment', {
    p_loan_id: loanId,
    p_received_on: receivedOn,
    p_amount_cents: amount,
    p_note: field(form, 'note'),
  });
  if (error) return paymentFailure(error.message);
  return null;
}

export async function changeAccessCode(form: FormData) {
  const currentCode = field(form, 'current_code');
  const newCode = field(form, 'new_code');
  const confirmCode = field(form, 'confirm_code');
  if (!/^\d{4,12}$/.test(currentCode) || !/^\d{4,12}$/.test(newCode) || newCode !== confirmCode) {
    return 'code_change';
  }
  const { data, error } = await getSupabaseBrowserClient().rpc('change_access_code', {
    p_current_code: currentCode,
    p_new_code: newCode,
  });
  if (error || data !== true) return 'code_change';
  return null;
}

export async function logout() {
  await getSupabaseBrowserClient().auth.signOut();
  // Discard authenticated application state after signing out.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign('/login');
}
