<?php
/**
 * en.novosbeneficios.com · meta description + carregamento atrasado de scripts de terceiros
 *
 * Revisão Pluto 0.18.88:
 * - Removido o GTM-MLDH8NDP (só tinha o GA4 G-66Y8KF40S7 e um pixel antigo, 1554783108897527).
 *   O pixel em uso (1344948284516608) é criado no <head> pelo snippet meta-pixel-base-early.php;
 *   o ADimpression continua saindo pela tag da Stape no GTM-WGD5KDNJ e o LinkClick pelo
 *   snippet meta-pixel-linkclick.php.
 * - Funciona mesmo se o otimizador (SG Speed Optimizer) executar este script depois do
 *   DOMContentLoaded (antes, nesse caso, os anúncios e o push nunca carregavam).
 * - Interações que antecipam o carregamento: também clique, rolagem e toque com caneta/mouse.
 * - Sem o gpt.js: o WP Headers and Footers já o carrega sem atraso no <head> (carregar de novo aqui era duplicado).
 */
add_action( 'wp_head', 'nb_insert_meta_description' );

function nb_insert_meta_description() {
    // Executa apenas em Posts e Páginas únicos (não na Home ou Arquivos)
    if ( is_singular() ) {
        global $post;

        // Verifica se o campo "Resumo" (Excerpt) tem conteúdo
        if ( has_excerpt( $post->ID ) ) {
            // Limpa o texto (remove tags HTML e espaços extras)
            $meta_desc = strip_tags( get_the_excerpt() );
            $meta_desc = esc_attr( $meta_desc );

            // Imprime a tag no cabeçalho
            echo '<meta name="description" content="' . $meta_desc . '" />' . "\n";
        }
    }

    // Para a Homepage (se for uma página estática)
    if ( is_front_page() ) {
         // Coloque a descrição da sua Home aqui
         $home_desc = "Find the best high-paying trade jobs and visa sponsorship opportunities in the USA. Jobs for caregivers, dishwashers, welders, and other entry-level positions.";
         echo '<meta name="description" content="' . esc_attr( $home_desc ) . '" />' . "\n";
    }
}

add_action('wp_footer', 'nb_delay_third_party_scripts', 99);
function nb_delay_third_party_scripts() {

    // Posts das vagas importadas (categoria 'united-states'): nenhum script de anúncio é gerado no HTML.
    if ( is_single() && in_category( 'united-states' ) ) {
        return;
    }
    ?>
    <script>
    (function () {
        var scriptsLoaded = false;
        var delayTimer;
        var userInteractionEvents = ['mousemove', 'keydown', 'touchstart', 'wheel', 'pointerdown', 'scroll'];

        function addScript(src) {
            var s = document.createElement('script');
            s.src = src;
            s.async = true;
            document.head.appendChild(s);
        }

        function loadDelayedScripts() {
            if (scriptsLoaded) return;
            scriptsLoaded = true;
            clearTimeout(delayTimer);
            userInteractionEvents.forEach(function (event) {
                window.removeEventListener(event, loadDelayedScripts, { passive: true });
            });

            // SendWebPush (o gpt.js e o GTM-WGD5KDNJ já carregam sem atraso pelo WP Headers and Footers)
            addScript('https://cdn.sendwebpush.com/v25.0.3/traffic-check-mimify.js');
        }

        function start() {
            // Atraso fixo de 3,5 s caso o usuário não interaja (bom para contar pageviews)
            delayTimer = setTimeout(loadDelayedScripts, 3500);
            // Qualquer interação direta carrega na hora
            userInteractionEvents.forEach(function (event) {
                window.addEventListener(event, loadDelayedScripts, { passive: true, once: true });
            });
        }

        // Se o otimizador rodar este script depois do DOMContentLoaded, começa direto
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', start);
        } else {
            start();
        }
    })();
    </script>
    <?php
}
