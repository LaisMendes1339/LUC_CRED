'use client';

import { useState } from 'react';
import { CarFront } from 'lucide-react';
import { createVehicleSale } from '@/lib/client-actions';

const today = () => new Date().toLocaleDateString('en-CA');
const plusDays = (days: number) => {
  const date = new Date(today() + 'T12:00:00');
  date.setDate(date.getDate() + days);
  return date.toLocaleDateString('en-CA');
};
const digits = (value: string) => value.replace(/\D/g, '');
const moneyText = (value: string) => digits(value) ? (Number(digits(value)) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '';
const parseMoney = (value: string) => {
  const normalized = value.trim().replace(/\./g, '').replace(',', '.');
  const amount = Number(normalized);
  return Number.isSafeInteger(Math.round(amount * 100)) ? Math.round(amount * 100) : 0;
};

function CurrencyField({name,label,required=false,placeholder}:{name:string;label:string;required?:boolean;placeholder:string}) {
  const [value,setValue]=useState('');
  return <label>{label}<input name={name} value={value} onChange={event=>setValue(moneyText(event.target.value))} inputMode="decimal" placeholder={placeholder} required={required}/></label>;
}

export function VehicleForm({onCancel}:{onCancel:()=>void}) {
  const [mode,setMode]=useState('fixed_monthly');
  const [frequency,setFrequency]=useState('monthly');
  const [count,setCount]=useState('12');
  const [rate,setRate]=useState('5');
  const [salePrice,setSalePrice]=useState('');
  const [combinedTotal,setCombinedTotal]=useState('');
  const n=Math.max(1,Number(count)||1);
  const saleCents=parseMoney(salePrice);
  const months=frequency==='weekly'?n/4.345:frequency==='fortnightly'?n/2.172:frequency==='monthly'?n:0;
  const suggested=mode==='fixed_monthly'&&saleCents>0?Math.round(saleCents*(1+(Number(rate)||0)/100*months)/n):0;

  return <form action={createVehicleSale} className="form-grid">
    <label>Tipo de veículo<select name="vehicle_type"><option value="car">Automóvel</option><option value="motorcycle">Motocicleta</option></select></label>
    <label>Modelo<input name="model" required minLength={2} maxLength={140} placeholder="Ex.: Honda Civic EXL"/></label>
    <label>Ano modelo<input name="model_year" type="number" min="1886" max="2100" defaultValue={new Date().getFullYear()} required/></label>
    <label>Data da compra<input name="purchased_on" type="date" defaultValue={today()} required/></label>
    <CurrencyField name="purchase_price" label="Valor de compra" placeholder="45.000,00" required/>
    <label>Data da venda<input name="sold_on" type="date" defaultValue={today()} required/></label>
    <label>Preço de venda<input name="sale_price" value={salePrice} onChange={event=>setSalePrice(moneyText(event.target.value))} inputMode="decimal" placeholder="52.000,00" required/></label>
    <div className="field-divider full"><span>CONDIÇÕES DA VENDA</span></div>
    <fieldset className="choice-group full"><legend>Forma de cobrança</legend>
      <label><input type="radio" name="interest_mode" value="fixed_monthly" checked={mode==='fixed_monthly'} onChange={()=>setMode('fixed_monthly')}/><span><b>Juros mensais</b><small>Calcular pelo prazo e taxa</small></span></label>
      <label><input type="radio" name="interest_mode" value="custom_amount" checked={mode==='custom_amount'} onChange={()=>setMode('custom_amount')}/><span><b>Valor combinado</b><small>Informar total a receber</small></span></label>
    </fieldset>
    {mode==='fixed_monthly'?<label>Juros ao mês (%)<input name="interest_rate" type="number" min="0" max="1000" step="0.01" value={rate} onChange={event=>setRate(event.target.value)}/><small>Cálculo linear sobre o preço de venda.</small></label>:<label>Total combinado<input name="combined_total" value={combinedTotal} onChange={event=>setCombinedTotal(moneyText(event.target.value))} inputMode="decimal" placeholder="58.000,00" required/><small>Dividido igualmente entre as parcelas.</small></label>}
    {mode==='fixed_monthly'?<input type="hidden" name="combined_total" value=""/>:<input type="hidden" name="interest_rate" value="0"/>}
    <label>Periodicidade<select name="frequency" value={frequency} onChange={event=>setFrequency(event.target.value)}><option value="weekly">Semanal</option><option value="fortnightly">Quinzenal</option><option value="monthly">Mensal</option><option value="custom">Personalizada</option></select></label>
    <label>Quantidade de parcelas<input name="count" type="number" min="1" max="600" value={count} onChange={event=>setCount(event.target.value)} required/></label>
    <label>Primeiro vencimento<input name="first_due_on" type="date" defaultValue={plusDays(30)} required/></label>
    {mode==='fixed_monthly'&&<label>Parcela estimada<input value={suggested?(suggested/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}):'Informe preço e prazo'} readOnly/><small>Estimativa linear, ajustada ao prazo escolhido.</small></label>}
    <input type="hidden" name="custom_values" value=""/>
    <label className="full">Observações<textarea name="notes" rows={2} maxLength={1000} placeholder="Placa ou condições da venda (opcional)"/></label>
    <div className="modal-actions"><button type="button" className="button secondary" onClick={onCancel}>Cancelar</button><button className="button primary"><CarFront size={16}/> Registrar venda</button></div>
  </form>;
}
