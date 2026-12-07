=== Sepe noindex/canonical pages ===
Requires at least: 5.7
Requires PHP: 7.4
Stable tag: 1.0.0
License: GPL-2.0-or-later

Noindex e canonical para as variantes das LPs em teste do Pluto (Agência Autônoma).

== Descrição ==

O teste de LP do Pluto publica, para cada LP, até 4 variantes com o mesmo conteúdo e caminho próprio
("/v2-slug/" … "/v5-slug/"), para cada gatilho rewarded ter o seu bloco na Publeno e o seu drop-off no Journey 360.
Este plugin impede que essas cópias concorram com a LP original no Google:

* noindex, follow (meta robots e cabeçalho X-Robots-Tag);
* canonical para a LP original;
* fora dos sitemaps (WordPress, Yoast e Rank Math).

Funciona sozinho ou junto com o Yoast ou o Rank Math (sobrepõe o que eles definirem só nas variantes).
A LP original e as demais páginas do site não são alteradas.

Uma página é tratada como variante quando:

1. o Pluto grava os campos sepe_noindex e sepe_canonical pela REST API (com o plugin ativo, o Pluto passa a usá-lo no
   lugar do Yoast/Rank Math); ou
2. o slug segue o padrão "v{n}-{slug da LP}" (n de 2 em diante) e a LP original existe no site.

== Instalação ==

1. Painel do WordPress → Plugins → Adicionar novo → Enviar plugin → escolha sepe-noindex-canonical.zip → Instalar.
2. Ative o plugin.
3. Pronto: na próxima execução do job de conteúdo, o Pluto detecta o plugin (rota /wp-json/sepe/v1/status) e marca as
   variantes, inclusive as que tinham ficado indexáveis.

Se o site usa cache de página, limpe o cache depois de ativar.

== Changelog ==

= 1.0.0 =
* Primeira versão.
