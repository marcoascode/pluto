-- 032 · v0.18.23 · Apps em placements: chave sempre "mobileapp::<id>"
/* O relatório de placements do Google Ads entrega o app só pelo ID (Android "2-com.pacote.app", iOS "1-123456789").
   Ele era gravado assim e, por parecer um domínio, virava "site": aparecia agrupado num domínio falso (ex.: "robuckcalc.clotheskin")
   e a exclusão ia ao Google como URL ("Placement URL has wrong format"). O sync agora grava "mobileapp::<id>" (mesmo formato do
   {placement} que o site recebe). Aqui o histórico é corrigido; a linha que já tiver uma gêmea com o prefixo no mesmo grão fica
   como está (o sync regrava a janela recente). */
UPDATE placement_metrics m
   SET placement = 'mobileapp::' || m.placement, placement_root = 'mobileapp::' || m.placement
 WHERE m.placement ~ '^(1-[0-9]{6,}|2-[a-z][a-z0-9_]*(\.[a-z0-9_]+)+)$'
   AND NOT EXISTS (SELECT 1 FROM placement_metrics t
                    WHERE t.source = m.source AND t.date = m.date AND t.domain_id = m.domain_id
                      AND COALESCE(t.campaign_id, 0) = COALESCE(m.campaign_id, 0) AND t.placement = 'mobileapp::' || m.placement);

INSERT INTO placement_labels (placement, label, type)
SELECT 'mobileapp::' || placement, label, 'app' FROM placement_labels
 WHERE placement ~ '^(1-[0-9]{6,}|2-[a-z][a-z0-9_]*(\.[a-z0-9_]+)+)$'
ON CONFLICT (placement) DO NOTHING;
