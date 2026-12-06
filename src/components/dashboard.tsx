'use client';
import { useEffect, useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Bell, CalendarDays, CarFront, Check, ChevronLeft, ChevronRight, CircleDollarSign, Clock3, Eye, FilePlus2, LayoutDashboard, LogOut, Menu, Pencil, Search, Settings, ShieldCheck, Trash2, UserRoundPlus, Users, WalletCards, X } from 'lucide-react';
import { changeAccessCode, closeReceivable, createCustomer, createLoan, createVehicleInventory, createVehicleSale, deleteCustomer, deleteLoan, deletePayment, deleteVehicleInventory, deleteVehiclePayment, deleteVehicleSale, logout, markInstallmentLate, markVehicleInstallmentLate, registerInstallmentPayment, registerPayment, registerVehicleInstallmentPayment, registerVehiclePayment, updateCustomer, updateLoanNotes, updatePaymentDetails, updateVehicleInventory, updateVehiclePaymentDetails, updateVehicleSaleNotes } from '@/lib/client-actions';
import { VehicleForm } from '@/components/vehicle-form';
import { VehicleInventoryForm } from '@/components/vehicle-inventory-form';
import { LoanForm as LoanFormView } from '@/components/loan-form';
import { MoneyInput } from '@/components/money-input';
import { brl } from '@/lib/money';

type Customer={id:string;full_name:string;cpf:string;address:string;phone:string;created_at:string};
type Loan={archived_at:string|null;id:string;customer_id:string;principal_cents:number;lent_on:string;interest_rate:number;interest_mode:string;payment_frequency:string;installment_count:number;first_due_on:string;agreed_total_cents:number;notes:string;status:string};
type Installment={id:string;loan_id:string;installment_number:number;due_on:string;amount_cents:number;paid_cents:number;collection_status?:string};
type Payment={id:string;loan_id:string;received_on:string;amount_cents:number;note:string};
type VehicleSale={archived_at:string|null;id:string;vehicle_type:'car'|'motorcycle';model:string;model_year:number;purchased_on:string;purchase_price_cents:number;sold_on:string;sale_price_cents:number;interest_rate:number;interest_mode:string;payment_frequency:string;installment_count:number;first_due_on:string;agreed_total_cents:number;notes:string;status:string};
type Vehicle={archived_at:string|null;id:string;vehicle_type:'car'|'motorcycle';model:string;model_year:number;purchased_on:string;purchase_price_cents:number;plate:string;notes:string;status:string};
type VehicleInstallment={id:string;vehicle_sale_id:string;installment_number:number;due_on:string;amount_cents:number;paid_cents:number;collection_status?:string};
type VehiclePayment={id:string;vehicle_sale_id:string;received_on:string;amount_cents:number;note:string};
type CollectionItem={customerId?:string;id:string;parentId:string;kind:'loan'|'vehicle';due_on:string;amount_cents:number;paid_cents:number;collection_status:string;label:string;installment_number:number};
type CloseAction = 'cancel' | 'settle';
type ClosingTarget = { id: string; kind: 'loan' | 'vehicle'; action: CloseAction; balance: number; label: string };
type Receipt = { customerId?: string; id: string; parentId: string; kind: 'loan' | 'vehicle'; received_on: string; amount_cents: number; note: string; label: string; contractCents: number };
export type DashboardData = {
  customers: Customer[]; loans: Loan[]; installments: Installment[]; payments: Payment[];
  vehicles: Vehicle[]; vehicleSales: VehicleSale[]; vehicleInstallments: VehicleInstallment[]; vehiclePayments: VehiclePayment[];
};
type FormAction=(form:FormData)=>Promise<string|null>;
const date=(s:string)=>new Intl.DateTimeFormat('pt-BR',{day:'2-digit',month:'short',year:'numeric'}).format(new Date(`${s}T12:00:00`));
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const digits=(s:string)=>s.replace(/\D/g,'');
const masksCpf=(s:string)=>{const d=digits(s).slice(0,11);return d.replace(/^(\d{3})(\d)/,'$1.$2').replace(/^(\d{3}\.\d{3})(\d)/,'$1.$2').replace(/^(\d{3}\.\d{3}\.\d{3})(\d{1,2})$/,'$1-$2')};
const masksPhone=(s:string)=>{const d=digits(s).slice(0,11);if(d.length<=2)return d;const localLength=d.length>10?5:4;const local=d.slice(2,2+localLength);const suffix=d.slice(2+localLength,11);return `(${d.slice(0,2)}) ${local}${suffix?`-${suffix}`:''}`};

export function Dashboard({customers,loans,installments,payments,vehicles,vehicleSales,vehicleInstallments,vehiclePayments,email,loadError,onDataChange,initialModal}: DashboardData & { email: string; loadError: boolean; onDataChange: () => Promise<void>; initialModal: string }) {
  const [tab,setTab]=useState('Visão geral'); const [search,setSearch]=useState(''); const [customerId,setCustomerId]=useState(''); const [loanId,setLoanId]=useState(''); const [vehicleId,setVehicleId]=useState(''); const [paymentId,setPaymentId]=useState(''); const [paymentKind,setPaymentKind]=useState<'loan'|'vehicle'>('loan'); const [collectionItem,setCollectionItem]=useState<CollectionItem|null>(null); const [collectionAmount,setCollectionAmount]=useState(0); const [calendarMonth,setCalendarMonth]=useState(()=>today().slice(0,7)); const [calendarDay,setCalendarDay]=useState(today()); const [editingCustomer,setEditingCustomer]=useState<Customer|null>(null); const [editingVehicle,setEditingVehicle]=useState<Vehicle|null>(null); const [editingLoan,setEditingLoan]=useState<Loan|null>(null); const [editingSale,setEditingSale]=useState<VehicleSale|null>(null); const [modal,setModalState]=useState(initialModal); const [drawer,setDrawer]=useState(''); const [mobile,setMobile]=useState(false); const [notifications,setNotifications]=useState(false); const [feedback,setFeedback]=useState<{type:'error'|'success';key:string}|null>(null); const [busy,setBusy]=useState(false);
  const [closingTarget, setClosingTarget] = useState<ClosingTarget | null>(null);
  const [receiptCustomer, setReceiptCustomer] = useState('');
  const setModal=(next:string)=>{if(next)setFeedback(null);setModalState(next)};
  const error=feedback?.type==='error'?feedback.key:'';
  const saved=feedback?.type==='success'?feedback.key:'';
  async function submitForm(event:React.FormEvent<HTMLFormElement>,action:FormAction,successKey:string){
    event.preventDefault();
    if(busy)return;
    const form=new FormData(event.currentTarget);
    setBusy(true);setFeedback(null);
    try{
      const result=await action(form);
      if(result){setFeedback({type:'error',key:result});return;}
      await onDataChange();
      setFeedback({type:'success',key:successKey});
      setModal('');
    }catch(cause){console.error('Luc Cred: falha ao concluir operação',cause);setFeedback({type:'error',key:'action'});}
    finally{setBusy(false);}
  }
  async function runRowAction(action:()=>Promise<string|null>,successKey:string){
    if(busy)return;
    setBusy(true);setFeedback(null);
    try{
      const result=await action();
      if(result){setFeedback({type:'error',key:result});return;}
      await onDataChange();
      setFeedback({type:'success',key:successKey});
    }catch(cause){console.error('Luc Cred: falha ao concluir operação',cause);setFeedback({type:'error',key:'action'});}
    finally{setBusy(false);}
  }
  const names=useMemo(()=>Object.fromEntries(customers.map(c=>[c.id,c.full_name])),[customers]);
  const loansById=useMemo(()=>Object.fromEntries(loans.map(loan=>[loan.id,loan])),[loans]);
  const visibleLoans = useMemo(() => loans.filter(loan => !loan.archived_at), [loans]);
  const visibleVehicles = useMemo(() => vehicles.filter(vehicle => !vehicle.archived_at), [vehicles]);
  const visibleVehicleSales = vehicleSales.filter(sale => !sale.archived_at);
  const salesById=useMemo(()=>Object.fromEntries(vehicleSales.map(sale=>[sale.id,sale])),[vehicleSales]);
  const loansByCustomer=useMemo(()=>groupBy(visibleLoans,loan=>loan.customer_id),[visibleLoans]);
  const day = today();
  const collectionItems=useMemo<CollectionItem[]>(()=>[
    ...installments.filter(i => loansById[i.loan_id]?.status !== 'cancelled' && !loansById[i.loan_id]?.archived_at).map(i=>({customerId:loansById[i.loan_id]?.customer_id,id:i.id,parentId:i.loan_id,kind:'loan' as const,due_on:i.due_on,amount_cents:i.amount_cents,paid_cents:i.paid_cents,collection_status:i.paid_cents>=i.amount_cents?'paid':i.paid_cents>0?'partial':i.collection_status==='late'||i.due_on<day?'late':'scheduled',label:names[loansById[i.loan_id]?.customer_id??'']??'Cliente',installment_number:i.installment_number})),
    ...vehicleInstallments.filter(i => salesById[i.vehicle_sale_id]?.status !== 'cancelled' && !salesById[i.vehicle_sale_id]?.archived_at).map(i=>({id:i.id,parentId:i.vehicle_sale_id,kind:'vehicle' as const,due_on:i.due_on,amount_cents:i.amount_cents,paid_cents:i.paid_cents,collection_status:i.paid_cents>=i.amount_cents?'paid':i.paid_cents>0?'partial':i.collection_status==='late'||i.due_on<day?'late':'scheduled',label:salesById[i.vehicle_sale_id]?.model??'Veículo',installment_number:i.installment_number})),
  ].sort((a,b)=>a.due_on.localeCompare(b.due_on)||a.label.localeCompare(b.label)),[installments,vehicleInstallments,names,loansById,salesById,day]);
  const receipts = useMemo<Receipt[]>(() => [
    ...payments.map(p => ({ ...p, customerId: loansById[p.loan_id]?.customer_id, parentId: p.loan_id, kind: 'loan' as const,
      label: names[loansById[p.loan_id]?.customer_id ?? ''] ?? 'Cliente', contractCents: loansById[p.loan_id]?.principal_cents ?? 0 })),
    ...vehiclePayments.map(p => ({ ...p, parentId: p.vehicle_sale_id, kind: 'vehicle' as const,
      label: salesById[p.vehicle_sale_id]?.model ?? 'Veículo', contractCents: salesById[p.vehicle_sale_id]?.sale_price_cents ?? 0 })),
  ].sort((a, b) => b.received_on.localeCompare(a.received_on)), [payments, vehiclePayments, names, loansById, salesById]);
  const paidByLoan=useMemo(()=>payments.reduce<Record<string,number>>((totals,payment)=>{totals[payment.loan_id]=(totals[payment.loan_id]??0)+payment.amount_cents;return totals},{}),[payments]);
  const installmentsByLoan=useMemo(()=>groupBy(installments,i=>i.loan_id),[installments]);
  const installmentsBySale=useMemo(()=>groupBy(vehicleInstallments,i=>i.vehicle_sale_id),[vehicleInstallments]);
  const loanBalance=useMemo(()=>Object.fromEntries(loans.map(l=>[l.id,receivableBalance(l.status, installmentsByLoan[l.id] ?? [])])),[loans,installmentsByLoan]);
  const customerBalance=useMemo(()=>Object.fromEntries(customers.map(c=>[c.id,(loansByCustomer[c.id]??[]).reduce((sum,l)=>sum+(loanBalance[l.id]??0),0)])),[customers,loansByCustomer,loanBalance]);
  useEffect(()=>{const onKeyDown=(event:KeyboardEvent)=>{if(event.key!=='Escape')return;if(modal){setModal('');return}if(drawer){setDrawer('');return}if(notifications){setNotifications(false);return}if(mobile)setMobile(false)};document.addEventListener('keydown',onKeyDown);return()=>document.removeEventListener('keydown',onKeyDown)},[drawer,modal,mobile,notifications]);
  const lent=useMemo(()=>visibleLoans.reduce((a,l)=>a+l.principal_cents,0),[visibleLoans]);
  const vehicleRemaining = totalRemaining(collectionItems.filter(item => item.kind === 'vehicle'));
  const vehicleCost=useMemo(()=>visibleVehicles.reduce((a,v)=>a+v.purchase_price_cents,0),[visibleVehicles]);
  const vehicleRevenue=useMemo(()=>vehicleSales.filter(s => s.status !== 'cancelled').reduce((a,s)=>a+s.agreed_total_cents,0),[vehicleSales]);
  const vehicleGrossMargin=useMemo(()=>vehicleSales.filter(s => s.status !== 'cancelled').reduce((a,s)=>a+s.sale_price_cents-s.purchase_price_cents,0),[vehicleSales]);
  const interestReceived=useMemo(()=>loans.reduce((sum,l)=>sum+Math.max(0,(paidByLoan[l.id]??0)-l.principal_cents),0),[loans,paidByLoan]);
  const weekEnd = new Date(Date.parse(day) + 7 * 86_400_000).toISOString().slice(0, 10);
  const month = day.slice(0, 7);
  const openItems = collectionItems.filter(item => item.paid_cents < item.amount_cents);
  const upcoming = openItems.filter(item => item.due_on >= day);
  const dueToday = totalRemaining(openItems.filter(item => item.due_on === day));
  const dueWeek = totalRemaining(upcoming.filter(item => item.due_on <= weekEnd));
  const dueMonth = totalRemaining(openItems.filter(item => item.due_on.startsWith(month)));
  const overdue = openItems.filter(item => isOverdue(item, day));
  const allNotifications = openItems.filter(item => item.due_on <= weekEnd || isOverdue(item, day));
  const filteredCustomers=customers.filter(c=>`${c.full_name} ${c.cpf} ${c.phone}`.toLowerCase().includes(search.toLowerCase()));
  const openCollectionPayment=(item:CollectionItem,partial=false)=>{setCollectionItem(item);setCollectionAmount(item.amount_cents-item.paid_cents);setModal(partial?'collection-partial':'collection-payment')};
  function openClosing(kind: ClosingTarget['kind'], id: string, action: CloseAction) {
    const contract = kind === 'loan' ? loansById[id] : salesById[id];
    if (!contract || contract.archived_at || contract.status !== 'active') return;
    const balance = receivableBalance(contract.status, (kind === 'loan' ? installmentsByLoan[id] : installmentsBySale[id]) ?? []);
    const label = 'customer_id' in contract ? (names[contract.customer_id] ?? 'Cliente') : contract.model;
    setClosingTarget({ kind, id, action, balance, label });
    setModal('close-receivable');
  }
  const matchesCustomer = (item: { customerId?: string }) => !receiptCustomer || item.customerId === receiptCustomer;
  const markLate=(item:CollectionItem)=>void runRowAction(()=>item.kind==='loan'?markInstallmentLate(item.id):markVehicleInstallmentLate(item.id),'installment_late');
  const moveCalendarMonth=(delta:number)=>{const [year,monthNumber]=calendarMonth.split('-').map(Number);const next=new Date(year,monthNumber-1+delta,1);const value=`${next.getFullYear()}-${String(next.getMonth()+1).padStart(2,'0')}`;setCalendarMonth(value);setCalendarDay(`${value}-01`)};
  const setView=(v:string)=>{setTab(v);setSearch('');setDrawer('');setNotifications(false);setMobile(false)};
  return <div className="app-shell">
    <aside className={`sidebar ${mobile?'open':''}`}><div className="brand-row"><div className="brand-mark small"><WalletCards size={22}/></div><span className="brand-name">luc<span>cred</span></span><button className="icon-button mobile-close" onClick={()=>setMobile(false)} aria-label="Fechar menu"><X/></button></div><span className="nav-label">MENU PRINCIPAL</span><nav className="side-nav"><button className={tab==='Visão geral'?'selected':''} onClick={()=>setView('Visão geral')}><LayoutDashboard/>Visão geral</button><button className={tab==='Empréstimos'?'selected':''} onClick={()=>setView('Empréstimos')}><WalletCards/>Empréstimos</button><button className={tab==='Automóveis'?'selected':''} onClick={()=>setView('Automóveis')}><CarFront/>Automóveis</button><button className={tab==='Clientes'?'selected':''} onClick={()=>setView('Clientes')}><Users/>Clientes <span className="nav-count">{customers.length}</span></button><button className={tab==='Recebimentos'?'selected':''} onClick={()=>setView('Recebimentos')}><ArrowDownLeft/>Recebimentos</button><button className={tab==='Calendário'?'selected':''} onClick={()=>setView('Calendário')}><CalendarDays/>Calendário</button></nav><div className="sidebar-bottom"><div className="secure"><ShieldCheck size={17}/><span><b>Dados protegidos</b><small>Acesso restrito</small></span></div><div className="user-profile"><span className="avatar">{email.slice(0,1).toUpperCase()}</span><span className="user-meta"><b>Acesso autorizado</b><small>Usuário único</small></span><form action={logout}><button className="icon-button" aria-label="Sair"><LogOut size={17}/></button></form></div></div></aside>
    {mobile&&<button className="scrim" aria-label="Fechar menu" onClick={()=>setMobile(false)}/>}
    <nav className="mobile-bottom-nav" aria-label="Navegação principal">
      {([['Visão geral',LayoutDashboard,'Início'],['Empréstimos',WalletCards,'Empréstimos'],['Automóveis',CarFront,'Veículos'],['Clientes',Users,'Clientes'],['Recebimentos',ArrowDownLeft,'Recebidos'],['Calendário',CalendarDays,'Calendário']] as const).map(([view,Icon,label])=><button key={view} className={tab===view?'selected':''} onClick={()=>setView(view)} aria-current={tab===view?'page':undefined}><Icon size={18}/><span>{label}</span></button>)}
    </nav>
    <main className="main-area"><header className="topbar"><button className="icon-button mobile-menu" onClick={()=>setMobile(true)} aria-label="Abrir menu"><Menu/></button><div className="breadcrumb">Painel <ChevronRight size={14}/><b>{tab}</b></div><div className="top-actions"><span className="today-label"><CalendarDays size={16}/>{new Intl.DateTimeFormat('pt-BR',{dateStyle:'full'}).format(new Date())}</span><div className="notification-wrap"><button className="icon-button notification" aria-label="Notificações" aria-expanded={notifications} onClick={()=>setNotifications(!notifications)}><Bell size={18}/>{allNotifications.length>0&&<i/>}</button>{notifications&&<section className="notification-popover"><div className="notification-heading"><div><b>Agenda próxima</b><small>{allNotifications.length} parcelas vencidas ou a vencer</small></div><button className="icon-button" onClick={()=>setNotifications(false)} aria-label="Fechar notificações"><X size={15}/></button></div>{allNotifications.slice(0,8).map(item=><button className="notification-item" key={item.id} onClick={()=>{openCollectionPayment(item);setNotifications(false)}}><span className={`notification-dot ${isOverdue(item,day)?'late':''}`}/><span><b>{item.label}</b><small>{collectionStatusText(item)} · Parcela {item.installment_number} · {date(item.due_on)}</small></span><strong>{brl(item.amount_cents-item.paid_cents)}</strong></button>)}{!allNotifications.length&&<p className="notification-empty">Nenhuma parcela vencida ou a vencer nos próximos 7 dias.</p>}</section>}</div><button className="icon-button" aria-label="Configurações" title="Configurações" onClick={()=>setModal('settings')}><Settings size={18}/></button><span className="avatar">LC</span></div></header>
      <div className="page-content"><div className="page-heading"><div><span className="eyebrow">GESTÃO FINANCEIRA</span><h1>{tab==='Visão geral'?'Visão geral':tab}</h1><p>{tab==='Automóveis'?'Estoque, vendas e recebimentos em um só lugar.':'Acompanhe saldos, contratos e recebimentos.'}</p></div><div className="heading-actions">{tab==='Automóveis'?<button className="button primary" onClick={()=>setModal('vehicle-inventory')}><CarFront size={17}/> Adicionar veículo</button>:<><button className="button secondary" onClick={()=>setModal('customer')}><UserRoundPlus size={17}/> Novo cliente</button><button className="button primary" onClick={()=>setModal('loan')}><FilePlus2 size={17}/> Novo empréstimo</button></>}</div></div>
      {loadError&&<div className="alert">O painel não conseguiu atualizar os dados. <button className="text-link" onClick={() => void onDataChange()}>Tentar novamente</button></div>}
      {error&&!modal&&<div role="alert" className="alert">{errorText(error)}</div>}
      {saved&&<div role="status" className="success-banner">{successText(saved)}</div>}
      {tab==='Visão geral'&&<>
        <section className="metric-grid"><Metric icon={<ArrowUpRight/>} label="Total emprestado" value={brl(lent)} hint={`${visibleLoans.length} empréstimos na lista`} tone="blue"/><Metric icon={<ArrowDownLeft/>} label="Total recebido" value={brl(receipts.reduce((sum, payment) => sum + payment.amount_cents, 0))} hint="Empréstimos e automóveis" tone="green"/><Metric icon={<CircleDollarSign/>} label="Saldo a receber" value={brl(totalRemaining(collectionItems))} hint="Empréstimos e automóveis" tone="violet"/><Metric icon={<TrendingUpIcon/>} label="Juros recebidos" value={brl(interestReceived)} hint="Recebido acima do principal" tone="blue"/><Metric icon={<Clock3/>} label="Em atraso" value={brl(totalRemaining(overdue))} hint="Parcelas com saldo vencido" tone="orange"/></section>
        <div className="overview-grid"><section className="panel cash-panel"><div className="panel-heading"><div><span className="eyebrow">PREVISÃO DE RECEBIMENTOS</span><h2>Agenda financeira</h2></div><button className="text-link" onClick={()=>setView('Recebimentos')}>Ver recebimentos <ArrowUpRight size={15}/></button></div><div className="due-grid"><div><span>Hoje</span><b>{brl(dueToday)}</b><small>Vencimentos de hoje</small></div><div><span>Próximos 7 dias</span><b>{brl(dueWeek)}</b><small>Previsão semanal</small></div><div><span>Este mês</span><b>{brl(dueMonth)}</b><small>Previsão mensal</small></div></div><div className="mini-list-heading"><b>Próximos vencimentos</b><span>Parcela · Cliente / veículo · Valor</span></div><div className="due-list">{upcoming.slice(0,5).map(i=><div className="due-row" key={i.id}><span className="date-chip">{date(i.due_on).slice(0,6)}</span><span className="due-customer">{i.label}<small>Parcela {i.installment_number}</small></span><b>{brl(i.amount_cents-i.paid_cents)}</b><button className="quick-pay" onClick={()=>openCollectionPayment(i)}>Registrar</button></div>)}{!upcoming.length&&<div className="empty-inline">Nenhum vencimento futuro pendente.</div>}</div></section>
        <section className="panel overdue-panel"><div className="panel-heading"><div><span className="eyebrow warning-eyebrow">ATENÇÃO NECESSÁRIA</span><h2>Parcelas em atraso</h2></div><span className="pill danger">{overdue.length} parcelas</span></div>{overdue.slice(0,6).map(i=><button className="overdue-row" key={i.id} onClick={()=>openCollectionPayment(i)}><span className="overdue-dot"/><span className="due-customer">{i.label}<small>{date(i.due_on)} · Parcela {i.installment_number}</small></span><b>{brl(i.amount_cents-i.paid_cents)}</b></button>)}{!overdue.length&&<div className="empty-state compact"><div className="empty-icon"><ShieldCheck/></div><b>Tudo em dia</b><span>Nenhuma parcela vencida.</span></div>}<button className="panel-link" onClick={()=>setView('Calendário')}>Ver calendário <ArrowUpRight size={15}/></button></section></div>
        <section className="panel recent-panel"><div className="panel-heading"><div><span className="eyebrow">ACOMPANHAMENTO</span><h2>Empréstimos recentes</h2></div><button className="text-link" onClick={()=>setView('Empréstimos')}>Ver todos <ArrowUpRight size={15}/></button></div><LoanTable loans={visibleLoans.slice(0,5)} customers={customers} installmentsByLoan={installmentsByLoan} onClosing={(id, action)=>openClosing('loan',id,action)} onPay={id=>{setLoanId(id);setModal('payment')}} onOpen={id=>{setLoanId(id);setDrawer('loan')}} onEdit={id=>{setLoanId(id);setEditingLoan(loans.find(l=>l.id===id)??null);setModal('loan-edit')}} onDelete={id=>{if(window.confirm('Excluir este empréstimo da lista e retirar as parcelas em aberto da cobrança? Os pagamentos ficam no histórico.'))void runRowAction(()=>deleteLoan(id),'loan_deleted')}}/></section>
      </>}
      {tab==='Clientes'&&<section className="panel table-panel"><div className="panel-heading"><div><span className="eyebrow">RELACIONAMENTO</span><h2>Seus clientes</h2><p className="panel-subtitle">{customers.length} pessoas cadastradas</p></div><div className="table-actions"><SearchBox value={search} onChange={setSearch}/><button className="button primary" onClick={()=>setModal('customer')}><UserRoundPlus size={16}/> Novo cliente</button></div></div><div className="customer-grid">{filteredCustomers.map(c=><div className="customer-card-wrap" key={c.id}><button className="customer-card" onClick={()=>{setCustomerId(c.id);setDrawer('customer')}}><span className="customer-avatar">{c.full_name.split(' ').slice(0,2).map(x=>x[0]).join('').toUpperCase()}</span><b>{c.full_name}</b><span>{masksCpf(c.cpf)}</span><small>{c.phone||'Sem telefone'}</small><div className="customer-balance"><span>Saldo devedor</span><b>{brl(customerBalance[c.id]??0)}</b></div></button><RowActions onView={()=>{setCustomerId(c.id);setDrawer('customer')}} onEdit={()=>{setEditingCustomer(c);setModal('customer-edit')}} onDelete={()=>{if(window.confirm('Excluir este cliente? Cadastros com empréstimos vinculados não podem ser excluídos.'))void runRowAction(()=>deleteCustomer(c.id),'customer_deleted')}}/></div>)}{!filteredCustomers.length&&<div className="empty-state"><Users/><b>Nenhum cliente encontrado</b><span>Cadastre um cliente para começar a acompanhar sua carteira.</span></div>}</div></section>}
      {tab==='Empréstimos'&&<section className="panel table-panel"><div className="panel-heading"><div><span className="eyebrow">CONTRATOS</span><h2>Carteira de empréstimos</h2><p className="panel-subtitle">Condições e saldo de cada acordo.</p></div><div className="table-actions"><SearchBox value={search} onChange={setSearch}/><button className="button primary" onClick={()=>setModal('loan')}><FilePlus2 size={16}/> Novo empréstimo</button></div></div><LoanTable loans={visibleLoans.filter(l=>(names[l.customer_id]??'').toLowerCase().includes(search.toLowerCase()))} customers={customers} installmentsByLoan={installmentsByLoan} onClosing={(id, action)=>openClosing('loan',id,action)} onPay={id=>{setLoanId(id);setModal('payment')}} onOpen={id=>{setLoanId(id);setDrawer('loan')}} onEdit={id=>{setLoanId(id);setEditingLoan(loans.find(l=>l.id===id)??null);setModal('loan-edit')}} onDelete={id=>{if(window.confirm('Excluir este empréstimo da lista e retirar as parcelas em aberto da cobrança? Os pagamentos ficam no histórico.'))void runRowAction(()=>deleteLoan(id),'loan_deleted')}}/></section>}
      {tab==='Automóveis'&&<>
        <section className="vehicle-metrics"><Metric icon={<CarFront/>} label="Veículos em estoque" value={String(visibleVehicles.filter(v=>v.status==='in_stock').length)} hint={visibleVehicleSales.filter(s => s.status !== 'cancelled').length+' vendas na lista'} tone="blue"/><Metric icon={<ArrowUpRight/>} label="Custo de aquisição" value={brl(vehicleCost)} hint="Total investido nos veículos" tone="violet"/><Metric icon={<CircleDollarSign/>} label="Total a receber" value={brl(vehicleRemaining)} hint="Saldo das parcelas em aberto" tone="green"/></section>
        <VehicleInventoryTable vehicles={visibleVehicles} search={search} onSearch={setSearch} onView={id=>{setVehicleId(id);setDrawer('vehicle')}} onEdit={v=>{setEditingVehicle(v);setModal('vehicle-edit')}} onDelete={id=>{if(window.confirm('Excluir este veículo e as vendas vinculadas da lista? As parcelas em aberto saem da cobrança, e os pagamentos ficam no histórico.'))void runRowAction(()=>deleteVehicleInventory(id),'vehicle_deleted')}} onSell={id=>{setVehicleId(id);setModal('vehicle-sale')}}/>
        <VehicleSalesTable sales={visibleVehicleSales.filter(s=>(s.model+' '+s.model_year+' '+s.vehicle_type).toLowerCase().includes(search.toLowerCase()))} installmentsBySale={installmentsBySale} onClosing={(id, action)=>openClosing('vehicle',id,action)} search={search} onSearch={setSearch} onView={id=>{setVehicleId(id);setDrawer('vehicle-sale')}} onEdit={sale=>{setEditingSale(sale);setModal('sale-edit')}} onDelete={id=>{if(window.confirm('Excluir esta venda da lista e retirar as parcelas em aberto da cobrança? Os pagamentos ficam no histórico.'))void runRowAction(()=>deleteVehicleSale(id),'sale_deleted')}} onPay={id=>{setVehicleId(id);setModal('vehicle-payment')}}/>
        <p className="vehicle-summary">Valor contratado: <b>{brl(vehicleRevenue)}</b> <span>·</span> Margem bruta: <b>{brl(vehicleGrossMargin)}</b></p>
      </>}
      {tab==='Calendário'&&<CollectionCalendar items={collectionItems} receipts={receipts} month={calendarMonth} selectedDay={calendarDay} onMoveMonth={moveCalendarMonth} onPickDay={setCalendarDay} onReceive={item=>openCollectionPayment(item)} onPartial={item=>openCollectionPayment(item,true)} onLate={markLate} busy={busy}/>}
      {tab==='Recebimentos'&&<>
        <div className="receipt-filters">
          <label>Filtrar por cliente
            <select value={receiptCustomer} onChange={event => setReceiptCustomer(event.target.value)}>
              <option value="">Todos os clientes</option>
              {customers.map(customer => <option key={customer.id} value={customer.id}>{customer.full_name}</option>)}
            </select>
          </label>
          <SearchBox value={search} onChange={setSearch} />
        </div>
        <section className="panel table-panel collection-panel"><div className="panel-heading"><div><span className="eyebrow">CONTROLE DE PARCELAS</span><h2>Recebidos e pendentes</h2><p className="panel-subtitle">Marque o pagamento, o atraso ou um recebimento parcial pelo ícone de cada parcela.</p></div><button className="text-link" onClick={()=>setView('Calendário')}><CalendarDays size={15}/> Abrir calendário</button></div><PaginatedRows key={'open-' + receiptCustomer + ':' + search}
          rows={openItems.filter(item => matchesCustomer(item) && item.label.toLowerCase().includes(search.toLowerCase()))}
          label="Páginas de parcelas pendentes"
        >{items => <CollectionTable items={items} onReceive={item=>openCollectionPayment(item)} onPartial={item=>openCollectionPayment(item,true)} onLate={markLate} busy={busy}/>}</PaginatedRows></section>
        <PaymentsTable key={receiptCustomer + ':' + search} receipts={receipts.filter(item => matchesCustomer(item) && item.label.toLowerCase().includes(search.toLowerCase()))} onView={(id,kind)=>{if(kind==='loan'){setLoanId(id);setDrawer('loan')}else{setVehicleId(id);setDrawer('vehicle-sale')}}} onEdit={(id,kind)=>{setPaymentId(id);setPaymentKind(kind);setModal('payment-edit')}} onDelete={(id,kind)=>{if(window.confirm('Excluir este recebimento e desfazer a alocação nas parcelas?'))void runRowAction(()=>kind==='loan'?deletePayment(id):deleteVehiclePayment(id),'payment_deleted')}}/>
      </>}
      <div className="footer-note"><ShieldCheck size={15}/> Dados financeiros armazenados com acesso protegido <span>·</span> Luc Cred</div></div>
    </main>
    {modal==='customer'&&<Modal title="Novo cliente" subtitle="Cadastre os dados para vincular a um empréstimo." onClose={()=>setModal('')} error={error}><form onSubmit={event=>submitForm(event,createCustomer,'customer')} className="form-grid"><label className="full">Nome completo<input name="full_name" placeholder="Ex.: Maria de Oliveira" required maxLength={140}/></label><label>CPF<MaskedInput name="cpf" kind="cpf" placeholder="000.000.000-00" required/></label><label>Telefone / WhatsApp<MaskedInput name="phone" kind="phone" placeholder="(11) 91234-5678"/></label><label className="full">Endereço<input name="address" placeholder="Rua, número, bairro, cidade" maxLength={300}/></label><div className="modal-actions"><button type="button" className="button secondary" onClick={()=>setModal('')}>Cancelar</button><button className="button primary"><UserRoundPlus size={16}/> Salvar cliente</button></div></form></Modal>}
    {modal==='customer-edit'&&editingCustomer&&<Modal title="Editar cliente" subtitle="Atualize os dados cadastrais." onClose={()=>setModal('')} error={error}><form onSubmit={event=>submitForm(event,updateCustomer,'customer_updated')} className="form-grid"><input type="hidden" name="id" value={editingCustomer.id}/><label className="full">Nome completo<input name="full_name" defaultValue={editingCustomer.full_name} maxLength={140} required/></label><label>CPF<MaskedInput initial={editingCustomer.cpf} name="cpf" kind="cpf" placeholder="000.000.000-00" required/></label><label>Telefone / WhatsApp<MaskedInput initial={editingCustomer.phone} name="phone" kind="phone" placeholder="(11) 91234-5678"/></label><label className="full">Endereço<input name="address" defaultValue={editingCustomer.address} maxLength={300}/></label><div className="modal-actions"><button type="button" className="button secondary" onClick={()=>setModal('')}>Cancelar</button><button className="button primary"><Pencil size={15}/> Salvar alterações</button></div></form></Modal>}
    {modal==='loan'&&<Modal title="Novo empréstimo" subtitle="Defina as condições do acordo e monte o cronograma." onClose={()=>setModal('')} wide error={error}><LoanFormView customers={customers} onCancel={()=>setModal('')} onSubmit={event=>submitForm(event,createLoan,'loan')}/></Modal>}
    {modal==='vehicle-inventory'&&<Modal title="Adicionar veículo ao estoque" subtitle="Registre a compra agora e lance a venda quando acontecer." onClose={()=>setModal('')} wide error={error}><VehicleInventoryForm onCancel={()=>setModal('')} onSubmit={event=>submitForm(event,createVehicleInventory,'vehicle-stock')}/></Modal>}
    {modal==='vehicle-edit'&&editingVehicle&&<Modal title="Editar veículo" subtitle="Ajuste os dados do veículo em estoque." onClose={()=>setModal('')} wide error={error}><VehicleInventoryForm vehicle={editingVehicle} onCancel={()=>setModal('')} onSubmit={event=>submitForm(event,updateVehicleInventory,'vehicle-stock')}/></Modal>}
    {modal==='vehicle-sale'&&<Modal title="Lançar venda" subtitle="Registre a venda do veículo selecionado e as parcelas." onClose={()=>setModal('')} wide error={error}>{vehicles.find(v=>v.id===vehicleId)?<VehicleForm vehicle={vehicles.find(v=>v.id===vehicleId)!} onCancel={()=>setModal('')} onSubmit={event=>submitForm(event,createVehicleSale,'vehicle')}/>:<p>Selecione um veículo disponível no estoque.</p>}</Modal>}
    {modal==='sale-edit'&&editingSale&&<Modal title="Editar observações da venda" subtitle="O histórico financeiro da venda fica preservado." onClose={()=>setModal('')} error={error}><form onSubmit={event=>submitForm(event,updateVehicleSaleNotes,'sale_updated')} className="form-grid"><input type="hidden" name="id" value={editingSale.id}/><label className="full">Observações<textarea name="notes" defaultValue={editingSale.notes} maxLength={1000} rows={4}/></label><div className="modal-actions"><button type="button" className="button secondary" onClick={()=>setModal('')}>Cancelar</button><button className="button primary"><Pencil size={15}/> Salvar observações</button></div></form></Modal>}
    {modal==='loan-edit'&&editingLoan&&<Modal title="Editar empréstimo" subtitle="Atualize as observações do contrato." onClose={()=>setModal('')} error={error}><form onSubmit={event=>submitForm(event,updateLoanNotes,'loan_updated')} className="form-grid"><input type="hidden" name="id" value={editingLoan.id}/><label className="full">Observações<textarea name="notes" defaultValue={editingLoan.notes} maxLength={1000} rows={4}/></label><div className="modal-actions"><button type="button" className="button secondary" onClick={()=>setModal('')}>Cancelar</button><button className="button primary"><Pencil size={15}/> Salvar observações</button></div></form></Modal>}
    {modal === 'close-receivable' && closingTarget && <CloseReceivableModal
      target={closingTarget} busy={busy} error={error} onClose={() => setModal('')}
      onSubmit={event => submitForm(event, form => closeReceivable(form, closingTarget),
        closingTarget.kind + (closingTarget.action === 'settle' ? '_settled' : '_cancelled'))}
    />}
    {modal==='payment-edit'&&<PaymentEditModal kind={paymentKind} paymentId={paymentId} payments={payments} vehiclePayments={vehiclePayments} onClose={()=>setModal('')} onSubmit={event=>submitForm(event,paymentKind==='loan'?updatePaymentDetails:updateVehiclePaymentDetails,'payment_updated')} error={error}/>}
    {(modal==='collection-payment'||modal==='collection-partial')&&collectionItem&&<Modal key={`${collectionItem.id}-${modal}`} title={modal==='collection-partial'?'Registrar recebimento parcial':'Confirmar recebimento'} subtitle="Este lançamento será vinculado diretamente à parcela selecionada." onClose={()=>setModal('')} error={error}><form onSubmit={event=>submitForm(event,collectionItem.kind==='loan'?registerInstallmentPayment:registerVehicleInstallmentPayment,'payment')} className="form-grid"><input type="hidden" name="installment_id" value={collectionItem.id}/><div className="customer-hint full"><span className="customer-avatar">{collectionItem.kind==='loan'?'$':<CarFront size={17}/>}</span><span><b>{collectionItem.label} · parcela {collectionItem.installment_number}</b><small>Vencimento {date(collectionItem.due_on)} · saldo {brl(collectionItem.amount_cents-collectionItem.paid_cents)}</small></span></div><label>Valor recebido<MoneyInput name="amount" initialCents={collectionAmount} required/></label><label>Data do recebimento<input name="received_on" type="date" defaultValue={today()} required/></label><label className="full">Observação<input name="note" placeholder="Ex.: Pix, valor recebido em atraso" maxLength={500}/></label><div className="modal-actions"><button type="button" className="button secondary" onClick={()=>setModal('')}>Cancelar</button><button className="button primary"><ArrowDownLeft size={16}/> Registrar recebimento</button></div></form></Modal>}
    {modal==='payment'&&<Modal title="Registrar recebimento" subtitle="O valor recebido será aplicado primeiro às parcelas mais antigas." onClose={()=>setModal('')} error={error}><form onSubmit={event=>submitForm(event,registerPayment,'payment')} className="form-grid"><input type="hidden" name="loan_id" value={loanId}/><div className="customer-hint full"><span className="customer-avatar">$</span><span><b>{names[loans.find(l=>l.id===loanId)?.customer_id??'']??'Cliente'}</b><small>Saldo restante {brl(installments.filter(i=>i.loan_id===loanId).reduce((a,i)=>a+i.amount_cents-i.paid_cents,0))}</small></span></div><label>Valor recebido<MoneyInput name="amount" placeholder="R$ 1.000,00" required/></label><label>Data do recebimento<input name="received_on" type="date" defaultValue={today()} required/></label><label className="full">Observação<input name="note" placeholder="Ex.: pagamento via Pix" maxLength={500}/></label><div className="modal-actions"><button type="button" className="button secondary" onClick={()=>setModal('')}>Cancelar</button><button className="button primary"><ArrowDownLeft size={16}/> Registrar pagamento</button></div></form></Modal>}
    {modal==='vehicle-payment'&&<Modal title="Receber parcela do veículo" subtitle="O valor será aplicado às parcelas mais antigas." onClose={()=>setModal('')} error={error}><form onSubmit={event=>submitForm(event,registerVehiclePayment,'payment')} className="form-grid"><input type="hidden" name="vehicle_sale_id" value={vehicleId}/><div className="customer-hint full"><span className="customer-avatar"><CarFront size={17}/></span><span><b>{vehicleSales.find(v=>v.id===vehicleId)?.model??'Veículo'}</b><small>Saldo restante {brl(vehicleInstallments.filter(i=>i.vehicle_sale_id===vehicleId).reduce((a,i)=>a+i.amount_cents-i.paid_cents,0))}</small></span></div><label>Valor recebido<MoneyInput name="amount" placeholder="R$ 1.000,00" required/></label><label>Data do recebimento<input name="received_on" type="date" defaultValue={today()} required/></label><label className="full">Observação<input name="note" maxLength={500} placeholder="Ex.: pagamento via Pix"/></label><div className="modal-actions"><button type="button" className="button secondary" onClick={()=>setModal('')}>Cancelar</button><button className="button primary"><ArrowDownLeft size={16}/> Registrar recebimento</button></div></form></Modal>}
    {modal==='settings'&&<Modal title="Configurações de acesso" subtitle="Altere o código usado para entrar no Luc Cred." onClose={()=>setModal('')} error={error}><form onSubmit={event=>submitForm(event,changeAccessCode,'code')} className="form-grid"><label className="full">Código atual<input name="current_code" type="password" inputMode="numeric" pattern="[0-9]{4,12}" minLength={4} maxLength={12} autoComplete="current-password" required/></label><label className="full">Novo código<input name="new_code" type="password" inputMode="numeric" pattern="[0-9]{4,12}" minLength={4} maxLength={12} autoComplete="new-password" required/><small>Use de 4 a 12 números.</small></label><label className="full">Confirme o novo código<input name="confirm_code" type="password" inputMode="numeric" pattern="[0-9]{4,12}" minLength={4} maxLength={12} autoComplete="new-password" required/></label><div className="modal-actions"><button type="button" className="button secondary" onClick={()=>setModal('')}>Cancelar</button><button className="button primary"><ShieldCheck size={16}/> Alterar código</button></div></form></Modal>}
    {drawer&&<><button className="drawer-scrim" onClick={()=>setDrawer('')} aria-label="Fechar detalhes"/><aside className="detail-drawer"><div className="drawer-top"><div><span className="eyebrow">DETALHES</span><h2>{drawer==='customer'?names[customerId]:drawer==='loan'?names[loans.find(l=>l.id===loanId)?.customer_id??'']:drawer==='vehicle'?vehicles.find(v=>v.id===vehicleId)?.model:vehicleSales.find(v=>v.id===vehicleId)?.model}</h2></div><button className="icon-button" onClick={()=>setDrawer('')} aria-label="Fechar"><X/></button></div>{drawer==='customer'&&<CustomerDetails customer={customers.find(c=>c.id===customerId)} loans={loans.filter(l=>l.customer_id===customerId)} installments={installments} payments={payments} onOpen={id=>{setLoanId(id);setDrawer('loan')}}/>}{drawer==='loan'&&<LoanDetails loan={loans.find(l=>l.id===loanId)} customers={customers} installments={installments.filter(i=>i.loan_id===loanId)} payments={payments.filter(p=>p.loan_id===loanId)} onPay={()=>setModal('payment')}/>}{drawer==='vehicle'&&<VehicleDetails vehicle={vehicles.find(v=>v.id===vehicleId)} onSell={()=>{setDrawer('');setModal('vehicle-sale')}}/>}{drawer==='vehicle-sale'&&<VehicleSaleDetails sale={vehicleSales.find(v=>v.id===vehicleId)} installments={installmentsBySale[vehicleId]??[]} payments={vehiclePayments.filter(p=>p.vehicle_sale_id===vehicleId)} onPay={()=>setModal('vehicle-payment')}/>}</aside></>}
  </div>;
}

function MaskedInput({name,kind,placeholder,required=false,initial=''}:{name:string;kind:'cpf'|'phone';placeholder:string;required?:boolean;initial?:string}){const mask=kind==='cpf'?masksCpf:masksPhone;const [value,setValue]=useState(mask(initial));return <input name={name} value={value} onChange={event=>setValue(mask(event.target.value))} inputMode="numeric" placeholder={placeholder} maxLength={kind==='cpf'?14:15} required={required}/>}
function Metric({icon,label,value,hint,tone}:{icon:React.ReactNode;label:string;value:string;hint:string;tone:string}){return <div className="metric-card"><div className="metric-top"><span>{label}</span><i className={`metric-icon ${tone}`}>{icon}</i></div><b className="metric-value">{value}</b><small>{hint}</small></div>}
function TrendingUpIcon(){return <ArrowUpRight/>}
function SearchBox({value,onChange}:{value:string;onChange:(s:string)=>void}){return <label className="search-box"><Search size={16}/><input value={value} onChange={e=>onChange(e.target.value)} placeholder="Buscar..."/></label>}
function collectionStatusText(item:CollectionItem){if(item.collection_status==='paid')return 'Recebido';if(item.collection_status==='partial')return 'Parcial';if(item.collection_status==='late')return 'Atrasado';return 'A vencer'}
function CollectionAction({item,onReceive,onPartial,onLate,busy}:{item:CollectionItem;onReceive:()=>void;onPartial:()=>void;onLate:()=>void;busy:boolean}){const [position,setPosition]=useState<{top:number;left:number}|null>(null);return <div className="collection-action"><button className={`collection-status-icon ${item.collection_status}`} aria-label={`Atualizar status: ${collectionStatusText(item)}`} title="Atualizar recebimento" aria-expanded={!!position} disabled={busy} onClick={event=>{const rect=event.currentTarget.getBoundingClientRect();setPosition(position?null:{top:Math.min(rect.bottom+5,window.innerHeight-155),left:Math.max(8,Math.min(rect.right-210,window.innerWidth-218))})}}>{item.collection_status==='paid'?<Check size={16}/>:item.collection_status==='late'?<Clock3 size={16}/>:<CircleDollarSign size={16}/>}</button>{position&&<><button className="collection-action-dismiss" aria-label="Fechar opções" onClick={()=>setPosition(null)}/><div className="collection-action-menu" style={{top:position.top,left:position.left}}><b>Atualizar parcela</b><button onClick={()=>{setPosition(null);onReceive()}}><Check size={15}/> Recebido integral</button><button onClick={()=>{setPosition(null);onPartial()}}><CircleDollarSign size={15}/> Recebido parcial</button><button onClick={()=>{setPosition(null);onLate()}}><Clock3 size={15}/> Marcar atraso</button></div></>}</div>}
function CollectionTable({items,onReceive,onPartial,onLate,busy}:{items:CollectionItem[];onReceive:(item:CollectionItem)=>void;onPartial:(item:CollectionItem)=>void;onLate:(item:CollectionItem)=>void;busy:boolean}){return <div className="table-scroll collection-table"><table><thead><tr><th>Cliente / veículo</th><th>Vencimento</th><th>Parcela</th><th>Valor</th><th>Pago</th><th>A receber</th><th>Situação</th><th>Atualizar</th></tr></thead><tbody>{items.map(item=><tr key={`${item.kind}-${item.id}`}><td><b>{item.label}</b><small className="table-subline">{item.kind==='loan'?'Empréstimo':'Veículo'}</small></td><td>{date(item.due_on)}</td><td>{item.installment_number}</td><td>{brl(item.amount_cents)}</td><td className={item.paid_cents?'amount-positive':''}>{brl(item.paid_cents)}</td><td><b>{brl(item.amount_cents - item.paid_cents)}</b></td><td><span className={`pill collection-pill ${item.collection_status}`}>{collectionStatusText(item)}</span></td><td>{item.collection_status !== "paid" && <CollectionAction item={item} onReceive={()=>onReceive(item)} onPartial={()=>onPartial(item)} onLate={()=>onLate(item)} busy={busy}/>}</td></tr>)}</tbody></table>{!items.length&&<div className="empty-inline">Nenhuma parcela pendente encontrada.</div>}</div>}
function totalRemaining(items: { amount_cents: number; paid_cents: number }[]) {
  return items.reduce((sum, item) => sum + item.amount_cents - item.paid_cents, 0);
}

function receivableBalance(status: string, items: Parameters<typeof totalRemaining>[0]) {
  return status === 'active' ? totalRemaining(items) : 0;
}

function ReceivableStatus({ status }: { status: string }) {
  if (status === 'cancelled') return <span className="pill danger">Cancelado</span>;
  if (status === 'settled') return <span className="pill success">Quitado</span>;
  return <span className="pill neutral">Em andamento</span>;
}

function ReceivableActions({ onPay, onClosing, balance }: { onPay: () => void; onClosing: (action: CloseAction) => void; balance: number }) {
  return <div className="row-actions receivable-actions">
    <button className="quick-pay" onClick={onPay} disabled={!balance}>Receber</button>
    <button className="quick-pay" onClick={() => onClosing('settle')} disabled={!balance}>Finalizar</button>
    <button className="quick-pay cancel-receivable" onClick={() => onClosing('cancel')}>Cancelar</button>
  </div>;
}

function isOverdue(item: CollectionItem, day: string) {
  return item.paid_cents < item.amount_cents && (item.due_on < day || item.collection_status === 'late');
}

function CollectionCalendar({ items, receipts, month, selectedDay, onMoveMonth, onPickDay, ...actions }: {
  items: CollectionItem[]; receipts: Receipt[]; month: string; selectedDay: string;
  onMoveMonth: (delta: number) => void; onPickDay: (day: string) => void;
} & Omit<React.ComponentProps<typeof CollectionTable>, 'items'>) {
  const [year, monthNumber] = month.split('-').map(Number);
  const first = new Date(year, monthNumber - 1, 1);
  const monthTitle = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(first);
  const offset = (first.getDay() + 6) % 7;
  const dayCount = new Date(year, monthNumber, 0).getDate();
  const currentDay = today();
  const monthItems = items.filter(item => item.due_on.startsWith(month));
  const monthReceipts = receipts.filter(receipt => receipt.received_on.startsWith(month));
  const itemsByDay = groupBy(monthItems, item => item.due_on);
  const receiptsByDay = groupBy(monthReceipts, receipt => receipt.received_on);
  const selected = itemsByDay[selectedDay] ?? [];
  const selectedReceipts = receiptsByDay[selectedDay] ?? [];
  const receivedTotal = (entries: Receipt[]) => entries.reduce((sum, receipt) => sum + receipt.amount_cents, 0);

  return <div className="calendar-layout">
    <section className="panel calendar-panel">
      <div className="calendar-heading">
        <div><h2>Calendário de recebimentos</h2><p className="panel-subtitle">Selecione um dia para ver as parcelas e os pagamentos.</p></div>
        <div className="calendar-month-control">
          <button className="icon-button" aria-label="Mês anterior" onClick={() => onMoveMonth(-1)}><ChevronLeft /></button>
          <b>{monthTitle}</b>
          <button className="icon-button" aria-label="Próximo mês" onClick={() => onMoveMonth(1)}><ChevronRight /></button>
        </div>
      </div>
      <div className="calendar-summary">
        <div><small>Em aberto no mês</small><b>{brl(totalRemaining(monthItems))}</b></div>
        <div><small>Recebido no mês</small><b>{brl(receivedTotal(monthReceipts))}</b></div>
        <div><small>Em atraso no mês</small><b className="late-text">{brl(totalRemaining(monthItems.filter(item => isOverdue(item, currentDay))))}</b></div>
      </div>
      <div className="calendar-weekdays">{['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'].map(day => <span key={day}>{day}</span>)}</div>
      <div className="calendar-grid">
        {Array.from({ length: offset }, (_, index) => <span className="calendar-blank" key={index} />)}
        {Array.from({ length: dayCount }, (_, index) => {
          const day = month + "-" + String(index + 1).padStart(2, "0");
          const dayItems = itemsByDay[day] ?? [];
          const balance = totalRemaining(dayItems);
          const received = receivedTotal(receiptsByDay[day] ?? []);
          const late = dayItems.some(item => isOverdue(item, currentDay));
          const classes = ["calendar-day", selectedDay === day && "selected", balance > 0 && "has-amount", day === currentDay && "today"].filter(Boolean);
          const label = date(day) + " · a receber " + brl(balance) + " · recebido " + brl(received);
          return <button key={day} className={classes.join(" ")} onClick={() => onPickDay(day)}
            aria-pressed={selectedDay === day} aria-label={label} title={label}>
            <span className="calendar-day-number">{index + 1}</span>
            {balance > 0 && <b className={late ? "calendar-late" : undefined}>{brl(balance)}</b>}
            {received > 0 && <b className="calendar-received">+ {brl(received)}</b>}
          </button>;
        })}
      </div>
      <div className="calendar-legend"><span><i className="legend-dot upcoming" /> A receber</span><span><i className="legend-dot late" /> Em atraso</span><span><i className="legend-dot paid" /> Recebido</span></div>
    </section>
    <section className="panel calendar-detail">
      <div className="calendar-detail-heading"><h2>{new Intl.DateTimeFormat("pt-BR", { dateStyle: "full" }).format(new Date(selectedDay + "T12:00:00"))}</h2></div>
            {selected.length > 0 && <>
        <h3>Parcelas do dia</h3>
        <ul className="calendar-installments">{selected.map(item => <li key={item.id}>
          <div>
            <b>{item.label}</b>
            <small>{item.kind === 'loan' ? 'Empréstimo' : 'Automóvel'} · Parcela {item.installment_number} · {collectionStatusText(item)}</small>
            {item.paid_cents > 0 && <small>Pago {brl(item.paid_cents)} de {brl(item.amount_cents)}</small>}
          </div>
          <div className="calendar-installment-amount">
            <strong>{brl(item.amount_cents - item.paid_cents)}</strong>
            {item.collection_status !== 'paid' && <CollectionAction item={item} busy={actions.busy}
              onReceive={() => actions.onReceive(item)} onPartial={() => actions.onPartial(item)} onLate={() => actions.onLate(item)} />}
          </div>
        </li>)}</ul>
      </>}
      {selectedReceipts.length > 0 && <>
        <h3>Pagamentos recebidos</h3>
        <ul className="calendar-receipts">{selectedReceipts.map(receipt => <li key={receipt.id}>
          <span><b>{receipt.label}</b><small>{receipt.kind === "loan" ? "Empréstimo" : "Automóvel"}{receipt.note && " · " + receipt.note}</small></span>
          <strong>{brl(receipt.amount_cents)}</strong>
        </li>)}</ul>
      </>}
      {!selected.length && !selectedReceipts.length && <div className="empty-state compact"><CalendarDays /><b>Sem parcelas ou pagamentos neste dia</b></div>}
    </section>
  </div>;
}
function LoanTable({loans,customers,installmentsByLoan,onPay,onOpen,onEdit,onDelete,onClosing}:{onClosing:(id:string,action:CloseAction)=>void;loans:Loan[];customers:Customer[];installmentsByLoan:Record<string,Installment[]>;onPay:(id:string)=>void;onOpen:(id:string)=>void;onEdit:(id:string)=>void;onDelete:(id:string)=>void}){const names=Object.fromEntries(customers.map(c=>[c.id,c.full_name]));return <div className="table-scroll"><table><thead><tr><th>Cliente</th><th>Valor emprestado</th><th>Total acordado</th><th>Saldo devedor</th><th>Parcelas</th><th>Status</th><th>Ações</th></tr></thead><tbody>{loans.map(l=>{const parts=installmentsByLoan[l.id]??[],left=receivableBalance(l.status,parts),paid=parts.filter(i=>i.paid_cents===i.amount_cents).length;return <tr key={l.id}><td><button className="table-person" onClick={()=>onOpen(l.id)}><span className="table-avatar">{(names[l.customer_id]??'?').slice(0,1)}</span><span><b>{names[l.customer_id]??'Cliente'}</b><small>{l.payment_frequency==='custom'?'Personalizado':l.payment_frequency==='weekly'?'Semanal':l.payment_frequency==='fortnightly'?'Quinzenal':'Mensal'}</small></span></button></td><td>{brl(l.principal_cents)}</td><td>{brl(l.agreed_total_cents)}</td><td><b>{brl(left)}</b></td><td>{paid}/{l.installment_count}</td><td><ReceivableStatus status={l.status}/></td><td><div className="row-actions"><RowActions onView={()=>onOpen(l.id)} onEdit={()=>onEdit(l.id)} onDelete={()=>onDelete(l.id)}/>{l.status==='active'&&<ReceivableActions balance={left} onPay={()=>onPay(l.id)} onClosing={action=>onClosing(l.id,action)}/>}</div></td></tr>})}</tbody></table>{!loans.length&&<div className="empty-state"><WalletCards/><b>Nenhum empréstimo encontrado</b><span>Registre um novo empréstimo para iniciar o controle.</span></div>}</div>}

function groupBy<T>(items:T[],key:(item:T)=>string){return items.reduce<Record<string,T[]>>((group,item)=>{const id=key(item);(group[id]??=[]).push(item);return group},{})}

function RowActions({onView,onEdit,onDelete}:{onView:()=>void;onEdit:()=>void;onDelete:()=>void}){return <div className="row-actions"><button className="icon-button row-action" aria-label="Ver" title="Ver" onClick={onView}><Eye size={15}/></button><button className="icon-button row-action" aria-label="Editar" title="Editar" onClick={onEdit}><Pencil size={15}/></button><button className="icon-button row-action danger-action" aria-label="Excluir" title="Excluir" onClick={onDelete}><Trash2 size={15}/></button></div>}

function VehicleInventoryTable({vehicles,search,onSearch,onView,onEdit,onDelete,onSell}:{vehicles:Vehicle[];search:string;onSearch:(value:string)=>void;onView:(id:string)=>void;onEdit:(vehicle:Vehicle)=>void;onDelete:(id:string)=>void;onSell:(id:string)=>void}){const items=vehicles.filter(v=>(v.model+' '+v.model_year+' '+v.plate).toLowerCase().includes(search.toLowerCase()));return <section className="panel table-panel"><div className="panel-heading"><div><span className="eyebrow">ESTOQUE</span><h2>Veículos cadastrados</h2><p className="panel-subtitle">Cadastre a compra e lance a venda depois.</p></div><SearchBox value={search} onChange={onSearch}/></div><div className="table-scroll"><table><thead><tr><th>Veículo</th><th>Placa</th><th>Compra</th><th>Valor de compra</th><th>Status</th><th>Ações</th></tr></thead><tbody>{items.map(v=><tr key={v.id}><td><b>{v.model}</b><small className="table-subline">{v.vehicle_type==='car'?'Automóvel':'Motocicleta'} · {v.model_year}</small></td><td>{v.plate||'—'}</td><td>{date(v.purchased_on)}</td><td>{brl(v.purchase_price_cents)}</td><td><span className={`pill ${v.status==='sold'?'success':'neutral'}`}>{v.status==='sold'?'Vendido':'Em estoque'}</span></td><td><div className="row-actions"><RowActions onView={()=>onView(v.id)} onEdit={()=>onEdit(v)} onDelete={()=>onDelete(v.id)}/>{v.status==='in_stock'&&<button className="quick-pay" onClick={()=>onSell(v.id)}>Lançar venda</button>}</div></td></tr>)}</tbody></table>{!items.length&&<div className="empty-state"><CarFront/><b>Nenhum veículo no estoque</b><span>Adicione automóveis e motocicletas antes de lançar uma venda.</span></div>}</div></section>}

function VehicleSalesTable({sales,installmentsBySale,search,onSearch,onView,onEdit,onDelete,onPay,onClosing}:{onClosing:(id:string,action:CloseAction)=>void;sales:VehicleSale[];installmentsBySale:Record<string,VehicleInstallment[]>;search:string;onSearch:(value:string)=>void;onView:(id:string)=>void;onEdit:(sale:VehicleSale)=>void;onDelete:(id:string)=>void;onPay:(id:string)=>void}){return <section className="panel table-panel"><div className="panel-heading"><div><span className="eyebrow">VENDAS</span><h2>Vendas lançadas</h2><p className="panel-subtitle">Condições, recebimentos e parcelas de cada veículo.</p></div><SearchBox value={search} onChange={onSearch}/></div><div className="table-scroll"><table><thead><tr><th>Veículo</th><th>Compra</th><th>Venda</th><th>Margem</th><th>Saldo</th><th>Parcelas</th><th>Status</th><th>Ações</th></tr></thead><tbody>{sales.map(s=>{const parts=installmentsBySale[s.id]??[],balance=receivableBalance(s.status,parts),paid=parts.filter(i=>i.paid_cents>=i.amount_cents).length;return <tr key={s.id}><td><b>{s.model}</b><small className="table-subline">{s.vehicle_type==='car'?'Automóvel':'Motocicleta'} · {s.model_year} · {date(s.sold_on)}</small></td><td>{brl(s.purchase_price_cents)}</td><td>{brl(s.sale_price_cents)}</td><td className={s.sale_price_cents>=s.purchase_price_cents?'amount-positive':'amount-negative'}>{brl(s.sale_price_cents-s.purchase_price_cents)}</td><td><b>{brl(balance)}</b></td><td>{paid}/{s.installment_count}</td><td><ReceivableStatus status={s.status}/></td><td><div className="row-actions"><RowActions onView={()=>onView(s.id)} onEdit={()=>onEdit(s)} onDelete={()=>onDelete(s.id)}/>{s.status==='active'&&<ReceivableActions balance={balance} onPay={()=>onPay(s.id)} onClosing={action=>onClosing(s.id,action)}/>}</div></td></tr>})}</tbody></table>{!sales.length&&<div className="empty-inline">Ainda não há vendas lançadas a partir do estoque.</div>}</div></section>}

function PaginatedRows<T>({ rows, label, children }: { rows: T[]; label: string; children: (items: T[]) => React.ReactNode }) {
  const [page, setPage] = useState(0);
  const lastPage = Math.max(0, Math.ceil(rows.length / 10) - 1);
  const current = Math.min(page, lastPage);
  const start = current * 10;
  return <>
    {children(rows.slice(start, start + 10))}
    {lastPage > 0 && <nav className="table-pagination" aria-label={label}>
      <button className="icon-button" onClick={() => setPage(current - 1)} disabled={current === 0} aria-label="Página anterior"><ChevronLeft size={18} /></button>
      <span aria-live="polite">Página {current + 1} de {lastPage + 1}</span>
      <button className="icon-button" onClick={() => setPage(current + 1)} disabled={current === lastPage} aria-label="Próxima página"><ChevronRight size={18} /></button>
    </nav>}
  </>;
}

function PaymentsTable({receipts,onView,onEdit,onDelete}:{receipts:Receipt[];onView:(id:string,kind:Receipt['kind'])=>void;onEdit:(id:string,kind:Receipt['kind'])=>void;onDelete:(id:string,kind:Receipt['kind'])=>void}){return <section className="panel table-panel"><div className="panel-heading"><div><span className="eyebrow">CAIXA</span><h2>Histórico de recebimentos</h2><p className="panel-subtitle">Pagamentos realizados e valores recebidos.</p></div></div><PaginatedRows rows={receipts} label="Páginas do histórico de recebimentos">{rows => <div className="table-scroll"><table><thead><tr><th>Cliente / veículo</th><th>Data</th><th>Contrato</th><th>Observação</th><th>Valor recebido</th><th>Ações</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td><b>{r.label}</b><small className="table-subline">{r.kind==='loan'?'Empréstimo':'Automóvel'}</small></td><td>{date(r.received_on)}</td><td>{brl(r.contractCents)}</td><td>{r.note||'—'}</td><td className="amount-positive">+ {brl(r.amount_cents)}</td><td><RowActions onView={()=>onView(r.parentId,r.kind)} onEdit={()=>onEdit(r.id,r.kind)} onDelete={()=>onDelete(r.id,r.kind)}/></td></tr>)}</tbody></table>{!rows.length&&<div className="empty-inline">Nenhum recebimento encontrado.</div>}</div>}</PaginatedRows></section>}

function PaymentEditModal({kind,paymentId,payments,vehiclePayments,onClose,onSubmit,error}:{kind:'loan'|'vehicle';paymentId:string;payments:Payment[];vehiclePayments:VehiclePayment[];onClose:()=>void;onSubmit:(event:React.FormEvent<HTMLFormElement>)=>void;error:string}){const payment=kind==='loan'?payments.find(p=>p.id===paymentId):vehiclePayments.find(p=>p.id===paymentId);if(!payment)return null;return <Modal title="Editar recebimento" subtitle="Altere a data e a observação do registro." onClose={onClose} error={error}><form onSubmit={onSubmit} className="form-grid"><input type="hidden" name="id" value={payment.id}/><label>Data do recebimento<input name="received_on" type="date" defaultValue={payment.received_on} required/></label><label>Valor recebido<input value={brl(payment.amount_cents)} readOnly/></label><label className="full">Observação<input name="note" defaultValue={payment.note} maxLength={500}/></label><div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancelar</button><button className="button primary"><Pencil size={15}/> Salvar alterações</button></div></form></Modal>}

function CloseReceivableModal({ target, busy, error, onClose, onSubmit }: {
  target: ClosingTarget; busy: boolean; error: string; onClose: () => void;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
}) {
  const settle = target.action === 'settle';
  const subject = target.kind === 'loan' ? 'empréstimo' : 'venda';
  const title = (settle ? 'Finalizar ' : 'Cancelar ') + subject;
  const cancellation = target.kind === 'vehicle'
    ? 'O veículo vinculado volta ao estoque. Os recebimentos registrados ficam no histórico.'
    : 'As parcelas em aberto saem das cobranças. Os recebimentos registrados ficam no histórico.';
  return <Modal title={title} subtitle={target.label} onClose={onClose} error={error}>
    <form className="form-grid" onSubmit={onSubmit}>
      <p className="full closure-copy">{settle ? 'Confirme o recebimento integral do saldo para quitar as parcelas em aberto.' : cancellation}</p>
      <label>Saldo em aberto<input value={brl(target.balance)} readOnly /></label>
      {settle && <label>Data do recebimento<input name="received_on" type="date" defaultValue={today()} required /></label>}
      <div className="modal-actions">
        <button type="button" className="button secondary" onClick={onClose}>Voltar</button>
        <button className="button primary" disabled={busy}>{settle ? 'Confirmar quitação' : 'Confirmar cancelamento'}</button>
      </div>
    </form>
  </Modal>;
}

function errorText(error:string){
  switch(error){
    case 'code_change': return 'Não foi possível alterar o código. Confira o código atual e se os novos códigos coincidem.';
    case 'cpf': return 'Este CPF já está cadastrado.';
    case 'cpf_invalid': return 'CPF inválido. Confira os 11 dígitos e os dígitos verificadores.';
    case 'phone': return 'Telefone inválido. Informe o DDD e 10 ou 11 dígitos.';
    case 'customer': return 'Confira o nome, o endereço e os dados do cliente.';
    case 'customer_save': return 'Não foi possível salvar o cliente. Confira sua conexão e tente novamente.';
    case 'access': return 'Seu acesso expirou. Entre novamente para salvar o cliente.';
    case 'customer_has_loans': return 'Este cliente possui empréstimos vinculados e não pode ser excluído.';
    case 'receivable_closed': return 'Este contrato já foi quitado ou cancelado, ou saiu da lista.';
    case 'receivable_archived': return 'Este contrato saiu da lista de cobrança. Atualize o painel para consultar o histórico.';
    case 'receivable_balance_changed': return 'O saldo mudou. Feche esta janela e abra a ação novamente para conferir o valor atualizado.';
    case 'installments': return 'Informe um valor válido para cada parcela, respeitando a quantidade definida.';
    case 'overpay': return 'O valor excede o saldo restante desta parcela.';
    case 'payment': return 'Não foi possível registrar o pagamento; confira o valor e tente novamente.';
    case 'vehicle': return 'Confira os dados do veículo e as condições da venda.';
    case 'action': return 'Não foi possível concluir a ação. Verifique os vínculos e tente novamente.';
    default: return 'Não foi possível salvar o empréstimo. Confira os campos e o cliente selecionado.';
  }
}
function successText(key:string){
  switch(key){
    case 'installment_late': return 'Parcela marcada como atrasada.';
    case 'payment': return 'Recebimento registrado e vinculado à parcela.';
    case 'customer': return 'Cliente cadastrado.';
    case 'customer_updated': return 'Cliente atualizado.';
    case 'customer_deleted': return 'Cliente excluído.';
    case 'loan': return 'Empréstimo criado.';
    case 'loan_updated': return 'Empréstimo atualizado.';
    case 'loan_cancelled': return 'Empréstimo cancelado.';
    case 'loan_settled': return 'Empréstimo quitado.';
    case 'vehicle_cancelled': return 'Venda cancelada.';
    case 'vehicle_settled': return 'Venda quitada.';
    case 'loan_deleted': return 'Empréstimo removido da lista.';
    case 'vehicle-stock': return 'Veículo salvo no estoque.';
    case 'vehicle_deleted': return 'Veículo e vendas vinculadas removidos da lista.';
    case 'vehicle': return 'Venda de veículo registrada.';
    case 'sale_updated': return 'Observações da venda atualizadas.';
    case 'sale_deleted': return 'Venda removida da lista.';
    case 'payment_updated': return 'Recebimento atualizado.';
    case 'payment_deleted': return 'Recebimento excluído.';
    case 'code': return 'Código de acesso alterado.';
    default: return 'Recebimento registrado.';
  }
}
function Modal({title,subtitle,onClose,children,wide=false,error='',saved=''}:{title:string;subtitle:string;onClose:()=>void;children:React.ReactNode;wide?:boolean;error?:string;saved?:string}){return <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose()}}><section className={`modal-card ${wide?'wide':''}`} role="dialog" aria-modal="true"><div className="modal-heading"><div><span className="eyebrow">LUC CRED</span><h2>{title}</h2><p>{subtitle}</p></div><button className="icon-button" onClick={onClose} aria-label="Fechar"><X/></button></div>{error&&<div role="alert" className="alert">{errorText(error)}</div>}{saved&&<div role="status" className="success-banner">{saved==='customer'?'Cliente cadastrado.':saved==='loan'?'Empréstimo criado com seu cronograma.':saved==='code'?'Código de acesso alterado.':saved==='vehicle'?'Venda de veículo registrada.':'Recebimento registrado.'}</div>}{children}</section></div>}


function CustomerDetails({customer,loans,installments,payments,onOpen}:{customer?:Customer;loans:Loan[];installments:Installment[];payments:Payment[];onOpen:(id:string)=>void}){if(!customer)return null;const visibleLoans=loans.filter(loan=>!loan.archived_at);const balance=visibleLoans.reduce((sum, loan)=>sum+receivableBalance(loan.status,installments.filter(i=>i.loan_id===loan.id)),0);return <><div className="detail-profile"><span className="customer-avatar big">{customer.full_name.slice(0,1)}</span><b>{customer.full_name}</b><span>{masksCpf(customer.cpf)}</span><small>{customer.phone||'Sem telefone'} · {customer.address||'Endereço não informado'}</small></div><div className="detail-stats"><div><small>Saldo devedor</small><b>{brl(balance)}</b></div><div><small>Empréstimos</small><b>{visibleLoans.length}</b></div></div><h3 className="detail-section-title">Empréstimos e acordos</h3>{visibleLoans.map(l=><button className="detail-loan" key={l.id} onClick={()=>onOpen(l.id)}><span><b>{brl(l.principal_cents)} emprestados</b><small>{date(l.lent_on)} · {l.installment_count} parcelas</small><ReceivableStatus status={l.status}/></span><b>{brl(receivableBalance(l.status,installments.filter(i=>i.loan_id===l.id)))}</b><ChevronRight size={17}/></button>)}<h3 className="detail-section-title">Histórico de pagamentos</h3>{payments.filter(p=>loans.some(l=>l.id===p.loan_id)).slice(0,12).map(p=><div className="history-row" key={p.id}><span className="history-icon"><ArrowDownLeft size={16}/></span><span><b>Pagamento recebido</b><small>{date(p.received_on)} · {p.note||'Sem observação'}</small></span><strong>+ {brl(p.amount_cents)}</strong></div>)}{!payments.length&&<div className="empty-inline">Ainda não há pagamentos registrados.</div>}</>}

function LoanDetails({loan,customers,installments,payments,onPay}:{loan?:Loan;customers:Customer[];installments:Installment[];payments:Payment[];onPay:()=>void}){if(!loan)return null;const due=loan.archived_at?0:receivableBalance(loan.status,installments);return <><div className="detail-profile"><span className="customer-avatar big">{customers.find(c=>c.id===loan.customer_id)?.full_name.slice(0,1)}</span><b>{customers.find(c=>c.id===loan.customer_id)?.full_name}</b><span>Empréstimo criado em {date(loan.lent_on)}</span><ReceivableStatus status={loan.status}/>{loan.archived_at&&<small>Empréstimo removido da lista</small>}</div><div className="detail-stats"><div><small>Saldo a receber</small><b>{brl(due)}</b></div><div><small>Total acordado</small><b>{brl(loan.agreed_total_cents)}</b></div></div><div className="loan-facts"><span>Principal <b>{brl(loan.principal_cents)}</b></span><span>Juros <b>{loan.interest_rate}% ao mês</b></span><span>Periodicidade <b>{loan.payment_frequency==='weekly'?'Semanal':loan.payment_frequency==='fortnightly'?'Quinzenal':loan.payment_frequency==='custom'?'Personalizada':'Mensal'}</b></span><span>Parcelas <b>{loan.installment_count}</b></span></div><button className="button primary full-button" onClick={onPay} disabled={!due}><ArrowDownLeft size={16}/> Registrar recebimento</button><h3 className="detail-section-title">Cronograma de parcelas</h3>{installments.map(i=><div className="installment-row" key={i.id}><span className={`installment-status ${i.paid_cents>=i.amount_cents?'done':!loan.archived_at&&loan.status==='active'&&i.due_on<today()?'late':''}`}>{i.paid_cents>=i.amount_cents?'✓':!loan.archived_at&&loan.status==='active'&&i.due_on<today()?'!':String(i.installment_number).padStart(2,'0')}</span><span><b>Parcela {i.installment_number}</b><small>{date(i.due_on)} · {brl(i.paid_cents)} recebido</small></span><strong>{brl(i.amount_cents)}</strong></div>)}<h3 className="detail-section-title">Recebimentos</h3>{payments.map(p=><div className="history-row" key={p.id}><span className="history-icon"><ArrowDownLeft size={16}/></span><span><b>{date(p.received_on)}</b><small>{p.note||'Pagamento registrado'}</small></span><strong>+ {brl(p.amount_cents)}</strong></div>)}</>}

function VehicleDetails({vehicle,onSell}:{vehicle?:Vehicle;onSell:()=>void}){if(!vehicle)return null;return <><div className="detail-profile"><span className="customer-avatar big"><CarFront size={20}/></span><b>{vehicle.model}</b><span>{vehicle.vehicle_type==='car'?'Automóvel':'Motocicleta'} · {vehicle.model_year}</span><small>{vehicle.plate||'Sem placa informada'} · {vehicle.status==='sold'?'Vendido':'Em estoque'}</small></div><div className="detail-stats"><div><small>Valor de compra</small><b>{brl(vehicle.purchase_price_cents)}</b></div><div><small>Data de aquisição</small><b>{date(vehicle.purchased_on)}</b></div></div>{vehicle.notes&&<p className="detail-note">{vehicle.notes}</p>}{vehicle.status==='in_stock'&&<button className="button primary full-button" onClick={onSell}><ArrowUpRight size={16}/> Lançar venda</button>}</>}

function VehicleSaleDetails({sale,installments,payments,onPay}:{sale?:VehicleSale;installments:VehicleInstallment[];payments:VehiclePayment[];onPay:()=>void}){if(!sale)return null;const due=sale.archived_at?0:receivableBalance(sale.status,installments);return <><div className="detail-profile"><span className="customer-avatar big"><CarFront size={20}/></span><b>{sale.model}</b><span>{sale.vehicle_type==='car'?'Automóvel':'Motocicleta'} · {sale.model_year}</span><small>Venda em {date(sale.sold_on)}</small><ReceivableStatus status={sale.status}/>{sale.archived_at&&<small>Venda removida da lista de Automóveis</small>}</div><div className="detail-stats"><div><small>Saldo a receber</small><b>{brl(due)}</b></div><div><small>Preço de venda</small><b>{brl(sale.sale_price_cents)}</b></div></div><div className="loan-facts"><span>Compra <b>{brl(sale.purchase_price_cents)}</b></span><span>Margem <b>{brl(sale.sale_price_cents-sale.purchase_price_cents)}</b></span><span>Juros <b>{sale.interest_rate}%</b></span><span>Parcelas <b>{sale.installment_count}</b></span></div>{sale.notes&&<p className="detail-note">{sale.notes}</p>}<button className="button primary full-button" onClick={onPay} disabled={!due}><ArrowDownLeft size={16}/> Registrar recebimento</button><h3 className="detail-section-title">Cronograma de parcelas</h3>{installments.map(item=><div className="installment-row" key={item.id}><span className={`installment-status ${item.paid_cents>=item.amount_cents?'done':!sale.archived_at&&sale.status==='active'&&item.due_on<today()?'late':''}`}>{item.paid_cents>=item.amount_cents?'✓':item.due_on<today()?'!':String(item.installment_number).padStart(2,'0')}</span><span><b>Parcela {item.installment_number}</b><small>{date(item.due_on)} · {brl(item.paid_cents)} recebido</small></span><strong>{brl(item.amount_cents)}</strong></div>)}<h3 className="detail-section-title">Recebimentos</h3>{payments.map(payment=><div className="history-row" key={payment.id}><span className="history-icon"><ArrowDownLeft size={16}/></span><span><b>{date(payment.received_on)}</b><small>{payment.note||'Pagamento registrado'}</small></span><strong>+ {brl(payment.amount_cents)}</strong></div>)}</>}
