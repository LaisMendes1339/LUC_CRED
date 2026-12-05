import type { Metadata } from 'next';
import './globals.css';
import './luc-theme.css';
export const metadata: Metadata = { title: 'Luc Cred | Controle financeiro', description: 'Gestão simples da carteira de empréstimos Luc Cred.' };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="pt-BR"><body>{children}</body></html>;
}
