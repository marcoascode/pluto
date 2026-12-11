/**
 * 0.18.77 · Agência Autônoma — blocos rewarded das LPs enviados à Publeno pela API (MCP list_ad_blocks / upsert_ad_block).
 *
 * Antes, cada bloco era copiado à mão no painel da Publeno (aba "Copiar para a Publeno") e um SuperAdmin confirmava
 * "Ativo na Publeno". Com o parâmetro publenoSync = "auto" (padrão) da Skill do Configurador do rewarded:
 *  - LIGAR: o bloco das variantes de um teste de LP em andamento, gerado sem erros, é criado (ou atualizado) na Publeno
 *    com status "1" e passa a "Ativo na Publeno" sozinho; o SuperAdmin que ativa um bloco na tela também envia;
 *  - DESLIGAR: bloco arquivado no Pluto (fim do teste da LP, ou à mão) que está ligado na Publeno vai para status "0".
 *    Ele NÃO é apagado na Publeno (guarda o histórico; a própria Publeno recomenda desligar);
 *  - "manual": nada é enviado; vale o fluxo antigo (copiar e confirmar).
 *
 * Contra bloco duplicado (criação que deu certo e resposta perdida): antes de criar, procura na Publeno um bloco com o
 * mesmo config_name (pluto-<slug>-<gatilho>, único por LP e gatilho) e o reaproveita. Depois de gravar, lê o bloco de
 * volta pelo id_config: nome, gatilho, status e segmentação precisam bater; outras diferenças só geram aviso.
 * Falha conta tentativa (publeno_sync_attempts); depois de MAX_SYNC_ATTEMPTS o bloco espera o SuperAdmin (aviso com o
 * roteiro de cópia como alternativa).
 */
import { createHash } from 'node:crypto';
import { one, q } from '../db.js';
import { agentEvent, notify } from './agencyAgents.js';
import { checkBlock, parseConfig, PUBLENO_CRITICAL, toPublenoValues, type PublenoValues } from './rewardedBlock.js';
import { rewardedSkill } from './rewardedBlockAi.js';
import { publenoDomainId, publenoTool, publenoWriteTool } from './sync/publenoMcp.js';

export const MAX_SYNC_ATTEMPTS = 5;
export type PublenoSyncMode = 'auto' | 'manual';

/** Modo de envio à Publeno (parâmetro publenoSync da Skill do Configurador do rewarded; ausente = automático). */
export async function publenoSyncMode(): Promise<PublenoSyncMode> {
  const p = (await rewardedSkill()).params as { publenoSync?: PublenoSyncMode };
  return p.publenoSync === 'manual' ? 'manual' : 'auto';
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const rawPath = (url: string) => { try { return new URL(url).pathname || '/'; } catch { return '/'; } };

/** JSON com as chaves em ordem (a Publeno pode devolver os objetos do quiz com outra ordem de chaves). */
function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(v ?? '');
}
const hashOf = (v: PublenoValues) => createHash('sha256').update(canon(v)).digest('hex');
/** Campos enviados que a Publeno guardou diferente. */
function diffKeys(got: Record<string, unknown>, sent: PublenoValues): string[] {
  return Object.keys(sent).filter((k) => {
    const s = sent[k], g = got[k];
    if (typeof s === 'string') return String(g ?? '') !== s;
    return canon(Array.isArray(g) ? g : []) !== canon(s);
  });
}

interface RemoteBlock { id_config: number; name?: string; values?: Record<string, unknown> }
interface ListResult { formats?: { type: string; blocks?: RemoteBlock[]; truncated?: boolean }[] }

async function remoteRewarded(pid: number, idConfig?: number): Promise<{ blocks: RemoteBlock[]; truncated: boolean }> {
  const r = await publenoTool<ListResult>('list_ad_blocks', { id_domain: pid, type: 'rewarded', limit: 200, ...(idConfig != null ? { id_config: idConfig } : {}) });
  const f = r?.formats?.find((x) => x.type === 'rewarded');
  if (!f) throw new Error('o domínio não tem o formato rewarded na Publeno');
  return { blocks: Array.isArray(f.blocks) ? f.blocks : [], truncated: !!f.truncated };
}

/** O bloco na Publeno: pelo id guardado ou, sem ele, pelo nome (reaproveita um bloco criado numa tentativa anterior). */
async function findRemote(pid: number, known: number | null, name: string): Promise<{ hit: RemoteBlock | null; truncated: boolean }> {
  const all = await remoteRewarded(pid);
  let hit = known != null ? all.blocks.find((b) => b.id_config === known) ?? null : null;
  if (!hit && known != null && all.truncated) hit = (await remoteRewarded(pid, known)).blocks.find((b) => b.id_config === known) ?? null;
  if (!hit) hit = all.blocks.find((b) => (b.values?.config_name ?? b.name) === name) ?? null;
  return { hit, truncated: all.truncated };
}

/**
 * 0.18.94 · Refaz o vínculo do bloco do Pluto com o da Publeno sem enviar nada: acha o bloco lá pelo id guardado ou pelo
 * nome (config_name) e grava o id e o estado (ligado/desligado). Serve para bloco ativo no Pluto que ficou sem vínculo
 * (confirmado à mão, ou vínculo perdido numa sincronização). Não toma o vínculo de outro bloco que não esteja arquivado.
 */
export async function relinkBlock(blockId: string): Promise<{ idConfig: number; on: boolean } | { idConfig: null; reason: string }> {
  const b = await one<{ id: string; site_id: string; config: unknown; publeno_config_id: string | null; hostname: string; publeno_domain_id: string | null }>(`
    SELECT r.id::text, r.site_id::text, r.config, r.publeno_config_id::text, d.hostname, d.publeno_domain_id::text
      FROM arb_rewarded_blocks r JOIN arb_sites s ON s.id = r.site_id JOIN domains d ON d.id = s.domain_id WHERE r.id = $1`, [blockId]);
  if (!b) return { idConfig: null, reason: 'bloco não encontrado' };
  const name = parseConfig(b.config).config_name;
  const pid = await publenoDomainId({ hostname: b.hostname, publeno_domain_id: b.publeno_domain_id });
  if (pid == null) return { idConfig: null, reason: `o domínio ${b.hostname} não aparece na conta da Publeno` };
  const { hit } = await findRemote(pid, b.publeno_config_id ? Number(b.publeno_config_id) : null, name);
  if (!hit) return { idConfig: null, reason: `nenhum bloco rewarded chamado "${name}" na Publeno` };
  const owner = await one<{ id: string; status: string }>(`SELECT id::text, status FROM arb_rewarded_blocks WHERE site_id = $1 AND publeno_config_id = $2 AND id <> $3 LIMIT 1`, [b.site_id, hit.id_config, b.id]);
  if (owner && owner.status !== 'archived') return { idConfig: null, reason: `o bloco ${hit.id_config} da Publeno está vinculado a outro bloco do Pluto (#${owner.id})` };
  if (owner) await q(`UPDATE arb_rewarded_blocks SET publeno_config_id = NULL, publeno_state = NULL WHERE id = $1`, [owner.id]);
  const on = String(hit.values?.status ?? '') === '1';
  // sem hash: o próximo envio (ex.: no início do A/B) confere e alinha os campos
  await q(`UPDATE arb_rewarded_blocks SET publeno_config_id = $2, publeno_state = $3, publeno_synced_at = now(), publeno_sync_hash = NULL, publeno_sync_error = NULL WHERE id = $1`,
    [b.id, hit.id_config, on ? 'on' : 'off']);
  return { idConfig: hit.id_config, on };
}

export interface PushResult { idConfig: number | null; action: 'create' | 'update' | 'unchanged' | 'none'; warnings: string[] }

/**
 * Envia o bloco à Publeno: on = true cria ou atualiza ligado (status "1"); on = false desliga (status "0") o bloco que
 * existe lá (sem bloco na Publeno, não cria um desligado). Grava o resultado no bloco; em falha, conta a tentativa e lança.
 */
export async function pushBlock(blockId: string, on: boolean): Promise<PushResult> {
  const b = await one<{ id: string; site_id: string; lp_url: string; config: unknown; publeno_config_id: string | null; publeno_sync_hash: string | null; hostname: string; publeno_domain_id: string | null }>(`
    SELECT r.id::text, r.site_id::text, r.lp_url, r.config, r.publeno_config_id::text, r.publeno_sync_hash, d.hostname, d.publeno_domain_id::text
      FROM arb_rewarded_blocks r JOIN arb_sites s ON s.id = r.site_id JOIN domains d ON d.id = s.domain_id WHERE r.id = $1`, [blockId]);
  if (!b) throw new Error('bloco não encontrado');
  try {
    const cfg = parseConfig(b.config);
    if (on) {
      const c = checkBlock(cfg);
      if (c.errors.length) throw new Error(`o bloco tem erros: ${c.errors.join(' · ')}`);
    }
    const pid = await publenoDomainId({ hostname: b.hostname, publeno_domain_id: b.publeno_domain_id });
    if (pid == null) throw new Error(`o domínio ${b.hostname} não aparece na conta da Publeno`);
    // o "Status" do próprio bloco (Ativo/Inativo no editor) também vale: Inativo vai desligado mesmo ao ativar
    const live = on && cfg.status === '1';
    const values = toPublenoValues(cfg, rawPath(b.lp_url), live);
    const hash = hashOf(values);
    const { hit, truncated } = await findRemote(pid, b.publeno_config_id ? Number(b.publeno_config_id) : null, cfg.config_name);
    const warnings: string[] = [];

    if (!hit && !on) {
      await q(`UPDATE arb_rewarded_blocks SET publeno_state = NULL, publeno_synced_at = now(), publeno_sync_error = NULL, publeno_sync_attempts = 0 WHERE id = $1`, [b.id]);
      return { idConfig: null, action: 'none', warnings };
    }
    if (!hit && truncated) warnings.push('o domínio tem mais de 200 blocos rewarded na Publeno: a busca por um bloco com o mesmo nome não viu todos');

    let idConfig = hit?.id_config ?? null;
    let action: PushResult['action'] = hit ? 'update' : 'create';
    if (hit && hash === b.publeno_sync_hash && !diffKeys(hit.values ?? {}, values).length) action = 'unchanged';
    else {
      const res = await publenoWriteTool<{ id_config?: number | null }>('upsert_ad_block', { id_domain: pid, type: 'rewarded', ...(idConfig != null ? { id_config: idConfig } : {}), values });
      idConfig = res?.id_config ?? idConfig ?? (await findRemote(pid, null, cfg.config_name)).hit?.id_config ?? null;
      if (idConfig == null) throw new Error('a Publeno não devolveu o id do bloco criado');
    }

    // conferência: o bloco lido de volta
    const back = (await remoteRewarded(pid, idConfig!)).blocks.find((x) => x.id_config === idConfig);
    if (!back) throw new Error(`o bloco ${idConfig} não aparece na Publeno depois do envio`);
    const diff = diffKeys(back.values ?? {}, values);
    const critical = diff.filter((k) => (PUBLENO_CRITICAL as readonly string[]).includes(k));
    if (critical.length) throw new Error(`a Publeno guardou diferente do enviado em ${critical.join(', ')} (bloco ${idConfig})`);
    if (diff.length) warnings.push(`a Publeno guardou diferente do enviado em ${diff.join(', ')}`);

    // o bloco da Publeno passa a ser deste (ex.: bloco arquivado e outro novo para a mesma LP e gatilho, com o mesmo nome)
    await q(`UPDATE arb_rewarded_blocks SET publeno_config_id = NULL, publeno_state = NULL WHERE site_id = $1 AND publeno_config_id = $2 AND id <> $3`, [b.site_id, idConfig, b.id]);
    await q(`UPDATE arb_rewarded_blocks SET publeno_config_id = $2, publeno_state = $3, publeno_synced_at = now(), publeno_sync_hash = $4,
               publeno_sync_error = NULL, publeno_sync_attempts = 0 WHERE id = $1`, [b.id, idConfig, live ? 'on' : 'off', hash]);
    if (on && !live) warnings.push('o bloco está com Status Inativo no editor: foi enviado desligado');
    return { idConfig, action, warnings };
  } catch (e) {
    const msg = errText(e).slice(0, 1000);
    await q(`UPDATE arb_rewarded_blocks SET publeno_sync_error = $2, publeno_sync_attempts = publeno_sync_attempts + 1 WHERE id = $1`, [b.id, msg]).catch(() => {});
    throw new Error(msg);
  }
}

/** Marca o bloco como ativo (enviado pelo Pluto) e encerra os avisos de "adicione o bloco na Publeno" dele. */
export async function markActive(blockId: string, userId: string | null) {
  await q(`UPDATE arb_rewarded_blocks SET status = 'active', activated_by = $2::bigint, activated_at = now(), updated_at = now() WHERE id = $1`, [blockId, userId]);
  await q(`UPDATE arb_notifications SET read_at = now() WHERE read_at IS NULL AND link LIKE $1`, [`%/rewarded?bloco=${blockId}`]);
}

const MAX_PER_RUN = 10;
/**
 * Job agency.content, por site: liga na Publeno os blocos das variantes dos testes de LP em andamento que estão
 * "aguardando a Publeno" e desliga os blocos arquivados que seguem ligados lá. Só no modo automático.
 */
export async function syncSiteBlocks(site: { id: string; hostname: string; created_by: string | null }): Promise<string> {
  if ((await publenoSyncMode()) !== 'auto') return '';
  const notes: string[] = [];

  // 1 · ligar
  const toOn = await q<{ id: string; lp_url: string; test_id: string; title: string; seq: number; trigger: string; attempts: number }>(`
    SELECT b.id::text, b.lp_url, v.test_id::text, t.title, v.seq, b.trigger, b.publeno_sync_attempts AS attempts
      FROM arb_rewarded_blocks b JOIN arb_lp_variants v ON v.block_id = b.id JOIN arb_lp_tests t ON t.id = v.test_id
     WHERE b.site_id = $1 AND b.status = 'review' AND t.status = 'testing' AND v.retired_at IS NULL AND v.lp_url IS NOT NULL
       AND b.publeno_sync_attempts < $2
     ORDER BY v.test_id, v.seq LIMIT $3`, [site.id, MAX_SYNC_ATTEMPTS, MAX_PER_RUN]);
  const byTest = new Map<string, { title: string; items: string[] }>();
  let on = 0;
  for (const b of toOn) {
    try {
      const r = await pushBlock(b.id, true);
      await markActive(b.id, null);
      on++;
      const t = byTest.get(b.test_id) ?? { title: b.title, items: [] };
      t.items.push(`${b.seq}. ${new URL(b.lp_url).pathname} (bloco ${r.idConfig})`);
      byTest.set(b.test_id, t);
      if (r.warnings.length) await agentEvent(site.id, 'content', 'warn', `Bloco rewarded de ${b.lp_url} ligado na Publeno com ressalvas: ${r.warnings.join('; ')}.`);
    } catch (e) {
      const last = b.attempts + 1 >= MAX_SYNC_ATTEMPTS;
      await agentEvent(site.id, 'content', last ? 'error' : 'warn',
        `Não consegui ligar na Publeno o bloco rewarded de ${b.lp_url} (variante ${b.seq} da LP "${b.title}"): ${errText(e)}${last ? '. Sem novas tentativas automáticas.' : ' (nova tentativa na próxima execução).'}`);
      if (last) {
        await notify(site.id, 'content', 'warn', `Bloco rewarded não enviado à Publeno (${site.hostname})`,
          `O Pluto não conseguiu ligar na Publeno o bloco de ${b.lp_url} depois de ${MAX_SYNC_ATTEMPTS} tentativas (${errText(e)}). Na aba "LPs e rewarded" do site, abra o bloco e use "Ativar na Publeno" para tentar de novo, ou configure à mão pelo roteiro "Copiar para a Publeno" e confirme.`,
          { link: `/agencia/sites/${site.id}/rewarded?bloco=${b.id}`, dedupeKey: `rw-sync:${b.id}`, everyHours: 24 * 365, userId: site.created_by });
      }
    }
  }
  for (const t of byTest.values()) {
    await agentEvent(site.id, 'content', 'action', `Blocos rewarded da LP "${t.title}" ligados na Publeno: ${t.items.join('; ')}. As variantes já podem receber campanha.`);
  }
  if (on) notes.push(`${on} bloco(s) rewarded ligado(s) na Publeno`);

  // 2 · desligar os arquivados: os ligados pelo Pluto e os confirmados à mão antes do envio pela API (achados pelo nome)
  const toOff = await q<{ id: string; lp_url: string; attempts: number }>(`
    SELECT id::text, lp_url, publeno_sync_attempts AS attempts FROM arb_rewarded_blocks
     WHERE site_id = $1 AND status = 'archived' AND publeno_sync_attempts < $2
       AND (publeno_state = 'on' OR (publeno_state IS NULL AND publeno_synced_at IS NULL AND activated_at IS NOT NULL))
     ORDER BY id LIMIT $3`, [site.id, MAX_SYNC_ATTEMPTS, MAX_PER_RUN]);
  const off: string[] = [];
  for (const b of toOff) {
    try {
      if ((await pushBlock(b.id, false)).action !== 'none') off.push(new URL(b.lp_url).pathname);
    } catch (e) {
      const last = b.attempts + 1 >= MAX_SYNC_ATTEMPTS;
      await agentEvent(site.id, 'content', last ? 'error' : 'warn',
        `Não consegui desligar na Publeno o bloco rewarded arquivado de ${b.lp_url}: ${errText(e)}${last ? '. Desligue-o no painel da Publeno.' : ' (nova tentativa na próxima execução).'}`);
    }
  }
  if (off.length) {
    await agentEvent(site.id, 'content', 'action', `Blocos rewarded arquivados desligados na Publeno (status Inativo, não apagados): ${off.join(', ')}.`);
    notes.push(`${off.length} bloco(s) rewarded desligado(s) na Publeno`);
  }
  return notes.join('; ');
}
