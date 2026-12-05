'use server';
import { z } from 'zod';
import { redirect } from 'next/navigation';
import { authClient } from '@/lib/supabase';

export async function login(form: FormData) {
  const parsed = z.object({ code: z.string().regex(/^\d{4,12}$/) }).safeParse(Object.fromEntries(form));
  if (!parsed.success) redirect('/login?error=code');

  let db: Awaited<ReturnType<typeof authClient>>;
  try {
    db = await authClient();
  } catch (error) {
    console.error('Luc Cred: falha ao iniciar cliente Supabase', error);
    redirect('/login?error=config');
  }

  const { data: { session }, error: sessionError } = await db.auth.getSession();
  if (sessionError) {
    console.error('Luc Cred: falha ao ler sessão Supabase', sessionError);
    redirect('/login?error=config');
  }

  if (!session) {
    try {
      const { error } = await db.auth.signInAnonymously();
      if (error) {
        console.error('Luc Cred: falha no login anônimo', { status: error.status, code: error.code, message: error.message });
        redirect('/login?error=config');
      }
    } catch (error) {
      console.error('Luc Cred: exceção no login anônimo', error);
      redirect('/login?error=config');
    }
  }

  let verified = false;
  try {
    const { data, error } = await db.rpc('verify_access_code', { p_code: parsed.data.code });
    if (error) {
      console.error('Luc Cred: falha ao validar código no banco', { code: error.code, message: error.message, details: error.details, hint: error.hint });
      redirect('/login?error=config');
    }
    verified = data === true;
  } catch (error) {
    console.error('Luc Cred: exceção ao validar código no banco', error);
    redirect('/login?error=config');
  }
  if (!verified) redirect('/login?error=code');
  redirect('/admin');
}

export async function logout() {
  const db = await authClient();
  await db.auth.signOut();
  redirect('/login');
}
