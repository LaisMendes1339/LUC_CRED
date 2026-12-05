'use client';

import { CarFront } from 'lucide-react';
import { createVehicleInventory, updateVehicleInventory } from '@/lib/client-actions';

type InventoryVehicle = { id:string;vehicle_type:'car'|'motorcycle';model:string;model_year:number;purchased_on:string;purchase_price_cents:number;plate:string;notes:string };

const today = () => new Date().toLocaleDateString('en-CA');

export function VehicleInventoryForm({ vehicle,onCancel }: { vehicle?:InventoryVehicle;onCancel: () => void }) {
  return <form action={vehicle?updateVehicleInventory:createVehicleInventory} className="form-grid">
    {vehicle&&<input type="hidden" name="id" value={vehicle.id}/>}
    <label>Tipo<select name="vehicle_type" defaultValue={vehicle?.vehicle_type??'car'}><option value="car">Automóvel</option><option value="motorcycle">Motocicleta</option></select></label>
    <label>Modelo<input name="model" defaultValue={vehicle?.model} minLength={2} maxLength={140} placeholder="Ex.: Honda Civic EXL" required /></label>
    <label>Ano modelo<input name="model_year" type="number" min="1886" max="2100" defaultValue={vehicle?.model_year??new Date().getFullYear()} required /></label>
    <label>Placa<input name="plate" defaultValue={vehicle?.plate} maxLength={12} placeholder="ABC1D23" /></label>
    <label>Data da compra<input name="purchased_on" type="date" defaultValue={vehicle?.purchased_on??today()} required /></label>
    <label>Valor de compra<input name="purchase_price" defaultValue={vehicle?(vehicle.purchase_price_cents/100).toLocaleString('pt-BR',{minimumFractionDigits:2}):''} inputMode="decimal" placeholder="45.000,00" required /></label>
    <label className="full">Observações<textarea name="notes" defaultValue={vehicle?.notes} rows={2} maxLength={1000} placeholder="Informações do veículo (opcional)" /></label>
    <div className="modal-actions"><button type="button" className="button secondary" onClick={onCancel}>Cancelar</button><button className="button primary"><CarFront size={16} /> {vehicle?'Salvar alterações':'Salvar no estoque'}</button></div>
  </form>;
}
