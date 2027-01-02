# Resumo do Nexus 2.0 — ler PRIMEIRO (atualizado em 01/01/2027)

Este é o único arquivo de memória que toda sessão lê inteiro. Ele substitui a leitura dos 11 arquivos grandes
(cerca de 1 MB, ou uns 250 mil tokens por sessão). O histórico continua guardado: veja "Onde está o resto".
**Mantenha este arquivo curto (até ~12 KB).** Ao terminar uma tarefa, atualize as seções abaixo
em vez de só acrescentar texto no fim.

## O que é
- Nexus: postador automático de Instagram da Flow Arts (agência de marketing e automação com IA). Cada cliente tem um
  painel; o Rodrigo administra tudo pelo Master. Site da agência: flowarts.com.br. Painel: painel.flowarts.com.br.
- Código: Cloudflare Worker em `cloudflare/` (D1 + R2 + crons de 1 e 15 min), páginas em `public/`.
  Repositório público: `flowarts2027-art/SERVIDOR-NEXUS-2.0`. Não guardar aqui dados pessoais, contatos de clientes,
  saúde, dinheiro pessoal, tokens ou senhas.
- Mapa do código: `graphify-out/` (atualizado em 27/11/2026, commit `3f79ba65`).

## Como trabalhar
- Testes: `cd cloudflare && node --test test/*.test.mjs` (1156 testes em 01/01/2027). Rodar antes de todo commit.
- Sempre em branch + pull request. O Rodrigo faz o merge (mande o link direto do PR).
- **Merge na `main` que mexe em `cloudflare/**` ou `public/**` publica o Nexus** (`deploy-nexus-cloudflare.yml`,
  que roda os testes antes). Avise isso no PR.
- Nada de publicação real no Instagram para testar. Posts só saem com a aprovação do Rodrigo ou do cliente no painel
  (exceção: a substituta automática de "cliente nunca fica sem post").
- Ao terminar: atualizar este resumo e escrever 3 a 6 linhas no fim do `HANDOFF_CLAUDE.md`
  (ChatGPT: `HANDOFF_CHATGPT.md`).

## Clientes (ids)
- Flow Arts `primeiro-teste` (@flowarts2026) e Nexus AI `nexus-ai` (@nexusai_system): vendem a automação; campanha do
  brinde "30 legendas prontas" (flowarts.com.br/brinde).
- `daniela-martins` (depilação/epilação e sobrancelha; moldura própria verde-oliva, logo embaixo no meio).
- `maskara-assessoria` (despachante de armas de fogo; ver `REGRA_IMAGENS_MASKARA.md`).
- `quatree-dog` (ração Quatree; foco em venda, ver `QUATREE_DIRETRIZ_VENDAS.md`), `adimax-eduardo-soares` (Adimax).
- GILTEC (locação de equipamentos): `giltec` (Rose, **pausada** em `NEXUS_PAUSED_CLIENTS`), `giltec-locacoes` (Sheila, **pausada** em 01/01/2027),
  `giltec-neto`. Artes da GILTEC já chegam com texto: só recebem a logo. **Sheila (02/12): saiu da repetição de artes**
  (`repeat-arts.js` agora só o Sabor do Campo). Campanha de Natal dela: artes do catálogo GILTEC editadas no Gemini
  (tema de Natal, sem a logo; o Nexus cola a oficial), 2 posts (09:32, 12:32) + 1 story (17:37) por dia, 03 a 25/12.
- Outros com briefing: `grafica-flash-color`, `trevo-cosmeticos`. Sem briefing (sem moldura): Luciana Carvalho,
  Sabor do Campo, Café Brisa, Meta Review.
- Travados para publicar: Ragnar, Global Play, `demo-cafe` (`BLOCKED_PUBLISH_CLIENTS` em `publisher.js`).

## Como as artes chegam hoje
1. O Rodrigo faz as fotos no Gemini (Gem "FOTOS NEXUS"): só foto, sem texto e sem logo. POST com o assunto à
   esquerda; STORY com o assunto em cima.
2. Envia pela Biblioteca do Master (favorito "Enviar ao Nexus", em lotes de 5) ou pelo conector MCP.
3. O Nexus monta a moldura do cliente (`art-frame.js`, textos em `scripts/social/campanha/textos_*.json`) e cola a logo
   salva no Master. Arte que já chega com texto só recebe a logo. A IA nunca desenha logo.
4. A arte espera aprovação no painel; depois publica no horário fixo do cliente (`REGRA_HORARIOS_CLIENTES.md`).
- O ChatGPT foi cancelado pelo Rodrigo em 20/11; as regras dele (`SISTEMATICA_IMAGENS_CHATGPT.md`) ficam para referência.

## Regras que mais pesam (detalhes no AGENTS.md)
- Nexus não escreve texto na arte (`NEXUS_WRITES_TEXT_ON_ARRIVAL = false`), exceto a moldura de painel dos clientes
  com briefing. Foto do post nunca fica embaixo do painel (`FEED_PHOTO_SCALE` 86%).
- Clientes nunca publicam no mesmo minuto. Arte nunca sai cortada nem fora de proporção.
- Nunca usar #flowart/#flowarts (é malabarismo): usar #FlowArtsMarketing.
- Contato do CRM de busca sem mensagem em 24 h é apagado. Nada de envio automático a quem não chamou.
- Não gastar com API paga nem ligar automação nova sem OK do Rodrigo.

## Editor de Reels (11/12/2026)
- Modelo "Histórias com cenas reais" (01/01/2027, só Flow Arts/Nexus, o único modelo dela): em
  `scripts/video/modelos-hyperframes/historias-reais/` (`pt.json` = falas e quantas pessoas cada história usa, `historia.py` =
  montagem, `pausas.py` = tempos). Seis histórias com 3 falas, 4 ramos, 4 formatos (cinema, moldura, celular, dividida) e 4 cores.
- Banco de pessoas: `public/banco/pessoas/indice.json` (162 cenas do Pexels). Pessoa nova = linha no índice (`id`, `papel`, `ramo`,
  `url`, `cab` = altura da cabeça de 0 a 1) + foto `<id>.jpg` 180x320. O editor usa primeiro quem nunca saiu (`usados.cenas`).
  As 45 cenas antigas ficam na branch `banco-cenas-reels` (não apagar).
- Gerador automático (aba ⚡): sorteia as rações sem repetir (memória por cliente na rota `/usados`), põe o pet da raça
  da embalagem e gera; o Rodrigo escolhe só a velocidade da voz e as cores. Toda mudança em `public/reels.js` troca o
  `?v=` no `reels.html`.
- GILTEC (16/12/2026): modelo "Equipamentos da obra" usa só as cenas NOVAS do Muse (`public/banco/giltec/`), nunca as
  artes dos posts; abre com 4 equipamentos sorteados sem repetir os últimos. Nada de Natal na GILTEC.

- Vitrine da linha v2 e sons nos cortes (24/12/2026): abertura com o cão e pergunta (`gancho`), uma cena por embalagem, linha
  inteira no final. Modelo novo que quiser som avisa os segundos em `window.__sons` (tipos em `sons.py`).

## Estado em 27/11/2026
- No ar: correções da auditoria (trava do login antes da senha; páginas de status só com login; nenhuma página abre
  dentro de outro site; webhook do Instagram sem senha padrão; testes antes do deploy) e privacidade da memória.
- Meta (18/12/2026): App Review do app "Flow Arts Nexus" APROVADO em 17/12 (content_publish + renovações); app Ativo. Cliente conecta o Instagram direto, sem convite de testador (`MODO_TESTE_META = false`).
- WhatsApp: aviso de arte para aprovar ligado para todos menos a Maskara.
- Alcance baixo na Flow Arts e no Nexus AI: estratégia atual é o brinde no link da bio + SEO
  (/brinde e /nexus-movies pedidos ao Google em 26/11; conferir o Search Console a partir de 03/12).
- O Nexus Movies (produto de vídeo de trailer) fica em outro repositório: `flowarts2027-art/banner-do-dia`.

- Moldura/logo com IA fora do ar (27/11): foto pura ganha a moldura e a logo vai no canto padrão; antes saía sem nada.

- Cota grátis do Workers AI (27/11): imagens só até 5.500 neurônios/dia (`ai-budget.js`); o resto fica para as checagens da moldura. Nada pago na Cloudflare.

- Foto sempre à esquerda (27/11): POST com a pessoa nos 45% da esquerda; STORY nos 37% de cima (`photo-zone.js`); post com pessoa à direita é espelhado.

- Moldura nova sem painel (27/11): texto direto na foto, botão centralizado embaixo, tarja fininha na cor do cliente com a logo; checagem de defeito da IA.

- Fotos automáticas grátis (27/11): Flow Arts, Nexus AI, Daniela e Maskara, 2 posts + 2 stories por dia, feitos das 21h às 23h para o dia seguinte, esperando aprovação.

- Embalagens reais (27/11): Adimax (56 produtos) e Quatree (40) em `public/catalogo/`; o Nexus cola a embalagem no cenário da IA. Supreme Natural da Quatree (15) pelo site oficial.

- Adimax (02/12): arte do Gemini que JÁ TEM texto não ganha moldura nem embalagem, só a logo (`TEXT_FIRST_CLIENTS` em
  `client-uploads.js`); a legenda lê o nome do produto escrito na arte e cita só ele (`readArtProduct`/`productCaption` em
  `packshot.js`), Natal até 25/12 e Ano Novo de 26 a 31/12 pelo dia em que o post sai. Rota `/api/master/posts/recaption`
  refaz as legendas de um período. Biblioteca: fila com dia, hora e tipo de cada arte + "Preencher os dias" (pacote
  Adimax 2 posts + 1 story) + "já têm texto". Linha Qualidy nunca.

## Pendências abertas
- Depois do merge da repetição da Sheila (28/11): conferir às 21h15 se o post e o story de 30/11 em diante apareceram.
- Rodrigo: trocar o link da bio do @nexusai_system para flowarts.com.br/brinde (só pelo celular).
- Conferir 1 arte real com o fundo desfocado do post (o blur do Cloudflare Images não tem teste local).
- Antes de reconfigurar o webhook do Instagram na Meta: conferir o segredo `INSTAGRAM_WEBHOOK_VERIFY_TOKEN`.
- PRs antigos abertos (lista com `gh api repos/flowarts2027-art/SERVIDOR-NEXUS-2.0/pulls`): muitos são de outubro e
  podem estar velhos; perguntar ao Rodrigo antes de juntar.

## Onde está o resto (ler só quando a tarefa precisar)
- Regras fixas por assunto: os arquivos `REGRA_*.md`, `PADRAO_ARTES.md`, `REGRAS_ENVIO_ARTES.md`,
  `FORMATOS_POSTAGENS.md`, `MARKETING_POSICIONAMENTO.md`, `clientes/<id>/`.
- Histórico: `HANDOFF_CLAUDE.md` e `HANDOFF_CHATGPT.md` (só as entradas recentes) e `arquivo/` (tudo de antes).
- Arquivos grandes antigos (`PROJECT_STATE`, `ARCHITECTURE`, `DECISIONS`, `KNOWN_ISSUES`, `TEST_RESULTS`,
  `NEXT_ACTIONS`, `CHANGELOG`, `TASK_BOARD`): **não ler inteiros**. Procure o assunto com grep e abra só o trecho.

- Editor de Reels (10/12): página `/reels.html` (botão no Master). 5 modelos do HyperFrames em pé, com campos em português
  (`scripts/video/modelos-hyperframes/*/pt.json`; catálogo gerado em `cloudflare/src/reels-catalog.js` por `build_catalogo.py`).
  Gerar → `reels-editor-render.yml` (GitHub, grátis) → MP4 volta em `/api/internal/reels-editor/upload` → baixar no editor. Não publica.
  Sem modelos que imitam marca de outros (Spotify, ChatGPT, TikTok, Instagram, Slack) e sem logo do WhatsApp.
- Editor de Reels (10/12, tarde): abas no topo (Modelos / Editar / Meus vídeos), galeria em vídeo (roda ao passar o mouse,
  prévias em `public/reels-modelos/`), foto em todos os modelos (ração, pet, produto), 4 músicas próprias
  (`public/reels-musicas/`, feitas por `scripts/video/modelos-hyperframes/musicas/compor.py`) ou música enviada, e
  narração com a voz do Gemini (Algieba e mais 5; mesma GEMINI_API_KEY da Alice; rota `/api/master/reels-editor/voz`).
  Atalhos do Editor e da Biblioteca no topo do Início do Master. Plano B do ffmpeg no GitHub (pacote static-ffmpeg).
- Tela escura (10/12): botão 🌙 no topo do Master (e no Editor de Reels e na Biblioteca). `public/tema.js` inverte as cores da página e mantém fotos, vídeos e logos; a escolha fica no navegador. Editor de Reels fica com os 5 modelos (pedido do Rodrigo).
- Editor de Reels (10/12, 14h): 7 modelos. Novos, feitos do zero para ração/produto: **Vitrine da linha** (até 6 embalagens girando em 3D, foto vazia sai do giro) e **Produto em destaque** (embalagem, selo, 3 vantagens, botão). Campo de cor do cliente (#rrggbb). Embalagens oficiais da Adimax em alta (206, fundo transparente, sem Qualidy) na branch `banco-imagens-saida` (script `scripts/banco-imagens/baixar_adimax.py`).
- Banco de imagens (10/12, 15h): `public/banco/` + `public/banco/indice.json` (marca, linha, tipo, nome, arquivo). Adimax: 34 do Muse (1152x2048, fundo branco e 4 cenas com pet) + 205 embalagens oficiais do site (fundo transparente, sem Qualidy). No Editor de Reels, botão "Escolher do banco" em cada campo de foto; o Worker aceita `/banco/...` e troca pelo endereço do Nexus. Para acrescentar: pôr os arquivos em `public/banco/<marca>/...` e a linha no índice.

- 10/12/2026: Editor de Reels ganhou gerador automático por linha e botão "Enviar para o painel do cliente" (legenda automática, espera aprovação). Aguardando fotos HD dos pets do Muse.
- 10/12/2026 (tarde): Reels com pets por raça (fotos e vídeos), ingredientes reais da composição oficial da Adimax e modelo "Ingredientes da ração". PR aberto aguardando merge.
- 10/12/2026 (noite): Editor de Reels corrigido depois do teste do Rodrigo. O vídeo cresce até o tamanho da narração (não corta a voz). A narração dos benefícios é escrita sozinha pela composição oficial. Entram o benefício de cada ingrediente e a cena do pet comendo, sempre o mesmo cão da abertura. Embalagem maior e sem margem branca (rembg no GitHub). Fundo com a foto do pet desfocada. Voz da Microsoft (edge-tts, sem limite) como reserva do Gemini. Botão Gerar não duplica. PR `claude/reels-narracao-completa`.
- 11/12/2026: Reels com narração por cena (cada linha = uma cena; Vitrine com até 8 embalagens e Produto em destaque com 1 frase por vantagem, sincronizados com a voz). Vídeo do buldogue com pelo errado removido do banco. Master mostra a arte nos pedidos de correção. PR `claude/reels-cenas-e-correcoes`.

- **David (17/12/2026):** respostas que o webhook não termina a tempo são concluídas pelo cron de 1 minuto (`retryWhatsAppReplies`, coluna `reply_state`).

## Regras novas (01/01/2027)
- Legenda escrita por quem envia nunca é trocada. Só a automática (pronta do nicho, ou `legendaAutomatica=1`) vira a do produto da arte.
- Logo: canto liso é livre sem perguntar à IA (`flat-area.js`). Início do Master avisa cliente sem post e Instagram caído (`/api/master/avisos`).
