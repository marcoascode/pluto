/**
 * 0.18.88 · Agência Autônoma — troca da estratégia (Skill) ativa de um agente, com os efeitos da troca:
 *  - Orquestrador → estratégia com lpMode "cycle": abre o ciclo de LPs de cada site em operação, agora (LPs novas) ou
 *    com LPs existentes escolhidas por site (as LPs novas ficam para o ciclo seguinte). Saindo do ciclo: os ciclos
 *    abertos são cancelados (as campanhas seguem com o Otimizador).
 *  - Gestor de mídia → qualquer outra estratégia: mantém as campanhas atuais ativas ou pausa todas as campanhas Meta
 *    ativas dos sites da Agência em operação.
 */
import { one, q, tx } from '../db.js';
import { decrypt } from '../lib/crypto.js';
import { HttpError } from '../lib/http.js';
import { activeSites, agentEvent, syncedMetaAccount } from './agencyAgents.js';
import { validateSkillParams } from './agencySkillParams.js';
import { graphPost, toHttpError } from './metaGraph.js';
import { assertCycleLps, cancelOpenCycles, createCycle, CYCLE_DEFAULTS, openCycle, type CycleConfig } from './lpCycles.js';
import { SyncError, sleep } from './sync/http.js';

export interface ActivateOptions {
  /** Orquestrador → ciclo de LPs */
  lpCycle?: { start: 'now' | 'later'; sites?: { siteId: string; lpTestIds: string[]; openCampaigns: boolean }[] };
  /** Gestor de mídia: o que fazer com as campanhas atuais */
  campaigns?: 'keep' | 'pause';
}

const errText = (e: unknown) => (e instanceof SyncError || e instanceof HttpError ? toHttpError(e).message : e instanceof Error ? e.message : String(e));

/** Parâmetros da versão vigente de uma estratégia do agente (404 se a estratégia não é dele). */
export async function strategyParams(key: string, strategyId: string): Promise<{ name: string; params: Record<string, unknown> }> {
  const s = await one<{ name: string; params: Record<string, unknown> }>(`
    SELECT s.name, v.params FROM arb_skill_strategies s JOIN arb_skill_versions v ON v.strategy_id = s.id
     WHERE s.id = $1 AND s.skill_key = $2 ORDER BY v.version DESC LIMIT 1`, [strategyId, key]);
  if (!s) throw new HttpError(404, 'not_found', 'Estratégia não encontrada.');
  return { name: s.name, params: s.params ?? {} };
}

export async function activateStrategy(key: string, strategyId: string, userId: string, o: ActivateOptions): Promise<{ notes: string[] }> {
  const target = await strategyParams(key, strategyId);
  const errors = validateSkillParams(key, target.params);
  if (errors.length) throw new HttpError(422, 'invalid_params', `Corrija os parâmetros da estratégia antes de usá-la: ${errors.join(' · ')}`);
  const cur = await one<{ id: string | null; params: Record<string, unknown> | null }>(`
    SELECT k.active_strategy_id::text AS id,
           (SELECT v.params FROM arb_skill_versions v WHERE v.strategy_id = k.active_strategy_id ORDER BY v.version DESC LIMIT 1) AS params
      FROM arb_skills k WHERE k.key = $1`, [key]);
  if (!cur) throw new HttpError(404, 'not_found', 'Skill não encontrada.');
  if (cur.id === strategyId) throw new HttpError(409, 'already_active', 'Esta estratégia já é a ativa.');
  const notes: string[] = [];

  // Orquestrador: abre (ou cancela) os ciclos de LP
  if (key === 'orchestrator') {
    const toCycle = target.params.lpMode === 'cycle', fromCycle = cur.params?.lpMode === 'cycle';
    if (toCycle) {
      if (!o.lpCycle) throw new HttpError(422, 'invalid_input', 'Escolha como o ciclo de LPs começa: agora, com LPs novas, ou com LPs existentes.');
      const cfg: CycleConfig = {
        lpsPerCycle: Number(target.params.lpsPerCycle ?? CYCLE_DEFAULTS.lpsPerCycle), cycleDays: Number(target.params.cycleDays ?? CYCLE_DEFAULTS.cycleDays),
        onCycleEnd: (target.params.onCycleEnd as CycleConfig['onCycleEnd']) ?? CYCLE_DEFAULTS.onCycleEnd,
      };
      const sites = await activeSites();
      // confere tudo antes de abrir qualquer ciclo
      const plan: { site: (typeof sites)[number]; lps: string[]; openCampaigns: boolean }[] = [];
      for (const site of sites) {
        if (await openCycle(site.id)) { notes.push(`${site.hostname}: já tinha um ciclo aberto, mantido`); continue; }
        if (o.lpCycle.start === 'now') { plan.push({ site, lps: [], openCampaigns: true }); continue; }
        const pick = o.lpCycle.sites?.find((x) => x.siteId === site.id);
        if (!pick) throw new HttpError(422, 'invalid_input', `Escolha as LPs existentes de ${site.hostname} (até ${cfg.lpsPerCycle}).`);
        await assertCycleLps(site.id, pick.lpTestIds, cfg.lpsPerCycle);
        plan.push({ site, lps: pick.lpTestIds, openCampaigns: pick.openCampaigns });
      }
      for (const x of plan) {
        const c = await createCycle(x.site, { source: x.lps.length ? 'existing' : 'new', lpTestIds: x.lps, cfg, openCampaigns: x.openCampaigns, userId });
        const what = x.lps.length ? `com ${x.lps.length} LP(s) existente(s)${x.openCampaigns ? '' : ', sem campanhas novas'}; as LPs novas ficam para o ciclo seguinte` : `com ${c.lps_target} LP(s) nova(s)`;
        await agentEvent(x.site.id, 'orchestrator', 'action', `Estratégia "${target.name}": ciclo de LPs ${c.seq} aberto ${what}, de ${c.starts_on.split('-').reverse().join('/')} a ${c.ends_on.split('-').reverse().join('/')}.`);
        notes.push(`${x.site.hostname}: ciclo ${c.seq} aberto ${what}`);
      }
    } else if (fromCycle) {
      const n = await cancelOpenCycles();
      if (n) notes.push(`${n} ciclo(s) de LP aberto(s) cancelado(s); as campanhas deles seguem com o Otimizador`);
    }
  }

  // Gestor de mídia: pausa as campanhas atuais, se pedido
  if (key === 'media-buyer' && o.campaigns === 'pause') notes.push(...await pauseAgencyCampaigns(target.name));

  await tx(async (c) => {
    await q(`UPDATE arb_skills SET active_strategy_id = $2, activated_at = now(), activated_by = $3 WHERE key = $1`, [key, strategyId, userId], c);
  });
  await agentEvent(null, key === 'media-buyer' ? 'media-buyer' : key === 'optimizer' ? 'optimizer' : 'orchestrator', 'action',
    `Estratégia ativa da Skill ${key} trocada para "${target.name}".${notes.length ? ` ${notes.join('; ')}.` : ''}`);
  if (key === 'orchestrator') await import('./sync/index.js').then((m) => m.requestRun('agency.orchestrator')).catch(() => {});
  return { notes };
}

/** Pausa na Meta todas as campanhas ativas dos sites da Agência em operação (conta e domínio do site). */
async function pauseAgencyCampaigns(strategy: string): Promise<string[]> {
  const notes: string[] = [];
  for (const site of await activeSites()) {
    if (!site.meta_token_enc || !site.meta_ad_account_id) continue;
    const acc = await syncedMetaAccount(site.meta_ad_account_id);
    if (!acc) { notes.push(`${site.hostname}: conta de anúncio fora da sincronização, nada pausado`); continue; }
    const camps = await q<{ id: string; external_id: string; name: string }>(`
      SELECT id::text, external_id, name FROM campaigns WHERE account_id = $1 AND platform = 'meta' AND status = 'ENABLED' AND domain_id = $2 ORDER BY id`, [acc.id, site.domain_id]);
    if (!camps.length) continue;
    const token = decrypt(site.meta_token_enc);
    let ok = 0;
    const fail: string[] = [];
    for (const c of camps) {
      try {
        await graphPost(token, c.external_id, { status: 'PAUSED' });
        await q(`UPDATE campaigns SET status = 'PAUSED', updated_at = now() WHERE id = $1`, [c.id]);
        ok++;
      } catch (e) { fail.push(`"${c.name}" (${errText(e)})`); }
      await sleep(300);
    }
    await agentEvent(site.id, 'media-buyer', fail.length ? 'warn' : 'action',
      `Troca para a estratégia "${strategy}": ${ok} campanha(s) ativa(s) pausada(s) na Meta${fail.length ? `; ${fail.length} não pausada(s): ${fail.slice(0, 5).join('; ')}` : ''}.`);
    notes.push(`${site.hostname}: ${ok} campanha(s) pausada(s)${fail.length ? `, ${fail.length} com falha` : ''}`);
  }
  return notes;
}
