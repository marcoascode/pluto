/**
 * 0.18.21 · Edição Google Ads — Etapa 3: excluir e adicionar placements.
 *  - parsePlacement(): o que o usuário colou (ou a chave da tela de Placements) → critério do Google Ads.
 *  - listCriteria(): exclusões (campanha + lista "Pluto · exclusões") e segmentações (grupos de Display), lidas AO VIVO
 *    no Google — mostram também o que foi feito fora do dash.
 *  - Operações montadas aqui; a rota aplica com partialFailure (uma campanha que recusa não derruba as outras).
 */
import { q } from '../db.js';
import { gaql } from './sync/googleAds.js';
import { mutate } from './googleAdsEdit.js';
import { APP_ID } from './sync/placements.js';

type Ctx = { mcc: string; token: string };
const digits = (s: string) => s.replace(/\D/g, '');
export const LIST_NAME = 'Pluto · exclusões';
/** Tipos de campanha que aceitam a lista compartilhada de exclusão de placements. */
export const LIST_CHANNELS = new Set(['DISPLAY', 'VIDEO', 'DEMAND_GEN']);

export type PlacementKind = 'website' | 'app' | 'youtube_channel' | 'youtube_video';
export interface ParsedPlacement {
  key: string; label: string; kind: PlacementKind; criterion: Record<string, unknown>;
  /** 0.18.23: outras chaves com que o mesmo placement pode estar gravado em placement_metrics (app com/sem "mobileapp::") */
  aliases?: string[];
}

/**
 * Normaliza: tira https://, www. e barras; reconhece app (mobileapp::2-com.exemplo.app) e YouTube
 * (youtube.com/channel/UC…, youtube.com/watch?v=…, youtu.be/…). @handle do YouTube não serve: o Google pede o ID do canal.
 */
export function parsePlacement(raw: string): ParsedPlacement | { error: string } {
  const s = raw.trim();
  if (!s) return { error: 'vazio' };
  // app: "mobileapp::2-com.pacote" ou só o ID ("2-com.pacote", "1-123456789"), que é como o relatório do Google entrega
  const app = /^mobileapp::(\d+-[\w.-]+)$/i.exec(s)?.[1] ?? (APP_ID.test(s.toLowerCase()) ? s : null);
  if (app) {
    const id = app.toLowerCase();
    return { key: `mobileapp::${id}`, label: app, kind: 'app', criterion: { mobileApplication: { appId: app } }, aliases: [`mobileapp::${id}`, id] };
  }
  const yt = s.replace(/^[a-z]+:\/\//i, '').replace(/^(www\.|m\.)/i, '');
  if (/^(youtube\.com|youtu\.be)\b/i.test(yt)) {
    const ch = /^youtube\.com\/channel\/(UC[\w-]{22})/i.exec(yt);
    if (ch) return { key: `youtube::channel::${ch[1]}`, label: `YouTube · canal ${ch[1]}`, kind: 'youtube_channel', criterion: { youtubeChannel: { channelId: ch[1] } } };
    const v = /^youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/)([\w-]{11})/i.exec(yt) ?? /^youtu\.be\/([\w-]{11})/i.exec(yt);
    if (v) return { key: `youtube::video::${v[1]}`, label: `YouTube · vídeo ${v[1]}`, kind: 'youtube_video', criterion: { youtubeVideo: { videoId: v[1] } } };
    if (/^youtube\.com\/@/i.test(yt)) return { error: 'canal do YouTube pelo @nome não é aceito pelo Google Ads: use o link youtube.com/channel/UC… (no canal: Compartilhar → Copiar ID do canal)' };
    return { error: 'YouTube inteiro não pode ser excluído como site: informe o link de um canal (youtube.com/channel/UC…) ou de um vídeo' };
  }
  const host = s.toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, '').split(/[/?#\s]/)[0].replace(/:\d+$/, '').replace(/^www\./, '').replace(/\.$/, '');
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) return { error: 'não parece um site, app (mobileapp::…) ou link do YouTube' };
  if (/(^|\.)google\.com$/.test(host)) return { error: 'produtos do Google não podem ser excluídos como placement' };
  return { key: host, label: host, kind: 'website', criterion: { placement: { url: host } } };
}

/** Lê o placement de um critério do Google (campaign_criterion, shared_criterion, ad_group_criterion). */
interface CritFields { type?: string; placement?: { url?: string }; mobileApplication?: { appId?: string; name?: string }; youtubeChannel?: { channelId?: string }; youtubeVideo?: { videoId?: string } }
function critKey(c: CritFields): { key: string; label: string } | null {
  if (c.placement?.url) { const h = c.placement.url.toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').replace(/\/$/, ''); return { key: h, label: h }; }
  if (c.mobileApplication?.appId) return { key: `mobileapp::${c.mobileApplication.appId.toLowerCase()}`, label: c.mobileApplication.name || c.mobileApplication.appId };
  if (c.youtubeChannel?.channelId) return { key: `youtube::channel::${c.youtubeChannel.channelId}`, label: `YouTube · canal ${c.youtubeChannel.channelId}` };
  if (c.youtubeVideo?.videoId) return { key: `youtube::video::${c.youtubeVideo.videoId}`, label: `YouTube · vídeo ${c.youtubeVideo.videoId}` };
  return null;
}
const CRIT_TYPES = `('PLACEMENT', 'MOBILE_APPLICATION', 'YOUTUBE_CHANNEL', 'YOUTUBE_VIDEO')`;
const fields = (p: string) => `${p}.resource_name, ${p}.type, ${p}.placement.url, ${p}.mobile_application.app_id, ${p}.mobile_application.name, ${p}.youtube_channel.channel_id, ${p}.youtube_video.video_id`;

export interface Account { id: string; name: string; customerId: string }
export interface Camp { dbId: string; ext: string; name: string; accountId: string; channel: string | null }
export interface CriterionRow {
  resource: string; key: string; label: string; level: 'campaign' | 'list' | 'adgroup';
  accountId: string; accountName: string; campaignId: string | null; campaignName: string | null; adGroupName: string | null;
  by: string | null; at: string | null; viaDash: boolean;
}

/** A lista "Pluto · exclusões" da conta (null se ainda não existe). */
export async function findList(c: Ctx, customerId: string) {
  const r = await gaql<{ sharedSet: { id: string; resourceName: string } }>(c, customerId,
    `SELECT shared_set.id, shared_set.resource_name FROM shared_set WHERE shared_set.type = 'NEGATIVE_PLACEMENTS' AND shared_set.status = 'ENABLED' AND shared_set.name = '${LIST_NAME}'`);
  return r[0]?.sharedSet ?? null;
}
/** Cria a lista (operação à parte, sem falha parcial) e devolve o resourceName. */
export async function createList(c: Ctx, customerId: string) {
  const r = await mutate(c, customerId, [{ sharedSetOperation: { create: { name: LIST_NAME, type: 'NEGATIVE_PLACEMENTS' } } }]);
  const rn = r.mutateOperationResponses?.[0]?.sharedSetResult?.resourceName;
  if (!rn) throw new Error('o Google não devolveu a lista criada');
  return rn;
}
/** Campanhas (ids externos) já ligadas à lista. */
export async function listCampaigns(c: Ctx, customerId: string, sharedSetId: string) {
  const r = await gaql<{ campaign: { id: string } }>(c, customerId,
    `SELECT campaign.id FROM campaign_shared_set WHERE shared_set.id = ${digits(sharedSetId)} AND campaign_shared_set.status = 'ENABLED'`);
  return new Set(r.map((x) => String(x.campaign.id)));
}

/** Exclusões e segmentações vigentes no Google para as campanhas escolhidas (e as listas das contas delas). */
export async function listCriteria(c: Ctx, accounts: Account[], camps: Camp[]) {
  const excluded: CriterionRow[] = [], targeted: CriterionRow[] = [];
  const lists: { accountId: string; accountName: string; exists: boolean; criteria: number; campaigns: number; eligible: number }[] = [];
  const errors: string[] = [];
  for (const a of accounts) {
    const mine = camps.filter((x) => x.accountId === a.id);
    if (!mine.length) continue;
    const byExt = new Map(mine.map((x) => [x.ext, x]));
    const ids = mine.map((x) => digits(x.ext)).join(',');
    try {
      const neg = await gaql<{ campaign: { id: string }; campaignCriterion: CritFields & { resourceName: string } }>(c, a.customerId,
        `SELECT campaign.id, ${fields('campaign_criterion')} FROM campaign_criterion WHERE campaign_criterion.negative = TRUE AND campaign_criterion.type IN ${CRIT_TYPES} AND campaign.id IN (${ids})`);
      for (const r of neg) {
        const k = critKey(r.campaignCriterion); const cp = byExt.get(String(r.campaign.id));
        if (k && cp) excluded.push({ resource: r.campaignCriterion.resourceName, ...k, level: 'campaign', accountId: a.id, accountName: a.name, campaignId: cp.ext, campaignName: cp.name, adGroupName: null, by: null, at: null, viaDash: false });
      }
      const pos = await gaql<{ campaign: { id: string }; adGroup: { name: string }; adGroupCriterion: CritFields & { resourceName: string } }>(c, a.customerId,
        `SELECT campaign.id, ad_group.name, ${fields('ad_group_criterion')} FROM ad_group_criterion WHERE ad_group_criterion.negative = FALSE AND ad_group_criterion.status != 'REMOVED' AND ad_group_criterion.type IN ${CRIT_TYPES} AND campaign.id IN (${ids})`);
      for (const r of pos) {
        const k = critKey(r.adGroupCriterion); const cp = byExt.get(String(r.campaign.id));
        if (k && cp) targeted.push({ resource: r.adGroupCriterion.resourceName, ...k, level: 'adgroup', accountId: a.id, accountName: a.name, campaignId: cp.ext, campaignName: cp.name, adGroupName: r.adGroup.name, by: null, at: null, viaDash: false });
      }
      const list = await findList(c, a.customerId);
      let crit = 0, attached = 0;
      if (list) {
        const sc = await gaql<{ sharedCriterion: CritFields & { resourceName: string } }>(c, a.customerId, `SELECT ${fields('shared_criterion')} FROM shared_criterion WHERE shared_set.id = ${digits(list.id)}`);
        for (const r of sc) {
          const k = critKey(r.sharedCriterion);
          if (k) { crit++; excluded.push({ resource: r.sharedCriterion.resourceName, ...k, level: 'list', accountId: a.id, accountName: a.name, campaignId: null, campaignName: null, adGroupName: null, by: null, at: null, viaDash: false }); }
        }
        attached = (await listCampaigns(c, a.customerId, list.id)).size;
      }
      lists.push({ accountId: a.id, accountName: a.name, exists: !!list, criteria: crit, campaigns: attached, eligible: mine.filter((x) => LIST_CHANNELS.has(x.channel ?? '')).length });
    } catch (e) { errors.push(`${a.name}: ${(e as Error).message}`.slice(0, 300)); }
  }
  // quem fez e quando (só o que passou pelo dash; o resto aparece como "fora do dash")
  const all = [...excluded, ...targeted];
  if (all.length) {
    const who = await q<{ resource: string; user_name: string; at: string }>(`
      SELECT DISTINCT ON (resource) resource, user_name, created_at AS at FROM gads_changes
       WHERE resource = ANY($1::text[]) AND status IN ('ok', 'partial') AND kind IN ('placement_exclude', 'placement_exclude_list', 'placement_target')
       ORDER BY resource, created_at DESC`, [all.map((x) => x.resource)]);
    const m = new Map(who.map((w) => [w.resource, w]));
    for (const x of all) { const w = m.get(x.resource); if (w) { x.by = w.user_name; x.at = new Date(w.at).toISOString(); x.viaDash = true; } }
  }
  const sort = (a: CriterionRow, b: CriterionRow) => (b.at ?? '').localeCompare(a.at ?? '') || a.label.localeCompare(b.label);
  return { excluded: excluded.sort(sort), targeted: targeted.sort(sort), lists, errors };
}
