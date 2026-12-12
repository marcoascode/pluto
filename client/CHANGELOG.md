# Changelog

## 0.18.96
- **Agência · Site do zero: formulário das decisões e escolha do nicho por país (Etapa 1 do plano).** Menu novo "Site do zero" (/agencia/site-do-zero), com um projeto por site novo, de um nicho só.
  - **Formulário das decisões:** países (até 4) e idiomas do site, com os pares país + idioma que serão pesquisados e um aviso para país sem idioma falado; domínio do piloto e domínio (ou subdomínio) do teste de validação; site da Agência que empresta as credenciais (Claude, Google Ads e Meta); verba por dia e total do teste de validação e do piloto, com a duração calculada; densidade de blocos (display por página, parágrafos entre blocos, display acima da dobra) e frequência do interstitial (a cada N trocas de página, máximo por sessão, intervalo mínimo); tabela de critérios de sucesso e escala (marco, métrica, meta, se não bater e quem aprova: manual pelo SuperAdmin ou agente de IA), que começa com os valores do plano.
  - **Nichos fora de questão (lista fixa):** crédito, seguros e imóveis, mais os que a Meta proíbe, restringe ou trata como categoria especial: investimentos/trading/cripto, jogos de azar e apostas, política e temas sociais, saúde (emagrecimento, suplementos, remédios, estética), dinheiro fácil e marketing multinível, namoro, conteúdo adulto, álcool/tabaco/vape/cannabis e armas. Cada projeto pode acrescentar outros temas.
  - **Disclaimer e páginas institucionais:** revisão feita pelo próprio agente de IA (fixo).
  - **Escolha do nicho:** com o formulário completo, o SuperAdmin roda a pesquisa em segundo plano. Para cada par país + idioma, a IA propõe de 20 a 25 nichos com sementes; o Pluto mede cada um no Keyword Planner (buscas das 50 melhores ideias, lance de topo ponderado, tendência dos últimos 12 meses e sazonalidade) e na Meta (interesse mais parecido e público no país pela estimativa de entrega da conta de anúncio; sem ela, o público global do interesse). Nicho de tema fora de questão é descartado.
  - **Relatório:** um nicho por linha com os números de cada fonte, alertas e a nota (lance × volume × tendência com teto × sazonalidade × público na Meta; categoria especial de emprego pesa 0,85). O SuperAdmin escolhe o nicho, que segue para o teste de validação (próxima etapa).
  - **Migration 069:** tabelas `arb_new_sites` (projeto) e `arb_niche_candidates` (relatório). Países novos no Keyword Planner: Brasil, Nova Zelândia, Peru, África do Sul, Índia e Filipinas.

## 0.18.95
- **Agência · Pesquisa de palavras-chave com o ROI das LPs já testadas e o público do tema no Facebook.** Antes a nota da pauta era só lance de topo do Google × volume de buscas, que mede o interesse no Google, não no Facebook, de onde vem o tráfego.
  - **Histórico das LPs:** o ROI das LPs já testadas no nicho (todos os sites da Agência; resultado final ou, em teste, até ontem), ponderado pelo gasto, entra na nota das palavras-chave parecidas: fator de 0,25 a 2, com peso cheio a partir de R$ 150 de gasto. A lista com o ROI de cada LP também vai para a IA ao propor os temas-semente, para partir das de melhor ROI e fugir das de pior.
  - **Público na Meta:** para as 40 melhores ideias, o público do interesse da Meta mais parecido com a palavra-chave (busca de interesses da API de anúncios, com o token da Meta do site): fator de 0,5 a 1,25 (cerca de 10 milhões de pessoas = 1); sem interesse parecido, 0,6; erro ou sem token, neutro. É um sinal de quanta gente no Facebook se interessa pelo tema (número mundial), não a segmentação da campanha.
  - **Nota final** = lance × log10(buscas + 10) × fator do histórico × fator da Meta. A pauta escolhida, o evento da Atividade e a tarefa do Redator mostram o público na Meta e o ROI das LPs parecidas.
  - **Parâmetros novos da Skill de Pesquisa de palavras-chave:** `useHistory` (padrão true), `facebookAudience` (padrão true) e `minFbAudience` (público mínimo na Meta; 0 = sem mínimo). A base padrão da Skill descreve a nova nota (atualizada sozinha onde ninguém editou a base).
  - **Migration 068:** colunas da nota em `arb_topics` (nota antiga, interesse e público na Meta, ROI, gasto e número de LPs parecidas).

## 0.18.94
- **Agência · A/B do rewarded refaz o vínculo do bloco com a Publeno.** O selo "Ativo na Publeno" vem da situação do bloco no Pluto, mas o A/B exige também o vínculo com o bloco da Publeno (id e estado ligado). Bloco confirmado à mão ou que perdeu o vínculo numa sincronização ficava de fora: "a LP não tem bloco rewarded ativo e ligado na Publeno", mesmo ligado lá.
  - O A/B da LP (agente e botão "Gerar teste A/B na Publeno") procura na Publeno, pelo nome, o bloco ativo da LP sem vínculo e grava o id e o estado. Evento na Atividade quando o vínculo é refeito; sem bloco com o nome, ou com ele desligado na Publeno, o motivo vai na mensagem.
  - O A/B do ciclo de LPs passa a considerar toda LP com bloco ativo no Pluto (o vínculo é refeito na preparação).
  - Tabela dos blocos: marca **sem vínculo** ao lado de "Ativo na Publeno" quando falta o vínculo.
  - No início do A/B o bloco de controle é reenviado à Publeno com a configuração do Pluto (como antes): o que tiver sido mudado à mão no painel nesse bloco volta ao que está no Pluto.

## 0.18.93
- **Agência · "Gerar teste A/B na Publeno" com tempo para terminar e o motivo à vista.**
  - A tela desistia de esperar em 20 s (e o servidor web em 60 s), antes de a IA preparar as versões e o experimento ser criado: o resultado, ou o motivo da falha, se perdia. Agora a espera vai até 10 min, com aviso de "gerando" ao clicar, e um segundo clique na mesma LP durante a geração é recusado.
  - **Motivo na LP:** em LPs e rewarded, a LP sem A/B no ar mostra o último aviso de A/B do rewarded que não saiu (do agente ou do botão, nas últimas 48 h). A falha do botão também vai para a Atividade.
  - **Deploy:** o `client/nginx.conf` ganhou a rota `/api/agency/lp-tests/:id/rewarded-ab` entre as de 600 s (rebuild da imagem do client).

## 0.18.92
- **Agência · A/B do rewarded também nas LPs com o Botão do meu site, botão "Gerar teste A/B na Publeno" e o "Agora não" dos modelos do card.**
  - **Por que 3 LPs do ciclo ficaram sem A/B:** o bloco ligado nelas era o Botão do meu site (LPs do modelo antigo), e o A/B da Publeno só testa Quiz e Card da Publeno, com o bloco testado ligado. Agora, nessas LPs, o quiz ou o card da própria LP (o que existir válido, senão um novo da IA, no gatilho padrão da Skill) é ligado na Publeno, o Botão do meu site é desligado (para a página não ter dois rewarded) e o A/B é criado com esse bloco como controle. Aviso na Atividade a cada troca; o botão que está no texto da LP deixa de abrir o anúncio.
  - **Botão "Gerar teste A/B na Publeno"** (SuperAdmin) em cada LP de **LPs e rewarded** sem A/B no ar: gera as versões e inicia já o experimento na Publeno, com a resposta na tela (experimento e versões, ou o motivo de não ter sido possível). LP do ciclo de LPs aberto fica ligada ao ciclo; fora dele, o experimento termina como o ciclo 2. As LPs do ciclo aberto aparecem primeiro na lista, com a marca "no ciclo de LPs".
  - **"Agora não" dos modelos do card** (atualização da Publeno, Janela e rodapé): campo novo no editor do bloco (só com modelo), enviado à Publeno e incluído em "Copiar para a Publeno". Aviso quando o "Agora não" e o X ficam desligados juntos (o visitante só sai vendo o anúncio).
  - **Versão de saída no A/B:** nos experimentos com 4 versões ou mais e card com modelo, uma versão do card com só o X no lugar do "Agora não" (ou com o "Agora não", quando o card está sem ele). O Pluto nunca cria versão sem nenhuma saída.
  - **Parâmetro novo da Skill do Configurador do rewarded:** `laterButton` (`show`: o "Agora não" nos cards novos, padrão true; `test`: a versão de saída no A/B, padrão true).

## 0.18.91
- **Agência · todo LP do ciclo ganha o A/B do rewarded na Publeno, e as campanhas esperam por ele.** Antes, o experimento de formato só era criado para LPs novas na primeira semana (teste em andamento) ou aprovadas; LP mantida do ciclo anterior ou existente escolhida para o ciclo ficava sem A/B, e as campanhas podiam abrir antes de o experimento existir.
  - **A/B por LP do ciclo de LPs:** o Gerador de conteúdo prepara, para cada LP do ciclo aberto com o bloco ativo e ligado na Publeno, um experimento de formato (Quiz × Card da Publeno × Botão do meu site, com versões de copy, modelo do card e vídeo). LP que nunca teve experimento recebe o de `lpArms` versões; as demais, `armsPerLp`. Um por LP por ciclo (inclusive quando a preparação falha, com aviso na Atividade e nova tentativa).
  - **Fim do experimento:** junto com o ciclo de LPs, ou antes, quando uma versão passa da confiança mínima depois de `minDays` dias.
  - **Campanhas do ciclo:** só abrem com o A/B do ciclo criado e fora do preparo; se a Publeno não aceitar o experimento, abrem 24 h depois de o bloco ligar, para não travar o ciclo.
  - **Atividade:** evento do Gerador de conteúdo a cada A/B preparado, com as versões, e aviso do Orquestrador para LP esperando o A/B.
  - **Migration 067:** coluna `lp_cycle_id` em `arb_rewarded_test_runs`.

## 0.18.90
- **Agência · rewarded com os 21 modelos do Card da Publeno, torneio de modelos por site e teste do tempo máximo do vídeo**, seguindo a atualização da Publeno.
  - **Nomes novos dos gatilhos:** "Card da Publeno" (antes Elemento Customizado) e "Botão do meu site" (antes Elemento próprio), como na tela nova da Publeno. Os valores da API não mudaram.
  - **Modelo do card no editor do bloco:** lista com os 21 modelos (⚠ nos que parecem prêmio, promessa ou interface), cor de destaque e os campos próprios de cada modelo: sobretítulo, palavra destacada (Stories), mensagens (Conversa), etapas (Passo a passo), opções (Pergunta rápida) e cor do fundo (Passe de leitura). Há validação com os limites da Publeno e aviso quando um texto do modelo fica em branco, porque a Publeno preenche em português.
  - **Tempo máximo do vídeo** nos três gatilhos, enviado à Publeno e incluído no roteiro "Copiar para a Publeno", junto com o modelo.
  - **A IA escreve os textos do modelo** no idioma do site, a partir da LP (ex.: as etapas do Passo a passo e os tópicos do Sumário). Nas versões de copy, o modelo é mantido e os textos dele mudam junto.
  - **Torneio de modelos por site:** enquanto o site não tem modelo decidido, as versões de card do A/B de cada LP trocam o modelo, entre os candidatos do nicho e com os menos testados primeiro. Os números de todas as LPs do site são somados por modelo. O vencedor (dias, sessões por modelo e vantagem mínima das travas do teste de gatilho) vira o modelo dos cards novos do site; sem vencedor em 2 × `maxDays`, fica o modelo base. Quadro novo **Modelo do Card da Publeno por site** em Testes de gatilho do rewarded, com os números de cada modelo e **Reabrir torneio** (SuperAdmin).
  - **Versões de vídeo:** nos experimentos com 6 versões ou mais, até 2 versões do bloco atual com só o tempo máximo do vídeo trocado (padrão 30 s e 15 s), sem custo de IA.
  - **Parâmetros novos da Skill do Configurador do rewarded:** `cardThemes` (`mode` tournament/fixed, `theme`, `candidates` e `blocked` por nicho) e `video` (`maxDuration`, `test`). Candidatos padrão: vagas [Passo a passo, Prévia do artigo, Sumário, Editorial], cursos [Sumário, Passo a passo, Prévia, Editorial], games [Stories, Carta que vira, Retrô, Revelação da imagem], outros [Sumário, Prévia, Editorial, Cadeado]. Bloqueados em vagas: Presente, Passe de leitura, Retrô, Brutalista e Bateria; em cursos e outros: Presente e Passe de leitura.
  - **Migration 066:** tabela `arb_card_theme_decisions` (modelo decidido por site).
  - **Ponto em aberto:** os blocos já ligados são reenviados uma vez à Publeno com os campos novos (modelo "Card de sempre" e vídeo sem limite, os mesmos padrões de lá).

## 0.18.89
- **Agência · par CBO + ABO entregue por inteiro no ciclo de LPs: 2 campanhas, 10 conjuntos e 50 anúncios por LP, com 10 copies por imagem**.
  - **Causa da falha:** o ciclo "4 LPs a cada 12 dias" seguia a estratégia ativa do Gestor de mídia. Com "1 campanha por LP" ativa, cada LP recebia só 1 campanha (CBO, 1 conjunto e 5 criativos).
  - **Ciclo sempre com o par:** cada LP do ciclo recebe a CBO e a ABO, qualquer que seja a estratégia ativa do Gestor de mídia. Sem a estratégia do par ativa, vale a estrutura padrão dela: 5 conjuntos × 5 anúncios, R$ 30/dia na CBO e o mínimo da Meta por conjunto na ABO. 4 LPs = 8 campanhas.
  - **LPs do ciclo que já receberam a campanha única** recebem o par na rodada seguinte do Orquestrador; a campanha única antiga continua ativa e pode ser pausada à mão.
  - **10 copies por imagem:** a IA escreve 10 copies (título, descrição e CTA) por criativo. A CBO usa as 5 primeiras, uma por conjunto, e a ABO as 5 seguintes; nenhuma copy se repete entre os 50 anúncios da LP. Na revisão, as copies aparecem como "CBO CJn" e "ABO CJn".
  - **Bases das estratégias de fábrica** ("4 LPs a cada 12 dias" e "2 campanhas por LP") atualizadas com essa estrutura; quem não editou a base ganha uma versão nova, com diretrizes e parâmetros mantidos.

## 0.18.88
- **Agência · Skills por estratégia: cada agente com várias Skills salvas, lista suspensa e "Criar Skill"**, mais três estratégias novas (ciclo de 4 LPs a cada 12 dias, par de campanhas CBO + ABO e otimização por ROI).
  - **Skills como conjuntos de dados:** cada Skill de um agente tem diretrizes da empresa, base padrão, parâmetros e histórico de versões próprios. A tela Skills ganhou a lista suspensa por agente, **Usar esta Skill** (troca a que o agente segue), **Criar Skill** (campos em branco), Renomear e Apagar (só Skills criadas e fora de uso). A Skill antiga de cada agente virou a estratégia padrão, com o histórico preservado.
  - **Orquestrador · "4 LPs a cada 12 dias":** em vez de 1 LP por dia útil, pede 4 LPs de uma vez, com os blocos rewarded, e abre as campanhas delas quando os blocos estão ativos. Ao usar a Skill: iniciar a geração agora, ou daqui a 12 dias com até 4 LPs existentes escolhidas por site. No fim de cada ciclo, o quadro **Ciclos de LPs** pede a escolha: manter as LPs, escolher LPs existentes ou criar LPs novas (`onCycleEnd` também aceita `keep`/`new` automáticos).
  - **Gestor de mídia · "2 campanhas por LP (CBO + ABO)":** cada LP nova recebe 1 campanha CBO (orçamento de R$ 30 na campanha) e 1 ABO (orçamento mínimo da Meta por conjunto, ajustável em `aboAdSetBudgetBrl`). Cada uma tem 5 conjuntos × 5 anúncios com os mesmos 5 criativos; título, descrição e CTA variam por conjunto (a IA gera uma variação de copy por conjunto). O ABO usa os criativos aprovados do CBO e é publicado logo depois dele, pelo job. O evento de conversão alterna AdImpression e LinkClick entre CBO e ABO e entre as LPs, cobrindo as 4 combinações nas 8 campanhas do ciclo. Ao usar a Skill: manter as campanhas atuais ativas ou pausar todas.
  - **Evento LinkClick:** snippet `wordpress/snippets/meta-pixel-linkclick.php` (dispara `fbq('trackCustom','LinkClick')` em cliques de links e botões). O Gestor usa a conversão personalizada do domínio com "LinkClick" na regra, ou o evento personalizado direto.
  - **Otimizador · "ROI dos últimos 4 dias":** lê o ROI D-3, D-2, D-1 e Hoje de cada conjunto. ROI subindo e negativo → mantém; subindo e positivo → escala +20% (no conjunto se ABO, na campanha se CBO); no dia seguinte, ROI estável ou subindo → +20% de novo; caiu → segura. Conjunto escalando com mais de 1 criativo ativo → duplica a campanha original só com o melhor criativo e outra só com os demais. Campanha com ROI acima de 40% → cópia idêntica com a URL do site de maior eCPM (mais de 500 impressões no GAM). A campanha original é sempre mantida.
  - **Migration 065:** tabelas `arb_skill_strategies` e `arb_lp_cycles`; colunas `arb_skills.active_strategy_id`, `arb_skill_versions.strategy_id`, `arb_ad_drafts.copy_variants`; ações `roi_scale`, `roi_split` e `roi_best_url` no Otimizador.
  - **Deploy:** `deploy/nginx-host.conf` tem timeout longo também para "Usar esta Skill" (pausar campanhas pode demorar); atualizar o nginx do host.
  - **Pontos em aberto:** "3 LPs diferentes existentes" foi tratado como escolher até 4 LPs existentes; o ROI de hoje é parcial (atraso do GAM); as cópias geradas pela divisão esperam 3 dias de dados antes de escalar; a estratégia por ROI não pausa conjuntos em queda.

## 0.18.87
- **Agência · Redator de push: links fora das categorias que expiram e instruções do revisor obedecidas**.
  - **Instruções para a IA:** o campo da geração (antes "Observações") era tratado pela IA como informação, não como instrução, e por isso era ignorado. Agora a IA segue o que está escrito, menos o que contrariar as regras de honestidade.
  - **Links que o push não usa:** nova lista por site na aba Web push (ex.: `united-states`). Cada item é o slug de uma categoria do WordPress ou um trecho do caminho.
  - **Com o WordPress do site cadastrado:** a IA só recebe páginas e posts publicados fora dessas categorias e das subcategorias delas, consultadas pela REST API. Isso vale também para posts cujo link não mostra a categoria.
  - **Sem o WordPress:** só são bloqueados os links com o trecho no caminho, e a justificativa da IA avisa disso.
  - **Trava no código:** link fora da lista entregue à IA, ou bloqueado, é trocado pela página de referência.
  - **Avisos:** rascunhos já salvos com link bloqueado passam a mostrar um aviso.
  - **Migration 064:** coluna `arb_sites.push_link_exclusions`.

## 0.18.86
- **Agência · aba Web push no site: Fluxos de Boas-vindas e Opt-in personalizado para publicar à mão na Publeno**. A API da Publeno só envia pushes avulsos. Esses dois recursos do painel (Publeno → Web push) seguem o fluxo manual que o bloco rewarded tinha antes da API: rascunho, roteiro para copiar e confirmação de publicado.
  - **Rascunho:** em branco ou gerado pela IA (agente **Redator de push**, com a chave do Claude do site, o teto mensal e o custo em Despesas de API). A IA lê uma página do site (por padrão a inicial) e escreve no idioma do site.
  - **Fluxo de boas-vindas:** mensagens (título, descrição, link, botão) e esperas (min, h ou d) na ordem do fluxo, com segmentação, país, gatilho e ativo. Na geração, escolha de 2 a 10 mensagens. A IA só usa links que estão na página lida.
  - **Opt-in personalizado:** posição, alcance e URLs, título, mensagem, textos dos botões, as 4 cores, atraso, voltar a perguntar, peso no teste, amostragem e as opções de seta e iPhone.
  - **Copiar para a Publeno:** roteiro em cards na ordem das telas do painel, com botão de copiar em cada campo e o valor a escolher nos seletores. Os links do fluxo saem com `utm_source=publeno_push`, `utm_medium=push` e `utm_campaign=push-welcome-<n>`, e a receita entra como **Retenção · Push**.
  - **Situação:** rascunho → **Publicado na Publeno** (o SuperAdmin confirma) → arquivado. Editar um item publicado o devolve a rascunho. Avisos apontam campos vazios, títulos longos e links fora do domínio.
  - **Preview:** as notificações com o tempo desde a inscrição e o convite com as cores escolhidas.
  - **Atribuição:** `utm_campaign` no formato `push-<qualquer coisa>` passa a contar como push (antes, só `push-<número>`).
  - **Migration 063:** tabela `arb_push_assets`.

## 0.18.85
- **Web push da Publeno como origem própria nas telas**. A receita das visitas que chegam pelos pushes enviados pelo Pluto passa a contar como **Retenção · Push**, e não mais como "sem campanha".
  - **Tela URLs:** nova origem **Push · Publeno** no filtro e nas linhas.
  - **Cards e métricas:** a receita entra em *Retenção* e *Retenção Push*.
  - **Como é reconhecido:** pelo `utm_campaign=push-<id>` que o Pluto acrescenta ao link do push, ou pelo `utm_source` de retenção, se a Publeno passar a enviá-lo. Vale nos três caminhos de atribuição: o sync da Publeno, o do Ad Manager (com utm_campaign como dimensão personalizada) e a estimativa pelo rastreador do Pluto.
  - Esses pushes não aparecem mais como "Campanha não localizada" nos problemas de rastreamento.
  - A mensagem da sincronização da Publeno mostra a receita do push no período.
  - Vale para os dados sincronizados a partir desta versão. Para refazer dias passados, rode o reprocesso do domínio.

## 0.18.84
- **Integrações → Publeno · Web push pela API**. Novo card **Web push** na tela da Publeno para enviar ou agendar notificações aos inscritos de push dos sites (ferramenta `create_push` do MCP da Publeno).
  - **Quem envia:** só o SuperAdmin. Admin vê o histórico. Antes de enviar, uma confirmação mostra o push e os domínios: o envio é real e não pode ser desfeito.
  - **Campos:** domínios (só os ligados à Publeno), título, texto (até 125 caracteres), link (https, de um dos domínios escolhidos), ícone, agendamento opcional (horário de Brasília) e validade com o aparelho off-line.
  - **UTMs:** o link recebe `utm_source=publeno_push`, `utm_medium=push` e `utm_campaign=push-<id>` (sem trocar as que já existem), para a receita das visitas do push aparecer separada da mídia paga. Dá para desligar por envio.
  - **Proteções:** o mesmo push para os mesmos domínios em menos de 10 minutos é recusado. Cada envio fica registrado com quem enviou, a situação (enviado, agendado ou falhou) e o erro da Publeno.
  - **Migration 062:** tabela `publeno_pushes` (histórico e auditoria dos envios).

## 0.18.83
- **Agência · A/B das LPs: ciclo 1 de 10 dias e ciclo 2 para as LPs já aprovadas**.
  - **Ciclo 1:** dura 10 dias a contar do início do experimento, e não mais só a semana do teste da LP. Ele segue mesmo depois que a LP é aprovada no 7º dia. Se a LP for descartada, expirar ou for cancelada, o ciclo 1 encerra antes. O novo parâmetro `test.lpAbDays` (de 3 a 28, padrão 10) define essa duração.
  - **Ciclo 2:** as LPs aprovadas no modelo antigo, que nunca tiveram ciclo 1, passam a abrir o ciclo 2 com 8 versões. As LPs novas abrem o ciclo 2 quando o ciclo 1 termina.

## 0.18.82
- **Agência · testes de LP em andamento passam para o modelo novo**. As LPs que já estavam em teste no modelo de 5 páginas passam a usar o A/B da Publeno.
  - **Páginas que continuam:** só a LP original e a página do Elemento próprio. As duas seguem com campanha, e o relançamento segue a regra de uma campanha por página.
  - **Páginas antigas** (quiz de 2 e 3 perguntas e card, nas posições 3 a 5):
    - não recebem campanha nova;
    - as que ainda não tinham campanha saem do teste;
    - as que têm campanha ativa ficam no ar até o Otimizador encerrá-la e então voltam a rascunho. O bloco é arquivado no Pluto e desligado na Publeno.
  - **Blocos antigos no A/B:** os blocos dessas páginas viram versões do A/B da LP original no ciclo 1. Com a sequência padrão, as 4 versões são o quiz de 1 pergunta (controle), o card, o quiz de 2 e o de 3, sem custo de IA. Se faltar versão, a IA completa.
  - Vale também para as LPs novas: o ciclo 1 aproveita blocos que já existam no teste antes de gerar versões com a IA.

## 0.18.81
- **Agência · teste de LP com uma página só e o A/B da Publeno**. As 5 páginas iguais (uma por gatilho) saem: a LP nova é testada numa página única, e o bloco rewarded dela entra num experimento do A/B da Publeno.
  - **Ciclo 1 (LP nova, 7 dias):** o experimento tem 4 versões: o bloco no gatilho padrão (controle), o outro formato (quiz × card) e versões da IA que mudam copy, cores ou estrutura. A Publeno sorteia a versão de cada visitante na mesma página e na mesma campanha. O experimento encerra junto com a semana do teste e só aplica uma versão com a confiança mínima.
  - **Ciclo 2 (LP aprovada):** abre um segundo experimento com 8 versões a partir do bloco da LP. Encerra no prazo máximo do teste, ou antes se uma versão atinge a confiança mínima depois dos dias mínimos.
  - **Elemento próprio:** como o A/B da Publeno não troca o botão do HTML, ele continua numa segunda página só dele, com campanha própria. O novo parâmetro `lpOwnElementPage` (padrão ligado) desliga essa página.
  - **Uma campanha por página:** a LP e a página do Elemento próprio recebem uma campanha cada uma. Uma nova campanha para a mesma página só é criada quando o Otimizador encerrou a anterior (todos os criativos pausados pelas regras), e apenas num dia de campanha (domingo a quinta) dentro da janela de 7 dias. A campanha da LP espera o experimento sair do preparo.
  - **Prazos e parâmetros:**
    - `test.minDays` passa a 7.
    - Novo `test.lpArms` (padrão 4) define as versões do ciclo 1, e `test.armsPerLp` (padrão 8) as do ciclo 2.
    - `variantSequence` deixa de ser usado.
  - **Tela LPs em teste:** cada LP mostra os experimentos do A/B por ciclo. Cada versão aparece com as sessões, a receita por mil sessões e a chance de ser a melhor, além da vencedora. Cada página mostra quantas campanhas já recebeu.
  - **Bases das skills** (Rewarded, Orquestrador e Publicador WP) atualizadas para o modelo novo. Skills com a base antiga trocam sozinhas.
  - **Migration 061:** os experimentos passam a pertencer também a um teste de LP, com o ciclo 1 ou 2, e as páginas do teste ganham a contagem de campanhas.

## 0.18.80
- **Agência · A/B do rewarded com até 8 versões por LP**. O experimento de cada LP no A/B da Publeno passa a usar o máximo de versões que ela aceita, e não só a troca de formato.
  - **As versões:** o bloco atual (controle), o outro formato (quiz × card) e versões geradas pela IA. Cada versão da IA muda de propósito uma ou duas dimensões, e juntas cobrem o máximo delas:
    - **Quiz:** copy (ângulo do texto), cores do botão e estrutura (1, 2 ou 3 perguntas).
    - **Card:** copy, cores (botão, título, descrição e fundo), posição (recuo e trava de rolagem) e ícone.
  - **Divisão:** as vagas são divididas entre os dois formatos. Versões iguais ao controle ou repetidas são descartadas. O X de fechar continua sempre visível.
  - **Decisão em duas camadas:** o **formato** vencedor é decidido somando as versões de cada formato em todas as LPs, com as travas do teste e a confiança da Publeno, e vira o gatilho padrão das LPs novas. Em cada LP é aplicada a **melhor versão** do formato vencedor. Teste inconclusivo no prazo: a LP só troca de versão se a Publeno tiver nela um vencedor com a confiança mínima.
  - **No Pluto:** só a versão aplicada vira bloco. No mesmo formato, a configuração do bloco da LP é atualizada. Na troca de formato, o bloco do outro formato assume o bloco da Publeno.
  - **Blocos travados por LP:** enquanto a LP está em experimento, todos os blocos dela ficam travados.
  - **Tela Testes de gatilho:** cada experimento abre a lista das versões, com o que cada uma muda, as sessões, a receita por mil sessões e a chance de ser a melhor.
  - **Modo manual por padrão:** o parâmetro `test.publenoAb` passa a valer `"manual"` quando não é informado. O A/B automático só liga com `"auto"` explícito.
  - **Parâmetro novo:** `test.armsPerLp`, de 2 a 8 (padrão 8), define o número de versões por LP.

## 0.18.79
- **Agência · testes de gatilho do rewarded no A/B da Publeno, automáticos**. O teste de gatilho (quiz × card) deixa de depender de resultados lançados à mão: roda no A/B da Publeno pela API, e quem decide é o Pluto.
  - **Criação:** o agente cria sozinho um teste para cada site que tem LP com bloco ligado na Publeno, nenhum gatilho decidido (do site ou do nicho) e nenhum teste anterior. Teste planejado com o A/B da Publeno começa sozinho.
  - **Um experimento por LP:** o bloco ligado na LP é o controle; o bloco do outro gatilho da mesma LP (gerado pela IA quando falta) entra como versão. O Pluto cria o experimento "Textos e formato do rewarded" na Publeno, com decisão manual, e o inicia. LPs em teste de LP de uma semana ficam de fora. Até 2 LPs novas por site a cada execução.
  - **Resultados automáticos:** a cada hora, o Pluto lê na Publeno as sessões, a receita total, os pageviews e os rewards de cada versão, além da chance de cada uma ser a melhor. As LPs são somadas no teste.
  - **Decisão:** valem as travas do teste (dias, sessões por versão, vantagem mínima e páginas por sessão) e a nova trava **Confiança do A/B da Publeno** (padrão 95%, média das LPs ponderada pelas sessões). Com todas as travas cumpridas, o vencedor é aplicado na Publeno em cada LP e vira o gatilho padrão das LPs novas. Sem vencedor no **prazo máximo** (padrão 28 dias), o teste termina inconclusivo e cada LP mantém o gatilho atual.
  - **No Pluto:** o bloco vencedor assume o bloco da Publeno e os outros são arquivados. Decidir ou cancelar o teste na tela também encerra os experimentos na Publeno. Experimento encerrado no painel da Publeno é acompanhado, incluindo o vencedor aplicado lá.
  - **Blocos travados:** enquanto a LP está em experimento, os blocos dela não podem ser editados, refeitos, mudados de situação nem apagados. Eles ganham a marca **em teste A/B**. Para liberar, cancele o teste.
  - **Elemento próprio fica fora:** a Publeno não troca esse gatilho numa versão, porque o botão depende do HTML da LP. Os testes com ele continuam com os resultados lançados à mão.
  - **Na tela Testes de gatilho:** cada teste mostra os experimentos por LP (número na Publeno, situação, erro e sessões), a chance de cada versão ser a melhor e o prazo máximo. Os testes automáticos não aceitam resultados lançados à mão.
  - **Falhas:** cada falha aparece na Atividade dos agentes. Depois de 5 tentativas sem conseguir iniciar um experimento, quem cadastrou o site recebe o aviso.
  - **Parâmetros novos** em `test`, na Skill do Configurador do rewarded: `publenoAb` (`"auto"` ou `"manual"`, o fluxo antigo; padrão `"manual"` desde 0.18.80), `maxDays` e `minConfidence`. O modo automático também exige `publenoSync` em `"auto"`. Só o SuperAdmin altera.

## 0.18.78
- **Agência · LP sem imagem destacada**. A LP é publicada como página do WordPress, e não como post. Por isso, deixa de ganhar imagem destacada.
  - **Imagem só quando enriquece:** o **Redator** decide se uma imagem no corpo da LP acrescenta algo concreto ao tema, como o ambiente de trabalho, o equipamento ou a rotina do cargo. Se for só decorativa ou genérica, a LP sai sem imagem. Na dúvida, sem imagem. O Editor/QA pode ajustar ou tirar a imagem pedida.
  - **Onde entra:** logo depois da introdução, em largura total e com texto alternativo no idioma do site. A imagem é gerada em memória pelo provedor de imagem do site e enviada à Mídia do WordPress. As páginas das variantes do teste levam a mesma imagem.
  - **Sem provedor de imagem no site, ou se a geração falhar:** a LP é publicada sem a imagem, e o motivo da falha aparece na Atividade dos agentes.
  - O **Estrategista de oferta** deixa de pedir a imagem. As LPs que já estavam aguardando publicação saem sem imagem.
  - As bases padrão das Skills **Redator** e **Publicador WordPress** foram atualizadas: a do Publicador também passa a dizer que os blocos rewarded são ligados na Publeno pela API. Bases que não foram editadas são atualizadas sozinhas.

## 0.18.77
- **Agência · blocos rewarded enviados à Publeno pela API**. A Publeno passou a aceitar a criação e a edição dos blocos de anúncio pela API. Com isso, os blocos das LPs deixam de ser copiados à mão no painel.
  - **Variantes das LPs em teste:** assim que a página e o bloco de cada variante ficam prontos, o Pluto cria o bloco na Publeno ligado, com "Apenas Páginas" no caminho da variante. O bloco passa a **Ativo na Publeno** sozinho, e a variante já pode receber campanha. O site recebe o bloco em cerca de 1 minuto.
  - **Fim do teste da LP:** os blocos das variantes arquivados são **desligados** na Publeno (status Inativo). Eles não são apagados, para guardar o histórico. Vale também para os blocos que tinham sido configurados à mão antes desta versão, achados pelo nome.
  - **Na tela "LPs e rewarded":** "Confirmar ativo na Publeno" virou **Ativar na Publeno**, que envia o bloco e o liga. "Arquivar" desliga o bloco lá. O bloco mostra o id dele na Publeno e quando foi enviado.
  - **Se a Publeno não aceitar:** o motivo aparece no bloco e na Atividade dos agentes, e o Pluto tenta de novo a cada rodada, até 5 vezes. Depois disso, quem cadastrou o site recebe o aviso. Dá para tentar de novo com "Ativar na Publeno", ou configurar pelo roteiro "Copiar para a Publeno" e usar **Configurei à mão**.
  - **Sem bloco duplicado:** antes de criar, o Pluto procura na Publeno um bloco com o mesmo nome e reaproveita esse bloco. Depois de gravar, lê o bloco de volta e confere nome, gatilho, status e páginas.
  - **Textos sempre enviados:** os padrões da Publeno estão em português ("Prezado leitor", "Estamos procurando"). Por isso, todos os textos do bloco vão no envio, mesmo vazios, e uma LP em inglês ou espanhol não herda texto em português. Cores em branco ficam no padrão da Publeno.
  - **Cores fora da API:** a cor da barra de progresso e a do texto da pergunta do quiz não existem na API da Publeno e não são enviadas. O bloco que as usa ganha um aviso.
  - **Parâmetro novo** na Skill do Configurador do rewarded: `publenoSync`. Com `"auto"` (padrão), o envio é pela API. Com `"manual"`, volta o fluxo de copiar e confirmar. Só o SuperAdmin altera.

## 0.18.76
- **Agência · Otimizador: escala do criativo vencedor em campanha duplicada só com ele**. O criativo com pelo menos **100 impressões totais acumuladas**, **CPC abaixo de R$ 3,00** e **ROI acima do ROI mínimo do site** (números da vida inteira do anúncio) é escalado automaticamente: o Otimizador copia a campanha na Meta só com o conjunto dele e só ele ativo. A original segue como está.
  - **Vários vencedores:** se outro criativo da mesma campanha atender à regra, ele ganha a sua própria cópia, também só com ele ativo. Uma cópia por criativo; cópias não geram cópias.
  - **Orçamento da cópia:** o mesmo orçamento diário da original (campanha no CBO, conjunto do anúncio no ABO), ou o valor do novo parâmetro `winnerBudgetBrl`.
  - **Amostra:** só depois de `minHoursBeforeAction` horas de campanha (a receita do GAM chega com atraso). Não espera o intervalo entre ações e não mexe na janela de ROI da original. Site travado pelo Guardião de risco não escala.
  - **Parâmetros por país:** `countryRules.US.winnerScale` = `{ "minImpressions": 100, "maxCpcBrl": 3 }` (`null` desliga). País sem regra: sem cópia do criativo vencedor. A base padrão da Skill Otimizador ganha a seção "3 · Escala do criativo vencedor" (bases e parâmetros padrão não editados são atualizados sozinhos).
  - **Registro:** cada cópia aparece na Atividade dos agentes ("Criativo vencedor duplicado", com o motivo) e nas notificações. Na tela Meta Ads, o criativo copiado ganha o marcador **Criativo vencedor** e o anúncio da cópia, **Cópia de escala**.
  - A cópia entra no ROI do teste da LP, como as cópias de escala.

## 0.18.75
- **Agência · Gestor de mídia: tarefas de teste presas em "Em andamento" voltam sozinhas**. Vale quando o servidor reinicia (deploy) no meio da geração dos anúncios ou da publicação na Meta. Depois de 20 min parada:
  - **Geração interrompida:** a tarefa volta para a fila e os anúncios são gerados de novo.
  - **Publicação interrompida:** a campanha incompleta que tenha chegado a ser criada na Meta é apagada, para não começar a rodar pela metade. Depois, a tarefa volta para "Em revisão". Sem revisão humana (`requireReview` desligado), é publicada de novo na mesma rodada.
  - **Na 3ª interrupção:** a tarefa é marcada como falha.
  - **Atividade dos agentes:** cada retomada aparece lá, com aviso se a campanha incompleta não pôde ser apagada.

## 0.18.74
- **Agência · tarefas presas em "Em andamento" voltam sozinhas**: se o servidor reinicia (deploy) no meio da pesquisa de pauta, da redação ou da publicação de uma LP, a tarefa deixa de ficar presa. Depois de 20 min parada, a pesquisa e a redação voltam para a fila e a publicação com rascunho pronto volta para "Em revisão" e é publicada automaticamente (dentro da janela de publicação). Cada retomada aparece na Atividade dos agentes. Na 3ª interrupção, a tarefa é marcada como falha.
- **Agência · LP escrita logo depois da pauta**: o Orquestrador dispara a cadeia de conteúdo assim que pede a pauta do dia, e cada rodada processa até 3 tarefas em sequência (pauta → LP). A LP fica pronta minutos após a pauta, de madrugada, e é publicada às 08:00, no início da janela. Antes, a pauta e a LP esperavam rodadas separadas de 15 min.

## 0.18.73
- **"Selecionar métricas" · as 15 métricas da seção "Receitas" em todas as telas** (Dashboard, Relatórios, Google Ads, Meta Ads, Domínio, URLs, Ad Manager e Placements), na ordem: Imp. ADX, Cliques ADX, CPC ADX, CTR, eCPM, Drop-off, RPS, Respostas servidas, Viewability, Fill Rate, Ad Requests, Retenção, Retenção Push, Retenção WhatsApp e Receita. As escolhas salvas e os padrões de cada tela não mudam.

## 0.18.72
- **"Selecionar métricas" · RPS em todos os seletores** (Dashboard, Relatórios, Google Ads, Meta Ads, Domínio, URLs, Ad Manager e Placements): Receita ÷ Sessões, com as sessões medidas pela tag da Publeno; fica vazio onde o domínio não tem sessões.
- **Ordem única da seção "Receitas"** em todos os seletores: Imp. ADX, Cliques ADX, CPC ADX, CTR, eCPM, Drop-off, RPS, Respostas servidas, Viewability, Fill Rate, Ad Requests, Retenção, Retenção Push, Retenção WhatsApp e Receita (cada tela mostra as que oferece). O nome "Drop-off" fica como está. A coluna Receita continua no bloco Resultados dos relatórios.

## 0.18.71
- **Meta Ads · novas métricas na seção "Receitas" do "Selecionar métricas"**: Cliques ADX, CPC ADX, CTR, Drop-off, RPS e Viewability, além de Imp. ADX, eCPM e Receita. Ordem na seção: Imp. ADX, Cliques ADX, CPC ADX, CTR, eCPM, Drop-off, RPS, Viewability, Receita. Valem para campanha, conjunto e anúncio, com a receita do Ad Manager/Publeno atribuída a cada um.
- **RPS** (Receita ÷ Sessões, com as sessões medidas pela tag da Publeno) volta a ser selecionável, por enquanto só em Meta Ads; fica vazio onde o domínio não tem sessões.
- Nas outras telas, a seção "Receitas" segue a mesma ordem (Drop-off antes de Fill Rate e Viewability; Receita no fim da seção). A posição da coluna Receita nos relatórios não muda.

## 0.18.70
- **Meta Ads · marcadores do Otimizador nos anúncios**: na tela Meta Ads (`/meta-ads`), os anúncios **ativos** em que o Otimizador da Agência aplicou uma regra que os mantém rodando ou os escala ganham um marcador, com o detalhe ao passar o mouse:
  - **Mantido · CPC < R$ 1,80** (valor do país): proteção do CPC barato aplicada — o anúncio segue ativo com o ROI abaixo do mínimo, até o fim dos dias de proteção (com o drop-off da URL visto);
  - **Escalado · R$ X/dia**: orçamento da campanha (CBO) ou do conjunto aumentado e ainda no patamar novo;
  - **Cópia de escala**: anúncio da campanha criada pela duplicação de escala; **Duplicado p/ escala**: anúncio da campanha original que foi copiada.
- A linha da campanha mostra quantos anúncios ativos estão em cada regra (**Escala · n**, **Mantido · n**), para achar sem abrir. Anúncios pausados não recebem marcador; sugestões do modo "suggest" também não.
- O Otimizador passa a registrar quando a proteção do CPC barato foi de fato aplicada (migration 055).

## 0.18.69
- **Plugin do WordPress "Sepe noindex/canonical pages"** (pasta `wordpress/sepe-noindex-canonical` do repositório): marca as variantes das LPs em teste com **noindex, follow** (meta robots e cabeçalho X-Robots-Tag), **canonical para a LP original** e as tira dos sitemaps, com ou sem Yoast/Rank Math. Reconhece a variante pelos campos que o Pluto grava (`sepe_noindex`, `sepe_canonical`) ou pelo padrão de slug `v{n}-{slug}` (n ≥ 2) com a LP original existente; a LP original e o resto do site não mudam.
- O Pluto detecta o plugin pela rota `/wp-json/sepe/v1/status` e passa a usá-lo no lugar do Rank Math/Yoast. Variantes que tinham ficado indexáveis (site sem plugin de SEO ou marcação não confirmada) são refeitas sozinhas quando o plugin é ativado.

## 0.18.68
- **Variantes das LPs em teste · noindex e canonical**: as variantes 2 a 5 (mesmo conteúdo da LP, caminho próprio para cada gatilho ter o seu bloco na Publeno e o seu drop-off no Journey 360) passam a receber **noindex** e **canonical para a LP original**, gravados pelo plugin de SEO do site (Rank Math pela API dele; Yoast quando o site libera os campos na REST API) e conferidos no HTML público da página (até 3 tentativas). Site sem Rank Math nem Yoast: aviso na Atividade dos agentes e as variantes seguem indexáveis. A LP original não é mexida.
- **Limpeza no fim do teste**: com o teste da LP aprovado, descartado, expirado ou encerrado, cada variante sem campanha ativa na Meta (nem cópia de escala ativa) volta a **rascunho** no WordPress e o bloco dela é arquivado no Pluto. Em LP aprovada, as variantes com campanha rodando ficam no ar até a campanha parar. **Reiniciar teste** republica as variantes e devolve os blocos para confirmação na Publeno.
- A aba "LPs e rewarded" mostra em cada variante se o noindex foi confirmado e se ela está em rascunho. Migration 054.

## 0.18.67
- **Agência Autônoma · publicação automática das LPs entre 08:00 e 21:00**: a LP aprovada pelo Editor/QA passa a ser publicada sozinha no WordPress (padrão de `requireReview` do Redator agora é desligado), só dentro da janela **08:00–21:00** (fuso do Pluto; parâmetros `publishFrom`/`publishTo` da Skill Redator). Logo depois, o Pluto gera as variantes e os blocos rewarded na ordem padrão (quiz de 1 pergunta → elemento próprio → quiz de 2 → elemento customizado → quiz de 3), disponíveis na aba "LPs e rewarded" do site, para dar tempo de copiá-los para a Publeno no mesmo dia. A ativação dos blocos continua manual no painel da Publeno.
- LP escrita fora da janela espera o próximo início (aviso na Atividade dos agentes). Falha na publicação deixa a LP para publicação manual, que não tem janela. Com `requireReview: true`, volta a revisão humana.

## 0.18.66
- **Agência Autônoma · cadência de domingo a quinta**: o Orquestrador passa a trabalhar na **véspera** de cada dia de campanha. De **domingo a quinta** ele publica a LP do dia e cria as campanhas (uma por LP em teste), que **começam no dia seguinte às 00:00** (horário de início do site): o que é criado no domingo roda a partir de segunda; o de quinta, a partir de sexta. Antes, o trabalho era de segunda a sexta e as campanhas começavam de terça a sábado.
- O parâmetro `workDays` do Orquestrador agora indica os dias em que as campanhas **começam** (padrão segunda a sexta), e a janela de 7 dias do teste da LP conta do início da primeira campanha.

## 0.18.65
- **Otimizador · proteção do CPC barato**: anúncio com CPC abaixo de **R$ 1,80** fica ativo por pelo menos **2 dias** a partir do primeiro registro do CPC abaixo de R$ 1,80, **mesmo com o ROI abaixo do mínimo**, desde que o **drop-off da URL** não passe de **50%** (drop-off = 100% − conclusão do rewarded da página no Journey 360, desde o primeiro dia da campanha). Nesse período o corte por ROI pula o anúncio protegido (pausa o de maior gasto entre os demais) e não encerra a campanha por causa dele. Sem o drop-off da página no Journey 360, a proteção não vale e a Atividade dos agentes avisa. Os cortes por custo seguem valendo. O primeiro registro de cada anúncio fica em `arb_ad_cpc_marks` (migration 053).
- **Regras de custo por país**: todas as regras de campanha até aqui passam a ser as dos **Estados Unidos (US)**. Novo parâmetro `countryRules` da Skill Otimizador, por código do país: `costCuts` (corte por custo) e `cpcProtect` (`maxCpcBrl`, `minDays`, `maxDropOffPct`). Outro país segue a mesma lógica com os próprios valores; país sem valores cadastrados fica só com a análise de ROI, com aviso na Atividade. O país vem da segmentação gravada na campanha pelo Gestor de mídia (a cópia de escala herda o da original) ou dos países-alvo do site.
- O parâmetro antigo `costCuts` sai sozinho quando ainda está no padrão; se foi editado, continua valendo como os `costCuts` dos EUA.

## 0.18.64
- **Site da Agência · nova aba "LPs e rewarded"**, entre "Atividade dos agentes" e "Configuração do site" (`?aba=lps`). Reúne o cartão **LPs em teste** (antes na Atividade dos agentes) e tudo o que ficava na tela **Rewarded das LPs**: gatilho padrão, teste de gatilho em andamento, lista de blocos com o funil do Journey 360 (**Atualizar funil**), **Novo bloco**, geração pela IA, edição, roteiro **Copiar para a Publeno** e confirmação **Ativo na Publeno**. A aba mostra quantos blocos aguardam configuração na Publeno.
- O botão "Rewarded das LPs" do topo do site saiu. Links antigos (`/agencia/sites/:id/rewarded`, inclusive os dos avisos com `?bloco=`) levam para a aba nova, já com o bloco aberto.

## 0.18.63
- **Agência Autônoma · teste de LP de uma semana** (antes, cada LP nova ganhava uma única campanha; se ela fosse encerrada, a LP ficava de lado, mesmo quando o problema eram os criativos). Agora:
  - **Uma LP nova por dia útil** (segunda a sexta): o Orquestrador pede a pauta à Pesquisa de palavras-chave todo dia útil.
  - **Uma campanha nova por dia útil para cada LP em teste**, durante 7 dias contados da primeira campanha, cada uma com **criativos novos**: o Copywriter recebe os anúncios das campanhas anteriores da mesma LP e precisa trazer ângulos, ganchos e criativos diferentes.
  - **Fim da semana**: ROI da LP (todas as campanhas do teste, inclusive as cópias de escala) ≥ ROI mínimo do site → **aprovada** (as campanhas que sobraram seguem com o Otimizador); abaixo → **descartada**, sem campanhas novas; sem gasto nenhum → **expirada** (botão "Reiniciar teste").
  - O portfólio fixo (`targetActiveTests`) saiu. Parâmetros novos do Orquestrador: `lpsPerWorkday` (padrão 1), `testDays` (7), `workDays` ([1–5]) e `maxNewTestsPerDay` (agora o teto de campanhas novas por dia no site, padrão 10).
- **Um gatilho rewarded diferente em cada campanha da LP**: cada LP ganha uma **variante** por gatilho, na ordem **quiz de 1 pergunta → elemento próprio → quiz de 2 → card (Elemento Customizado) → quiz de 3** (parâmetro `variantSequence` da Skill do Configurador do rewarded). Cada variante é uma página do WordPress com o mesmo conteúdo e caminho próprio (`/v2-slug/`, `/v3-slug/`…), então cada uma tem o seu bloco na Publeno ("Apenas Páginas") e o Journey 360 mede o drop-off de cada gatilho separadamente. Os blocos das 5 variantes são gerados juntos, logo depois de publicar a LP, e um aviso lista o que configurar na Publeno. Campanha só abre para variante com o bloco ativo. No Elemento próprio, o botão `swp-run-rewarded` já vai na página da variante.
- **Texto mínimo nos blocos rewarded** (o drop-off passava de 50%): quiz com 1 a 3 perguntas curtas e 2 alternativas de poucas palavras, card com título e descrição de uma frase, botões de 2 a 4 palavras, sempre criando curiosidade sobre o que a LP revela para a pessoa assistir ao anúncio até o fim.
- **LP publicada como página** (não mais post) e com **layout moderno**: introdução em destaque, lista de vantagens em cartões, passo a passo numerado e **FAQ em sanfona** (abre e fecha sem JavaScript), na cor do botão do "algo a mais" do site. O Redator e o Editor/QA passaram a escrever a LP em partes e o Pluto monta o layout.
- **Atividade dos agentes · LPs em teste**: cada LP em teste com a janela, o ROI até ontem e a situação de cada variante (preparando, configurar bloco na Publeno, pronta, campanha criada). Botões para reiniciar um teste expirado e encerrar um teste em andamento.
- Bases das Skills Orquestrador, Redator, Publicador WordPress e Configurador do rewarded atualizadas (só nas que ninguém editou). Migração `052_agencia_teste_lp_semana.sql`.

## 0.18.62
- **Skills dos agentes · salvar a base padrão e as diretrizes da empresa** (/agencia/skills): o único botão de salvar ficava no fim da página e só era liberado depois de preencher o "Motivo da alteração", sem dizer por quê. Por isso a edição parecia não salvar. Agora cada quadro (**Diretrizes da empresa**, **Base padrão** e **Parâmetros**) tem o próprio botão **Salvar**, que grava só aquele quadro numa versão nova. Ctrl+S dentro do quadro também salva. O botão de baixo salva todos os quadros alterados de uma vez.
- O **motivo da alteração passou a ser opcional**. Em branco, o histórico anota o que foi alterado (ex.: "Editado na tela de Skills: Base padrão").
- O texto em edição não se perde mais ao trocar de aba de agente nem ao salvar outro quadro. Quadro com alteração não salva mostra "não salvo", a aba do agente ganha um "•" e o navegador avisa antes de sair da página. Quando não dá para salvar (base vazia, parâmetros com erro), o motivo aparece ao lado do botão.

## 0.18.61
- **Editar Google Ads e Meta Ads liberado para todos, sem flag**: quem vê a tela Google Ads edita CPA/ROAS desejado, orçamento e placements e pausa, ativa ou exclui campanhas. Quem vê a tela Meta Ads pausa, ativa ou exclui campanha, conjunto e anúncio. Vale para todo usuário cujo papel tem o módulo, dentro do alcance de contas e domínios dele, como antes. A permissão "Editar Google Ads" saiu de Usuários & Squads, junto com a rota `PUT /admin/users/:id/google-ads-edit`. A coluna `can_edit_google_ads` continua no banco, sem uso. A flag `can_edit_meta_ads` da 0.18.60 foi revertida (a migração `051_meta_ads_edit_flag.sql` saiu), e o botão da Meta deixou de depender de "Criar Campanha Meta", que volta a valer só para a criação automatizada de campanhas.
- **2FA obrigatório para todo Gestor e Gerente**: como todos podem editar, todo Gestor e Gerente precisa ativar a verificação em duas etapas no próximo acesso (o dash leva para a tela de ativação antes de qualquer outra) e confirmar o código, que vale 15 min, antes de alterar uma campanha. Admin e SuperAdmin continuam sem obrigação.

## 0.18.59
- **Meta Ads · pausar, ativar ou excluir pela tela** (como no Google Ads): na tela Meta Ads, o botão à esquerda do nome abre o menu **Pausar / Ativar / Excluir** da **campanha**, do **conjunto** (ad set) e do **anúncio** (abra a campanha e o conjunto pela seta). Verde = ativo, amarelo = pausado, cinza = ativo mas com a campanha ou o conjunto acima pausado. Toda ação pede confirmação; excluir é definitivo na Meta e pede o nome digitado. Depois de enviar, o Pluto relê o status na Meta e atualiza a tela.
- Só para quem tem a permissão **Criar campanhas Meta** (`can_create_meta_campaigns`, atribuída pelo SuperAdmin), dentro do alcance de contas/domínios do usuário. Mesmo limite de alterações por hora do Google Ads e o mesmo pedido do código de 2 etapas quando exigido.
- A integração de leitura da Meta só lê; a alteração usa o token de um **Perfil do próprio usuário** que enxerga a conta de anúncios (Perfis & BMs) e, se não houver, o System User de um site da Agência com essa conta. Sem nenhum, a tela explica o que conectar.
- Toda ação (inclusive as recusadas) fica no registro novo `meta_changes` (somente inclusão): quem, quando, antes, depois, resposta da Meta e IP. Migração `050_meta_ads_status.sql`.
- Conjuntos e anúncios Meta mostram a situação (Pausado, Excluído, Campanha/Conjunto pausado) ao lado do ID.

## 0.18.58
- **Atividade dos agentes · "Rodar novamente"**: tarefa encerrada sem entregar o resultado (com falha, cancelada, ou concluída sem a campanha no Novo teste, sem a LP publicada na Nova LP ou sem a pauta escolhida na Nova pauta) ganha o botão **Rodar novamente**. A mesma tarefa volta para a fila e o agente roda na hora; anúncios ou LP gerados antes são descartados e, no Novo teste, o início da campanha passa para o dia seguinte, no horário do cadastro. Se já houver outra tarefa aberta para a mesma LP ou palavra-chave, o Pluto avisa qual é em vez de duplicar.
- A situação "Concluída" de uma tarefa sem resultado aparece em amarelo, com o que faltou (ex.: "sem campanha criada").
- **"Concluir" pede confirmação**: o botão fecha a tarefa sem o agente entregar nada (o Gestor de mídia só conclui sozinho depois de criar a campanha). A confirmação explica isso, para a tarefa não ser fechada por engano.

## 0.18.57
- **Agência Autônoma · corte por custo reformulado** (Otimizador): o CPC sozinho não pega o criativo que gasta sem receber clique. A ordem agora é: (1) pausar na hora o anúncio com **pelo menos 10 impressões, nenhum clique no link e mais de R$ 10,00 de gasto**; (2) em seguida, o com **pelo menos 20 impressões e CPC acima de R$ 6,00**; (3) em seguida, o com **pelo menos 100 impressões e CPC acima de R$ 4,00**. Sem anúncio ativo sobrando, a campanha é encerrada. O CPC só conta com pelo menos um clique: anúncio sem clique é julgado pela regra de gasto (antes, o gasto todo contava como CPC).
- Skill Otimizador → `costCuts` aceita `"maxClicks"` (a regra só vale para anúncio com até tantos cliques; 0 = nenhum clique). Padrão novo: `[{ "minImpressions": 10, "maxClicks": 0, "metric": "spend", "maxBrl": 10 }, { "minImpressions": 20, "metric": "cpc", "maxBrl": 6 }, { "minImpressions": 100, "metric": "cpc", "maxBrl": 4 }]`.
- Quem ainda está com o `costCuts` padrão da 0.18.56 passa para o padrão novo automaticamente, numa versão nova da Skill (mesmo com a base editada); valores personalizados não mudam.

## 0.18.56
- **Agência Autônoma · corte por custo no Otimizador**: antes da análise de ROI, e sem esperar a amostra mínima nem o intervalo entre ações, o Otimizador pausa na hora o anúncio ativo com **pelo menos 20 impressões e CPC acima de R$ 6,00** e, em seguida, o com **pelo menos 100 impressões e CPC acima de R$ 4,00**. CPC = gasto na Meta (sem impostos) ÷ cliques no link, como no Gerenciador de Anúncios, com os números da vida inteira do anúncio. Sem clique, conta o gasto todo. Se nenhum anúncio ativo sobra, a campanha é encerrada (pausada na Meta, nada é apagado). Os anúncios que sobram seguem para a análise de ROI: abaixo do ROI mínimo do site, corte do criativo de maior gasto; acima do ROI de escala, aumento do orçamento, como antes.
- Skill Otimizador → parâmetro novo `costCuts` (lista de regras `{ "minImpressions", "maxBrl", "metric": "cpc" | "spend" }`, padrão `[{20, 6}, {100, 4}]`; `[]` desliga). A base padrão da Skill descreve a ordem nova; quem já editou a base mantém a sua (o corte vale do mesmo jeito, com os valores padrão ou os do parâmetro).
- **Sites da Agência · abas**: a página do site passa a ter as abas **Atividade dos agentes** e **Configuração do site**. A atividade fica em cartões separados (agentes, aguardando sua revisão, fila de tarefas, ações do Otimizador na Meta, decisões e avisos), com o número de itens à espera de revisão na aba. A configuração reúne o cadastro, as credenciais e o checklist. Site em operação abre na atividade; a aba fica no endereço (?aba=atividade ou ?aba=configuracao).

## 0.18.55
- **Agência Autônoma · criativo de texto (padrão do Gestor de mídia)**: as imagens dos anúncios passam a ser criativos de texto, o formato que converte em vagas de emprego. São fundo de cor sólida, chamada curta em letras grandes (cada frase numa linha) e um botão com a ação, em 4:5 (1080×1350). O Copywriter escreve a chamada e o botão de cada anúncio e escolhe cor, layout (centralizado, à esquerda ou botão mais abaixo) e fonte (Montserrat, Poppins ou Roboto), variando entre os anúncios. O Pluto desenha a imagem no servidor, em memória, sem gerador de imagem: o texto sai exatamente como escrito, com acentos, e sem custo de IA de imagem. O PNG vai direto para a biblioteca da conta.
- Regras novas do Copywriter para a imagem: só prometer o que a LP entrega (nada de "garantido", "urgente", salário, bônus ou contratação imediata sem fonte na LP) e nada que imite interface (play, caixa de seleção, notificação).
- Skill Gestor de mídia → parâmetro novo `creativeStyle`: `"text"` (padrão), `"photo"` (foto do provedor de imagem, como antes) ou `"mixed"` (o último anúncio de cada teste é foto). A base padrão da Skill Criativos foi atualizada para o formato novo; quem já editou as diretrizes da Skill mantém as suas.

## 0.18.54
- **Correção · imagens dos anúncios em revisão quebradas** (Atividade dos agentes → Novo teste): a prévia usava a URL que a Meta devolve no upload, que fica no CDN da Meta (fbcdn.net). A política de segurança do Pluto só deixa o navegador carregar imagens do próprio Pluto, e essas URLs ainda expiram depois de um tempo. Agora a imagem é servida pelo Pluto (rota nova `GET /agency/sites/:id/ad-drafts/:draftId/image`): o servidor busca na Meta e repassa da memória, sem gravar em disco, e se a URL guardada expirou pede uma nova pelo image_hash da biblioteca da conta. Só busca em endereços da Meta.

## 0.18.53
- **Correção · "Não foi possível abrir a LP: fetch failed"** (Gerar com IA do bloco rewarded, bloco automático ao publicar a LP e leitura da LP pelo Gestor de mídia): o Pluto se identificava como "Mozilla/5.0 (compatible; PlutoAgency/1.0)", e o anti-bot do servidor de alguns sites derruba a conexão de quem se apresenta assim. Agora se identifica como "PlutoAgency/1.0 (+https://app.plutomidia.com.br)" e tenta uma segunda identificação se a conexão cair. Quando ainda assim falhar, o erro diz o motivo (conexão derrubada, domínio não encontrado, certificado, tempo esgotado) em vez de "fetch failed".
- O texto da LP lido pela IA decodifica setas e caracteres especiais (ex.: o "&rarr;" do botão do "algo a mais").

## 0.18.52
- **Agência Autônoma · botão do "algo a mais"** (cadastro do site → Botão do algo a mais): em vez de um link comum, as LPs novas e reescritas terminam com um botão para a página de vagas escolhida pelo Estrategista. Modelos: **borda pulsante** (padrão), **brilho passando**, sólido, contorno ou o link simples de antes. Cores prontas (verde, verde-petróleo, laranja, vermelho, azul, roxo, amarelo, preto) ou qualquer #RRGGBB; largura total ou automática; opção de repetir o botão no meio da LP. Prévia ao vivo no cadastro.
- O botão é posto pelo Pluto depois da revisão (Redator e Editor/QA sabem disso e não escrevem o próprio botão); um parágrafo que seja só o link do "algo a mais" é trocado pelo botão. As cores funcionam em qualquer WordPress; a animação depende de o usuário do Pluto no site poder publicar HTML sem filtro (Editor ou Administrador). Quem prefere menos movimento no sistema vê o botão parado. LPs já publicadas não mudam.

## 0.18.51
- **Agência Autônoma · páginas de vagas para o "algo a mais"** (cadastro do site → Páginas de vagas): lista de páginas do próprio site com área, URL e palavras-chave, e uma delas pode ser marcada como **geral**. O Estrategista de oferta passa a levar o visitante da LP para a página da área que combina com o tema; quando nenhuma combina, para a página geral. Sem páginas cadastradas, segue escolhendo entre as categorias do WordPress. Um link fora das listas é trocado pela página geral (ou pela categoria da LP, sem geral). Só aceita URLs https do próprio site.
- As seis páginas de vagas de en.novosbeneficios.com (Healthcare, Cleaning, Warehouse, CDL, Remote & Data Entry e Immediate Hire) entram já cadastradas no site pela migração 048.

## 0.18.50
- **Atividade dos agentes · revisão da LP mais legível**: a revisão (da LP e dos anúncios) passa a ocupar uma linha inteira abaixo da tarefa, sem esticar a tabela para fora da tela. A prévia da LP abre numa janela própria (tela cheia no celular), com tipografia de leitura, título, slug e meta descrição.
- **Correção · moeda do lance na Pesquisa de palavras-chave**: a moeda da conta do Google Ads era procurada com o nome de integração errado e vinha vazia (ex.: "lance de topo até 188.77"). Agora é lida da própria conta pelo Google Ads (com o cadastro da integração como reserva) e aparece ao lado do lance nas pautas novas.

## 0.18.49
- **Correção · Pesquisa de palavras-chave e Gestor de mídia**: a pesquisa de pauta falhava com "For 'array' type, property 'maxItems' is not supported". A saída estruturada do Claude não aceita limite de quantidade em listas, e os pedidos de temas-semente (Pesquisa de palavras-chave) e de anúncios (Copywriter do Gestor de mídia) usavam esse limite; o Gestor de mídia falharia do mesmo jeito no primeiro teste. A quantidade agora vai na instrução e o próprio Pluto corta o excedente.

## 0.18.48
- **Agência Autônoma · "Pedir pauta agora"** (Atividade dos agentes → Cadeia de conteúdo, SuperAdmin): abre a tarefa Nova pauta do site e roda a cadeia na hora, sem esperar o Orquestrador perceber falta de LP. Recusa se já houver pesquisa de pauta na fila. Rota nova `POST /agency/sites/:id/topics/request`.
- A cadeia de conteúdo passa a rodar em todo site "Em operação", mesmo antes da data de início da operação: pauta e LP não gastam mídia, e assim as LPs ficam prontas antes das campanhas.

## 0.18.47
- **Rewarded das LPs · aba "Copiar para a Publeno" em cards**: o painel da Publeno não importa JSON, então o botão "Copiar JSON do bloco" saiu. Agora há um card por seção da tela Configurar Rewarded Video, com cada campo na ordem do painel: campos de texto com o valor e o botão de copiar (o que já foi copiado fica marcado, para saber onde parou) e seletores com a opção a escolher. No quiz, cada resposta mostra para onde leva no fluxograma.
- A Frequência do bloco segue o parâmetro `frequency` da Skill Configurador do rewarded (intervalo para o bloco voltar ao mesmo visitante), definido uma vez por LP na geração do bloco.

## 0.18.46
- **Agência Autônoma · bloco rewarded de cada LP nova, pronto para a Publeno**: ao publicar uma LP, a cadeia de conteúdo gera o bloco rewarded dela (gatilho padrão do site) e, se a conferência não acusar erro, ele já chega em **Configurar na Publeno**. **Quem cadastrou o site na Agência** recebe o aviso "Nova LP: adicione o bloco rewarded na Publeno", que abre direto o roteiro do bloco. Na Publeno, em **Configurar Rewarded Video**, a pessoa adiciona o bloco com "Apenas Páginas" = caminho da LP (vale só para a LP; o bloco padrão segue no resto do site) e depois confirma **Ativo na Publeno** no Pluto. Com o bloco ativo, o Orquestrador abre o teste da LP.
  - **Lembrete diário** para quem cadastrou o site enquanto o bloco de uma LP publicada há mais de 24 h não for confirmado. Confirmar ou arquivar o bloco marca os avisos dele como lidos.
  - **Avisos com destinatário**: um aviso pode ir só para uma pessoa (só ela vê e conta no menu dela); os demais seguem para todos.
- **Roteiro "Copiar para a Publeno" alinhado à tela Configurar Rewarded Video** (rótulos e ordem de cada gatilho): perguntas, respostas e destino padrão em "Abrir fluxograma"; "Segmentação de páginas: Apenas" e "Apenas Páginas"; "Tipo de página" no card e no elemento próprio; seções Aparência, Aparência do Botão e Cores dos Textos; Captação de e-mail Inativo.
- **Seção Modal** nos blocos de quiz e card: botão de fechar, links de política e termos (Exibir/Ocultar) com os textos no idioma do site (ex.: "Política de Privacidad", "Términos de uso") e texto do rodapé. O rodapé é do site: preenchido uma vez no editor, segue nos blocos novos. Migration `047_agencia_rewarded_por_lp.sql`.

## 0.18.45
- **Agência Autônoma · Cadeia de conteúdo** (job `agency.content`, a cada 15 min): da pauta à LP publicada com bloco rewarded.
  1. **Pesquisa de palavras-chave** (tarefa **Nova pauta**, aberta pelo Orquestrador): o Claude propõe temas-semente no idioma e nicho do site (`seedsPerRequest`, padrão 8) e o **Keyword Planner** do Google Ads (conta do site no MCC) devolve buscas mensais e lance de topo de página no país do site. Ficam as palavras com `minMonthlySearches` (padrão 500) e lance > 0 que ainda não têm post, página ou pauta no site; a nota é lance × log(buscas) e entra uma palavra por família. As 30 melhores ficam guardadas como pautas e as necessárias viram tarefas **Nova LP**.
  2. **Estrategista** (oferta da LP): promessa, título, slug, meta description, categoria do WordPress, "algo a mais" (link extra) e ângulos para os anúncios. **Redator**: escreve a LP em HTML no idioma do site (`minWords`/`maxWords`, padrão 900 a 1600). **Editor/QA**: confere promessa cumprida, política (nicho Vagas sem promessa de emprego), fatos e tamanho, e corrige.
  3. **Revisão humana** (`requireReview` da Skill Redator, padrão ligado): a LP fica **Aguardando revisão** na Atividade dos agentes com a prévia, a checagem do Editor e os ângulos. **Publicar no WordPress** ou **Reescrever** (com observações opcionais para o Redator).
  4. **Publicação**: a imagem destacada (16:9, provedor de imagem do site) vai da memória para a Mídia do WordPress, o post é publicado na categoria escolhida e o **Configurador do rewarded** gera o bloco da LP em rascunho (configure na Publeno e ative em Rewarded das LPs). Depois disso o Orquestrador abre o teste da LP normalmente.
- Orquestrador: LPs já em produção (Nova LP aberta, ou publicada há menos de 14 dias e ainda sem bloco rewarded ativo) contam na hora de pedir pautas, para não pedir pauta repetida.
- Pré-requisitos por site: ID de cliente do Google Ads (Keyword Planner), senha de aplicativo do WordPress e provedor de imagem. Parâmetros novos: Skill Pesquisa de palavras-chave (`minMonthlySearches`, `seedsPerRequest`) e Skill Redator (`minWords`, `maxWords`, `requireReview`). Rotas novas: `POST /agency/tasks/:tid/publish-lp` e `POST /agency/tasks/:tid/rewrite`. Migration `046_agencia_cadeia_conteudo.sql`.

## 0.18.44
- **Agência Autônoma · Guardião de risco** (job `agency.risk-guardian`, a cada 30 min): confere cada site em operação e **trava** o site quando preciso. Com trava, nenhum teste novo, nenhuma publicação e nenhuma escala; os cortes do Otimizador continuam. As travas aparecem no topo da tela do site.
  - **Conta de anúncio** desativada, com pagamento pendente, em análise de risco ou encerrando: trava, que sai sozinha quando a conta volta ao normal. Período de carência só gera aviso.
  - **Anúncios reprovados ou com problema** nas campanhas do site: aviso crítico com o motivo dado pela Meta (uma vez por anúncio).
  - **Teto de gasto diário por site** (`maxDailySpendBrlPerSite`, desligado por padrão), pelo gasto de hoje na Meta: trava até virar o dia na conta; com `onSpendCap: "pause"`, também pausa as campanhas ativas do site.
  - **Sinais do GAM** (dia anterior contra a média dos 7 dias antes): eCPM `ecpmDropPct` % abaixo (padrão 40) ou CTR dos anúncios do site `ctrSpikeFactor` × a média (padrão 3, cliques anormais, possível tráfego inválido), com `minImpressions` por dia (padrão 5000). Essa trava só sai quando um SuperAdmin clica **Conferi, liberar** na tela do site.
- **Central de avisos** (Agência Autônoma → Central de avisos), com contador de não lidos no menu (vermelho quando há aviso crítico): avisos do Guardião de risco, anúncios aguardando revisão, teste que falhou, campanha criada, ações do Otimizador (encerrar, escalar, voltar orçamento) e falhas dele na Meta. Marcar como lido, um a um ou todos.
- Validado contra a conta 12 (só leitura): situação da conta, anúncios reprovados e gasto do dia. Rotas novas: `GET /agency/notifications`, `POST /agency/notifications/read`, `POST /agency/sites/:id/risk/release`. Migration `045_agencia_guardiao_risco.sql`.

## 0.18.43
- **Agência Autônoma · Gestor de mídia executa os testes novos** (job `agency.media-buyer`, a cada 15 min): pega uma tarefa **Novo teste** por site e
  1. **Copywriter** (Claude, chave do site): lê a LP e escreve os anúncios (ângulo, texto principal, título, descrição, botão) no idioma do site, seguindo as Skills Copywriter, Criativos e Revisor de política; no nicho Vagas, sem atributos pessoais nem promessa de emprego. Quantidade = `adsPerAdSet` (padrão 3).
  2. **Criativos**: o provedor de imagem do site (OpenAI ou Google) gera uma imagem por anúncio, sem texto; a imagem vai da memória direto para a biblioteca da conta de anúncio (nada em disco). Cada imagem e cada chamada ao Claude entram em Despesas de API.
  3. **Revisão humana** (`requireReview`, padrão ligado): a tarefa fica **Aguardando revisão** na Atividade dos agentes, com a prévia de cada anúncio. O SuperAdmin escolhe quais entram e clica **Publicar**, ou **Descartar e gerar de novo**. Com `requireReview: false`, publica direto.
  4. **Campanha na Meta** com os parâmetros da Skill Gestor de mídia: objetivo (padrão Vendas), CBO ou ABO, estratégia de lance, conjuntos, público Advantage+, posicionamentos (manual = só Facebook, celular e computador), janela de atribuição, categoria especial da tarefa (Emprego: 18–65+, todos os gêneros) e orçamento de teste. Tudo **ativo com início** na data e hora da tarefa no fuso da conta (se já passou, mesmo horário do próximo dia), sem data de término, com as UTMs padrão. Sem `optimizationEvent` na Skill, otimiza para a conversão personalizada **AdImpression** do pixel do site no domínio. Se qualquer etapa falhar, a campanha é apagada e a tarefa mostra o motivo (na revisão, volta para revisão).
  - Validado contra a Meta (conta 12, modo de validação, nada criado): campanha, conjunto com a conversão personalizada, criativos com a Página do cadastro e anúncios. A conversão personalizada vai como pixel + evento + regra (`pixel_rule`): por ID a Meta recusa o conjunto.
  - Orquestrador: teste publicado conta como aberto até a campanha chegar na sincronização da Meta, para não abrir outro teste da mesma LP nesse intervalo.
  - Parâmetro novo da Skill Gestor de mídia: `requireReview`. Rotas novas: `POST /agency/tasks/:tid/publish` e `POST /agency/tasks/:tid/regenerate`. Migration `044_agencia_gestor_midia.sql` (status "Aguardando revisão", tabela `arb_ad_drafts`, job novo).

## 0.18.42
- **Agência Autônoma · escala por duplicação corrigida (testada contra a Meta)**: a Meta recusa cópia síncrona com 3 objetos ou mais (campanha + conjunto + anúncio já são 3), então a duplicação da 0.18.41 falharia sempre. Agora a cópia é montada nível a nível: campanha (pausada) → cada conjunto ativo → cada anúncio ativo (os criativos pausados da original ficam de fora). O orçamento novo é aplicado e só então a cópia é ativada, e só se a original estiver ativa. Se algo falhar no caminho, a cópia fica pausada e o erro aparece na Atividade dos agentes.
  - Escala por orçamento: o conjunto a escalar agora é escolhido pelo status do próprio conjunto (antes usava o status efetivo, que muda enquanto a Meta analisa uma edição e bloquearia a escala).
  - Conferido na Meta: aumento de orçamento do conjunto, volta ao orçamento anterior e pausa do conjunto. A Meta aceita 1 mudança de orçamento ou status por conjunto a cada 30 s, sem impacto no Otimizador (no máximo 1 mudança por hora).
  - Para copiar anúncios (e para criar anúncios), o System User precisa ter a Página do anúncio atribuída no Gerenciador de Negócios, com permissão para anunciar.

## 0.18.41
- **Agência Autônoma · escala por duplicação**: nova opção na Skill Otimizador, `scaleMethod`: `budget` (padrão, aumenta o orçamento como na 0.18.40) ou `duplicate`. Com `duplicate`, quando o ROI passa do ROI de escala, o Otimizador **copia a campanha vencedora na Meta** (cópia completa: conjuntos e anúncios, cada um com o status da original, então criativos já pausados seguem pausados; nome com o sufixo " · Escala") e dá à cópia o orçamento atual + `scaleStepBrl` (respeitando `scaleMaxBudgetBrl`). A original segue com o orçamento de antes.
  - Se o orçamento da cópia não puder ser ajustado (ex.: vários conjuntos com orçamento próprio), a cópia é pausada e fica um erro na Atividade dos agentes.
  - Cada campanha gera no máximo `maxDuplicatesPerCampaign` cópias (padrão 1); cópias não geram cópias.
  - **Queda na cópia**: enquanto a cópia não tiver outra ação do Otimizador, ROI abaixo do ROI de escala **pausa a cópia** (com `revert` ou `pause`, o efeito é o mesmo: a original continua no patamar anterior). Abaixo do ROI mínimo, a cópia segue as regras de corte de qualquer campanha.
  - Atividade dos agentes mostra a ação **Campanha duplicada** com o ID da cópia. Migration `043_agencia_escala_duplicar.sql`.

## 0.18.40
- **Agência Autônoma · Otimizador também escala**: quando o ROI dos criativos ativos de uma campanha passa do **ROI de escala**, o orçamento diário sobe um passo fixo em R$. Na Meta o orçamento fica no conjunto de anúncios (ABO) ou na campanha (CBO), não no anúncio: o Otimizador aumenta o orçamento de onde estão os criativos que sobraram. Campanhas com vários conjuntos ativos com orçamento próprio, ou com orçamento total (vitalício), não são escaladas (fica um aviso na Atividade dos agentes).
  - **Queda depois do aumento**: se, na análise seguinte a um aumento, o ROI ficar abaixo do ROI de escala, a Skill escolhe entre **voltar ao orçamento anterior** (o patamar que tinha ROI para escalar) ou **pausar** o conjunto/campanha escalado. Depois de voltar o orçamento, a escala espera um período antes de tentar de novo. Se o ROI cair abaixo do mínimo, continua valendo o corte (anúncio de maior gasto, depois a campanha).
  - Parâmetros novos da Skill Otimizador: `scaleMinRoiPct` (ROI que libera o aumento; precisa ser maior que o ROI mínimo do site), `scaleStepBrl` (quanto somar ao orçamento diário), `scaleMaxBudgetBrl` (teto; padrão 10 × orçamento de teste), `onScaleDecline` (`revert` ou `pause`; padrão `revert`) e `scaleCooldownHours` (padrão 72). **A escala só liga com `scaleMinRoiPct` e `scaleStepBrl` preenchidos.** Só em contas de anúncio em BRL.
  - Atividade dos agentes mostra as ações novas: Orçamento aumentado, Orçamento de volta ao anterior e Escala pausada. Migration `042_agencia_otimizador_escala.sql` (ações novas e orçamento antes/depois em `arb_optimizer_actions`).

## 0.18.39
- **Agência Autônoma · agentes rodando sozinhos (Orquestrador e Otimizador)**: dois jobs novos no agendador, sem chamar a IA (as decisões são regras sobre os dados do Pluto).
  - **Orquestrador** (`agency.orchestrator`, a cada 15 min): para cada site "Em operação", a partir da data de início, confere o checklist da Fase 0, o teto mensal de IA e se a conta de anúncio do site está na sincronização da Meta do Pluto (sem ela nenhum teste novo é aberto, porque o Otimizador não enxergaria custo nem receita). Conta o portfólio (campanhas Meta ativas do site + testes na fila) e, abaixo da meta, abre tarefas **Novo teste** para o Gestor de mídia, uma por **LP pronta** (LP com bloco rewarded ativo e sem campanha ativa), com orçamento de teste, início no dia seguinte no horário do cadastro, países-alvo e, no nicho Vagas, a categoria especial **Emprego**. Sem LP pronta, abre uma tarefa **Nova pauta** para a Pesquisa de palavras-chave.
  - **Otimizador** (`agency.optimizer`, a cada hora): em cada campanha Meta ativa do site, com amostra mínima (24 h e gasto mínimo = orçamento de teste do site), calcula o ROI dos anúncios ativos (o mesmo ROI das telas: receita líquida × cotação − Meta − IVA). Abaixo do ROI mínimo do site, **pausa o anúncio de maior gasto**; quando só resta o mínimo de criativos e o ROI continua abaixo, **encerra a campanha** (pausa na Meta, nada é apagado). Cada passo espera amostra nova. Não age com dados da Meta com mais de 3 h. Modo `suggest` só registra a recomendação.
  - **Atividade dos agentes** (nova seção na tela do site): última execução de cada agente com **Rodar agora**, fila de tarefas (Assumir, Concluir, Cancelar), ações do Otimizador e o registro de decisões e avisos. Enquanto o Gestor de mídia e a cadeia de conteúdo não rodam sozinhos, as tarefas da fila são executadas por uma pessoa (ex.: em Criar campanhas Meta) e marcadas como concluídas.
  - Parâmetros novos das Skills, validados: Orquestrador `targetActiveTests` (padrão 3) e `maxNewTestsPerDay` (padrão 2); Otimizador `mode` (auto | suggest), `minHoursBeforeAction` (24), `minSpendBrl` (orçamento de teste do site) e `hoursBetweenActions` (12).
  - Rotas novas: `GET /agency/sites/:id/activity`, `PUT /agency/tasks/:tid`, `POST /agency/agents/run`. Migration `041_agencia_orquestrador_otimizador.sql` (tabelas `arb_tasks`, `arb_agent_events`, `arb_optimizer_actions` e os dois jobs).
- **Criar campanhas Meta · categoria especial do anúncio**: novo campo **Categoria especial** (Emprego, Moradia, Crédito, Temas sociais/eleições/política). Antes o formulário não enviava a categoria. Com Emprego, Moradia ou Crédito, idade fica travada em 18–65+ e gênero em Todos, como a Meta exige; o servidor também força essas regras em qualquer publicação e envia os países da categoria (`special_ad_category_country`), evitando que a Meta recuse o conjunto de anúncios.

## 0.18.38
- **Agência Autônoma · checklist da Fase 0**: o item **Rede GAM** não bloqueia mais o site quando a rede sincroniza com avisos (status amarelo na tela Contas) que não envolvem o próprio site, por exemplo "linhas sem site ignoradas" vindas de outros sites da mesma rede, que são de gestores. O item fica ok e mostra os avisos. O item só fica em erro quando a sincronização falha ou quando algum aviso cita o domínio do site.

## 0.18.37
- **Agência Autônoma · Despesas de API com duas tabelas**:
  - **Sites**: a despesa de cada site no período escolhido (valor faturado pela Anthropic), com requisições, mês atual e teto mensal. Clicar numa linha abre o detalhamento daquele site. A tabela "Por modelo" saiu (o modelo agora aparece em cada chamada).
  - **Detalhamento das despesas**: escolha o site (ou todos) e veja cada chamada de API feita pelos agentes no período: **data/hora, site, agente, tarefa realizada, API usada (com o modelo), tokens de entrada/saída e despesa estimada em US$**. Paginação de 10/20/50/100 linhas por página, feita no servidor. A despesa é estimada pela tabela de preços do Pluto (`services/apiCallLog.ts`); o valor faturado continua sendo o da tabela Sites.
  - As chamadas passam a ser registradas a partir desta versão (hoje: o Configurador do rewarded ao gerar um bloco com IA, inclusive quando a IA recusa ou corta a resposta). Chamadas anteriores não têm detalhamento.
  - Rota nova: `GET /agency/costs/calls?siteId&from&to&limit&offset`. Migration `040_agencia_chamadas_api.sql` (tabela `arb_api_calls`).
- **Usuários & Squads**: a coluna "Criação Automatizada de Campanhas Meta" passa a se chamar **Criar Campanha Meta**.
- **Menu reorganizado**: Dashboard · **Relatórios** (Resultados, Google Ads, Placements, Meta Ads, e os subgrupos Domínios e Monetização) · Atribuição · Campanhas (Perfis & BMs, Criar campanhas Meta) · Agência Autônoma · Administração. A página "Relatórios" passa a se chamar **Resultados** (mesma rota `/relatorios`). O grupo "Fluxo de caixa" vai para dentro de Administração com o nome **Leitor de faturas** (Fluxo de caixa e Faturas (PDF)); continua visível só para quem tem a flag do Fluxo de caixa.

## 0.18.36
- **Agência Autônoma · rewarded com os três gatilhos e teste por nicho**: a Skill passa a se chamar **Configurador do rewarded** e monta qualquer um dos três gatilhos da Publeno: **Quiz**, **Card** (Elemento Customizado) e **Elemento próprio** (botão com a classe `swp-run-rewarded` na LP). A tela do site vira **Rewarded das LPs**.
  - **Novo bloco**: escolha a URL da LP e o gatilho (já vem o padrão do nicho). **Gerar com IA** lê a LP e preenche o gatilho escolhido: perguntas do quiz; título, descrição, botão, emoji e textos do card; texto, posição e link do botão do elemento próprio (o link só é aceito se já existir na LP).
  - **Editores por gatilho**: card com seletor CSS, recuo do topo, travar rolagem, textos, tamanho/cantos/contorno do botão e cores; elemento próprio com o HTML pronto para colar no WordPress. A aba **Copiar para a Publeno** traz o roteiro de cada gatilho. Conferências novas: seletor obrigatório e sem `<>{}`, título e botão do card obrigatórios, aviso ao travar a rolagem ou esconder o X de fechar.
  - Uma LP pode ter um bloco de cada gatilho (necessário durante o teste). Com teste em andamento, a tela lista as LPs que ainda não têm todas as versões, com atalho para criar a que falta.
  - **Testes de gatilho** (novo item do menu, `/agencia/testes-rewarded`): teste por nicho ou por site, com 2 ou 3 versões, forma de divisão do tráfego (A/B da Publeno, tracker do Pluto ou períodos alternados) e travas. A decisão é pela **receita por mil sessões** de cada versão; as travas são dias mínimos, sessões mínimas em cada versão, vantagem mínima da líder sobre a segunda e queda máxima de páginas por sessão. Os resultados por versão (sessões, receita, pageviews, rewards) são lançados à mão. **Decidir vencedor** só passa com as travas cumpridas, ou com confirmação de decisão manual e justificativa. O vencedor vira o **gatilho padrão** das LPs novas do escopo (site → nicho → parâmetro da Skill).
  - Parâmetros novos da Skill, validados: `defaultTrigger`, `showCloseButton` (sempre true), cores do card, `card` (selector, offsetPct, lockScroll, buttonSize, buttonShape), `ownElement.placement` e `test` (arms, minDays, minSessionsPerArm, minLiftPct, maxPagesPerSessionDropPct). A base da Skill é atualizada sozinha quando ainda é a da 0.18.35; diretrizes e parâmetros da empresa são mantidos.
  - Limite: o A/B da Publeno hoje só varia o texto do card dentro do mesmo gatilho, então dividir o tráfego entre os três gatilhos ainda depende da Publeno ou do tracker.
  - Rotas novas: `GET|POST /agency/rewarded-tests`, `PUT|DELETE /agency/rewarded-tests/:tid`, `PUT /agency/rewarded-tests/:tid/status`, `POST /agency/rewarded-tests/:tid/decide`. Migration `039_agencia_rewarded_gatilhos_testes.sql` (renomeia `arb_rewarded_quizzes` para `arb_rewarded_blocks`, cria `arb_rewarded_tests` e `arb_rewarded_defaults`).

## 0.18.35
- **Agência Autônoma · quiz do rewarded por LP**: nova Skill **Configurador do rewarded (quiz)** e nova tela **Quiz do rewarded**, aberta pelo botão de mesmo nome no cadastro de cada site (`/agencia/sites/:id/rewarded`). O rewarded é o primeiro bloco que o visitante vê, e o gatilho da Agência é sempre o quiz da Publeno: perguntas, depois a tela final, depois o anúncio premiado, preso à LP pela segmentação "Somente" + caminho da página.
  - **Novo quiz → Gerar com IA**: lê a LP publicada (só do próprio domínio do site) e monta perguntas, alternativas e os textos de carregamento, da tela final e do anúncio, seguindo a Skill vigente (base + diretrizes da empresa + parâmetros). Usa a **chave do Claude do site** (o custo aparece em Despesas de API) e respeita o teto mensal de IA. **Em branco** cria o rascunho para preencher à mão. **Refazer com IA** substitui o quiz por uma versão nova.
  - **Editor**: perguntas e alternativas, com o destino de cada resposta (próxima pergunta, outra pergunta, finalizar ou finalizar num link), textos, destino padrão, dispositivo, frequência, status e cores. As regras são as mesmas do editor da Publeno: até 20 perguntas, de 1 a 8 alternativas, pergunta com até 300 caracteres e alternativa com até 150, link válido, ids únicos, sem ciclo, com aviso de pergunta inalcançável. Quiz que a Publeno recusaria não sai do rascunho.
  - **Situações**: Rascunho → **Configurar na Publeno** → **Ativo na Publeno** (confirmado por um SuperAdmin) → Arquivado. A API e o MCP da Publeno ainda não gravam o rewarded, então a aba **Copiar para a Publeno** traz o roteiro campo a campo, com os rótulos do painel e um botão de copiar em cada linha, e também o JSON do bloco no formato da Publeno. Editar um quiz ativo faz ele voltar para "Configurar na Publeno". Cada LP tem no máximo um quiz em uso.
  - **Atualizar funil**: lê o Journey 360 da Publeno pelo MCP (`journey_articles`, só leitura, últimos 7 dias, com o mesmo token de Integrações → Publeno) e mostra, por LP, as pageviews, o **rewarded concluído** (recompensas ÷ quizzes exibidos) e a rolagem média.
  - Parâmetros da Skill, validados: `questions`, `alternativesPerQuestion`, `frequency`, `device`, `waitAdReady` e `colors`. A captura de e-mail do quiz fica desligada.
  - Rotas: `GET|POST /agency/sites/:id/rewarded`, `POST /agency/sites/:id/rewarded/generate`, `POST /agency/sites/:id/rewarded/metrics`, `PUT|DELETE /agency/rewarded/:qid` e `PUT /agency/rewarded/:qid/status`. Ver o módulo exige a flag da Agência; criar, gerar, editar e mudar a situação exige também o papel SuperAdmin. Migration `038_agencia_rewarded_quiz.sql` (tabela `arb_rewarded_quizzes`).

## 0.18.34
- **Sessão no celular**: o app não manda mais para o login quando a sessão não pôde ser conferida por falta de rede. No celular, ao voltar para a aba (ou quando o sistema recarrega a página em segundo plano), a conferência da sessão (`/auth/me`) costumava sair antes da rede acordar; o erro de conexão era tratado como "sem sessão" e pedia novo login, mesmo com a sessão de 15 dias válida. Agora só a resposta "sessão expirada" (401) do servidor leva ao login. Em erro de rede, timeout ou servidor fora, o app tenta de novo (1 s, 2 s, 4 s… até 15 s) e também na hora em que a rede volta ou a aba reaparece, mostrando o aviso "Sem conexão com o servidor. Sua sessão continua ativa" com o botão **Tentar de novo**.
- A tela de login leva direto ao dash quem já tem sessão válida (ex.: favorito apontando para `/login` ou botão Voltar).

## 0.18.33
- **Skills dos agentes · validação dos Parâmetros (JSON)**: o servidor confere os parâmetros de cada Skill que tem esquema e recusa ao salvar, e também ao restaurar uma versão antiga, quando há parâmetro desconhecido (erro de digitação), tipo errado ou valor fora da lista. Todos os problemas aparecem de uma vez, em português e com o caminho do campo (ex.: `attribution.clickDays: use 1 ou 7`).
- **Gestor de mídia**: esquema para o estilo de campanha. Aceita `campaignStartTime`, `endDate` (sempre null), `objective`, `advantagePlusShopping`, `budgetLevel` (CBO/ABO), `bidStrategy`/`bidTarget`, `adSetsPerCampaign`, `adSetNamePattern` (com `{n}`), `adsPerAdSet`, `imageFormats`, `geo` (`"site"` ou lista de países), `ageMin`/`ageMax`, `advantageAudience`, `interests`, `placements`, `attribution` e `optimizationEvent`/`alternativeEvent`. Também confere combinações: idade mínima maior que a máxima, Advantage+ Shopping fora de Vendas, valor-alvo com "Maior volume" ou faltando nas outras estratégias de lance, interesses com o Público Advantage+ e evento alternativo igual ao principal. **Otimizador**: `minCreativesLeft` de 1 a 10. As outras Skills continuam aceitando qualquer objeto JSON (até 10 KB).
- Tela: os parâmetros são conferidos enquanto você digita, a lista de problemas aparece abaixo do campo e "Salvar nova versão" fica bloqueado até corrigir. O botão **Ver parâmetros aceitos** lista cada parâmetro com o formato e o significado. Nova rota `POST /agency/skills/:key/params/validate` (só confere, não salva).

## 0.18.32
- **Agência Autônoma · chave do Claude por site**: nova seção **Claude (API) — chave do site** no cadastro de cada site. Cada site recebe uma chave própria da API do Claude, criada na Claude Console (a API da Anthropic não cria chaves) e guardada cifrada como as outras credenciais. O botão **Testar** confere a chave na API do Claude (sem custo) e, pela Admin API, acha o ID dela na organização. O teste recusa a chave principal do Pluto e uma chave já usada por outro site, porque nesses casos o custo não dá para separar. Trocar ou apagar a chave invalida o teste anterior. O checklist da Fase 0 ganha o item **"Claude (API) — chave exclusiva do site"**.
- **Despesas de API** (`/agencia/despesas`, menu Agência Autônoma): custo do Claude de cada site no período (mês atual, mês anterior ou últimos 30 dias), por dia (gráfico com o detalhe de cada site), por modelo, número de requisições, preço de tabela × valor cobrado e o **mês atual contra o teto mensal de IA** do site (barra amarela a partir de 80%, vermelha ao atingir). O SuperAdmin pode clicar em **Atualizar custos** para ler de novo na hora. O custo dos provedores de imagem ainda não entra.
- Servidor: novo job **agency.costs** (a cada 6 h), que lê na Usage and Cost Analytics API da Anthropic o custo por dia × chave × modelo, do 1º dia do mês anterior até hoje, e regrava a tabela `arb_api_costs`. A Anthropic publica o custo com algumas horas de atraso, então o dia de hoje vai sendo completado nas leituras seguintes. Requer a nova variável **`ANTHROPIC_ADMIN_KEY`** (Admin API key da organização, só leitura aqui). Sem ela as chaves são testadas, mas o custo não é lido. Rotas `GET /agency/costs` e `POST /agency/costs/sync` (só SuperAdmin). Migration `037`.
- Correção do deploy: a migration das despesas de API passa a ser a `037` e mantém o provider `publeno` na restrição de `sync_settings`. Como `036_agencia_custos_api.sql` e `036_publeno.sql` tinham o mesmo número, a das despesas recriava a restrição sem `publeno`, o banco recusava ("violated by some row") e a API não subia.

## 0.18.31
- **Integração com a API da Publeno** (nova tela **Administração → Integrações → Publeno**). O SuperAdmin cola o token gerado no painel da Publeno → API (validado na hora, guardado cifrado) e escolhe a moeda em que a Publeno devolve a receita (US$ ou R$, convertida pela cotação do dia). Os domínios da Publeno são ligados aos do Pluto pelo hostname.
- Novos jobs **publeno.revenue** (D-3 → hoje, a cada 1 h) e **publeno.close** (D-7 → D-4, 1× ao dia, marca o fechamento), com frequência e janela editáveis como os outros. Cada execução baixa da Publeno o total por dia × domínio × país, o mesmo com os key-values **utm_campaign / utm_content** (a campanha, o grupo/conjunto e o anúncio saem com a mesma regra do Ad Manager) e por página (tela URLs).
- **Fonte da receita por domínio**: em cada domínio ligado, **Ad Manager** (padrão, nada muda na receita) ou **Publeno a partir de uma data** (até 90 dias atrás; os dias passados são reprocessados em segundo plano). Com a Publeno, a receita, o delivery, a campanha e as sessões do domínio vêm dela e o sync do Ad Manager deixa de gravar esses dias — a receita nunca é contada duas vezes. O que a Publeno não liga a uma campanha fica como "sem campanha", **sem estimativa**; a mensagem da sincronização mostra a % da receita com campanha por domínio, para comparar com o Ad Manager. A receita continua bruta, com o revShare do domínio aplicado nas telas.
- **Sessões e RPS**: em todos os domínios ligados à Publeno (mesmo com a receita pelo Ad Manager), as sessões medidas pela tag da Publeno passam a alimentar as colunas Sessions e RPS, que estavam vazias.
- **Testar conexão** mostra as primeiras linhas dos relatórios de ontem exatamente como a Publeno devolve, para conferir os nomes dos campos.
- **Rastreador do Pluto v1.4**: mantém as UTMs da visita em todas as páginas dela. Leva `utm_campaign`, `utm_content` e `utm_source` nos links internos (antes só nos abertos em outra aba) e, se a página não definir esses key-values, manda os da visita ao GPT, sem trocar os que a Publeno define. Assim a Publeno (e o Ad Manager) ligam à campanha também a receita das páginas seguintes da visita. `window.pluto_carry_utm = false` antes do código desliga o envio nos links da mesma aba. Troque a v1.3.1 pela v1.4 em cada site, no mesmo lugar; o envio para `/api/collect` continua `"v":3`.
- Placements continuam pelo Ad Manager (a Publeno não tem o key `placement`). Migration `036`.

## 0.18.30
- **Rastreador do Pluto v1.3.1**: o código passa a mandar ao Ad Manager o key-value `page_path` (`googletag.pubads().setTargeting('page_path', location.pathname)`), sem precisar de tag extra no GTM. Como o rastreador fica acima do GTM, o key entra na fila do GPT antes do `display`/`refresh` da Publeno. Se o site já define `page_path`, o valor dele é mantido. Para a receita por URL aparecer, crie no Ad Manager (Inventário → Key-values) o key `page_path` como **Dinâmico** e reportável (de preferência como dimensão de Key-values aprimorados). Troque a v1.3 pela v1.3.1 em cada site, no mesmo lugar; o envio para `/api/collect` continua `"v":3`.

## 0.18.29
- Agência Autônoma: o teste da seção **Meta — System User do BM** deixa de exigir a permissão `pages_manage_ads`, que nem sempre aparece na geração do token e não é necessária para anunciar pela Página (basta `ads_management` e a Página atribuída ao System User com permissão de criar anúncios). Permissões exigidas: `ads_management`, `ads_read`, `business_management` e `pages_read_engagement`; recomendada também `pages_show_list`. A orientação no cadastro passa a dizer para **não** marcar `pages_manage_posts` (a Agência não publica no feed da Página).

## 0.18.28
- **Rastreador do Pluto v1.3 (Agência Autônoma · Fase 1)**: novo código em Diagnóstico da atribuição → "Código do rastreador", no mesmo lugar de antes (logo após `<head>`, acima da tag do GTM da Publeno). Substitui a v1.2; não deixe as duas juntas. Além de tudo o que a v1.2 já contava, a v1.3 mede:
  - **Visitas (sessões)**: a 1ª página de cada visita — chegou de um anúncio, mudou de anúncio ou ficou 30 min parada. Base da receita e do custo por visita.
  - **Formato de cada impressão**: rewarded (pelos eventos próprios do GPT), out-of-page (interstitial, âncora: bloco sem espaço na página) e display. A separação entre display e out-of-page é por regra prática e deve ser conferida no site piloto.
  - **Funil do rewarded**: oferecido → exibido → recompensa → fechado. Recusa/abandono = oferecido − exibido.
  - **Tipo de página**: pela meta `pluto:page-type` (que o mu-plugin do Pluto vai marcar) ou pelas classes do WordPress (home, post, page, archive) — separa a landing page das páginas de vagas.
  - **Robôs fora**: navegação automatizada e robôs conhecidos (Googlebot, testes de velocidade, prévia de links) não são contados.
  - **Link interno aberto em outra aba** leva as UTMs da visita (e uma marca, removida da URL na chegada, para não contar como visita nova).
  - Página pré-carregada pelo navegador só conta quando o visitante abre de fato. O código **não define key-values** (continuam com a Publeno).
- Servidor: `POST /api/collect` aceita a v1.3 (`"v":3`) e continua aceitando a v1.1 e a v1.2, então dá para trocar site a site sem perder dados. A atribuição da receita do Ad Manager por participação continua igual. Novos dados: agregado **por hora (UTC)** × site × UTMs × tipo de página × país × dispositivo (`tracker_hourly`, guardado por 180 dias), **sessões** no agregado diário e o formato observado de cada bloco (`tracker_unit_formats`). Migration `035`.
- Agência Autônoma: o item do checklist passa a ser **"Rastreador do Pluto v1.3 recebendo dados"** — site ainda com a v1.2 aparece com erro e a instrução de troca.

## 0.18.27
- **Agência Autônoma visível só para quem o SuperAdmin autorizou**: sem a permissão "Agência Autônoma" (Usuários & Squads), o módulo não aparece em lugar nenhum. O menu já ficava oculto; agora abrir `/agencia` leva ao Dashboard sem mensagem, e a API responde `/agency/*` como rota inexistente (404) em vez de 403 com o nome do módulo. Vale também para SuperAdmin: o papel sozinho não dá acesso, ele precisa ligar a própria permissão.
- O campo `canUseAgency` deixa de sair nas respostas para quem não é SuperAdmin (lista e edição de usuários vistas por um Admin, login e `/auth/me` de quem não tem a permissão). Assim um Admin, Gerente ou Gestor não descobre o módulo nem quem o usa. Só o SuperAdmin liga e desliga a permissão (`PUT /admin/users/:id/agency`, Admin recebe 403).

## 0.18.26
- **Agência Autônoma de Arbitragem (Fase 0 · cadastro e Skills)**: novo módulo em `/agencia`, liberado **só pelo SuperAdmin**, usuário a usuário (nova coluna **Agência Autônoma** em Usuários & Squads; rota `PUT /admin/users/:id/agency`). Quem tem a permissão acompanha o módulo; cadastrar sites, credenciais e editar Skills exige também o papel SuperAdmin. O servidor bloqueia `/agency/*` com 403 (`agency_disabled`).
- **Sites da Agência** (`/agencia/sites`): cadastro completo de cada site operado pela Agência — site, rede GAM (com o revShare da Publeno do domínio), nicho, idiomas, países-alvo, confirmação dos scripts da Publeno (key-values utm_*, rewarded com recusa e CMP via GTM), WordPress (usuário `pluto-agent` + Application Password), Meta (BM, System User, token, conta de anúncio, Página, pixel e domínio verificado), customer ID do Google Ads para o Keyword Planner, provedor de imagem e chave de API, teto mensal de IA (US$), data de início da operação, horário de início das campanhas (padrão 00:00, sem término), ROI mínimo (padrão 5%), orçamento de teste por conjunto (padrão R$ 50/dia) e observações.
- **Checklist da Fase 0** ao lado do cadastro, com **Testar conexões** (só leitura): login no WordPress pela REST API (perfil Editor/Administrador), token do System User com permissões, conta de anúncio ativa e com acesso para anunciar, Página e pixel; Keyword Planner com amostra de palavras-chave e lances de topo de página no idioma/país do site; chave do provedor de imagem (Google e OpenAI; FLUX e Ideogram validam na primeira geração); rede GAM, rastreador recebendo dados nos últimos 3 dias, teto de IA e data de início. O site só entra **Em operação** com o checklist completo.
- Segredos (Application Password, token do System User, chave do provedor de imagem) são cifrados no banco (AES-256-GCM) e nunca voltam para o navegador; o campo vazio mantém o valor salvo. Mudar um dado invalida o teste correspondente.
- **Skills dos agentes** (`/agencia/skills`): uma aba por agente (Orquestrador, Pesquisa de palavras-chave, Estrategista de oferta, Redator, Editor/QA, Publicador WordPress, Auditor legal, Criativos, Copywriter, Revisor de política Meta, Gestor de mídia, Analista/Otimizador, Guardião de risco, Notificador). Cada Skill tem a **base padrão**, as **diretrizes da empresa** (prevalecem sobre a base) e **parâmetros** em JSON; salvar exige o motivo e cria uma versão nova, com histórico e restauração. As bases já trazem as regras da empresa: campanhas com início às 00:00 e sem término, desativação dos criativos de maior custo até sobrar um e encerramento com ROI médio abaixo do mínimo.
- Rotas `GET /agency/options`, `GET/POST /agency/sites`, `GET/PUT/DELETE /agency/sites/:id`, `PUT /agency/sites/:id/status`, `POST /agency/sites/:id/check`, `GET /agency/skills`, `GET/POST /agency/skills/:key/versions`, `POST /agency/skills/:key/restore`. Migration `034` adiciona `can_use_arbitrage_agency` em `users` e cria `arb_sites`, `arb_skills` e `arb_skill_versions`.

## 0.18.25
- **Sessão de 15 dias**: depois do login, o usuário continua conectado no mesmo navegador por **15 dias** (antes eram 7), mesmo fechando o navegador — até clicar em Sair, trocar a senha ou o Admin desativar/resetar o 2FA. Padrão de `SESSION_DAYS` passou para 15.
- **2FA obrigatório no login** para **todo usuário que já ativou** o Google Authenticator (ou app similar), em qualquer papel: o código (ou um código de recuperação) é pedido em **todo** login.
- **Fim do "Confiar neste computador por 30 dias"**: a opção saiu da tela de login e o botão "Esquecer este computador" saiu da tela de 2FA (rota `POST /auth/2fa/forget-device` removida; `POST /auth/login/2fa` não aceita mais `trustDevice`).
- Ao **ativar o 2FA**, as outras sessões do usuário (abertas só com a senha) são encerradas.
- A "sessão de edição" do Google Ads continua igual: Gestor e Gerente confirmam o código quando o último tem mais de 15 min.
- Migration `033`: apaga os computadores confiáveis e encerra as sessões que foram abertas **sem o código** por quem tem 2FA ativo (o próximo login nelas pede o código).

## 0.18.24
- **Google Ads · pausar / ativar / excluir campanha**: à esquerda do nome de cada campanha, um botão (verde = ativa, amarelo = pausada) abre o menu **PAUSAR** (ou **ATIVAR**, se pausada) e **EXCLUIR**. Só para quem tem a permissão **Editar Google Ads**, com as mesmas travas das outras edições (2FA recente para Gestor/Gerente, só campanhas das contas do usuário, 30 ações por hora) e registro em `gads_changes`.
- Toda ação pede confirmação. **Excluir é definitivo no Google Ads** (a campanha não pode ser ativada de novo): a tela avisa, sugere Pausar e só libera o botão depois de digitar o nome da campanha (o servidor confere o nome de novo).
- Depois da ação, o dash relê o status no Google Ads e atualiza a lista. Campanha excluída que teve gasto no período continua na lista como **Excluída**, sem o menu.
- **Registro de alterações**: novo tipo "Pausar / ativar / excluir campanha", com o status antes → depois.
- **Placements**: no 3º campo da pesquisa (Campanhas), a lista vem da **maior para a menor despesa** no período do topo, com a despesa ao lado de cada campanha.
- Rotas `PUT /google-ads/campaigns/:id/status` (`{ status: ENABLED | PAUSED }`) e `DELETE /google-ads/campaigns/:id` (`{ confirmName }`); `GET /placements/filters` aceita `from`/`to` e devolve `spend`.

## 0.18.23
- **Correção · excluir placement de app**: o relatório de placements do Google Ads entrega o app só pelo ID (ex.: `2-com.pacote.app` no Android, `1-123456789` no iOS). Como o ID parece um domínio, o dash tratava o app como **site**: ele aparecia agrupado num domínio falso (ex.: `robuckcalc.clotheskin`) e a exclusão ia ao Google como URL, recusada com "Placement URL has wrong format".
- Agora todo app é gravado como `mobileapp::<id>` (o mesmo formato do `{placement}` que o site recebe no Ad Manager), aparece com a etiqueta **App** e a exclusão vai como app (`mobile_application.app_id`). O dash também reconhece o ID sem o prefixo ao colar em "Adicionar placements".
- Migration `032` corrige o histórico de `placement_metrics` e copia os nomes dos apps em `placement_labels`.

## 0.18.22
- **Edição de campanhas Google Ads (Etapa 4 · Registro de alterações)**: nova tela **Administração → Segurança → Registro de alterações** (`/admin/registro`, Admin e SuperAdmin). Mostra tudo o que foi mudado no Google Ads pelo dash: **quando, usuário (com IP), o quê, onde, antes → depois e resultado** (Aplicado, Parcial, Recusado com o motivo do Google, ou Validado no modo de teste).
- CPA/ROAS desejado e orçamento mostram o valor anterior, o que ficou no Google (relido) e a % de mudança (em destaque acima de 150%), além de quantos grupos receberam a meta. Uma ação em lote de placements aparece numa linha só ("Excluiu placement · 5 placements", "3 campanhas · Conta A"); a seta abre cada placement × campanha com o resultado de cada um. Desfazer/remover mostra qual placement saiu.
- Filtros **Usuário**, **Tipo** (CPA/ROAS, Orçamento, Placements) e **Conta**; 50 ações por página com "Mostrar mais".
- Aba **Segurança (2FA e permissões)**: 2FA ativado/desativado/resetado (e por quem), bloqueios por códigos errados, códigos de recuperação usados, logins e confirmações com código, e permissão de editar Google Ads dada ou removida.
- Quadro **Quem pode o quê** com as regras que o servidor aplica (Gestor só nas contas/campanhas dele; lista de exclusão da conta só Gerente, Admin e SuperAdmin; 2FA obrigatório só para Gestor e Gerente).
- O Admin vê só o que foi feito nas contas das Empresas em que é sócio e por usuários que ele enxerga; o SuperAdmin vê tudo. O registro é somente leitura (o banco recusa editar ou apagar).
- Rotas `GET /admin/gads-log`, `GET /admin/gads-log/filters` e `GET /admin/security-log`. Sem migration nova.

## 0.18.21
- **Edição de campanhas Google Ads (Etapa 3 · placements)**: na tela **Placements**, quem tem a permissão **Editar Google Ads** ganha três abas — **Resultados**, **Excluídos** e **Segmentados (adicionados)** — e os botões **Excluir selecionados** e **Adicionar placements**.
- **Excluir pelo resultado**: caixas de seleção em cada domínio (marca todos os subdomínios) e em cada subdomínio. Só sites e apps: YouTube e produtos do Google vêm agrupados no relatório, sem o canal. Novo filtro **Sem receita** (gastou e não teve receita), ao lado de Todos / Dão ROI / Prejuízo.
- **Onde excluir**: nas **campanhas onde o placement apareceu** no período (das escolhidas na pesquisa) ou em **todas as campanhas da conta**, pela lista de exclusão compartilhada **"Pluto · exclusões"** (criada na primeira vez, ligada às campanhas de Display, Vídeo e Geração de demanda da conta que ainda não a têm — inclusive as novas, a cada exclusão). A lista é só para **Gerente, Admin e SuperAdmin**; o Gestor exclui nas campanhas dele.
- **Adicionar placements**: cole vários, um por linha. O dash tira https://, www. e barras; reconhece app (`mobileapp::2-com.exemplo.app`), canal do YouTube (`youtube.com/channel/UC…`) e vídeo (`youtube.com/watch?v=…`, `youtu.be/…`). O @nome do canal não é aceito pelo Google Ads (a tela explica como pegar o ID). Escolha **Excluir** (numa campanha ou na lista da conta) ou **Segmentar (aparecer só neles)**, que só existe em campanhas de **Display**, vai para todos os grupos ativos e mostra o aviso de que restringe o anúncio a esses sites.
- **Abas Excluídos e Segmentados** lidas **ao vivo no Google Ads**, inclusive o que foi feito fora do dash ("fora do dash"); o que passou pelo dash mostra quem e quando. **Desfazer** remove a exclusão; **Remover** tira a segmentação.
- Envio em lote com falha parcial: se o Google recusar uma campanha (ex.: tipo que não aceita), as outras seguem e a tela lista o que foi recusado e por quê. O que já estava excluído/adicionado aparece como "já estavam assim", não como erro.
- Mesmas regras da Etapa 2: permissão, 2FA recente para Gestor/Gerente, alcance do usuário e **30 ações por hora** (uma ação em lote conta como uma). Tudo vai para o registro `gads_changes`, uma linha por placement × campanha, com o critério criado/removido no Google.
- Rotas `GET /placements/criteria`, `POST /google-ads/placements/exclude`, `/target` e `/remove`. Migration `031` adiciona `placement`, `resource` e `batch_id` em `gads_changes`.

## 0.18.20
- **Edição de campanhas Google Ads (Etapa 2 · CPA/ROAS desejado e orçamento)**: na tela **Google Ads**, logo depois do nome da campanha, três colunas novas: **Custo/Conv**, **CPA / ROAS desejado** e **Orçamento**. Valores na moeda da conta (em cima) e em dólar (embaixo, menor), sem conversão no que vai para o Google.
- Quem tem a permissão **Editar Google Ads** clica no valor e ele vira um campo ali mesmo na linha: Enter ou ✓ salva, Esc ou ✕ cancela. Funciona também na linha de um grupo (seta ›).
- **Campanha e grupos sempre iguais**: mudar o CPA/ROAS desejado envia, numa única chamada atômica ao Google Ads, o novo valor para a campanha **e** todos os grupos ativos dela; se o Google recusar um, nada muda. Em campanhas de Geração de demanda que não aceitem meta no grupo, grava só na campanha e a tela avisa.
- Não editáveis (aparecem com o motivo ao passar o mouse): estratégias sem CPA/ROAS (ex.: Maximizar cliques), lance de carteira, Maximizar conversões/valor ainda sem meta definida e orçamento por período.
- **Sem trava de valor**: só um aviso (sem bloquear) quando o novo valor passa de 150% acima do atual. Orçamento compartilhado mostra quais campanhas também usam; e o lembrete de que o Google pode gastar até 2× o orçamento diário num dia.
- Depois de salvar, o servidor **relê a campanha no Google Ads** e a tela mostra o valor que ficou lá, não o digitado.
- **Segurança no servidor**: exige a permissão, 2FA conferido há menos de 15 min para Gestor/Gerente (o dash abre "Confirme com o Google Authenticator" e salva em seguida), campanha no alcance do usuário (Gestor só nas contas dele) e no máximo 30 alterações por usuário por hora (`GOOGLE_ADS_EDIT_PER_HOUR`).
- **Registro**: toda alteração, inclusive as recusadas pelo Google, vai para a tabela `gads_changes` (quem, quando, conta, campanha, antes, depois, % de mudança, resposta do Google, IP). O banco recusa editar ou apagar linhas do registro. A tela do registro chega na Etapa 4.
- **Modo de teste**: `GOOGLE_ADS_EDIT_VALIDATE_ONLY=true` faz o Google só validar as alterações (nada muda na conta). Recomendado no primeiro teste.
- Sync: o job de **estrutura** passa a ler estratégia de lance, CPA/ROAS desejado (campanha e grupos), tipo de campanha e orçamento; o de **métricas** grava custo e conversões por campanha/dia na moeda da conta (base do Custo/Conv). Os valores aparecem depois do primeiro sync de estrutura e de métricas após o deploy.
- Rotas `PUT /google-ads/campaigns/:id/target` e `PUT /google-ads/campaigns/:id/budget`. Migration `030` adiciona as colunas `gads_*` em `campaigns`/`ad_groups` e cria `gads_campaign_daily` e `gads_changes`.

## 0.18.19
- **2FA obrigatório só para Gestor e Gerente**: a verificação em duas etapas passa a ser exigida apenas de **Gestor e Gerente** com a permissão **Editar Google Ads**. **Admin e SuperAdmin nunca são obrigados**: não caem na tela de ativação, editam campanhas sem confirmar o código e podem ativar ou desativar o 2FA por conta própria (menu do avatar → Verificação em duas etapas).
- A "sessão de edição" de 15 min (`403 mfa_required`) vale só para quem é obrigado. Rebaixar um Admin com a permissão para Gestor/Gerente faz a ativação ser exigida no próximo acesso.
- Novo campo `mfaRequired` no usuário; a coluna **2FA** de Usuários & Squads mostra "Pendente" só para Gestor/Gerente obrigados.

## 0.18.18
- **Edição de campanhas Google Ads (Etapa 1 · permissão e verificação em duas etapas)**: base de segurança para as próximas etapas (CPA/ROAS desejado, orçamento, placements e registro de alterações). Nenhuma campanha é alterada nesta versão.
- **Permissão por usuário**: nova coluna **Editar Google Ads** em Usuários & Squads, ligada/desligada **só pelo SuperAdmin** (rota `PUT /admin/users/:id/google-ads-edit`; Admin recebe 403). Vale para qualquer papel; o Gestor vai editar só as contas dele (regra da 0.17).
- **Verificação em duas etapas (2FA)** com Google Authenticator, Authy ou Microsoft Authenticator (TOTP, RFC 6238: 6 dígitos, 30 s). **Obrigatória para quem tem a permissão de editar Google Ads**: no próximo acesso a pessoa cai na tela **Proteja sua conta** (`/seguranca/2fa`: QR code, chave para digitar, 1º código) antes de qualquer outra, e o servidor bloqueia o resto do dash com 403 (`mfa_setup_required`) até ativar. Os demais usuários podem ativar por conta própria no menu do avatar → **Verificação em duas etapas**.
- **Login**: com 2FA ativo, depois da senha vem o código de 6 números (ou um **código de recuperação**). Opção **Confiar neste computador por 30 dias** (só para visualizar: editar campanha pede o código de novo). 5 códigos errados bloqueiam por 15 min; o mesmo código não vale duas vezes; tolerância de ±30 s para o relógio do celular.
- **Sessão de edição de 15 min**: o servidor guarda em cada sessão quando o código foi conferido. As rotas que vão alterar o Google Ads (próximas etapas) exigem código com menos de 15 min (`403 mfa_required`) e o dash pede o código de novo (`POST /auth/2fa/verify`).
- **6 códigos de recuperação** mostrados uma vez na ativação (guardados só como hash argon2id; cada um vale uma vez). O segredo do app é guardado criptografado (AES-256-GCM com a `TOKEN_ENC_KEY`), e ninguém consegue vê-lo depois da ativação.
- **Resetar 2FA** (Admin e SuperAdmin; Admin não reseta SuperAdmin): ícone de cadeado na lista de usuários, para quem perdeu o celular. Apaga o 2FA, os códigos e os computadores confiáveis e encerra as sessões. Nova coluna **2FA** (Ativo / Pendente) na lista. Trocar ou redefinir a senha também desfaz os "computadores confiáveis".
- Registro de segurança `security_events`: 2FA ativado, desativado ou resetado, bloqueio por erros, código de recuperação usado, login com código, confirmação para editar, e permissão de edição dada ou removida (quem, quando, IP).
- Migration `029` adiciona em `users` `can_edit_google_ads`, `google_ads_edit_granted_by/at` e as colunas `totp_*`; adiciona `mfa_at` em `sessions` e cria as tabelas `user_recovery_codes`, `mfa_challenges`, `trusted_devices` e `security_events`. Nova dependência do servidor: `qrcode`.

## 0.18.17
- **Fluxo de caixa (Etapa 4 · soma por origem)**: nova aba **Por origem** no Fluxo de caixa (`/fluxo-caixa?ver=origem`). Soma, no mês da data da compra, as despesas da **mesma origem** vindas de **faturas e cartões diferentes** — ex.: todas as "FACEBK *…" do mês somadas como despesas com campanhas no Facebook. Estornos subtraem; pagamentos de fatura e lançamentos "fora das somas" não entram.
- Cada origem mostra o total do mês, o do mês anterior, quantos lançamentos, de quantas faturas/cartões veio (destaque quando soma mais de uma) e, ao expandir, os lançamentos com data, cartão e fatura de origem. Filtro "Só origens que somam mais de uma fatura ou cartão" e resumo do mês (total, mês anterior, nº de origens).
- **Regras de origem** (por usuário): dão nome e juntam origens — **Origem exata** (ex.: `FACEBK` → "Facebook Ads (campanhas)"), **Começa com** (ex.: `UBER` → "Transporte") ou **Contém** (comparado também com a descrição original da fatura). Criadas pelo ícone de etiqueta de cada origem ou em "Regras de origem"; valem para todos os meses (inclusive os já importados) e não alteram os lançamentos. A lista mostra quantos lançamentos cada regra pega.
- Rotas `GET /cashflow/origins?month&card`, `GET/POST/PUT/DELETE /cashflow/rules`; migration `028` cria `cashflow_merchant_rules`.
- Ajuste: o mês no Fluxo de caixa aparece como "Novembro de 2026" (antes "Novembro De 2026").

## 0.18.16
- **Fluxo de caixa (Etapa 3 · faturas em PDF)**: nova tela **Faturas (PDF)** (`/faturas`, também pelo botão "Enviar fatura (PDF)" no Fluxo de caixa). O usuário envia a fatura do cartão (até 10 MB e 40 páginas, com campo para a senha do PDF, que não é guardada), os lançamentos são lidos e aparecem numa **revisão** — data da compra, descrição, origem, tipo e valor editáveis, marcar/desmarcar linhas, total impresso × soma dos marcados — e só entram no caixa ao **confirmar**.
- **Privacidade**: o PDF não vai para a IA. O servidor extrai o texto em memória (biblioteca `unpdf`) e troca por marcadores nome do titular, CPF/CNPJ, número do cartão (fica só o final), endereço/CEP, e-mail, telefone e código de barras; só esse texto é lido pelo Claude. A revisão mostra quantos dados de cada tipo foram mascarados.
- **PDF original guardado** no banco (nunca em disco) para consulta, com exclusão automática escolhida no envio: **7, 30, 60, 90, 365 dias ou nunca**. Dá para mudar o prazo ou apagar só o PDF depois; a fatura e os lançamentos continuam. A limpeza roda a cada 30 min no servidor.
- **Sem duplicar**: o mesmo arquivo não é aceito duas vezes, e cada lançamento importado tem uma impressão digital (final do cartão + data + valor + tipo + origem + parcela). Lançamentos que já vieram de outra fatura aparecem como "já no caixa" e começam desmarcados. Excluir uma fatura exclui os lançamentos que vieram dela.
- O cartão é reconhecido pelo final impresso na fatura (ou escolhido no envio/na revisão, com atalho para cadastrá-lo). Datas sem ano são completadas pela data de fechamento (virada dez/jan) e a parcela "n/N" é lida da descrição.
- Rotas `POST/GET /cashflow/statements`, `GET /cashflow/statements/:id`, `POST …/:id/confirm`, `PUT …/:id/retention`, `GET/DELETE …/:id/pdf`, `DELETE …/:id` (limite de 30 envios por hora por usuário). Migration `027` cria `cashflow_statements` e liga `cashflow_entries.statement_id`. Requer `ANTHROPIC_API_KEY` no servidor (já usada pelas copies da Meta).
- Nginx (`deploy/nginx-host.conf` e `client/nginx.conf`): a rota de envio `/api/cashflow/statements` aceita até 11 MB e espera até 300 s (o padrão da API é 2 MB / 60 s). **Recarregar o Nginx do host no deploy.**

## 0.18.15
- **Fluxo de caixa (Etapa 2 · cartões e lançamentos)**: a tela `/fluxo-caixa` passa a funcionar com lançamentos manuais, organizados pelo **mês da data da compra**. Cada lançamento tem data, descrição, valor (R$), cartão, tipo (compra, estorno/crédito, tarifa/anuidade, IOF, juros/encargos, pagamento da fatura), parcela "n de N", valor/moeda originais (compras no exterior), categoria e observação.
- Totais do mês: despesas, estornos/créditos, líquido e pagamentos de fatura — que ficam **fora da soma** para o mesmo gasto não contar duas vezes. Qualquer lançamento pode sair das somas sem ser apagado. Faixa com os últimos 12 meses (clique para abrir o mês) e filtro por cartão.
- **Cartões**: cadastro de emissor, apelido e só os 4 últimos dígitos (nunca o número completo). Excluir um cartão mantém os lançamentos dele como "sem cartão".
- **Origem** de cada lançamento calculada a partir da descrição (ex.: "FACEBK *2X8Y…" e "FACEBK *K7QW…" → `FACEBK`; intermediadores como `PAG*`, `MP*`, `PG *` usam o que vem depois do `*`; parcela e códigos saem). É a base da soma mensal por origem, que chega numa próxima etapa.
- Tudo por usuário: cada um vê só os próprios cartões e lançamentos. Rotas `GET/POST/PUT/DELETE /cashflow/cards`, `/cashflow/entries` e `GET /cashflow/months`; migration `026` cria `cashflow_cards` e `cashflow_entries`.

## 0.18.14
- **Fluxo de caixa (Etapa 1 · permissão)**: novo módulo **Fluxo de caixa**, por usuário (cada um vê só os próprios dados), que vai receber faturas de cartão de crédito em PDF, gerar lançamentos (data da compra, descrição, valor) e somar por mês as despesas da mesma origem vindas de faturas diferentes (ex.: "FACEBK *…" = campanhas no Facebook).
- Assim como a criação automatizada de campanhas Meta, o módulo é liberado **só pelo SuperAdmin**, usuário a usuário: nova coluna **Fluxo de caixa** em Usuários & Squads (rota `PUT /admin/users/:id/cashflow`; Admin recebe 403). Migration `025` adiciona `can_use_cashflow`, `cashflow_granted_by` e `cashflow_granted_at` em `users`.
- Menu lateral: grupo **Fluxo de caixa** (`/fluxo-caixa`), visível só para quem tem a permissão. O servidor também bloqueia `/cashflow/*` com 403 (`cashflow_disabled`).

## 0.18.13
- **Dados de recebimento da comissão**: novo item **Dados de recebimento** no menu do usuário (avatar, canto superior direito). Cada usuário edita o próprio cadastro escolhendo o meio de recebimento — **Chave PIX**, **Dolafy** ou **Outro (especificar)** — e a identificação para recebimento (a chave PIX, o @ Dolafy ou outro dado). Rotas `GET/PUT /me/payout`; migration `024` adiciona `payout_method`, `payout_method_other` e `payout_key` em `users`.
- **Comissões** (`/finance/comissoes`): o card de cada gestor mostra, em destaque numa linha acima do botão Aprovar, o meio e a identificação (ex.: "Chave PIX: 123.456.789-01"), com botão para copiar. Sem dados informados, o card avisa "Meio de recebimento não informado".

## 0.18.12
- **Usuários visíveis ao Admin**: o Admin vê (e edita, exclui, reenvia convite, atribui domínios) só ele mesmo, os usuários que **ele cadastrou** e os que pertencem a um **Squad das Empresas em que é sócio** (Gerente do Squad, gestor de domínio do Squad ou sócio da Empresa). Vale também para a lista de gestores, sócios das Empresas e "Gestores e sites". SuperAdmin continua vendo todos. Migration `023` grava quem cadastrou cada usuário a partir de agora (usuários antigos ficam sem autor).
- **Menu lateral reorganizado**: Dashboard, Relatórios · **Campanhas** (Google Ads, Placements, Meta Ads, Perfis & BMs, Criar campanhas Meta) · **Domínios** (Domínios / Sites, Contas × Sites, URLs) · **Monetização** (Google Ad Manager) · **Atribuição** (Diagnóstico da atribuição, UTM Debugger) · **Administração** → Finanças (Caixa Empresa, Custos, Comissões), Relatórios (Google Ads, Meta Ads, Google Ad Manager), Integrações (Google Ads, Meta Ads, Google Ad Manager), Configurações (Contas, Domínios, Usuários & Squads, Atribuição / UTMs, Moedas).
- A seção Finance saiu do menu e virou o grupo **Finanças** dentro de Administração (sócios veem só Finanças; o gestor, só Comissões).
- Renomes: "Attribution Health" → **Diagnóstico da atribuição**; "Attribution / UTMs" → **Atribuição / UTMs** (menu e título das telas).

## 0.18.11
- **Permissão Admin restrita às Empresas em que é sócio**: antes o Admin via todos os domínios (igual ao SuperAdmin). Agora vê e edita só os domínios dos Squads das Empresas das quais é sócio, em todo o painel: Dashboard, Relatórios, URLs, campanhas, seletor "Empresa", Finance (Caixa, Custos, Comissões), Administração → Domínios, Squads, Empresas, Relatórios por conta, Campanhas sem domínio e Contas × Sites. O domínio técnico "Sem domínio" fica só para o SuperAdmin. O servidor confere tudo (403 fora do alcance).
- **Usuários & Squads (Admin)**: vincula gestores, Gerentes (Squads) e sócios só dentro das Empresas dele; vínculos do usuário em outras Empresas ficam como estão e não aparecem. Não pode se tirar da própria sociedade.
- **Empresas**: o Admin edita só as Empresas em que é sócio (e só com Squads delas); criar e excluir Empresa passa a ser só do SuperAdmin.
- **Domínios e Squads**: o Admin cadastra domínio já escolhendo um Squad das Empresas dele e não deixa domínio sem Squad nem Squad sem Empresa (senão sairia do alcance dele).
- SuperAdmin continua vendo e editando tudo.

## 0.18.10
- **Comissão progressiva no cadastro do gestor**: as faixas saíram do painel de Comissões (card "Comissão progressiva" e rota `PUT /finance/commission-rule` removidos) e passam a ser definidas por gestor em Usuários & Squads → editar gestor, no campo que aparece ao escolher a modalidade **Progressiva** (patamares, %, moeda, "+ Faixa" e "Restaurar padrão"), do mesmo jeito que a % da **Fixa**.
- **Padrões**: Progressiva = ROI até US$ 19.999,99 → 10% · US$ 20.000,00 a 39.999,99 → 12% · a partir de US$ 40.000,00 → 15%. Fixa = 10%.
- Migration `022`: gestores que já estavam na progressiva recebem as faixas que valiam no painel. Comissões já aprovadas mantêm a % gravada na aprovação.
- Painel de Comissões: cada card de gestor mostra as faixas dele (progressiva) ou a % (fixa).

## 0.18.9
- **"Gestores e sites" de volta, na edição do gestor** (Usuários & Squads → editar gestor → botão **Gestores e sites**): períodos por site com início, fim (opcional), rateio e observação, como antes. Nos dias que um período cobre, ele vale no lugar do Rateio do domínio; trocar o responsável continua sendo "data de fim + período novo" (meses anteriores não mudam, e período com comissão aprovada fica travado).
- **Rateio na edição de domínio** (`/admin/dominios`): aparece quando o domínio tem mais de um gestor. Dá para definir a % da receita de cada gestor (a soma precisa ser 100%; conferido na tela e no servidor) ou voltar para "dividir igualmente". Cada gestor continua descontando só as despesas das próprias contas. Quando entra ou sai um gestor do domínio, o rateio volta para partes iguais até ser definido de novo (migration `021`).
- **Comissões dia a dia**: em cada dia, a receita do site vai para os gestores dos períodos de "Gestores e sites" que cobrem o dia ou, sem período, para os gestores do domínio pelo Rateio; as despesas de cada gestor são as das contas dele nos dias em que responde pelo site. Os cards mostram a origem (rateio, período ou os dois) e avisam quando o rateio não está definido.
- **Gerente volta a atribuir domínios e contas aos gestores**: menu **Domínios → Gestores** (`/admin/usuarios`, visão do Gerente) lista os gestores do alcance dele e permite ligar domínios dos Squads/Empresas dele e as contas Google Ads / Meta Ads de cada um. O que estiver fora do alcance fica como está. O vínculo continua sendo o de Usuários & Squads (mesma regra de despesa e de comissão).

## 0.18.8
- **Vínculos só em Usuários & Squads**: usuário × domínio × contas Google Ads / Meta Ads passam a ser criados **exclusivamente** em Configurações → Usuários & Squads → aba Usuários (editar o gestor → Domínios). Saíram a atribuição de contas na edição de domínios (`/admin/dominios`), a de domínios na edição de contas Meta Ads e Google Ads (`/admin/integracoes/…`) e, em **Contas × Sites** (`/vinculos`), o botão Vincular e a aba "Atribuição aos gestores" (a tela fica só para consulta e correção da data de uma mudança). As telas continuam mostrando os vínculos (gestores e contas no domínio, domínios na conta).
- O site em que o sync põe a despesa de cada conta (`domain_accounts`) passa a ser derivado desses vínculos (conta → domínios em que algum gestor a usa), com histórico a partir do dia da mudança; a migration `020` reconcilia os vínculos atuais a partir de hoje (dias anteriores não mudam).
- **Comissões por ROI do gestor**: ROI = receita líquida dos sites que o gestor administra (a mesma da Home, em R$ pela cotação do ROI; dividida igualmente se o site tiver mais de um gestor) − despesas Google + Meta + IVA **só das contas vinculadas a ele** naquele site. Site negativo desconta. A % é aplicada ao ROI total do mês (sem ROI positivo, sem comissão). Saíram do cálculo os outros gastos do Caixa e os custos do site, e o diálogo "Gestores e sites" (o gestor vem só de Usuários & Squads).
- **Modalidade de comissão no cadastro do gestor** (Admin/SuperAdmin): **Progressiva** (faixas de ROI) ou **Fixa** (campo de % que aparece ao escolher Fixa).
- **Card "Comissão progressiva"** no painel de Comissões: mostra os patamares e o Admin edita faixas, % e moeda ali mesmo. Padrão: ROI até US$ 19.999,99 → 10% · US$ 20.000,00 a 39.999,99 → 12% · a partir de US$ 40.000,00 → 15%.
- Cards dos gestores mostram ROI total em R$ e US$, modalidade, % aplicada e comissão (R$ e ≈ US$). Fluxo do mês encerrado mantido: conferir → aprovar → marcar como paga (pagamento por fora; o painel só registra).

## 0.18.7
- **ROI conferido em todos os relatórios**: ROI (R$) = ((Receita − Receita × revShare) × cotação c/ deságio) − Despesas Google Ads − Despesas Meta Ads − IVA (mês com cotação travada usa a travada). Textos de ajuda e rodapé de Relatórios mostram a fórmula completa.
- **Placements**: corrigido o ROI das linhas de subdomínio com receita estimada (distribuída a partir do domínio principal), que subtraía a despesa em R$ da receita em US$ sem converter.

## 0.18.6
- **Moedas sem conversão nos relatórios**: receita (Google Ad Manager) fica sempre em **US$** e despesas (Google Ads + Meta Ads + IVA da Meta) sempre em **R$**, em todas as telas, para "Todos os domínios" e para domínio específico. O sync passou a gravar o custo das contas em BRL (moeda em que pagam; migration `019` converte o histórico gravado em USD pela mesma taxa do dia e renomeia `spend_usd`/`iva_usd` → `spend_brl`/`iva_brl`).
- **ROI com a cotação só no cálculo**: ROI (R$) = Receita (US$) × cotação USD/BRL − Despesas (R$). ROI %, Margem e o resultado por site do Finance usam o mesmo cálculo. Saiu o seletor de moeda do topo (USD/BRL/EUR); ficou só a cotação atual "USD/BRL c/ deságio".
- **Travar cotação** (Relatórios → Resultados mensais, coluna Cotação, só Admin/SuperAdmin): grava a cotação do câmbio do mês (`fx_month_locks`), que passa a valer para o ROI daquele mês e não flutua mais. Meses sem trava usam a cotação atual c/ deságio.
- **Integrações → Meta Ads**: card "Campanhas sem domínio" movido para o fim da página, abaixo de Sincronização.
- **Administração → Relatórios** (só Admin/SuperAdmin): Meta Ads, Google Ads e Google Ad Manager com as métricas de todas as contas conectadas. **Por conta** (escolha as contas; linhas data × conta) ou **Por período** (todas as contas com o total do período). Usa a Data do topo e exporta CSV.

## 0.18.5
- **Criação de campanhas Meta · Etapa 3 (Configuração)**: novo bloco **Posicionamentos** do Conjunto de Anúncios. Padrão: automáticos (Advantage+). Em **Manuais**, dá para marcar/desmarcar plataformas inteiras (Facebook, Instagram, Audience Network, Messenger), cada posição (Feed, Stories, Reels, Explorar, Marketplace, Coluna da direita…) e os dispositivos (celular/computador). A seleção vai para `targeting.publisher_platforms`, `<plataforma>_positions` e `device_platforms`, é salva nas campanhas pendentes e aparece no resumo da revisão.
- Validação no assistente e no servidor: ao menos um posicionamento e um dispositivo; Audience Network e Messenger só junto com o Facebook; posição só para plataforma escolhida.

## 0.18.4
- **Sidebar**: a versão do painel saiu do rodapé e foi para o topo, ao lado de "Media Intelligence" (`Media Intelligence · v0.18.4`); com o menu recolhido, aparece no tooltip do logo.
- **Criação de campanhas Meta**: Conjuntos e anúncios recebem numeração no início do nome: `(Cj.1) <campanha>` e `(Cj.1 / Ad.N) <campanha>`. A contagem de anúncios é contínua entre Conjuntos.

## 0.18.2
- **Perfis do Facebook via OAuth** (substitui o System User Token manual): botão **Conectar Perfil do Facebook** abre o Facebook Login (`auth_type=rerequest`; "Reconectar / Renovar" usa `reauthenticate`). O servidor troca o `code` por um **Long-Lived User Access Token (~60 dias)**, confere `/me` e `/me/permissions` (6 escopos: `ads_management`, `ads_read`, `business_management`, `pages_show_list`, `pages_read_engagement`, `public_profile`), salva o token criptografado com a data de expiração e sincroniza BMs, contas de anúncios, Páginas e Pixels/Datasets.
- **Contingência multi-perfil**: cada gestor conecta quantos Perfis quiser (um por login do Facebook); cards com status do token, dias restantes, contagem de ativos, **Sincronizar Ativos** (`POST /meta/profiles/:id/sync`) e **Remover Perfil**.
- **Wizard** passa a ler só os ativos sincronizados de cada Perfil (contas, Páginas, Pixels/Datasets); Perfis vencidos, recusados ou sem permissões ficam desabilitados.
- Perfis antigos (System User Token) continuam funcionando, marcados como "legado". Rotas removidas: `POST /meta/profiles`, `PATCH /meta/profiles/:id`, `POST /meta/profiles/check-token`, `POST /meta/profiles/:id/validate`.

## 0.18.1
- **Perfis & BMs**: guia passo a passo retrátil para gerar o System User Token (com cópia do ID do App) e validação real das 5 permissões obrigatórias (`ads_management`, `ads_read`, `business_management`, `pages_show_list`, `pages_read_engagement`) via `/debug_token`. Token incompleto ou recusado não é salvo e o formulário lista as permissões que faltam.

## 0.18.0
- **Criação automatizada de campanhas Meta**: assistente em 4 passos (`/criar-campanha-meta`) com site/Perfil/conta/Página, upload múltiplo de criativos (preview local; as imagens trafegam em memória até a Meta), copies geradas pela IA, modo manual ou otimização por histórico, Dataset/Evento do Pixel, prévia da URL com UTMs e disparo em lote com progresso por campanha.
- **Perfis & BMs** (`/perfis-meta`): cadastro do System User Token (criptografado no servidor), revalidação e sincronização das Páginas.
- **Governança**: a flag `can_create_meta_campaigns` é liberada só pelo SuperAdmin (Usuários & Squads); sem ela, menu e rotas ficam ocultos e o servidor responde 403.

## 0.17.1
- **Retenção por site**: o utm_source (push/WhatsApp) não é mais repartido entre os sites da rede quando o Ad Manager só entrega o total da rede; bloco de anúncios → site quando a rede recusa Key-values com SITE; Key-values aprimorados aceitos key a key (basta utm_source marcado).

## 0.17.0
- **Domínios**: Registro (onde foi comprado), Vencimento (alerta em 30 dias e vencido), Hospedagem, Usuário WP e Senha WP (criptografada; "Mostrar senha" registra quem abriu; só Admin/SuperAdmin).
- **Contas × Sites** (`/vinculos`): a despesa da conta segue o vínculo de cada dia. Até a data da mudança fica no site antigo; a partir dela, no novo. Data editável só por Gerente/Admin/SuperAdmin; histórico com editar/excluir.
- **Gestores**: Gerente/Admin/SuperAdmin atribuem domínios e contas Google/Meta; o gestor só vê e só liga as contas dele aos domínios dele (sempre a partir de hoje). Restrição também no servidor.

## 0.10.0
- **Métricas (Prompt-06)**:
  - Meta: Impressões Meta, Cliques Meta (`link_click`), CPC-L, Resultados (`onsite_conversion.messaging_conversation_started_7d`), CPR, Leads (`lead`), CPL; o sync pede `actions` no insights (`meta.ts`), em colunas novas de `daily_metrics`;
  - Ad Manager: CPC ADX; RPS = Receita ÷ Sessões e RPM de Sessão = RPS × 1000 (o RPS antigo, ×1000, agora é o RPM de Sessão);
  - "Selecionar métricas" separado em **Resultados / Despesas / Receitas** (`ListSubheader`), colunas sempre nessa ordem; Relatórios e URLs com cabeçalho dos 3 blocos;
  - renomes: Revenue → Receita, Spend → Despesas, Profit → ROI, ROI → ROI %, Não atribuída → RNA, Sessions → Sessões.
- **URLs**: a slug vem do Ad Manager (key-value `page_path`, padrão novo de `GAM_KEY_PATH`; sem ele, dimensão `URL_NAME` com recuo automático) e **abre a página** (domínio/slug) numa aba nova. Aviso na tela e na rede quando a receita está em "(sem URL)".
- **Origem da receita (utm_source)**: cartão na tela URLs com Google Ads, Meta Ads, cada utm_source de retenção (push, whatsapp, email…) e Sem origem, com receita, % e custo/ROI; clicar filtra as URLs. `daily_metrics.utm_source` entra no grão da linha.
- **Finance** (menu novo, Admin e sócios das Empresas):
  - **Caixa Empresa**: caixa estimado hoje (saldo conferido + resultado − custos pagos + aportes − retiradas), mês atual parcial e **fechamento mensal** (mês anterior + atual por padrão; 3, 6, 12 meses, ano ou De/Até) com Receita × Google × Meta × IVA × Custos, resultado e margem, quebra por categoria e por Empresa;
  - **Custos**: custos mensais (com início/fim) e avulsos por Empresa — ferramentas, domínios, hospedagem, equipe/salários, impostos, serviços, outros — em BRL/USD/EUR com dia de pagamento.
  - `migrations/006_metricas_meta_finance.sql`, `routes/finance.ts`, `services/finance.ts`, `pages/finance/*`.

## 0.9.0
- **Domínio técnico "Sem domínio"** (`migrations/005_dominio_tecnico_mapeamento.sql`, hostname `sem-dominio`): o custo de campanhas Meta sem domínio identificável (ex.: mensagens/chatbot) é gravado nele em vez de descartado. Spend e IVA batem com a fatura e o ROI dos sites não fica inflado. Só Admin/SuperAdmin veem (`scope.ts`); não entra em Squad, gestor, conta nem Ad Manager (rotas + triggers no banco); não se edita nem exclui.
- **Mapeamento manual campanha → domínio**:
  - `GET /admin/campaigns/unmapped` (as campanhas do aviso "linhas sem domínio") e `PATCH /admin/campaigns/:id { domain }`;
  - o domínio manual vale sobre o link dos anúncios e o sync não troca (`campaigns.domain_manual`, `domain_set_by`, `domain_set_at`);
  - ao salvar: as linhas já gravadas da campanha mudam de domínio na hora (transação, somando no mesmo grão) e o job `meta.metrics` (ou `google-ads.metrics`) roda em segundo plano; se já estiver rodando, roda de novo ao terminar (`requestRun`).
- **Telas**: cartão "Campanhas sem domínio" com seletor em Integrações → Meta Ads; na lista de campanhas (Meta Ads), a campanha sem domínio mostra o seletor no lugar do domínio; "Sem domínio" aparece no Dashboard/Domínios do Admin e como linha de sistema em Domínios.
- Aviso da conta Meta: "N linhas sem domínio gravadas em "Sem domínio" (US$ …) em … Defina o domínio dessas campanhas…".

## 0.8.0
- **Meta Ads (`server/src/services/sync/meta.ts`)**:
  - **chunking**: a janela `w.from → w.to` é fatiada em blocos de no máximo 3 dias (`META_CHUNK_DAYS`), do mais recente ao mais antigo; cada bloco é paginado à parte e os resultados são unidos e gravados uma vez por conta. O agendador (`index.ts`) não mudou;
  - **limite de uso** (#17, #80004 "too many calls"…): pausa 60 s (`META_RATE_LIMIT_WAIT_MS`) e repete, até 5× (`META_RATE_LIMIT_RETRIES`). Vale também para a estrutura e para a leitura da conta;
  - **"Please reduce the amount of data"**: o bloco vira dias soltos; num dia só, a página cai pela metade (500 → 25). `http.ts` não repete esse erro às cegas (`too_much_data`);
  - **domínio de cada linha**: link do criativo → domínio da campanha → domínio único da conta (`domain_accounts`). Só sem nenhum dos três a linha fica de fora, e a conta mostra quantas linhas, quanto custo e cliques e quais campanhas.
- **Ad Manager (`gam.ts`, `placements.ts`)**: **fim do `claimGam`**. O domínio só recebe receita da rede ligada a ele em Domínios (`domain.gam === net.id`), sem UPDATE automático. Linhas sem site, de site sem rede e de site de outra rede são ignoradas, somadas (linhas e US$) e listadas por site no status da rede.
- **Status `warn` ("Sincronizado com avisos")**: conta/rede que sincronizou mas descartou linhas. Aparece em Contas (Google, Meta e agora as redes do Ad Manager) e nas tabelas de contas das integrações. `/admin/integrations` devolve `gam.accounts`.
- **Atenção na atualização**: domínios que ainda não têm rede do Ad Manager (`gam_account_id` nulo) param de receber receita até o admin ligar cada um em Domínios. Os que o `claimGam` já tinha ligado continuam como estão.

## 0.7.0
- **Empresas**: seletor "Empresa" ao lado da Moeda (`components/filters/CompanyPicker.tsx`). Cada Empresa mostra sócios, Squads e domínios; escolher filtra o painel inteiro (`?company=` em toda chamada, guardado no navegador). "Abrir painel" leva para **`/empresas/:id`** (`pages/CompanyOverview.tsx`): sócios, KPIs, gráficos e Squads → domínios → gestores.
- **Usuários & Squads** (`pages/admin/UsersSquads.tsx`):
  - papel **Gerente** (vê vários Squads, sem administração);
  - Gestor com **domínio(s) + contas Google Ads + contas Meta Ads** em cada domínio (vê só essas campanhas);
  - "Sócio das Empresas" para qualquer papel;
  - nova aba **Empresas** (nome, sócios, Squads); Squad ganha Empresa;
  - Permissões com coluna Gerente.
- **Domínios**: conta do Ad Manager (uma por domínio) e lista de gestores com as contas de cada um.
- **Moedas**: **deságio** (R$) com histórico — a receita do Ad Manager em BRL usa cotação − deságio. O topo mostra a cotação com deságio.
- **Sincronização** (Integrações): coluna **Janela** editável (Últimos dias D-X → hoje, ou Incremental) e **"Exclua dados com mais de X dias"** para grupos/conjuntos e anúncios antigos. Tooltip com a última mensagem do job.
- Tipos: `Role` ganha `gerente`; `User` troca `squadId` por `squadIds`, `companyIds`, `domains: DomainLink[]`; novos `MyCompany`, `Company`, `CompanyOverviewResponse`, `FxDiscountResponse`; `Domain.gamAccountId/managers`, `Squad.companyId`, `SyncSetting.windowMode/windowDays/windowEditable/hasRetention/retentionDays/lastMessage`, `FxLatest.brlDiscount/brlRevenueRate`.
- Servidor: migration `004_empresas_gerente_vinculos.sql`, escopo novo em `auth/scope.ts` (filtro obrigatório em `aggregate`), `routes/companies.ts`, `routes/admin/companies.ts`, `services/sync/cleanup.ts`; workers não param numa conta com erro e pulam contas inativas; Ad Manager com várias redes; login conta só tentativas erradas.

## 0.6.0
- **Nova aba Placements** (`/placements`, em Campanhas, abaixo de Meta Ads · `src/pages/Placements.tsx`):
  - Filtro em 3 passos: **Domínio** (obrigatório) → **Contas Google Ads** do domínio → **Campanhas** → "Pesquisar placements". Contas e campanhas com seleção múltipla ("Todas" ou só as marcadas). A pesquisa fica na URL (`?d=&a=&c=`). O Domínio do topo some nessa tela; Data e Moeda continuam.
  - Cards de Revenue/Spend/Profit/ROI/Margem, resumo "Dão ROI · Com prejuízo · Lucro sem os de prejuízo · Melhor ROI".
  - Tabela agrupada pelo domínio principal (subdomínios `lp.`, `m.`, `blog.`… abrem na seta), Margem colorida, ROI D-1/D-2/D-3, ordenação em todas as colunas (clique inverte), busca, filtro Todos / Dão ROI / Prejuízo, critério (ex.: ROI ≤ −10%), "Selecionar métricas", "Abrir subdomínios" e "Mostrar mais".
  - Ícone de lista abre as campanhas que gastaram naquele placement (`PlacementDrawer`).
- **Regra das colunas:** ROI e ROI Hoje / D-1 / D-2 / D-3 sempre na ponta direita; qualquer métrica adicional entra à esquerda do ROI (`roiLast` em `lib/metrics.ts`, vale para todas as tabelas e para escolhas já salvas). Gaveta de países: RPS antes do ROI.
- Tipos novos em `types/api.ts`: `PlacementFiltersResponse`, `PlacementQuery`, `PlacementRow`, `PlacementGroup`, `PlacementsResponse`, `PlacementCampaignsResponse`. Rotas novas em `docs/API.md`.
- Servidor: migration `003_placements.sql`, jobs `google-ads.placements` e `gam.placements` (`server/src/services/sync/placements.ts`), rotas `server/src/routes/placements.ts`.

## 0.5.0
- **Workers de sincronização** no servidor (Meta, Google Ads, Ad Manager → `daily_metrics`). Ver `docs/INTEGRACAO.md` → Sincronização.
- **IVA (13,83% do spend Meta):** novo campo `iva` em `Metrics`; Spend = Google + Meta + IVA. Card de Spend mostra Google · Meta · IVA; Relatórios ganham a coluna IVA; spend das campanhas Meta inclui IVA.
- **revShare por domínio:** campo "revShare (%)" e "Vale a partir de" em Domínios. Revenue em todas as telas já é líquida; o revShare não aparece nos relatórios. `Domain` ganha `revShare`, `revShareFrom`, `createdBySync`.
- **Papéis:** `gestor` | `admin` | `superadmin`. "Acesso Total" virou **Admin** (CRUD completo, inclusive contas). Só o **SuperAdmin** conecta integrações e muda a frequência do sync (nova capability `admin.integrations.connect`).
- Removidos de `Metrics`: `retention` (e "Receita bruta" saiu dos seletores de métricas).
- Domínios vistos no Ad Manager e ainda não cadastrados aparecem inativos ("Visto no Ad Manager").

## 0.4.0
- **CRUD completo no admin:** Usuários (editar, desativar, excluir, reenviar convite), Squads (excluir), **Permissões** editáveis por papel (módulos do Gestor), Domínios (editar Squad/contas, renomear, excluir) e **Contas** de Google Ads, Meta Ads e Ad Manager (adicionar, editar, importar, excluir).
- **Frequência das sincronizações** editável por job (15 min a 24 h, ligar/desligar) em cada tela de integração e em Moedas.
- **Câmbio real:** "Atualizar agora" em Moedas; fonte Frankfurter no servidor.
- Login: tela "Nova senha" pelo link do e-mail (`/login?reset=…`); senha mínima 10 caracteres com letras e números.
- Menu e rotas respeitam as permissões do usuário (`user.permissions`).
- Novo backend em `../server` (Express + PostgreSQL) e deploy Docker na raiz.

## 0.3.0
- **Nova aba Relatórios** (`/relatorios`, `src/pages/Reports.tsx`): Resultados diários (mês escolhido) e mensais (últimos 14 meses), com linha de total, barras nas colunas de dinheiro, Margem com fundo colorido, ROI colorido e marcação "parcial" (hoje a D-3). Clicar num mês abre os dias dele. Colunas escolhidas em "Selecionar métricas" (salvo por usuário). A Data do topo some nessa tela; Domínio e Moeda continuam valendo.
- **Drop-off do Google Ad Manager** = (Responses served − Impressions) / Responses served × 100.
  - URLs: painel no topo (drop-off do período, URLs acima de 20%, receita estimada perdida, piores URLs), coluna colorida, etiqueta "drop-off alto" e ranking "Drop-off (maior)".
  - Também em Métricas Monetização (home), gráfico diário + tooltip, Ad Manager e Relatórios.
- Novos campos em `Metrics` (`src/types/api.ts`): `grossRevenue`, `retention`, `googleShare`, `metaShare`, `responsesServed`, `dropOffRate`.
- Novas rotas: `GET /reports/daily`, `GET /reports/monthly` (ver `docs/API.md`).
- Banco: colunas `responses_served` e `gross_revenue_usd` (hoje em `server/migrations/001_init.sql`).
