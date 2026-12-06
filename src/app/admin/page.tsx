'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Dashboard, type DashboardData } from '@/components/dashboard';
import { getSupabaseBrowserClient } from '@/lib/supabase-browser';

const emptyData: DashboardData = {
  customers: [], loans: [], installments: [], payments: [],
  vehicles: [], vehicleSales: [], vehicleInstallments: [], vehiclePayments: [],
};

export default function AdminPage() {
  const router = useRouter();
  const [data, setData] = useState(emptyData);
  const [email, setEmail] = useState('Acesso por código');
  const [loadError, setLoadError] = useState(false);
  const [ready, setReady] = useState(false);
  const latestRequest = useRef(0);
  const invalidateRequest = useCallback(() => { latestRequest.current++; }, []);

  const refreshData = useCallback(async () => {
    const request = ++latestRequest.current;
    try {
      const db = getSupabaseBrowserClient();
      const { data: { session }, error: sessionError } = await db.auth.getSession();
      if (latestRequest.current !== request) return;
      if (sessionError) throw sessionError;
      if (!session) {
        setData(emptyData);
        router.replace('/login');
        return;
      }

      const { data: snapshot, error } = await db.rpc('luc_cred_dashboard');
      if (latestRequest.current !== request) return;
      if (error) throw error;
      if (!snapshot) {
        setData(emptyData);
        router.replace('/login?error=access');
        return;
      }

      setEmail(session.user.email ?? 'Acesso por código');
      setData(snapshot);
      setLoadError(false);
    } catch (error) {
      if (latestRequest.current !== request) return;
      console.error('Luc Cred: erro ao carregar painel', error);
      setLoadError(true);
    } finally {
      if (latestRequest.current === request) setReady(true);
    }
  }, [router]);

  useEffect(() => {
    const initialLoad = window.setTimeout(() => void refreshData(), 0);
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void refreshData();
    };
    const interval = window.setInterval(refreshWhenVisible, 15_000);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    window.addEventListener('online', refreshWhenVisible);
    return () => {
      invalidateRequest();
      window.clearTimeout(initialLoad);
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
      window.removeEventListener('online', refreshWhenVisible);
    };
  }, [invalidateRequest, refreshData]);

  if (!ready) return <main className="loading-screen" aria-busy="true" aria-label="Carregando dados"><span className="loading-spinner" aria-hidden="true" /></main>;

  const query = typeof window === 'undefined' ? new URLSearchParams() : new URLSearchParams(window.location.search);
  return <Dashboard
    {...data}
    email={email}
    loadError={loadError}
    onDataChange={refreshData}
    initialModal={query.get('modal') === 'settings' ? 'settings' : ''}
  />;
}
