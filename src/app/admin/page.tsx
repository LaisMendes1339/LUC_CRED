'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Dashboard } from '@/components/dashboard';
import { getSupabaseBrowserClient } from '@/lib/supabase-browser';

type DashboardData = {
  customers: any[];
  loans: any[];
  installments: any[];
  payments: any[];
  vehicleSales: any[];
  vehicles: any[];
  vehicleInstallments: any[];
  vehiclePayments: any[];
};

export default function AdminPage() {
  const router = useRouter();
  const [data, setData] = useState<DashboardData>({ customers: [], loans: [], installments: [], payments: [], vehicleSales: [], vehicles: [], vehicleInstallments: [], vehiclePayments: [] });
  const [email, setEmail] = useState('Acesso por código');
  const [loadError, setLoadError] = useState(false);
  const [vehicleLoadError, setVehicleLoadError] = useState(false);
  const [ready, setReady] = useState(false);

  const refreshData = useCallback(async (isActive: () => boolean = () => true) => {
      try {
        const db = getSupabaseBrowserClient();
        const { data: { session }, error: sessionError } = await db.auth.getSession();
        if (sessionError || !session) {
          if (isActive()) router.replace('/login');
          return;
        }
        const { data: staff, error: staffError } = await db.from('staff_users').select('active').eq('user_id', session.user.id).maybeSingle();
        if (staffError || !staff?.active) {
          await db.auth.signOut();
          if (isActive()) router.replace('/login?error=access');
          return;
        }
        const [customers, loans, installments, payments, vehicles, vehicleSales, vehicleInstallments, vehiclePayments] = await Promise.all([
          db.from('customers').select('id,full_name,cpf,address,phone,created_at').order('full_name'),
          db.from('loans').select('id,customer_id,principal_cents,lent_on,interest_rate,interest_mode,payment_frequency,installment_count,first_due_on,agreed_total_cents,notes,status').order('created_at', { ascending: false }),
          db.from('installments').select('id,loan_id,installment_number,due_on,amount_cents,paid_cents,collection_status').order('due_on'),
          db.from('payments').select('id,loan_id,received_on,amount_cents,note').order('received_on', { ascending: false }),
          db.from('vehicles').select('id,vehicle_type,model,model_year,purchased_on,purchase_price_cents,plate,notes,status,created_at').order('created_at', { ascending: false }),
          db.from('vehicle_sales').select('id,inventory_vehicle_id,vehicle_type,model,model_year,purchased_on,purchase_price_cents,sold_on,sale_price_cents,interest_rate,interest_mode,payment_frequency,installment_count,first_due_on,agreed_total_cents,notes,status').order('created_at', { ascending: false }),
          db.from('vehicle_installments').select('id,vehicle_sale_id,installment_number,due_on,amount_cents,paid_cents,collection_status').order('due_on'),
          db.from('vehicle_payments').select('id,vehicle_sale_id,received_on,amount_cents,note').order('received_on', { ascending: false }),
        ]);
        if (!isActive()) return;
        setEmail(session.user.email ?? 'Acesso por código');
        const queryErrors = [
          ['customers', customers.error],
          ['loans', loans.error],
          ['installments', installments.error],
          ['payments', payments.error],
          ['vehicles', vehicles.error],
          ['vehicle_sales', vehicleSales.error],
          ['vehicle_installments', vehicleInstallments.error],
          ['vehicle_payments', vehiclePayments.error],
        ] as const;
        const failedQueries = queryErrors.flatMap(([table, error]) => error ? [{ table, code: error.code, message: error.message }] : []);
        if (failedQueries.length) console.error('Luc Cred: consultas do painel falharam', failedQueries);
        setLoadError([customers.error, loans.error, installments.error, payments.error].some(Boolean));
        setVehicleLoadError([vehicles.error, vehicleSales.error, vehicleInstallments.error, vehiclePayments.error].some(Boolean));
        setData({ customers: customers.data ?? [], loans: loans.data ?? [], installments: installments.data ?? [], payments: payments.data ?? [], vehicles: vehicles.data ?? [], vehicleSales: vehicleSales.data ?? [], vehicleInstallments: vehicleInstallments.data ?? [], vehiclePayments: vehiclePayments.data ?? [] });
      } catch (error) {
        console.error('Luc Cred: erro ao carregar painel', error);
        if (isActive()) setLoadError(true);
      } finally {
        if (isActive()) setReady(true);
      }
  }, [router]);

  useEffect(() => {
    let active = true;
    void refreshData(() => active);
    return () => { active = false; };
  }, [refreshData]);

  if (!ready) return <main className="loading-screen" aria-busy="true" aria-label="Carregando dados"><span className="loading-spinner" aria-hidden="true" /></main>;

  const query = typeof window === 'undefined' ? new URLSearchParams() : new URLSearchParams(window.location.search);
  return <Dashboard
    {...data}
    email={email}
    loadError={loadError}
    vehicleLoadError={vehicleLoadError}
    onDataChange={() => refreshData()}
    initialModal={query.get('modal') === 'settings' ? 'settings' : ''}
  />;
}
