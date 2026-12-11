<?php
/**
 * Pixel da Meta: evento personalizado "LinkClick" (Pluto 0.18.88)
 *
 * Dispara fbq('trackCustom', 'LinkClick', {...}) a cada clique em link,
 * botão ou elemento com role="button" da página (inclusive nos blocos
 * rewarded/quiz das LPs). É o evento de conversão das campanhas da Skill
 * "2 campanhas por LP (CBO + ABO)" do Gestor de mídia, que alterna
 * AdImpression e LinkClick entre as campanhas do ciclo.
 *
 * - Só dispara se o pixel (fbq) já estiver na página: o snippet não instala o pixel.
 * - Ouvinte em fase de captura: registra o clique mesmo quando o elemento
 *   interrompe a propagação. No máximo 1 evento por elemento a cada 800 ms.
 * - Para otimizar a campanha por este evento, o Gestor de mídia procura uma
 *   conversão personalizada do domínio cuja regra contenha "LinkClick";
 *   sem ela, usa o evento personalizado direto (custom_event_str).
 */
add_action('wp_footer', function () {
    if (is_admin()) {
        return;
    }
    ?>
<script>
(function () {
  var last = new WeakMap();
  document.addEventListener('click', function (e) {
    if (typeof window.fbq !== 'function') return;
    var el = e.target && e.target.closest ? e.target.closest('a, button, [role="button"], input[type="submit"], input[type="button"]') : null;
    if (!el) return;
    var now = Date.now();
    if (now - (last.get(el) || 0) < 800) return;
    last.set(el, now);
    var href = el.getAttribute('href') || '';
    var text = (el.innerText || el.value || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 100);
    try {
      window.fbq('trackCustom', 'LinkClick', {
        element: el.tagName.toLowerCase(),
        link_text: text,
        link_url: href.slice(0, 300),
        page_path: location.pathname
      });
    } catch (err) { /* o pixel não pode quebrar a página */ }
  }, true);
})();
</script>
    <?php
}, 99);
