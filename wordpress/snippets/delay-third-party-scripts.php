<?php
/**
 * en.novosbeneficios.com · meta description + atraso dos scripts de terceiros (GTM, GPT, SendWebPush)
 *
 * Snippet que já estava no site (Code Snippets), versionado aqui. Única mudança (Pluto 0.18.88):
 * se o script rodar depois do DOMContentLoaded (otimizador que adia ou combina JS), o atraso
 * começa na hora, em vez de esperar um evento que já passou e nunca carregar os scripts.
 *
 * O pixel da Meta NÃO depende deste atraso: ele é criado no <head> pelo snippet
 * meta-pixel-base-early.php (sem PageView). O ADimpression sai pela tag FB_Adimpression do
 * GTM-WGD5KDNJ quando cada anúncio aparece (os anúncios dependem do GPT carregado aqui), e o
 * LinkClick pelo snippet meta-pixel-linkclick.php.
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
         echo '<meta name="description" content="' . $home_desc . '" />' . "\n";
    }
}

add_action('wp_footer', 'nb_delay_third_party_scripts', 99);
function nb_delay_third_party_scripts() {

    // 1. BLOQUEIO NO BACKEND: Verifica se é um post único E se pertence à categoria das vagas importadas.
    if ( is_single() && in_category( 'united-states' ) ) {
        return; // Aborta a função silenciosamente. Nenhum script de anúncio será gerado no HTML.
    }

    // Se passar pelo bloqueio acima, imprime o script de atraso (Delay JS) normalmente para o restante do site
    ?>
    <script>
    (function () {
        let scriptsLoaded = false;
        let delayTimer;

        function loadDelayedScripts() {
            if (scriptsLoaded) return;
            scriptsLoaded = true;

            // 1. Google Tag Manager
            let gtmScript = document.createElement('script');
            gtmScript.src = 'https://www.googletagmanager.com/gtm.js?id=GTM-MLDH8NDP';
            gtmScript.async = true;
            document.head.appendChild(gtmScript);

            // 2. Google Ad Manager / GPT
            let adsScript = document.createElement('script');
            adsScript.src = 'https://securepubads.g.doubleclick.net/tag/js/gpt.js';
            adsScript.async = true;
            document.head.appendChild(adsScript);

            // 3. SendWebPush
            let pushScript = document.createElement('script');
            pushScript.src = 'https://cdn.sendwebpush.com/v25.0.3/traffic-check-mimify.js';
            pushScript.async = true;
            document.head.appendChild(pushScript);
        }

        function start() {
            // Adiciona um atraso fixo de 3.5s caso o usuário não interaja (bom para contar pageviews)
            delayTimer = setTimeout(loadDelayedScripts, 3500);

            // Dispara apenas em interações diretas e destrói o timer
            const userInteractionEvents = ['mousemove', 'keydown', 'touchstart', 'wheel'];
            userInteractionEvents.forEach(function(event) {
                window.addEventListener(event, function() {
                    clearTimeout(delayTimer);
                    loadDelayedScripts();
                }, { passive: true, once: true });
            });
        }

        // Se o DOMContentLoaded já passou (JS adiado/combinado pelo otimizador), começa agora
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', start);
        } else {
            start();
        }
    })();
    </script>
    <?php
}
