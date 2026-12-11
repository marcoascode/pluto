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
 * - Não instala o pixel: usa o fbq da página. Se o pixel ainda não carregou (GTM ou
 *   otimizador que adiam o JS até a 1ª interação), o clique fica na fila e é enviado
 *   assim que o fbq existir (espera até 10 min: o pixel só carrega
 *   quando a pessoa rola a página, e no bloco rewarded ela pode demorar). Não cria um fbq próprio: isso faria o
 *   código-base do pixel no GTM achar que já está instalado e não carregar.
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
  var last = new WeakMap(), queue = [], timer = null, tries = 0;
  function send(data) {
    try { window.fbq('trackCustom', 'LinkClick', data); } catch (err) { /* o pixel não pode quebrar a página */ }
  }
  function flush() {
    if (typeof window.fbq !== 'function') return false;
    while (queue.length) send(queue.shift());
    return true;
  }
  document.addEventListener('click', function (e) {
    var el = e.target && e.target.closest ? e.target.closest('a, button, [role="button"], input[type="submit"], input[type="button"]') : null;
    if (!el) return;
    var now = Date.now();
    if (now - (last.get(el) || 0) < 800) return;
    last.set(el, now);
    var href = el.getAttribute('href') || '';
    var data = {
      element: el.tagName.toLowerCase(),
      link_text: (el.innerText || el.value || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 100),
      link_url: href.slice(0, 300),
      page_path: location.pathname
    };
    if (typeof window.fbq === 'function') return send(data);
    // pixel ainda não carregado (GTM/otimizador adiam até a 1ª interação): guarda o clique e envia assim que o pixel existir
    if (queue.length < 20) queue.push(data);
    if (!timer) {
      tries = 0;
      timer = setInterval(function () {
        if (flush() || ++tries > 1200) { clearInterval(timer); timer = null; }
      }, 500);
    }
  }, true);
})();
</script>
    <?php
}, 99);
