import { KeyRound, ShieldCheck, WalletCards } from 'lucide-react';
import { LoginForm } from '@/components/login-form';

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const message = error === 'config'
    ? 'Não foi possível conectar ao serviço.'
    : error
      ? 'Código inválido ou acesso temporariamente bloqueado.'
      : '';

  return <main className="login-shell">
    <div className="login-grid" aria-hidden="true" />
    <div className="login-layout">
      <section className="login-showcase">
        <div className="login-brand"><div className="brand-mark"><WalletCards size={23}/></div><span className="brand-name">luc<span>cred</span></span></div>
        <div className="login-message"><span className="login-kicker"><i/> GESTÃO FINANCEIRA</span><h1>Clareza para<br/><em>decidir melhor.</em></h1><p>Sua carteira, sempre sob controle.</p></div>
        <div className="login-orbit" aria-hidden="true"><span className="orbit-ring orbit-ring-one"/><span className="orbit-ring orbit-ring-two"/><span className="orbit-core"><WalletCards size={35}/></span><span className="orbit-spark spark-one"/><span className="orbit-spark spark-two"/><span className="orbit-line line-one"/><span className="orbit-line line-two"/></div>
        <div className="login-footnote"><ShieldCheck size={16}/><span>AMBIENTE PROTEGIDO</span></div>
      </section>

      <section className="login-panel">
        <div className="login-card">
          <div className="login-card-icon"><KeyRound size={19}/></div>
          <span className="eyebrow">ACESSO SEGURO</span>
          <h2>Entrar</h2>
          <p className="login-description">Digite seu código de acesso.</p>
          {message && <p className="alert" role="alert">{message}</p>}
          <LoginForm/>
          <div className="login-card-footer"><ShieldCheck size={15}/><span>Conexão protegida</span><i/></div>
        </div>
        <footer>Luc Cred <span>·</span> Controle financeiro</footer>
      </section>
    </div>
  </main>;
}
