'use client';

import { useState } from 'react';
import { FilePlus2 } from 'lucide-react';

type CustomerOption={id:string;full_name:string;cpf:string};
const today=()=>new Date().toLocaleDateString('en-CA');
const plusDays=(days:number)=>{const date=new Date(today()+'T12:00:00');date.setDate(date.getDate()+days);return date.toLocaleDateString('en-CA')};
const digits=(value:string)=>value.replace(/\D/g,'');
const moneyText=(value:string)=>digits(value)?(Number(digits(value))/100).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}):'';
const parseMoney=(value:string)=>{const amount=Number(value.trim().replace(/\./g,'').replace(',','.'));return Number.isFinite(amount)?amount:0};
const cpf=(value:string)=>{const d=digits(value);return d.replace(/^(\d{3})(\d)/,'$1.$2').replace(/^(\d{3}\.\d{3})(\d)/,'$1.$2').replace(/^(\d{3}\.\d{3}\.\d{3})(\d{1,2})$/,'$1-$2')};

function MoneyField({name,value,onChange,required=false,placeholder='0,00'}:{name:string;value:string;onChange:(value:string)=>void;required?:boolean;placeholder?:string}){
  return <input name={name} value={value} onChange={event=>onChange(moneyText(event.target.value))} inputMode="decimal" placeholder={placeholder} required={required}/>;
}

export function LoanForm({customers,onCancel,onSubmit}:{customers:CustomerOption[];onCancel:()=>void;onSubmit:(event:React.FormEvent<HTMLFormElement>)=>void}){
  const [mode,setMode]=useState('fixed_monthly');
  const [frequency,setFrequency]=useState('monthly');
  const [count,setCount]=useState('12');
  const [rate,setRate]=useState('10');
  const [principal,setPrincipal]=useState('');
  const [installment,setInstallment]=useState('');
  const [combinedTotal,setCombinedTotal]=useState('');
  const [custom,setCustom]=useState(false);
  const n=Math.max(1,Number(count)||1);
  const principalCents=Math.round(parseMoney(principal)*100);
  const months=frequency==='weekly'?n/4.345:frequency==='fortnightly'?n/2.172:frequency==='monthly'?n:0;
  const suggested=mode==='fixed_monthly'&&principalCents>0?Math.round(principalCents*(1+(Number(rate)||0)/100*months)/n):0;
  const suggestedValue=suggested.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});

  return <form onSubmit={onSubmit} className="form-grid loan-form">
    <label className="full">Cliente
      <select name="customer_id" required defaultValue=""><option value="" disabled>Selecione um cliente</option>{customers.map(customer=><option key={customer.id} value={customer.id}>{customer.full_name} · {cpf(customer.cpf)}</option>)}</select>
      {!customers.length&&<small className="field-warning">Cadastre um cliente antes de criar o empréstimo.</small>}
    </label>
    <label>Valor emprestado<MoneyField name="principal" value={principal} onChange={setPrincipal} required placeholder="10.000,00"/></label>
    <label>Data do empréstimo<input name="lent_on" type="date" defaultValue={today()} required/></label>
    <div className="field-divider full"><span>CONDIÇÕES DO ACORDO</span></div>
    <fieldset className="choice-group full"><legend>Definição das parcelas</legend>
      <label><input type="radio" name="interest_mode" value="fixed_monthly" checked={mode==='fixed_monthly'} onChange={()=>setMode('fixed_monthly')}/><span><b>Juros mensais</b><small>Calcular pelo prazo e taxa</small></span></label>
      <label><input type="radio" name="interest_mode" value="custom_amount" checked={mode==='custom_amount'} onChange={()=>setMode('custom_amount')}/><span><b>Valor combinado</b><small>Definir o total do acordo</small></span></label>
    </fieldset>
    {mode==='fixed_monthly'?<label>Juros ao mês (%)<input name="interest_rate" type="number" min="0" max="1000" step="0.01" value={rate} onChange={event=>setRate(event.target.value)}/><small>Cálculo linear ajustado ao prazo.</small></label>:<label>Total combinado<MoneyField name="combined_total" value={combinedTotal} onChange={setCombinedTotal} required placeholder="12.500,00"/><small>O total será dividido igualmente pelas parcelas.</small></label>}
    {mode==='custom_amount'&&<input type="hidden" name="interest_rate" value="0"/>}
    <label>Periodicidade<select name="frequency" value={frequency} onChange={event=>setFrequency(event.target.value)}><option value="weekly">Semanal</option><option value="fortnightly">Quinzenal</option><option value="monthly">Mensal</option><option value="custom">Personalizada</option></select></label>
    <label>Quantidade de parcelas<input name="count" type="number" min="1" max="600" value={count} onChange={event=>setCount(event.target.value)} required/></label>
    <label>Primeiro vencimento<input name="first_due_on" type="date" defaultValue={plusDays(7)} required/></label>
    {mode==='fixed_monthly'&&<label>Valor por parcela<MoneyField name="installment_value" value={installment||(suggested?moneyText(String(suggested)):'')} onChange={setInstallment} placeholder="Calculado pela taxa"/><small>Estimativa: {suggested?('R$ '+suggestedValue):'—'}. Pode ser ajustada.</small></label>}
    {mode==='fixed_monthly'?<>
      <div className="custom-toggle full"><label><input type="checkbox" checked={custom} onChange={event=>setCustom(event.target.checked)}/> Definir valores diferentes por parcela</label></div>
      {custom?<label className="full">Valores das parcelas, um por linha<textarea name="custom_values" rows={Math.min(n,8)} placeholder={'250,00\n300,00\n250,00'} required/><small>Informe exatamente {n} valores.</small></label>:<input type="hidden" name="custom_values" value=""/>}
      <input type="hidden" name="combined_total" value=""/>
    </>:<><input type="hidden" name="custom_values" value=""/><input type="hidden" name="installment_value" value="0"/></>}
    <label className="full">Observações<textarea name="notes" rows={2} placeholder="Informações adicionais (opcional)" maxLength={1000}/></label>
    <div className="modal-actions"><button type="button" className="button secondary" onClick={onCancel}>Cancelar</button><button className="button primary" disabled={!customers.length}><FilePlus2 size={16}/> Criar empréstimo</button></div>
  </form>;
}
