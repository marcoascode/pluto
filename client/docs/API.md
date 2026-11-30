# Contrato da API — Pluto Mídia

O front (React + Vite) chama sempre `/api/<rota>` no mesmo domínio. Em desenvolvimento o proxy do Vite
(`VITE_API_PROXY_TARGET`) e em produção o Nginx repassam para o servidor Node.js **removendo o prefixo `/api`**,
então **as rotas abaixo são as do servidor Node, sem `/api`**. Detalhes em `docs/INTEGRACAO.md`.
Os tipos exatos de cada resposta estão em `src/types/api.ts` (é a fonte da verdade).

## Regras gerais

| Tema | Regra |
|---|---|
| Autenticação | Cookie de sessão **httpOnly, Secure, SameSite=Lax** (nome sugerido `pluto_session`; o front não lê o cookie, só envia com `credentials: 'include'`). O front nunca vê o token. |
| Erros | JSON `{ "error": { "code": "…", "message": "…" } }`. `401` = sessão expirada (o front manda para /login). `403` = sem permissão, domínio ou Empresa fora do alcance. |
| Escopo | **Toda** consulta de métricas passa por `scope()` (`server/src/auth/scope.ts`): Admin/SuperAdmin veem tudo · **sócio** de uma Empresa vê a Empresa inteira · **Gerente** vê os Squads dele · **Gestor** vê os domínios que gere e, em cada um, **só as campanhas das contas ligadas a ele** (a receita não atribuída do domínio só entra se ele for o único gestor). `domain` fora → `403 forbidden_domain`; `company` fora → `403 forbidden_company`. |
| Empresa | Toda rota de métricas aceita `company=<id>` (seletor "Empresa" do topo): reduz o escopo aos domínios dos Squads daquela Empresa. |
| Permissões | Módulos desligados para o Gestor em Usuários & Squads → Permissões respondem `403 forbidden_module` (Relatórios, URLs, Google Ads, Meta Ads, Ad Manager, Attribution Health, UTM Debugger). `/admin/*` é só Admin e SuperAdmin; conectar integrações (OAuth) e mudar a frequência do sync é só SuperAdmin (`403 superadmin_only`). |
| Filtros comuns | `from`, `to` (YYYY-MM-DD, inclusivo, no timezone da organização), `domain` (opcional), `company` (opcional), `currency` (`USD` \| `BRL` \| `EUR`). |
| Dinheiro | Já convertido para `currency` pela taxa **do dia de cada linha** (nunca somar moedas diferentes). Em **BRL**, a receita do Ad Manager usa **cotação − deságio** do dia (Moedas); o custo usa a cotação cheia. |
| Percentuais | Em pontos: `38.7` = 38,7%. Sem dado → `null`. |
| Papéis | `gestor` (domínio + contas dele, módulos liberados) · `gerente` (vários Squads, módulos liberados, **sem** `/admin`) · `admin` (tudo, inclusive CRUD de contas, menos conectar/frequência/janela/limpeza) · `superadmin` (tudo). Só SuperAdmin cria, edita ou promove SuperAdmin; o admin principal é sempre SuperAdmin. |
| Fórmulas | **Revenue** = receita bruta do Ad Manager × (1 − revShare do domínio no dia) · **Spend** = Google Ads + Meta Ads + IVA · **IVA** = Meta Ads × 13,83% · Profit = Revenue − Spend · ROI = Profit / Spend × 100 · Margem = Profit / Revenue × 100 · RPS = Revenue / Sessions × 1000 · Fill = Impressions / Ad Requests · **Drop-off = (Responses served − Impressions) / Responses served × 100** · Meta % / Google % = custo da plataforma / Spend × 100. |
| Receita sem atribuição | Nunca rateada entre campanhas. Entra no total do domínio como `unattributedRevenue`. |
| Comparação | `comparison` = mesmo número de dias imediatamente antes. Se o período inclui hoje e tem mais de 1 dia, compara sem o dia de hoje. Se é só hoje → `null`. |

## Autenticação e usuário

| Método | Rota | Corpo / Query | Resposta |
|---|---|---|---|
| POST | `/auth/login` | `{ email, password }` | `{ user }` + grava o cookie. **0.18.18:** com 2FA ativo (e sem computador confiável) responde `{ mfaRequired: true }` e grava só o cookie de desafio (5 min); a sessão sai em `/auth/login/2fa`. Bloqueado: `429 mfa_locked` |
| POST | `/auth/login/2fa` | `{ code \| recoveryCode, trustDevice? }` | `{ user, recoveryLeft }` + cookie da sessão (com a "sessão de edição" de 15 min já aberta). `trustDevice`: não pede o código no login por 30 dias (editar campanha pede de novo). Erros: `401 mfa_challenge_expired`, `422 mfa_wrong_code`, `429 mfa_locked` (5 erros → 15 min) |
| GET | `/auth/2fa` | — | `MfaInfo` `{ enabled, required, recoveryLeft, freshUntil }` |
| POST | `/auth/2fa/setup` | — | `{ secret, otpauthUrl, qrDataUrl }` — segredo pendente (só aparece aqui). `409` se já ativo |
| POST | `/auth/2fa/activate` | `{ code }` | `{ recoveryCodes: string[6] }` (mostrados uma vez; no banco só o hash argon2id) |
| POST | `/auth/2fa/verify` | `{ code \| recoveryCode }` | `MfaInfo` — renova a "sessão de edição" (exigida pelas rotas que alteram o Google Ads: `403 mfa_required` quando o último código tem mais de 15 min) |
| POST | `/auth/2fa/disable` | `{ code \| recoveryCode }` | 204. Só quem não é obrigado (`mfaRequired` = Gestor/Gerente com `canEditGoogleAds`; senão `403 mfa_required_for_role`) |
| POST | `/auth/2fa/forget-device` | — | 204. Este navegador volta a pedir o código no login |
| POST | `/auth/logout` | — | 204, apaga o cookie |
| GET | `/auth/me` | — | `{ user }` ou 401 |
| POST | `/auth/forgot-password` | `{ email }` | 204 (sempre, para não revelar se o e-mail existe) |
| POST | `/auth/change-password` | `{ currentPassword \| null, newPassword }` | 204. `currentPassword` null só quando `mustChangePassword`. Senha: 10+ caracteres com letras e números. Encerra as outras sessões |
| POST | `/auth/reset-password` | `{ token, newPassword }` | 204. `token` vem do link do e-mail (`/login?reset=…`), vale 1 h e uma vez só |
| GET/PUT | `/me/preferences` | `Preferences` | `Preferences` (métricas escolhidas, densidade, ordem dos domínios…) |
| GET | `/me/domains` | `company?` | `{ domains: string[] }` (os que o usuário pode ver, já filtrados pela Empresa) |
| GET | `/me/companies` | — | `{ companies: MyCompany[] }` — Empresas visíveis com sócios, Squads e domínios (seletor do topo) |
| GET | `/companies/:id/overview` | `from`, `to`, `currency` | `CompanyOverviewResponse` — totais, comparação, série diária, Squads → domínios → gestores. `403` fora do alcance |
| GET | `/search` | `q` | `{ results: SearchResult[] }` (campanhas por nome/ID, domínios) |

## Métricas

| Método | Rota | Query extra | Resposta (`src/types/api.ts`) |
|---|---|---|---|
| GET | `/dashboard` | — | `DashboardResponse` (métricas, comparação, série diária **dos últimos 14 dias no mínimo**, domínios, `lastSyncAt`) |
| GET | `/domains/summary` | — | `{ domains: DomainSummary[] }` |
| GET | `/domains/:hostname` | — | `DomainDetailResponse` (inclui `campaignTotals` só das campanhas) |
| GET | `/campaigns` | `platform=google\|meta`, `accountId?`, `includePaused?` | `CampaignsResponse` (com `roiDays` = ROI Hoje, D-1, D-2, D-3) |
| GET | `/campaigns/:platform/:id/children` | — | `CampaignChildrenResponse` (Google: Ad Group → Ad · Meta: Ad Set → Ad) |
| GET | `/campaigns/:platform/:id/countries` | — | `CampaignCountriesResponse` |
| GET | `/urls` | `origin?` (`google`, `meta`, `none` ou `utm:<valor>`) | `UrlsResponse`: `urls` (domínio + slug) e `origins` (receita/custo por origem: Google Ads, Meta Ads, cada utm_source de retenção como push/whatsapp, Sem origem). `origin` filtra as URLs |
| GET | `/placements/filters` | `domain` (obrigatório) | `PlacementFiltersResponse` — contas e campanhas Google Ads do domínio |
| GET | `/placements` | `domain` (obrigatório), `accounts?`, `campaigns?` (listas separadas por vírgula; vazio = todas) | `PlacementsResponse` — placements agrupados pelo domínio principal |
| GET | `/placements/campaigns` | os mesmos + `placement`, `level=root\|host` | `PlacementCampaignsResponse` — campanhas que gastaram no placement |
| GET | `/gam/summary` | — | `GamSummaryResponse` |
| GET | `/reports/daily` | `month=YYYY-MM`, `domain?`, `currency` (sem `from`/`to`) | `DailyReportResponse` — um dia por linha do mês + `total` do mês |
| GET | `/reports/monthly` | `months` (padrão 14, máx. 36), `domain?`, `currency` | `MonthlyReportResponse` — um mês por linha (atual primeiro) + `total` |
| GET | `/attribution/health` | — | `AttributionHealthResponse` |
| GET | `/utm/templates` | — | `UtmTemplates` |
| POST | `/utm/debug` | `{ url }` | `UtmDebugResponse` |
| GET | `/fx/latest` | — | `FxLatest` |
| GET | `/fx/history` | `days` | `{ rows: FxHistoryRow[] }` |

## Relatórios (aba "Relatórios")

- `/reports/daily` e `/reports/monthly` seguem as mesmas regras de Squad e moeda das outras rotas (gestor com `domain` fora do Squad → `403`).
- Cada dia/mês já vem convertido pela taxa **de cada dia** antes de somar.
- `partial: true` quando a linha contém hoje ou D-1 a D-3 (receita ainda pode ser ajustada).
- Devolva **todas** as métricas de `Metrics`; o usuário escolhe as colunas no front ("Selecionar métricas").
- SQL (PostgreSQL): `GROUP BY to_char(m.date, 'YYYY-MM')` sobre `daily_metrics` — ver `server/src/services/metrics.ts`.

## Placements (aba "Placements", em Campanhas)

Onde os anúncios do Google Ads apareceram (sites, apps, YouTube) × receita do Ad Manager naquele placement.

- **Fluxo da tela:** 1) Domínio (obrigatório) → 2) Contas Google Ads do domínio → 3) Campanhas → "Pesquisar placements". Sem domínio a rota responde `422 domain_required`. Domínio fora do Squad → `403`. Permissão: `campaigns.google.view`.
- O Domínio do topo some nesta tela (é o passo 1). Data e Moeda do topo continuam valendo. A pesquisa aplicada fica na URL do front (`/placements?d=&a=&c=`).
- **Spend** = custo do Google Ads no placement (`detail_placement_view`: Display, Demand Gen, YouTube). Pesquisa não tem placement; Performance Max não informa custo por placement.
- **Revenue** = receita bruta do Ad Manager pelo key-value `placement` × (1 − revShare do domínio no dia). Sem IVA (é só Google).
- **Chave do placement** (igual nos dois lados): host sem `www.` (`lp.site.com`), `youtube.com` para vídeos/canais, `mobileapp::…` para apps.
- **Agrupamento:** `PlacementGroup.key` = domínio principal (`lp.site.com`, `m.site.com` → `site.com`; respeita `com.br`, `co.uk`…). `children` traz cada subdomínio (inclui o próprio domínio quando ele aparece).
- Cada linha traz `roiDays` (ROI Hoje/D-1/D-2/D-3) e `recent` (`[spend, revenue]` desses 4 dias) para o front calcular o ROI D-x do total quando a lista é filtrada.
- Busca, "Dão ROI / Prejuízo", critério (ex.: ROI ≤ −10%), ordenação e "Selecionar métricas" são feitos no front sobre a resposta.
- Sessions e RPS dependem do tracking próprio do site (vêm 0 / null até existir).

## Ordem das colunas e blocos de métricas

"Selecionar métricas" é separado em blocos (`BLOCKS` em `src/lib/metrics.ts`, com `ListSubheader`) e as colunas seguem essa ordem:
- **Resultados**: Receita · Despesas · IVA · ROI (Receita − Google − Meta − IVA) · ROI % (ROI ÷ Despesas) · Margem · RNA (não atribuída) · Atribuição
- **Despesas**: Custo Google · Custo Meta · IVA · Google % · Meta % · Impressões Meta · Cliques Meta (link_click) · CPC-L · Resultados (conversas iniciadas 7d) · CPR · Leads · CPL (+ métricas de tráfego das campanhas)
- **Receitas**: Receita · Imp. ADX · Cliques ADX · CPC ADX · CTR · eCPM · Respostas servidas · Viewability · Drop-off · Fill Rate · Sessões · RPS (Receita ÷ Sessões) · RPM de Sessão (RPS × 1000)

Receita e IVA aparecem em dois blocos e são uma coluna só (no primeiro bloco). CPC-L, CPR e CPL usam o custo Meta **sem IVA** (como no Gerenciador de Anúncios).
Relatórios mistos (Relatórios e URLs) mostram o cabeçalho dos 3 blocos (`components/ui/MetricBlocks.tsx`). Nas telas de campanha, ROI % e ROI Hoje / D-1 / D-2 / D-3 continuam **sempre na ponta direita** (`roiLast()`).

## Finance (Caixa Empresa e Custos) — Admin/SuperAdmin e sócios (`company_users`); os outros recebem `403 forbidden_finance`
| Método | Rota | Corpo / query | Resposta / regra |
|---|---|---|---|
| GET | `/finance/overview` | `company?`, `from`/`to` (`YYYY-MM`, padrão mês anterior → atual, máx. 36), `currency` | `FinanceOverview`: `cash` (caixa estimado por Empresa e total), `months` (fechamento: receita, Google, Meta, IVA, custos por categoria, resultado, margem, quebra por Empresa), `totals`, `outside` (Admin: domínios sem Empresa) |
| GET | `/finance/costs` | `company?`, `month`, `currency` | `FinanceCostsResponse`: custos com `appliesInMonth` e `monthAmount` convertido + totais do mês |
| POST / PUT | `/finance/costs` · `/finance/costs/:id` | `{ companyId, name, category, amount, currency, recurrence: monthly\|once, startMonth, endMonth?, payDay, notes? }` | custo. Categorias: tools, domains, hosting, team, taxes, services, other |
| DELETE | `/finance/costs/:id` | — | 204 |
| POST | `/finance/cash` | `{ companyId, date, kind: balance\|deposit\|withdrawal, amount, currency, note? }` | `balance` = saldo conferido no banco (fim do dia). Data futura → 422 |
| DELETE | `/finance/cash/:id` | — | 204 |

Caixa estimado = último saldo conferido + (receita − anúncios) dos dias seguintes − custos com dia de pagamento depois dele + aportes − retiradas. Receita por competência. Custos convertidos pela cotação do último dia do mês (ou de hoje).

## Drop-off (Google Ad Manager)

- Fórmula: `dropOffRate = (responsesServed − impressions) / responsesServed × 100` — porcentagem de respostas de anúncio que não viraram impressão (mesma definição do Google para AdSense/Ad Exchange).
- `responsesServed` vem do relatório do Ad Manager (`RESPONSES_SERVED` na Ad Manager API v1 / "Total code served count" na UI). Não há um campo "drop-off" pronto na API: ele é **calculado** pelo servidor, sempre a partir das somas (nunca média de percentuais).
- Precisa estar em todas as quebras: total, dia, domínio, **URL**, país e campanha (via key-values).
- Alertas da tela de URLs: ≥ 20% vermelho, 12–20% amarelo; só entram URLs com ≥ 200 respostas servidas no período.

## IVA (Meta Ads)

- `iva` = gasto da Meta × 13,83% (`app_settings.meta_iva_rate`). É gravado em `daily_metrics.iva_usd` na importação (com a alíquota vigente) e entra em `spend` junto com Google e Meta.
- `metaSpend` é o gasto da Meta **sem** IVA; `spend` já inclui o IVA. Nos relatórios aparece como a coluna **IVA**, ao lado de Custo Google e Custo Meta.
- Para mudar a alíquota: `UPDATE app_settings SET value = '{"rate": 0.1383}' WHERE key = 'meta_iva_rate';` (vale para as próximas importações; a janela D-3 → hoje é recalculada no próximo sync).

## revShare (por domínio)

- Percentual da receita do Ad Manager que a Network (ex.: Publeno) retém. Fica em `domain_rev_shares (domain_id, valid_from, rev_share)`.
- `revenue` (o que aparece em todas as telas) = receita bruta × (1 − revShare vigente **no dia da linha**). O revShare **não** aparece em relatório nem no seletor de métricas.
- `PATCH /admin/domains/:hostname` com `{ revShare: 20, revShareFrom?: "YYYY-MM-DD" }`. O primeiro valor vale para todo o histórico; os seguintes valem a partir de `revShareFrom` (padrão: hoje), sem mudar os dias anteriores.
- `grossRevenue` continua na API (uso interno), mas não é exibido.

## Edição Google Ads (0.18.20) — flag `canEditGoogleAds`; Gestor/Gerente precisam de 2FA conferido há menos de 15 min (`403 mfa_required`)

| Método | Rota | Corpo | Resposta / regra |
|---|---|---|---|
| PUT | `/google-ads/campaigns/:id/target` | `{ value }` | `GadsEditResponse`. CPA desejado (moeda da conta) ou ROAS desejado (razão: 3.5 = 350%), conforme a estratégia. Vai numa única `googleAds:mutate` atômica para a campanha **e** todos os grupos ativos (Geração de demanda: se o Google recusar nos grupos, grava só na campanha → `status: partial`). `409 gads_target_not_editable` quando a estratégia não usa meta, é de carteira ou está sem meta definida |
| PUT | `/google-ads/campaigns/:id/budget` | `{ amount }` | `GadsEditResponse`. Orçamento diário (moeda da conta). `409 gads_budget_not_editable` para orçamento por período |

Regras no servidor: campanha fora do alcance do usuário → `404`; mais de `GOOGLE_ADS_EDIT_PER_HOUR` (30) alterações na última hora → `429 gads_rate_limit`; recusa do Google → `502 google_ads_error` com a mensagem; sem developer token/MCC → `503`. Depois de salvar, o servidor relê a campanha no Google e devolve o valor que ficou (`value`). Tudo (inclusive recusas) vai para `gads_changes` (somente inclusão). `GOOGLE_ADS_EDIT_VALIDATE_ONLY=true`: o Google só valida (`status: validated`).

**Placements (0.18.21)** — escopo na query, igual à tela de Placements (`domain`, `accounts`, `campaigns`, `from`, `to`):

| Método | Rota | Corpo | Resposta / regra |
|---|---|---|---|
| GET | `/placements/criteria` | — | `PlacementCriteriaResponse`: exclusões (campanha e lista "Pluto · exclusões") e segmentações vigentes, lidas ao vivo no Google Ads, com quem/quando quando vieram do dash |
| POST | `/google-ads/placements/exclude` | `{ placements[], target: 'campaigns' \| 'list', campaignIds? }` | `PlacementEditResult`. Sem `campaignIds`: campanhas onde apareceu no período. `list`: só Gerente/Admin/SuperAdmin (`403 gads_list_forbidden`); cria a lista e liga às campanhas de Display/Vídeo/Geração de demanda que ainda não a têm |
| POST | `/google-ads/placements/target` | `{ placements[], campaignId }` | `PlacementEditResult`. Só Display (`409 gads_target_display_only`); todos os grupos ativos |
| POST | `/google-ads/placements/remove` | `{ resources[] }` | `PlacementEditResult`. resourceName vindo de `/placements/criteria` |

Até 100 placements por ação; envio com `partialFailure` (o que o Google recusa volta em `failed`; duplicado conta em `already`).

`GET /campaigns?platform=google` devolve em cada campanha `gads: GadsColumns` (Custo/Conv do período, meta, orçamento, `sharedWith` do orçamento compartilhado, `usdRate`) e `GET /campaigns/google/:id/children` devolve `gadsTarget` em cada grupo.

## Administração (Admin e SuperAdmin — o servidor responde 403 para Gestor e Gerente)

Implementado em `server/src/routes/admin/*`. Erros de regra de negócio voltam como `409` (conflito) ou `422` (dado inválido) com `{ error: { code, message } }`.

### Registro de alterações (0.18.22)
| Método | Rota | Query | Resposta |
|---|---|---|---|
| GET | `/admin/gads-log` | `user?`, `kind?` (`target` \| `budget` \| `placement`), `account?`, `before?` | `{ items: GadsLogItem[], next }`. Uma ação em lote = um item com `rows`. Paginação por `before` (início do lote), 50 por página. Admin: só contas das Empresas dele e usuários que ele vê |
| GET | `/admin/gads-log/filters` | — | `{ users, accounts, kinds }` |
| GET | `/admin/security-log` | `user?`, `before?` | `{ items: SecurityLogItem[], next }` (eventos de `security_events`) |

### Usuários e permissões
| Método | Rota | Corpo | Resposta / regra |
|---|---|---|---|
| GET | `/admin/users` | — | `{ users: User[] }` |
| POST | `/admin/users` | `CreateUserRequest` | `201 CreateUserResponse`. Senha temporária gerada no servidor (hash argon2id) e enviada por e-mail; `inviteSent: false` se o SMTP falhar. Vínculos: `squadIds` (só Gerente), `companyIds` (sócio, qualquer papel), `domains: DomainLink[]` (só Gestor: domínio + contas Google/Meta que ele usa ali; as contas entram também nas contas do domínio) |
| PATCH | `/admin/users/:id` | `UpdateUserRequest` | `User`. Cada campo de vínculo que vier substitui o anterior; trocar o papel limpa os vínculos que não valem para o novo papel. Não pode mudar a própria permissão nem se desativar; admin principal é sempre SuperAdmin. Admin não altera SuperAdmin (`403 superadmin_only`). `disabled` encerra as sessões |
| DELETE | `/admin/users/:id` | — | 204. Bloqueado para o admin principal e para si mesmo |
| POST | `/admin/users/:id/resend-invite` | — | `{ inviteSent }`. Gera nova senha temporária (só para `invited`) |
| PUT | `/admin/users/:id/google-ads-edit` | `{ enabled }` | `User`. **0.18.18 · só SuperAdmin** (Admin recebe 403). Libera a edição de campanhas Google Ads; Gestor e Gerente que recebem são obrigados a ativar o 2FA (0.18.19: Admin e SuperAdmin nunca) (o servidor responde `403 mfa_setup_required` em todas as rotas fora de `/auth/*` até ativar) |
| POST | `/admin/users/:id/2fa/reset` | — | `User`. **0.18.18:** apaga o 2FA (segredo, códigos de recuperação, computadores confiáveis) e encerra as sessões. Admin não reseta SuperAdmin. Fica em `security_events` |
| GET | `/admin/permissions` | — | `PermissionsResponse` |
| PUT | `/admin/permissions` | `{ gestor?: Capability[], gerente?: Capability[] }` | `PermissionsResponse`. Capacidades `admin.*` são ignoradas para Gestor e Gerente |

### Empresas
| Método | Rota | Corpo | Resposta / regra |
|---|---|---|---|
| GET | `/admin/companies` | — | `{ companies: Company[] }` |
| POST · PUT | `/admin/companies` · `/admin/companies/:id` | `{ name, partnerIds, squadIds }` | `Company`. Um Squad fica em uma Empresa só (escolher aqui tira da anterior). `409 company_exists` com nome repetido |
| DELETE | `/admin/companies/:id` | — | 204. Os Squads ficam sem Empresa |

### Squads
| Método | Rota | Corpo | Resposta / regra |
|---|---|---|---|
| GET | `/admin/squads` | — | `{ squads: Squad[] }` |
| POST · PUT | `/admin/squads` · `/admin/squads/:id` | `{ name, domains, companyId? }` | `Squad`. Um domínio fica em um Squad só (se estava em outro, muda). `userIds` = Gerentes que veem o Squad |
| DELETE | `/admin/squads/:id` | — | 204. Domínios ficam sem Squad; Gerentes deixam de ver; gestores continuam pelos vínculos deles |

### Domínios
| Método | Rota | Corpo | Resposta / regra |
|---|---|---|---|
| GET | `/admin/domains` | — | `{ domains: Domain[] }` |
| POST | `/admin/domains` | `{ hostname }` | `201 Domain` (normaliza: sem https://, www. e caminho) |
| PATCH | `/admin/domains/:hostname` | `DomainInput` | `Domain`. Renomear, ativar/desativar, Squad, contas Google/Meta (ids), `gamAccountId` (a conta do Ad Manager do domínio — uma só). `managers` (gestores + contas) vem na resposta e é editado em `/admin/users` |
| DELETE | `/admin/domains/:hostname` | — | 204. `409 domain_has_data` se tiver histórico (desative em vez de excluir) |
| POST | `/admin/domains/:hostname/wp-password` | — | 0.17 · `{ user, password }` (senha WP aberta). `Cache-Control: no-store`; grava quem abriu em `domain_secret_access`. Só Admin/SuperAdmin |

0.17 · `DomainInput` também aceita `registrar`, `expiresOn` (YYYY-MM-DD), `hosting`, `wpUser`, `wpPassword` (texto grava, `null` apaga; a senha fica criptografada com AES-256-GCM e nunca volta no `GET`, só `hasWpPassword`) e `accountsFrom` (data a partir da qual a mudança de contas vale; não pode ser futura).

### Contas × Sites (0.17 · Gestor, Gerente, Admin, SuperAdmin; o servidor filtra pelo alcance)
| Método | Rota | Corpo | Resposta |
|---|---|---|---|
| GET | `/links` | — | `{ viewer: { role, canDate, canAssign, today }, domains, accounts: [{ id, name, provider, externalId, domains: [{ id, hostname, editable }], since, history: [{ id, from, domains, by, at }] }] }`. Gestor: só as contas e os domínios atribuídos a ele |
| PUT | `/links/:accountId` | `{ domainIds, from? }` | Liga a conta aos sites (vínculos de outros responsáveis ficam). `from` só para Gerente/Admin/SuperAdmin (Gestor = hoje; outra data → 403). Futuro → `409 future_date` |
| PATCH | `/links/history/:id` | `{ from }` | Muda a data de uma mudança (Gerente+). `409 date_taken` se já houver outra no mesmo dia |
| DELETE | `/links/history/:id` | — | 204. Exclui a mudança; os dias passam a seguir o período anterior (Gerente+) |
| GET | `/links/assignments` | — | `{ gestores: [{ id, name, email, domains, accounts, otherDomains, otherAccounts }], accounts, domains }` (Gerente+) |
| PUT | `/links/assignments/:userId` | `{ domainIds?, accountIds? }` | Atribui domínios e contas ao gestor. Só mexe no que está no alcance de quem edita |

Regra da despesa: no dia D, a conta paga os sites do período com a maior data `≤ D` (`account_domain_history`). Até a data de uma mudança a despesa fica no site antigo; a partir dela, no novo. Os syncs (Google Ads, Meta, Placements) e a troca manual de domínio da campanha seguem essa regra.
| PUT | `/admin/utm-templates` | `{ google, meta }` | `UtmTemplates` |

**Domínio técnico `sem-dominio` ("Sem domínio"):** vem em `/admin/domains` com `technical: true`. Recebe o custo de campanhas sem domínio identificável (ex.: Meta de mensagens/chatbot) para o spend e o IVA baterem com a fatura. Só Admin/SuperAdmin enxergam (em `/dashboard`, `/domains/*`, `/campaigns`…). Para Gestor/Gerente/sócio ele não existe: `?domain=sem-dominio` → `403`. PATCH/DELETE → `409 technical_domain`; não entra em Squad, gestor, conta nem rede do Ad Manager (também bloqueado no banco).

### Campanhas sem domínio (mapeamento manual campanha → domínio)
| Método | Rota | Corpo | Resposta / regra |
|---|---|---|---|
| GET | `/admin/campaigns/unmapped?platform=meta&days=30` | — | `{ platform, days, campaigns: UnmappedCampaign[], totals: { spend, rows } }`. Campanhas com custo em "Sem domínio" nos últimos `days` dias (as do aviso da conta) + as ativas ainda sem domínio. `spend` em USD com IVA |
| PATCH | `/admin/campaigns/:id` | `{ domain: "site.com" \| null, platform?: "meta" \| "google", resync?: true }` (ou `domainId`) | `{ campaign: { id, platform, name, domain, domainManual }, movedRows, resync: "started" \| "queued" \| null }`. `:id` = id da campanha na plataforma. Grava `campaigns.domain_id` + `domain_manual` (o sync não troca e vale sobre o link dos anúncios). Move na hora as linhas já gravadas dessa campanha para o domínio (inclusive as de "Sem domínio") e roda o job de métricas da plataforma em segundo plano (`queued` = já estava rodando; roda de novo ao terminar). `domain: null` volta para o automático. `409 technical_domain` / `409 domain_inactive` / `404` |

`GET /campaigns` traz `noDomain: true` (e `domain: "sem-dominio"`) nas campanhas sem domínio, só para Admin; a tela mostra o seletor de domínio no lugar do domínio. `domainManual: true` quando o domínio foi definido à mão.

### Integrações, contas e sincronização
| Método | Rota | Corpo | Resposta / regra |
|---|---|---|---|
| GET | `/admin/integrations` | — | `IntegrationsResponse` (resumo das 3 conexões) |
| POST | `/admin/integrations/:provider/oauth/start` | — | **Só SuperAdmin.** `{ authorizeUrl }` — o front redireciona. `501 oauth_not_configured` sem as chaves no `.env` |
| GET | `/admin/integrations/:provider/oauth/callback` | (o Google/Meta chama) | troca o `code`, grava os tokens criptografados (AES-256-GCM) e volta para `/admin/integracoes/...` |
| GET | `/admin/integrations/:provider/accounts` | — | `{ accounts: IntegrationAccount[] }` (`provider` = `google-ads` \| `meta` \| `gam`) |
| POST | `/admin/integrations/:provider/accounts` | `IntegrationAccountInput` | `201 IntegrationAccount`. Valida o ID (Google 10 dígitos · Meta `act_…` · GAM network code) |
| PATCH | `/admin/integrations/:provider/accounts/:id` | `Partial<IntegrationAccountInput>` (sem `externalId`) | `IntegrationAccount` (importar, domínios, moeda, timezone, nome) |
| DELETE | `/admin/integrations/:provider/accounts/:id` | — | 204. Sai do sync e dos domínios; o histórico fica |
| POST | `/admin/integrations/:provider/sync` | — | `202` (roda em segundo plano) |
| GET | `/admin/sync-settings` | — | `{ settings: SyncSetting[] }` (um por job, inclusive `fx.rates`) |
| PATCH | `/admin/sync-settings/:id` | `{ everyMinutes?, enabled?, windowMode?, windowDays?, retentionDays? }` | **Só SuperAdmin.** `SyncSetting`. Frequência 15 min a 1 semana. Janela: `windowMode='days'` + `windowDays` (0–90) = D-X → hoje, ou `'incremental'` (desde a última execução com sucesso). `gam.close` = D-X → D-4 (X ≥ 4). Estrutura/câmbio/limpeza não têm janela (`422 window_fixed`). `retentionDays` (7–3650 ou null) só nos jobs `*.cleanup` |
| GET · PUT | `/admin/fx-discount` | `{ amount, validFrom? }` | `FxDiscountResponse`. Deságio em R$ (0–4,9999). O primeiro vale para todo o histórico; os seguintes a partir de `validFrom` (padrão hoje) |
| POST | `/admin/fx/refresh` | — | `FxLatest` — busca a cotação agora (Frankfurter; reserva open.er-api.com). `FxLatest` traz `brlDiscount` e `brlRevenueRate` (cotação − deságio) |
