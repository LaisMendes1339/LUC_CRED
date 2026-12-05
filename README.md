# Luc Cred

Painel privado para controlar clientes, empréstimos, cronogramas, pagamentos e saldos. A aplicação usa Next.js e Supabase Auth/Postgres.

## Banco de dados

No projeto Supabase dedicado do Luc Cred, aplique os arquivos em `supabase/migrations` em ordem crescente. As migrações criam as tabelas de clientes e empréstimos, ativam RLS, limitam as funções de escrita a uma sessão autorizada e configuram a validação segura do código de acesso.

Em **Authentication → Sign In / Providers**, habilite **Allow anonymous sign-ins** para que o app possa trocar o código por uma sessão. Mesmo com essa opção habilitada, a sessão só acessa o painel depois que o banco valida o código.

## Acesso

O código inicial é `1234`. Entre no painel e use o botão de configurações para substituí-lo. O banco armazena somente um hash do código. Cinco tentativas inválidas bloqueiam novas tentativas por 15 minutos.

Configure `.env.local` a partir de `.env.example`, preenchendo a URL do projeto e a chave pública anon/publishable do Supabase. Nunca use a chave `service_role` no navegador.

```powershell
npm.cmd install
npm.cmd run dev
```

## Empréstimos e recebimentos

Valores monetários são salvos em centavos. A modalidade de juros mensais sugere parcelas iguais pelo cálculo linear `principal × (1 + taxa × meses) / parcelas`; é possível substituir o valor ou informar cada parcela. A opção de valores combinados soma as parcelas informadas. A periodicidade controla vencimentos semanais, quinzenais, mensais ou a cada 30 dias quando personalizada.

Pagamentos parciais e antecipados são distribuídos pelas parcelas pendentes mais antigas, em uma única transação.

## Publicação

Hospede como aplicação Node.js compatível com Next.js, configure as variáveis `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_ANON_KEY` e permita o domínio publicado nas URLs de autenticação do Supabase. Use HTTPS e não publique `.env.local`.
