<?php
/**
 * Widget: Carrossel de vagas (en.novosbeneficios.com)
 *
 * Injetado em todas as páginas (inclusive LPs) após o 4º parágrafo.
 * Exibe vagas aleatórias da categoria 'united-states' em um carrossel
 * com rolagem automática infinita.
 *
 * - Pool das 60 vagas mais recentes em cache (transient, 15 min) e
 *   sorteio em PHP — evita ORDER BY RAND() a cada pageview.
 * - Mantém o id #widget-artigos-sugeridos usado pelo script da página
 *   que força display:block no widget.
 * - O PHP envia $show_count cards no trilho + $extra_count de reserva num
 *   <template>; um JS inline re-sorteia os cards a cada visita, então a
 *   variação funciona mesmo com cache de página inteira. Sem JS, ficam
 *   os cards sorteados pelo PHP.
 */
call_user_func(function () {

    // ===== CONFIG =====
    $category_slug = 'united-states';
    $pool_size     = 60;   // quantas vagas recentes entram no sorteio
    $show_count    = 8;    // quantos cards aparecem no carrossel
    $extra_count   = 12;   // cards reserva enviados num <template> para o sorteio no navegador
    $cache_minutes = 15;   // validade do cache do "pool" de IDs
    $sec_per_card  = 4;    // velocidade: segundos por card (menor = mais rápido)

    $category = get_category_by_slug($category_slug);
    if (!$category) {
        return;
    }

    // 1) Pool de IDs em cache (evita ORDER BY RAND() no banco a cada pageview)
    $transient_key = 'cdm_jobs_pool_' . $category->term_id;
    $pool = get_transient($transient_key);

    if ($pool === false) {
        $pool = get_posts(array(
            'cat'                 => $category->term_id,
            'posts_per_page'      => $pool_size,
            'orderby'             => 'date',
            'order'               => 'DESC',
            'fields'              => 'ids',
            'ignore_sticky_posts' => 1,
            'no_found_rows'       => true,
        ));
        set_transient($transient_key, $pool, $cache_minutes * MINUTE_IN_SECONDS);
    }

    // Remove a página atual e embaralha
    $current_id = get_queried_object_id();
    $pool = array_values(array_diff((array) $pool, array($current_id)));
    if (count($pool) < 3) {
        return;
    }
    shuffle($pool);
    $ids = array_slice($pool, 0, $show_count + $extra_count);

    // 2) Busca só os posts sorteados
    $jobs = get_posts(array(
        'post__in'               => $ids,
        'orderby'                => 'post__in',
        'posts_per_page'         => count($ids),
        'ignore_sticky_posts'    => 1,
        'no_found_rows'          => true,
        'update_post_meta_cache' => false,
        'update_post_term_cache' => false,
    ));
    if (empty($jobs)) {
        return;
    }

    // 3) Ícone pelo título da vaga
    $get_icon = function ($title) {
        $map = array(
            '🏥' => array('caregiver', 'nurse', 'health', 'hospital', 'medical', 'cna', 'home care', 'therapist', 'pathologist'),
            '📦' => array('warehouse', 'packer', 'forklift', 'picker', 'loader', 'stocker'),
            '🧹' => array('clean', 'housekeep', 'janitor', 'custodian', 'limpieza'),
            '🚚' => array('driver', 'cdl', 'truck', 'delivery', 'courier'),
            '💻' => array('remote', 'data entry', 'customer service', 'call center', 'online'),
            '🏨' => array('hotel', 'front desk', 'hospitality'),
            '🍳' => array('cook', 'kitchen', 'restaurant', 'dishwasher', 'server', 'barista'),
            '🏗️' => array('construction', 'laborer', 'carpenter', 'electrician', 'plumber', 'welder'),
            '🛒' => array('cashier', 'retail', 'store', 'sales associate'),
            '🎓' => array('apprentice', 'entry-level', 'entry level', 'no experience', 'trainee'),
        );
        foreach ($map as $icon => $keywords) {
            foreach ($keywords as $kw) {
                if (stripos($title, $kw) !== false) {
                    return $icon;
                }
            }
        }
        return '💼';
    };

    // 4) Monta os cards
    // Os primeiros $show_count vão para o trilho; o restante fica de reserva
    // no <template> para o JS sortear no navegador.
    $cards_html = '';
    $extra_html = '';
    foreach ($jobs as $i => $job) {
        $title  = get_the_title($job);
        $link   = get_permalink($job);
        $resumo = wp_trim_words(wp_strip_all_tags(strip_shortcodes($job->post_content)), 12, '...');

        $card = '<a class="clean-vaga-card" href="' . esc_url($link) . '">'
            . '<div class="clean-vaga-header">'
            .   '<div class="clean-vaga-icon">' . $get_icon($title) . '</div>'
            .   '<div class="clean-vaga-title">' . esc_html($title) . '</div>'
            . '</div>'
            . '<div class="clean-vaga-summary">' . esc_html($resumo) . '</div>'
            . '<div class="clean-vaga-cta">Aplicar ahora &rarr;</div>'
            . '<div class="clean-vaga-status">Contratando ahora</div>'
            . '</a>';

        if ($i < $show_count) {
            $cards_html .= $card;
        } else {
            $extra_html .= $card;
        }
    }
    $visible_count = min(count($jobs), $show_count);

    // Cópia para o loop infinito (oculta de leitores de tela / teclado)
    $cards_clone = str_replace(
        '<a class="clean-vaga-card"',
        '<a class="clean-vaga-card" aria-hidden="true" tabindex="-1"',
        $cards_html
    );

    $total_vagas = number_format_i18n((int) $category->count);
    $duration    = max(18, $visible_count * $sec_per_card);

    // 5) CSS impresso só uma vez por página
    if (!defined('CDM_JOBS_CAROUSEL_CSS')) {
        define('CDM_JOBS_CAROUSEL_CSS', true);
        ?>
        <style>
          /* Seção destacada */
          .clean-vagas-wrap { width: 100%; box-sizing: border-box; margin: 28px 0; padding: 22px 0 18px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; text-align: center; overflow: hidden; background: linear-gradient(180deg, #f5f3ff 0%, #ede9fe 100%); border: 1px solid #ddd6fe; border-radius: 14px; box-shadow: 0 6px 18px rgba(124,58,237,0.10); }
          .clean-vagas-badge { display: inline-block; font-size: 10px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: #ffffff; background: #7c3aed; padding: 4px 10px; border-radius: 20px; margin: 0 0 10px; }
          .clean-vagas-title { font-size: 17px; font-weight: 800; color: #111827 !important; margin: 0 16px 4px; line-height: 1.3; }
          .clean-vagas-sub { font-size: 12px; color: #4b5563; margin: 0 16px 16px; }
          .clean-vagas-sub span { color: #7c3aed; font-weight: 700; }

          /* Trilho com rolagem automática */
          .clean-track-outer { overflow: hidden; width: 100%; -webkit-mask-image: linear-gradient(90deg, transparent, #000 5%, #000 95%, transparent); mask-image: linear-gradient(90deg, transparent, #000 5%, #000 95%, transparent); }
          .clean-track { display: flex; gap: 12px; padding: 4px 0 8px; width: max-content; animation-name: clean-jobs-scroll; animation-duration: 32s; animation-timing-function: linear; animation-iteration-count: infinite; will-change: transform; }
          @keyframes clean-jobs-scroll { from { transform: translate3d(0,0,0); } to { transform: translate3d(calc(-50% - 6px),0,0); } }
          /* Pausa no hover apenas em dispositivos com mouse (no celular o :hover "gruda" após o toque) */
          @media (hover: hover) and (pointer: fine) {
            .clean-track:hover { animation-play-state: paused; }
          }

          /* Cards */
          .clean-vaga-card { display: flex; flex-direction: column; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 10px; padding: 14px 16px; width: 220px; flex-shrink: 0; box-sizing: border-box; text-align: left; box-shadow: 0 1px 4px rgba(0,0,0,0.06); text-decoration: none !important; color: inherit !important; transition: border-color .2s, box-shadow .2s; }
          .clean-vaga-card:hover { border-color: #c4b5fd; box-shadow: 0 4px 12px rgba(124,58,237,0.15); }
          .clean-vaga-header { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
          .clean-vaga-icon { font-size: 22px; flex-shrink: 0; }
          .clean-vaga-title { font-size: 13px; font-weight: 700; color: #111827; line-height: 1.25; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
          .clean-vaga-summary { font-size: 11px; color: #6b7280; line-height: 1.4; margin-bottom: 8px; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
          .clean-vaga-cta { font-size: 12px; font-weight: 700; color: #7c3aed; margin: auto 0 8px; }
          .clean-vaga-status { align-self: flex-start; display: inline-flex; align-items: center; gap: 4px; font-size: 10px; font-weight: 600; color: #059669; background: #ecfdf5; padding: 3px 8px; border-radius: 20px; }
          .clean-vaga-status::before { content: ''; width: 6px; height: 6px; background: #059669; border-radius: 50%; display: block; animation: clean-jobs-blink 1.5s ease-in-out infinite; }
          @keyframes clean-jobs-blink { 0%,100% { opacity: 1; } 50% { opacity: .3; } }
        </style>
        <?php
    }
    ?>
    <div id="widget-artigos-sugeridos" class="clean-vagas-wrap" data-show="<?php echo (int) $show_count; ?>">
      <span class="clean-vagas-badge">🔥 Contratación inmediata</span>
      <p class="clean-vagas-title">Vacantes siendo llenadas ahora mismo</p>
      <p class="clean-vagas-sub">Más de <span><?php echo esc_html($total_vagas); ?> posiciones abiertas</span> en EE.UU.</p>
      <div class="clean-track-outer">
        <div class="clean-track" style="animation-duration: <?php echo (int) $duration; ?>s;">
          <?php echo $cards_html . $cards_clone; ?>
        </div>
      </div>
      <?php if ($extra_html !== '') : ?>
        <template class="clean-vagas-extra"><?php echo $extra_html; ?></template>
      <?php endif; ?>
    </div>
    <script>
    /* Sorteia os cards no navegador a cada visita (funciona mesmo com cache de página).
       Junta os cards visíveis + reserva do <template>, embaralha, mantém N e refaz a cópia do loop.
       Sem JS, o carrossel continua com os cards sorteados pelo PHP. */
    (function () {
      var wraps = document.querySelectorAll('.clean-vagas-wrap:not([data-shuffled])');
      for (var w = 0; w < wraps.length; w++) {
        var wrap = wraps[w];
        wrap.setAttribute('data-shuffled', '1');
        var track = wrap.querySelector('.clean-track');
        if (!track) continue;

        var cards = [];
        var originals = track.querySelectorAll('.clean-vaga-card:not([aria-hidden="true"])');
        for (var i = 0; i < originals.length; i++) cards.push(originals[i]);

        var tpl = wrap.querySelector('template.clean-vagas-extra');
        if (tpl && tpl.content) {
          var extras = tpl.content.querySelectorAll('.clean-vaga-card');
          for (var j = 0; j < extras.length; j++) cards.push(extras[j]);
        }

        // Fisher–Yates
        for (var k = cards.length - 1; k > 0; k--) {
          var r = Math.floor(Math.random() * (k + 1));
          var tmp = cards[k]; cards[k] = cards[r]; cards[r] = tmp;
        }

        var show = parseInt(wrap.getAttribute('data-show'), 10) || originals.length;
        cards = cards.slice(0, show);

        var frag = document.createDocumentFragment();
        for (var a = 0; a < cards.length; a++) frag.appendChild(cards[a]);
        for (var b = 0; b < cards.length; b++) {
          var clone = cards[b].cloneNode(true);
          clone.setAttribute('aria-hidden', 'true');
          clone.setAttribute('tabindex', '-1');
          frag.appendChild(clone);
        }

        track.textContent = '';
        track.appendChild(frag);
        if (tpl) tpl.parentNode.removeChild(tpl);
      }
    })();
    </script>
    <?php
});
