<?php
/**
 * Pixel da Meta carregado no início da página, SEM PageView (Pluto 0.18.88)
 *
 * Por quê: o GTM (que hoje instala o pixel e envia PageView/ADimpression) é carregado
 * por um snippet de "Delay JS" só depois de 3,5 s ou da 1ª interação, e a tag do pixel
 * dentro dele dispara ainda mais tarde. Até lá não existe fbq, e os cliques (LinkClick)
 * e eventos da página ficam sem pixel.
 *
 * O que faz: coloca o código-base oficial da Meta no <head> e só chama fbq('init').
 * - Não envia PageView: o GTM-WGD5KDNJ não tem tag de PageView, e o PageView que aparece no
 *   Gerenciador de Eventos vem de outra origem (provavelmente servidor); enviar daqui duplicaria.
 * - A tag da Stape (ADimpression) reaproveita este fbq; o init repetido do mesmo pixel é ignorado.
 * - Respeita a mesma exceção do snippet de delay: nos posts da categoria 'united-states'
 *   (vagas importadas) não carrega nada.
 *
 * Alternativa sem PHP: colar só o <script> no HEADER do WP Headers and Footers, ACIMA do bloco do GTM
 * (nesse caso vale em todas as páginas, como o GTM e o gpt.js que já estão lá).
 *
 * Instalação: Code Snippets → novo snippet PHP, "Executar apenas no front-end", colar sem a
 * linha "<?php". Ajuste $pixel_id para o pixel de cada site.
 */
add_action('wp_head', function () {
    if (is_admin()) {
        return;
    }
    if (is_single() && in_category('united-states')) {
        return;
    }
    $pixel_id = '1344948284516608'; // ID do pixel deste site
    ?>
<script>
!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,
document,'script','https://connect.facebook.net/en_US/fbevents.js');
fbq('init', '<?php echo esc_js($pixel_id); ?>');
</script>
    <?php
}, 1);
