/**
 * 0.18.70 · Marcadores do Otimizador nos anúncios da tela Meta Ads.
 *
 * Só anúncios ATIVOS recebem marcador (pausado já indica que não cumpriu os critérios para seguir rodando):
 *  - "Mantido": proteção do CPC barato aplicada — o anúncio segue ativo com o ROI abaixo do mínimo porque o CPC ficou
 *    abaixo do valor do país, dentro dos dias de proteção e com o drop-off da URL dentro do limite;
 *  - "Escala": orçamento da campanha (CBO) ou do conjunto aumentado pelo Otimizador e ainda no patamar novo (sem volta
 *    nem pausa depois); campanha criada como cópia de escala; ou anúncio da campanha original copiado para a escala.
 *    0.18.76: na cópia do criativo vencedor, o anúncio da cópia; na original, só o criativo vencedor que foi copiado.
 * Só ações executadas na Meta contam (o modo "suggest" não marca nada).
 */
import { config } from '../config.js';
import { q } from '../db.js';

export interface AdMarker { kind: 'keep' | 'scale'; label: string; detail: string }
export interface CampaignMarkers { keep: number; scale: number }

const brl = (v: number) => `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const when = (d: Date | string) => new Date(d).toLocaleString('pt-BR', { timeZone: config.appTz, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '');
const day = (d: Date | string) => new Date(d).toLocaleDateString('pt-BR', { timeZone: config.appTz, day: '2-digit', month: '2-digit' });

/** Marcadores por anúncio (id interno) e o resumo por campanha (id interno), para as campanhas Meta informadas. */
export async function optimizerMarkers(campaignDbIds: string[]): Promise<{ byAd: Map<string, AdMarker[]>; byCampaign: Map<string, CampaignMarkers> }> {
  const byAd = new Map<string, AdMarker[]>(), byCampaign = new Map<string, CampaignMarkers>();
  if (!campaignDbIds.length) return { byAd, byCampaign };
  const ads = await q<{ id: string; ext: string; set_ext: string; camp_id: string; camp_ext: string }>(`
    SELECT a.id::text, a.external_id AS ext, g.external_id AS set_ext, c.id::text AS camp_id, c.external_id AS camp_ext
      FROM ads a JOIN ad_groups g ON g.id = a.ad_group_id JOIN campaigns c ON c.id = g.campaign_id
     WHERE c.platform = 'meta' AND c.id = ANY($1::bigint[]) AND a.status = 'ACTIVE'`, [campaignDbIds]);
  if (!ads.length) return { byAd, byCampaign };
  const camps = [...new Set(ads.map((a) => a.camp_ext))];

  const [keep, budget, dups] = await Promise.all([
    q<{ meta_ad_id: string; first_below_at: Date; threshold_brl: string; first_cpc_brl: string; country: string | null; drop_off_pct: string | null; until: Date }>(`
      SELECT meta_ad_id, first_below_at, threshold_brl::text, first_cpc_brl::text, country, drop_off_pct::text,
             first_below_at + make_interval(days => COALESCE(min_days, 2)) AS until
        FROM arb_ad_cpc_marks
       WHERE meta_ad_id = ANY($1::text[]) AND last_protected_at IS NOT NULL
         AND first_below_at + make_interval(days => COALESCE(min_days, 2)) > now()`, [ads.map((a) => a.ext)]),
    // última ação de orçamento de cada objeto escalado: vale só se ainda é o aumento
    q<{ camp: string; level: 'campaign' | 'adset'; obj: string; action: string; before: string; after: string; at: Date }>(`
      SELECT DISTINCT ON (meta_campaign_id, budget_object_id) meta_campaign_id AS camp, budget_level AS level, budget_object_id AS obj, action,
             budget_before_minor::text AS before, budget_after_minor::text AS after, created_at AS at
        FROM arb_optimizer_actions
       WHERE status = 'ok' AND action IN ('scale_up', 'scale_revert', 'scale_pause') AND budget_object_id IS NOT NULL AND meta_campaign_id = ANY($1::text[])
       ORDER BY meta_campaign_id, budget_object_id, created_at DESC`, [camps]),
    q<{ kind: 'scale_duplicate' | 'scale_winner'; orig: string; ad: string | null; copy: string; after: string; at: Date }>(`
      SELECT action AS kind, meta_campaign_id AS orig, meta_ad_id AS ad, budget_object_id AS copy, budget_after_minor::text AS after, created_at AS at
        FROM arb_optimizer_actions
       WHERE action IN ('scale_duplicate', 'scale_winner') AND status = 'ok' AND budget_object_id IS NOT NULL
         AND (meta_campaign_id = ANY($1::text[]) OR budget_object_id = ANY($1::text[]))`, [camps]),
  ]);

  const add = (adId: string, campId: string, m: AdMarker) => {
    byAd.set(adId, [...(byAd.get(adId) ?? []), m]);
    const s = byCampaign.get(campId) ?? { keep: 0, scale: 0 };
    if (!byAd.get(adId)!.slice(0, -1).some((x) => x.kind === m.kind)) s[m.kind]++;   // conta o anúncio uma vez por tipo
    byCampaign.set(campId, s);
  };
  const keepBy = new Map(keep.map((k) => [k.meta_ad_id, k]));
  for (const a of ads) {
    const k = keepBy.get(a.ext);
    if (k) {
      add(a.id, a.camp_id, { kind: 'keep', label: `Mantido · CPC < ${brl(Number(k.threshold_brl))}`,
        detail: `Proteção do CPC barato${k.country ? ` (${k.country})` : ''}: CPC de ${brl(Number(k.first_cpc_brl))} registrado em ${when(k.first_below_at)}. O Otimizador mantém o anúncio ativo mesmo com o ROI abaixo do mínimo até ${when(k.until)}${k.drop_off_pct != null ? `, com drop-off da URL em ${Number(k.drop_off_pct).toLocaleString('pt-BR')}%` : ''}.` });
    }
    for (const b of budget.filter((x) => x.action === 'scale_up' && x.camp === a.camp_ext && (x.level === 'campaign' || x.obj === a.set_ext))) {
      add(a.id, a.camp_id, { kind: 'scale', label: `Escalado · ${brl(Number(b.after) / 100)}/dia`,
        detail: `O Otimizador aumentou o orçamento ${b.level === 'campaign' ? 'da campanha (CBO)' : 'do conjunto'} de ${brl(Number(b.before) / 100)} para ${brl(Number(b.after) / 100)}/dia em ${when(b.at)}, com o ROI acima do ROI de escala.` });
    }
    const copy = dups.find((d) => d.copy === a.camp_ext);
    if (copy) {
      add(a.id, a.camp_id, { kind: 'scale', label: 'Cópia de escala',
        detail: copy.kind === 'scale_winner'
          ? `Campanha criada pelo Otimizador em ${day(copy.at)} duplicando a campanha ${copy.orig} só com o criativo vencedor (anúncio ${copy.ad}: impressões, CPC e ROI dentro da regra), com ${brl(Number(copy.after) / 100)}/dia.`
          : `Campanha criada pelo Otimizador em ${day(copy.at)} duplicando a campanha ${copy.orig} (ROI acima do ROI de escala), com ${brl(Number(copy.after) / 100)}/dia.` });
    }
    const won = dups.filter((d) => d.kind === 'scale_winner' && d.orig === a.camp_ext && d.ad === a.ext);
    if (won.length) {
      add(a.id, a.camp_id, { kind: 'scale', label: 'Criativo vencedor',
        detail: `O Otimizador escalou este criativo numa campanha só com ele (${won.map((d) => `cópia ${d.copy} em ${day(d.at)}, ${brl(Number(d.after) / 100)}/dia`).join('; ')}); aqui ele segue no orçamento de antes.` });
    }
    const orig = dups.filter((d) => d.kind === 'scale_duplicate' && d.orig === a.camp_ext);
    if (orig.length) {
      add(a.id, a.camp_id, { kind: 'scale', label: 'Duplicado p/ escala',
        detail: `A campanha foi duplicada pelo Otimizador para escalar (${orig.map((d) => `cópia ${d.copy} em ${day(d.at)}`).join('; ')}); esta original segue no orçamento de antes.` });
    }
  }
  return { byAd, byCampaign };
}
