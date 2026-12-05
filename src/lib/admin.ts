import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { authClient, configured } from './supabase';

export const requireAdmin = cache(async () => {
  if (!configured()) redirect('/login?error=config');
  const db = await authClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect('/login');
  const { data: member, error } = await db.from('staff_users').select('active').eq('user_id', user.id).single();
  if (error || !member?.active) redirect('/login?error=access');
  return { db, user };
});
