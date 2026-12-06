'use client';

import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowRight, Eye, EyeOff } from 'lucide-react';
import { getSupabaseBrowserClient } from '@/lib/supabase-browser';

const REMEMBERED_CODE_KEY = 'luc-cred-access-code';
const validCode = (value: string) => /^\d{4,12}$/.test(value);

export function LoginForm() {
  const [code, setCode] = useState('');
  const [showCode, setShowCode] = useState(false);
  const [rememberCode, setRememberCode] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const restore = window.setTimeout(() => {
      const saved = window.localStorage.getItem(REMEMBERED_CODE_KEY);
      if (saved && validCode(saved)) {
        setCode(saved);
        setRememberCode(true);
      }
    }, 0);
    return () => window.clearTimeout(restore);
  }, []);

  function toggleRemember(value: boolean) {
    setRememberCode(value);
    if (!value) window.localStorage.removeItem(REMEMBERED_CODE_KEY);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage('');
    setPending(true);
    if (rememberCode && validCode(code)) window.localStorage.setItem(REMEMBERED_CODE_KEY, code);
    else window.localStorage.removeItem(REMEMBERED_CODE_KEY);

    try {
      const db = getSupabaseBrowserClient();
      const { data: { session }, error: sessionError } = await db.auth.getSession();
      if (sessionError) throw sessionError;
      if (!session) {
        const { error } = await db.auth.signInAnonymously();
        if (error) throw error;
      }
      const { data, error } = await db.rpc('verify_access_code', { p_code: code });
      if (error) throw error;
      if (data !== true) {
        setErrorMessage('Código inválido ou acesso temporariamente bloqueado.');
        return;
      }
      // Start a fresh navigation with the session cookie saved by Supabase.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign('/admin');
    } catch (error) {
      console.error('Luc Cred: falha de autenticação pelo navegador', error);
      setErrorMessage('Não foi possível conectar ao Supabase. Confira a conexão e tente novamente.');
    } finally {
      setPending(false);
    }
  }

  return <form className="stack" onSubmit={submit}>
    {errorMessage && <p className="alert" role="alert">{errorMessage}</p>}
    <label className="login-code-label">Código de acesso
      <span className="login-code-field">
        <input name="code" type={showCode ? 'text' : 'password'} inputMode="numeric" pattern="[0-9]{4,12}" minLength={4} maxLength={12} autoComplete="off" autoFocus required placeholder="••••" value={code} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 12))}/>
        <button type="button" className="code-visibility" aria-label={showCode ? 'Ocultar código' : 'Mostrar código'} title={showCode ? 'Ocultar código' : 'Mostrar código'} onClick={() => setShowCode(value => !value)}>{showCode ? <EyeOff size={17}/> : <Eye size={17}/>}</button>
      </span>
    </label>
    <label className="remember-code"><input type="checkbox" checked={rememberCode} onChange={event => toggleRemember(event.target.checked)}/><span>Lembrar neste navegador</span></label>
    <button className="button primary" disabled={pending}>{pending ? 'Conectando…' : 'Acessar painel'} {!pending && <ArrowRight size={17}/>}</button>
  </form>;
}
