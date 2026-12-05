'use server';
import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireAdmin } from '@/lib/admin';

const money = (s: string) => { const raw=s.trim(); const normalized=raw.includes(',')?raw.replace(/\./g,'').replace(',','.'):raw; const n=Number(normalized); const cents=Math.round(n*100); return Number.isSafeInteger(cents) && cents > 0 ? cents : 0; };
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
function validCpf(value:string){if(!/^\d{11}$/.test(value)||/^([0-9])\1{10}$/.test(value))return false;const digits=value.split('').map(Number);for(let pos=9;pos<11;pos++){let sum=0;for(let i=0;i<pos;i++)sum+=digits[i]*(pos+1-i);const check=(sum*10)%11%10;if(digits[pos]!==check)return false;}return true;}
function fail(key: string): never { redirect(`/admin?error=${key}`); }

export async function createCustomer(form: FormData) {
  const data = z.object({ full_name:z.string().trim().min(2).max(140), cpf:z.string().transform(v=>v.replace(/\D/g,'' )).refine(validCpf), address:z.string().max(300), phone:z.string().max(30) }).safeParse(Object.fromEntries(form));
  if (!data.success) fail('customer');
  const { db } = await requireAdmin();
  const { error } = await db.rpc('create_customer',{p_full_name:data.data.full_name,p_cpf:data.data.cpf,p_address:data.data.address,p_phone:data.data.phone});
  if (error) fail(error.code === '23505' ? 'cpf' : 'customer');
  revalidatePath('/admin'); redirect('/admin?saved=customer');
}

export async function createLoan(form: FormData) {
  const raw = Object.fromEntries(form);
  const data = z.object({ customer_id:z.string().uuid(), principal:z.string().max(24), lent_on:dateSchema, interest_rate:z.coerce.number().min(0).max(1000), interest_mode:z.enum(['fixed_monthly','custom_amount']), frequency:z.enum(['weekly','fortnightly','monthly','custom']), count:z.coerce.number().int().min(1).max(600), first_due_on:dateSchema, installment_value:z.string().max(24), custom_values:z.string().max(20000), notes:z.string().max(1000) }).safeParse(raw);
  if (!data.success) fail('loan');
  const { db } = await requireAdmin(); const d=data.data; const principal=money(d.principal);
  if (!principal) fail('loan');
  const custom = d.custom_values.split(/[\n;]+/).map(v=>money(v.trim())).filter(Boolean);
  if (custom.length && custom.length !== d.count) fail('installments');
  let value=money(d.installment_value);
  if (!custom.length && d.interest_mode==='fixed_monthly') {
    const months=d.frequency==='weekly'?d.count/4.345:d.frequency==='fortnightly'?d.count/2.172:d.frequency==='monthly'?d.count:0;
    value=Math.round((principal*(1+d.interest_rate/100*months))/d.count);
  }
  if (!custom.length && !value) fail('loan');
  const values=custom.length?custom:Array.from({length:d.count},()=>value);
  const start = new Date(`${d.first_due_on}T12:00:00`);
  const installments=values.map((amount_cents,i)=>{
    const due=new Date(start);
    if(d.frequency==='weekly') due.setDate(due.getDate()+i*7);
    else if(d.frequency==='fortnightly') due.setDate(due.getDate()+i*14);
    else if(d.frequency==='monthly') { const day=due.getDate(); due.setDate(1); due.setMonth(due.getMonth()+i); due.setDate(Math.min(day,new Date(due.getFullYear(),due.getMonth()+1,0).getDate())); }
    else due.setDate(due.getDate()+i*30);
    return { amount_cents, due_on:due.toISOString().slice(0,10) };
  });
  const { error }=await db.rpc('create_loan',{ p_customer_id:d.customer_id,p_principal_cents:principal,p_lent_on:d.lent_on,p_interest_rate:d.interest_rate,p_interest_mode:d.interest_mode,p_payment_frequency:d.frequency,p_first_due_on:d.first_due_on,p_notes:d.notes,p_installments:installments });
  if(error) fail('loan');
  revalidatePath('/admin'); redirect('/admin?saved=loan');
}

export async function registerPayment(form: FormData) {
  const data=z.object({ loan_id:z.string().uuid(), received_on:dateSchema, amount:z.string().max(24), note:z.string().max(500) }).safeParse(Object.fromEntries(form));
  if(!data.success) fail('payment'); const amount=money(data.data.amount); if(!amount) fail('payment');
  const {db}=await requireAdmin();
  const {error}=await db.rpc('register_payment',{p_loan_id:data.data.loan_id,p_received_on:data.data.received_on,p_amount_cents:amount,p_note:data.data.note});
  if(error) fail(error.message.includes('EXCEEDS')?'overpay':'payment');
  revalidatePath('/admin'); redirect('/admin?saved=payment');
}

export async function changeAccessCode(form: FormData) {
  const data = z.object({
    current_code: z.string().regex(/^\d{4,12}$/),
    new_code: z.string().regex(/^\d{4,12}$/),
    confirm_code: z.string().regex(/^\d{4,12}$/),
  }).safeParse(Object.fromEntries(form));
  if (!data.success || data.data.new_code !== data.data.confirm_code) redirect('/admin?error=code_change&modal=settings');
  const { db } = await requireAdmin();
  const { data: changed, error } = await db.rpc('change_access_code', {
    p_current_code: data.data.current_code,
    p_new_code: data.data.new_code,
  });
  if (error || changed !== true) redirect('/admin?error=code_change&modal=settings');
  revalidatePath('/admin'); redirect('/admin?saved=code&modal=settings');
}

