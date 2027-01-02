# HANDOFF_CLAUDE

Só as entradas recentes. Antes de 2026-11-17: `arquivo/HANDOFF_CLAUDE_ate-2026-11-17.md`. Resumo atual: `RESUMO.md`.
Escreva no FIM, 3 a 6 linhas por entrada.

## 18/11/2026 — Regra de imagens da Maskara (PR aberto, sem merge)
- Pedido do Rodrigo: o ChatGPT bloqueia imagens com arma nas campanhas da Maskara e os DOTs entregam imagens ruins.
- Criado `docs/nexus-memory/REGRA_IMAGENS_MASKARA.md` com o jeito certo de pedir (contexto legal, arma parada em mesa/bancada/maleta, nunca na mão, sem texto e sem logo), 3 modelos de pedido e o plano B sem arma. Aviso no `AGENTS.md`.
- A regra não desliga o filtro da OpenAI; só padroniza o pedido. Só documentação, sem código, sem deploy.
- Próximo passo: Rodrigo aprova o merge e manda o ChatGPT ler a regra.
- 18/11 (mesmo PR): auditoria dos DOTs. Causa da logo errada: o ChatGPT não tem carimbador de verdade; qualquer edição de imagem dele redesenha a logo. O carimbador real é o Nexus (`ja_tem_texto: false` no `nexus_enviar_arte`), mas ele usava só a identidade fixa do deploy (na Maskara, só o nome escrito) e ignorava a logo salva no Master.
- Correção em `cloudflare/src/mcp-server.js`: com `ja_tem_texto: false`, o conector lê a marca do cliente (`effectiveBrand`) e passa o `logoKey` do Master para `composeFramed`. Sem logo no Master ou com erro na leitura, mantém a identidade do deploy. Descrição do campo `ja_tem_texto` agora manda usar `false` e nunca pedir logo à IA. 3 testes novos em `art-frame.test.mjs`; suíte 1038 de 1038.
- Regras dos DOTs atualizadas: `DOTS_MARKETING_TRANSFERENCIA.md`, `SISTEMATICA_IMAGENS_CHATGPT.md`, `AGENTS.md` e `REGRA_IMAGENS_MASKARA.md` (Maya entrega foto limpa; Bento envia com `ja_tem_texto: false`; ninguém pede logo à IA).
- ATENÇÃO deploy: o PR mexe em `cloudflare/**`; o merge na `main` dispara `deploy-nexus-cloudflare.yml`.
- Próximo passo: depois do merge, o ChatGPT reler as regras e enviar 1 arte de teste da Maskara com `ja_tem_texto: false`; conferir no painel se a logo é a do Master.

## 18/11/2026 — logo com fundo próprio sem cartão branco (Claude, sessão na nuvem)
- Pedido do Rodrigo: a logo oficial da GILTEC (quadrado azul-escuro) aparecia no painel do cliente dentro de um cartão branco, que ele achou feio. Logo e cores das contas GILTEC, Quatree Dog e Adimax foram reenviadas pelo Master hoje (logo salva no Master, para o carimbador usar).
- Causa: `public/brand-editor.js` marcava a logo como "escura" (`logoDark`) e o painel (`client-lite.js`) põe logo escura num cartão branco.
- Correção: `isDarkLogo` devolve `false` quando a borda inteira da logo é opaca (logo com fundo próprio). Logos transparentes escuras continuam com cartão. Teste ajustado em `brand-editor.test.mjs`; suíte 1038 de 1038.
- O servidor só recalcula `logoDark` quando a logo muda: depois do deploy, reenviar a logo da GILTEC (Rose, Neto, Sheila) pelo Master.
- ATENÇÃO deploy: mexe em `public/**`; o merge na `main` dispara `deploy-nexus-cloudflare.yml`.

## 18/11/2026 (tarde) — Nexus não escreve mais texto; só cola a logo do Master (Claude, sessão na nuvem)
- Pedido do Rodrigo: arte da GILTEC chegou com texto e sem logo. Ele mandou tirar a regra de "só carimbar foto limpa" e parar de escrever texto no painel ("já teve muito erro de escrever por cima"). Texto, só no ChatGPT.
- `art-frame.js`: `NEXUS_WRITES_TEXT_ON_ARRIVAL = false`, nova `stampLogo` (cola só a logo do Master, sem cortar nem encolher a arte) e `logoPositionFor` (canto de cima à direita; Daniela Martins embaixo, no meio).
- `client-uploads.js`: toda imagem que chega (conector, Master, painel do cliente) ganha a logo do Master; sem logo salva, vai como veio; erro ao colar não trava o envio.
- `mcp-server.js`: o conector não monta mais moldura de texto; `ja_tem_texto` ficou só por compatibilidade (schema igual, para não quebrar o ChatGPT).
- `art-text-fix.js`: o agente que escrevia texto em post aberto fica parado pela mesma chave.
- Fora do escopo: substitutas geradas pelo próprio Nexus (`post-watcher.js`, "cliente nunca sem post") continuam como estavam.
- Testes: suíte inteira passando (1038).
- ATENÇÃO deploy: mexe em `cloudflare/**`; o merge dispara `deploy-nexus-cloudflare.yml`.
- Próximo passo: enviar a logo da Daniela Martins pelo Master; testar 1 arte da GILTEC e conferir a logo no painel antes de aprovar.
- 18/11 (16h30): carimbo da logo testado na GILTEC (funcionou). Rodrigo pediu logo com o dobro do tamanho sem cortar no post: `stampLogo` agora usa 20% da largura (story 22%; Daniela embaixo 30%) e margem de 5% (a grade 3:4 do perfil corta ~3% de cada lado). Suíte inteira passando. Merge dispara o deploy.
- 18/11 (17h20): na arte "Exaustores para obra" (GILTEC) a logo cobriu o título. Correção: `stampLogo` recorta cada canto e pergunta à IA grátis (mesmo modelo da checagem de texto) se há texto; usa o primeiro canto livre (cima-direita, cima-esquerda, baixo-direita, baixo-esquerda; Daniela começa embaixo no meio). Nenhum livre: a arte vai sem logo e o upload registra "sem-logo-canto-ocupado". Regra do canto livre também em `SISTEMATICA_IMAGENS_CHATGPT.md`. A arte dos exaustores já carimbada precisa ser reenviada pelo ChatGPT.
- 18/11 (17h30): Rodrigo não conseguia deixar o menu do painel da GILTEC amarelo (o "Cor do texto" era escurecido para dar leitura e virava marrom). Agora o menu usa a cor PURA (`colors.menu`), com letras pretas ou brancas (`colors.onMenu`); títulos e links continuam com a versão escurecida (`colors.text`). Editor do Master mostra e regrava a cor pura. Precisa salvar de novo a cor no Master para valer.
- 18/11 (18h): Rodrigo pediu para pausar só a GILTEC da Rose; a Sheila (`giltec-locacoes`) tinha entrado na pausa por engano. Tirada de `NEXUS_PAUSED_CLIENTS` (fica só `giltec`). Posts dela que perderam o horário foram reagendados pelo painel dela (rota `/api/portal/posts/:id/schedule`): posts de 13, 14, 15, 16 e 18/11 para 26 a 30/11 às 09:32; stories de 13, 14, 15, 16 e 18/11 para 23 a 27/11 às 17:37. Ficaram aprovados e agendados.

## 20/11/2026 — Moldura automática da Daniela Martins (Claude, sessão na nuvem)
- Pedido do Rodrigo: o ChatGPT demora, erra e repete imagem. As fotos da Daniela passam a vir do Gemini (Gem "FOTOS NEXUS", só foto, sem texto) e o painel dela aplica a identidade dela sozinho. Ele escolheu: o Nexus escreve os textos.
- `scripts/social/moldura_daniela.py` + `campanha/textos_daniela.json`: 9 textos de post (7 depilação, 2 sobrancelha) e 6 de story, todos vendendo a depilação com a Daniela. Camadas transparentes feitas no deploy (chamado por `molduras_upload.py`). Fontes OFL novas em `scripts/social/fonts` (Gelasio, Crimson Text itálico, Montserrat).
- `art-frame.js`: `PANEL_CLIENTS`, `hasPanel`, `pickPanel` (tema + contador no R2 `molduras-estado/<cliente>.json`), `isEyebrowPhoto`, `composePanel` (foto cobre a tela + moldura + logo do Master no centro da faixa de baixo; sem logo no Master, usa `public/brand/daniela-martins-logo.png`). `visionAsk` devolve null quando a IA falha.
- `client-uploads.js`: para a Daniela, foto sem texto ganha a moldura (`moldura-da-cliente`); com texto, só a logo como antes. Outros clientes não mudam (`NEXUS_WRITES_TEXT_ON_ARRIVAL` continua false).
- Testes: `test/art-panel.test.mjs` (6); suíte inteira 1046 de 1046.
- ATENÇÃO deploy: mexe em `cloudflare/**` e nos arquivos da moldura; o merge na `main` dispara `deploy-nexus-cloudflare.yml`.
- Próximo passo: depois do merge, subir 1 foto do Gemini no painel da Daniela e conferir a arte antes de aprovar.

## 20/11/2026 (tarde) — Botão "Enviar ao Nexus" (Gemini → Biblioteca) e correção da moldura da Daniela
- Rodrigo cancelou o ChatGPT; as fotos agora vêm do Gemini (Gem "FOTOS NEXUS", conta compartilhada). Sem API por enquanto (não pode pagar este mês).
- Teste de 20/11: das 16 fotos enviadas à Biblioteca da Daniela, as de post saíram SEM moldura: `artText` = "ja-tinha-texto" (a IA grátis disse que havia texto em foto limpa) e "sem-logo-erro". Os stories saíram com "moldura-da-cliente". E 5 posts viraram 1 carrossel (lote enviado junto).
- Correção: `addToLibrary` marca fotos com `origem=gemini` como `clean` e `single`; `planLibrary` nunca junta `single` em carrossel; `organizeLibrary` manda `fotoLimpa=1`; `createClientUpload` pula a pergunta "já tem texto?" quando `fotoLimpa=1`.
- Novo: `public/gemini.html` (página para arrastar o favorito "Enviar ao Nexus") e receptor em `public/biblioteca.js` (`/biblioteca?gemini=1`): o favorito pega as fotos da conversa do Gemini, deixa em 1080x1350 / 1080x1920 e manda por postMessage; o Rodrigo escolhe o cliente, desmarca o que não quer e envia.
- Testes: 1047 de 1047.
- ATENÇÃO deploy: mexe em `cloudflare/**` e `public/**`; o merge dispara o deploy.
- Próximo passo: depois do merge, testar com 1 foto da Daniela; depois reenviar as fotos de 23–25/11 da Daniela pelo botão (os posts atuais estão sem moldura e esperando aprovação).


## 2026-11-20 (11h) — Claude: moldura de painel para todos os clientes
- Pedido do Rodrigo: toda foto pura (Gemini) que sobe em qualquer painel ganha a moldura do cliente (cor, textos, logo), igual à Daniela.
- Feito: `scripts/social/moldura_clientes.py` + `scripts/social/campanha/textos_clientes.json` (Flow Arts, Nexus AI, Maskara, Quatree Dog, Adimax, GILTEC e vendedores, Gráfica Flash Color, Trevo Cosméticos). `hasPanel` deixou de ser só da Daniela; tema "geral" para os outros (`panelThemeFor`).
- Fora por falta de briefing: Luciana Carvalho, Sabor do Campo, Café Brisa, Meta Review.
- Testes: 1048/1048. Merge autorizado pelo Rodrigo nesta data.
- Também: 10 imagens velhas (29/10) presas na Biblioteca da Flow Arts foram tiradas a pedido dele.
- Próximo passo: conferir uma foto real subindo em outro cliente; atualizar o Gem FOTOS NEXUS com o tema de cada cliente.

## 2026-11-20 (19h30) — Claude: Biblioteca envia em lotes de 5
- Problema comprovado: em envios de 27 fotos (Adimax e Maskara), cerca de metade saiu sem moldura (`sem-moldura-erro`) e, na Maskara, 18 posts saíram repetidos (apagados à mão). As 23 artes sem moldura foram montadas no navegador e trocadas por `/biblioteca/trocar`.
- Correção: `public/biblioteca.js` manda as fotos em lotes de 5 (um pedido por lote, em sequência), no envio do Gemini e no envio comum. Botão travado contra clique duplo. Também saíram: frases novas da Maskara (aquisição legal e transferência de titularidade) e nova tentativa da moldura (PR 663); Biblioteca `?completar=AAAA-MM-DD` (PR 662).
- Gemini: habilidade "fotos-nexus" criada (cópia das regras do Gem FOTOS NEXUS); embalagens oficiais da Adimax anexadas ao Gem.
- Próximo passo: conferir o próximo envio grande; levar para o servidor o encaixe da foto no story (hoje feito à mão).

## 21/11/2026 — Claude: brinde "30 legendas prontas" (link da bio) + campanha da Flow Arts
- Contexto: auditoria do alcance. Flow Arts (25 seguidores) e Nexus AI quase sem alcance; Daniela Martins alcança 2 a 4% dos seguidores (normal). Rodrigo decidiu focar num brinde grátis no link da bio. O "Comente BRINDE" no direct fica para depois do app Live (hoje só testadores recebem o direct).
- Feito no Instagram (com OK dele): bio do @nexusai_system trocada (era de IPTV); nome "Nexus AI | Automação de Instagram" salvo na Central de Contas. O link (globalplay.fun) só muda pelo celular.
- Novo: `public/brinde.html` (flowarts.com.br/brinde): nome + WhatsApp + tipo de negócio → baixa `public/downloads/30-legendas-flowarts.pdf` na hora e mostra o botão do teste grátis no WhatsApp.
- `cloudflare/src/landing.js`: `/api/public/lead` aceita `oferta: "brinde"` (sem nome do negócio); vira contato MORNO no CRM da Flow Arts (`primeiro-teste:brinde:<whats>`, source_url `/brinde`, próxima ação em 24 h). `site-analytics.js` passa a contar visitas de `/brinde` (links pessoais `/brinde/...` continuam fora).
- PDF: fonte em `scripts/social/brinde/30-legendas.html`, gerar com `python3 scripts/social/brinde/gerar_pdf.py`.
- Campanha: Rodrigo quer as fotos feitas no Gemini (só foto, sem texto) e a moldura do Nexus com as frases. `textos_clientes.json` da Flow Arts agora tem 7 textos de feed e 3 de story do brinde; novo campo opcional `botao` troca o "COMENTE QUERO" (Flow Arts: "BAIXE GRÁTIS NA BIO"/"TOQUE NO LINK DA BIO"; os outros clientes não mudam). Um carrossel de teste (24/11 12h, feito por código) entrou no painel esperando aprovação: recusar.
- Testes: 1051/1051. ATENÇÃO: mexe em `cloudflare/**` e `public/**`; o merge dispara o deploy.
- Próximo passo: Rodrigo trocar o link da bio do @flowarts2026 para flowarts.com.br/brinde (só pelo celular) e aprovar a campanha; depois fazer o mesmo no Nexus AI.
- 21/11 (9h): fotos do brinde feitas no Gemini (conta zyclow171, Gem FOTOS NEXUS) e enviadas pela Biblioteca à Flow Arts; moldura nova aplicada. Rodrigo escolheu trocar as legendas e já aprovar: 7 posts, um por dia, 25/11 a 01/12 às 12h, com legendas do brinde (rota do painel /content, que aprova). Correção: `gift-cta-fix.js` não põe mais o "Comente QUERO" em posts com `source=client_manual` (legenda trocada à mão no painel). Teste novo `test/gift-cta-fix.test.mjs`; suíte 1052/1052.

## 26/11/2026 — Claude: skills do ECC adaptadas (só documentação, sem código)
- Pedido do Rodrigo: auditar o repositório github.com/affaan-m/ECC (MIT) e implantar o que serve para o Nexus, o CRM e o Nexus Movies.
- Feito: 7 skills em português em `.claude/skills/`: campanha-marketing, voz-da-marca, motor-de-conteudo, legendas-por-rede, inteligencia-de-leads, seguranca-agente-ia, auditoria-producao. Todas seguem as regras do AGENTS.md (logo só pelo Nexus, foto sem texto, lote de 7 dias, nada sai sem aprovação, nunca envio automático a estranhos). Crédito em `THIRD_PARTY_NOTICES.md`.
- NÃO instalado de propósito: hooks, workflows, agentes em massa e o coletor no GitHub Actions do ECC (gasto de limite e risco de nova suspensão).
- Não dispara deploy (não mexe em `cloudflare/**` nem `public/**`). Testes de código não mudam.
- Nexus Movies (repositório banner-do-dia): acesso negado nesta sessão; as skills de vídeo (Remotion, FFmpeg), instalador do Windows e design ficam pendentes para lá.
- Próximo passo: Rodrigo aprovar o PR; depois criar o `voz.md` do primeiro cliente com a skill voz-da-marca.

## 26/11/2026 (17h40) — Claude: campanha de 7 dias do Nexus AI (brinde), textos da moldura
- Rodrigo aprovou o ângulo "brinde grátis" (30 legendas prontas no link da bio + teste grátis de 7 dias) para o @nexusai_system, usando a skill campanha-marketing.
- Feito: `textos_clientes.json` do `nexus-ai` com 7 textos de feed e 3 de story do brinde (botão "BAIXE GRÁTIS NA BIO" / "TOQUE NO LINK DA BIO"); os 4+2 textos antigos saíram (ficam no histórico do git). Molduras conferidas localmente com `molduras_upload.py`.
- Correção: `textos_clientes.json` entrou nos caminhos do `deploy-nexus-cloudflare.yml` (antes, mudar só esse arquivo não refazia as molduras).
- Testes: 1052/1052. ATENÇÃO: o merge dispara o deploy.
- Fotos: serão feitas no Gemini (Gem FOTOS NEXUS), só foto, sem texto e sem logo; robôs fofos (Claude laranja, ChatGPT branco), tema azul, luz dourada; POST com o assunto à esquerda, STORY com o assunto em cima.
- Pendente: Rodrigo trocar o link da bio do @nexusai_system para flowarts.com.br/brinde (só pelo celular).

## 26/11/2026 (18h) — Claude: Nexus AI, moldura mais clara e fotos refeitas
- Rodrigo achou o painel azul-escuro (#031438) pesado e pediu algo mais clean: `nexus-ai` passa a painel #2f86e8 e destaque branco (opção B do teste). Só cor; textos do brinde iguais.
- Os 7 posts do brinde foram apagados do painel (robôs cortados pela moldura; 1 já aprovado, Rodrigo se arrependeu). Os 3 stories ficaram.
- Rodrigo não gostou dos robôs "de massinha"; mandou referência: robôs brancos brilhantes com visor preto e olhos de luz (azul ChatGPT, laranja Claude), neon, cena real. Fotos novas pedidas ao Gemini nesse estilo, com o assunto bem à esquerda.
- Lição: a Biblioteca do Master só funciona logada em painel.flowarts.com.br (o endereço workers.dev dá 401).

## 26/11/2026 (18h15) — Claude: regra "foto do post não fica embaixo do painel"
- Pedido do Rodrigo: regra no Nexus para ajustar o tamanho da foto e o painel da moldura nunca cobrir o assunto.
- Feito: `composePanel` (POST) põe a foto com 86% (`FEED_PHOTO_SCALE`) no canto de cima à esquerda, com a mesma foto desfocada (Cloudflare Images, blur 60) no fundo. Story não mudou. Vale para todos os clientes com moldura de painel (inclui Daniela).
- Gemini: pedir o assunto à esquerda, mas a foto cobrindo a imagem inteira. Pedir "medida em %" fez o Gemini devolver foto pequena com área branca.
- Testes: 1052/1052 (`art-panel.test.mjs` atualizado). O merge dispara o deploy. Falta conferir 1 arte real depois do deploy (o blur do Images não tem teste local).

## 26/11/2026 (18h50) — Claude: SEO, pesquisa de palavras e brinde aberto ao Google
- Search Console (conta flowarts2027, /u/1, 3 meses): 225 impressões, 3 cliques, quase só buscas pela marca ("flow artes", "flow arts"). Não serve para descobrir demanda.
- Google Trends (Brasil, 30 dias): "legendas para instagram" (29) > "automação instagram" (16); "postagem automática" e "resposta automática instagram" ~0. Em alta em entretenimento na semana: "blade runner 2099" (ideia para o Nexus Movies).
- Feito: /brinde liberado no robots.txt (downloads seguem bloqueados), entrou no sitemap, título/descrição/H1 com "legendas para Instagram", meta robots index e JSON-LD (WebPage + CreativeWork grátis). Teste novo `site-seo-brinde.test.mjs`.
- Próximo passo: depois do deploy, pedir a indexação de /brinde no Search Console; depois a página do Nexus Movies com o filme em alta da semana.

## 26/11/2026 (19h10) — Claude: página /nexus-movies no site da Flow Arts
- Pedido do Rodrigo: propaganda do Nexus Movies no site. Página nova `public/nexus-movies.html` (mesmo molde das páginas de serviço): o que é, o que faz, passo a passo (Escolher, Banner, Vídeo, Legenda), perguntas, botão "Testar grátis por 7 dias" para https://nexusmovies.pages.dev/. Sem preço (o crédito é configurável no painel) e sem imagem de filme (direito autoral).
- Entrou no sitemap, no `run_worker_first` e no rodapé da home e das 3 páginas de serviço. Teste novo `site-nexus-movies.test.mjs`; suíte 1057/1057.
- Pendente: vídeo de exemplo na página (precisa de um vídeo nosso, sem trailer de estúdio); pedir indexação depois do deploy.
- Nexus Movies (repo banner-do-dia): PR #33 — vídeo não sai mais mudo sem aviso ("O Guerreiro Banido" saiu sem faixa de som). O ajudante baixou o trailer do link com som no teste; a mensagem que o Rodrigo viu era "escolha o filme primeiro".

## 27/11/2026 (10h40) — Claude: correções de segurança da auditoria (skill auditoria-producao)
- Login do Master (`/api/auth/login`, `/master-login`, `/api/master/desktop-login`, `/api/master/access`): a trava por IP vem ANTES de conferir a senha. Antes, quem tentava adivinhar seguia tentando e entrava se acertasse, mesmo bloqueado. Com o D1 fora do ar, o login segue liberado.
- `/api/instagram-publishing-health` (consultava a Meta para cada cliente, sem login) e `/api/emergency-publisher-status` agora pedem a chave interna (Bearer) ou o login do Master. O `nexus-autofix.mjs` manda o Bearer quando tiver `NEXUS_SECRET_KEY`.
- `frameGuard` (`cloudflare/src/frame-guard.js`): toda resposta sai com `X-Frame-Options: DENY` e `frame-ancestors 'none'`.
- Webhook do Instagram: sem senha padrão no código; sem o segredo `INSTAGRAM_WEBHOOK_VERIFY_TOKEN` a verificação falha (antes de reconfigurar o webhook na Meta, conferir que o segredo existe na Cloudflare).
- Deploy: `deploy-nexus-cloudflare.yml` roda os testes do Worker antes de publicar.
- Testes: 1060/1060 (teste novo `auditoria-seguranca-20261127.test.mjs`).
- Próximo: PR de privacidade (tirar dados pessoais da memória pública) e PR da memória enxuta.
## 27/11/2026 (10h50) — Claude: privacidade da memória pública
- Tirados do repositório público dados pessoais de saúde e de situação financeira do Rodrigo (CLAUDE.md, .claude/agents/ceo.md, HANDOFF_CLAUDE.md, NEXT_ACTIONS.md e comentários de CSS). As regras de comunicação continuam (frases curtas, um passo por vez, letra grande).
- Regra: nunca gravar na memória do repositório saúde, dinheiro pessoal, família ou documentos do Rodrigo ou de clientes (ver BRIDGE_PROTOCOL).
- O histórico antigo do Git ainda guarda o texto; só deixar o repositório privado tira de vez.

## 27/11/2026 (11h15) — Claude: memória enxuta
- Novo `RESUMO.md` (~6 KB): estado atual, clientes, fluxo das artes, regras e pendências. É o único arquivo lido inteiro em toda sessão.
- AGENTS.md, CLAUDE.md e BRIDGE_PROTOCOL: em vez dos 11 arquivos grandes (~1 MB), ler o RESUMO e as últimas entradas dos handoffs; o resto só por grep.
- Handoffs antigos foram para `arquivo/` (Claude até 17/11, ChatGPT até 04/11). Nada foi apagado.
- Sem código, sem deploy (não mexe em `cloudflare/**` nem `public/**`).

## 27/11/2026 (18h40) — Claude: moldura e logo não somem quando a IA grátis falha
- Causa provável de 2 posts da Daniela sem moldura e sem logo (vistos no Instagram em 27/11): a IA grátis (checagem "já tem texto?") falhou; o Nexus contava como "já tem texto", pulava a moldura e depois via todos os cantos como "ocupados" (`no_free_corner`), indo a foto pura.
- Correção: `imageTextAnswer` devolve null quando a IA não responde; foto pura (todos menos GILTEC e Quatree, `TEXT_ART_CLIENTS_RE`) segue para a moldura; `stampLogo` usa o canto padrão quando a IA não responde (canto ocupado de verdade continua pulado). Relatório do upload ganha "ia-indisponivel".
- Testes: 1063/1063 (3 novos em `art-frame.test.mjs`).
- Próximo: trava de cota grátis do Workers AI (reservar parte dos 10.000 neurônios/dia para as checagens) e geração automática para os clientes (menos GILTEC), com biblioteca de embalagens reais da Adimax e da Quatree.

## 27/11/2026 (19h) — Claude: trava da cota grátis do Workers AI (imagens)
- Pedido do Rodrigo: "na Cloudflare não pode ser pago nada". Novo `cloudflare/src/ai-budget.js`: as imagens só usam até 5.500 dos 10.000 neurônios grátis do dia (variável `NEXUS_AI_IMAGE_NEURONS`, nunca acima de 70%); o resto fica para as checagens da moldura e legendas. Zera às 00:00 UTC (21h de Brasília).
- `cloudflareImage` reserva antes de chamar a IA; sem cota (ou erro 4006 da Cloudflare) devolve `cota_gratis_imagens` e não tenta o modelo reserva. Sem banco, não gera.
- Contagem pela tabela oficial: FLUX.2 klein 4B ~26 neurônios por pedaço de 512x512 (post 4:5 ~157, story ~209); schnell ~96.
- Testes: 1069/1069 (`ai-budget.test.mjs` novo).
- Próximo: geração automática para os clientes (menos GILTEC) usando essa cota, com embalagens reais da Adimax e da Quatree; conferir se a conta da Cloudflare está no plano grátis do Workers.

## 27/11/2026 (19h15) — Claude: teste real da geração grátis + foto sempre à esquerda
- Teste real (Master, Flow Arts): `/api/master/foto` gerou 1 foto em 14 s (FLUX.2 klein 4B, com a cota nova); upload com `fotoLimpa=1` montou a moldura e a logo (`moldura-da-cliente`). Erro achado: a IA pôs a pessoa à direita e o painel a cobriu. Post de teste (20/12) recusado; "Gerar imagem por IA sozinho" da Flow Arts ligado só durante o teste e desligado de novo.
- Medidas das molduras (todas iguais, geradas com `moldura_clientes.py`/`moldura_daniela.py`): post: painel a partir de 43% da arte = 50% da foto (foto a 86%); faixa da logo abaixo da foto; story: painel a partir de 40,4%.
- Novo `photo-zone.js`: regra de composição na frente de todo pedido ao `cloudflareImage` (post: 45% da esquerda; story: 37% de cima) e conferência do lado pela IA grátis com espelhamento do post se a pessoa sair à direita. `COMMON_RULES` não manda mais centralizar.
- Testes: 1074/1074 (`photo-zone.test.mjs`).
- Próximo: liberar a geração automática para os clientes (menos GILTEC) e a biblioteca de embalagens reais da Adimax e da Quatree.

## 27/11/2026 (19h30) — Claude: moldura nova sem painel (aprovada na prévia do Rodrigo)
- Rodrigo achou o painel largo demais (cobria a foto; no story só aparecia o rosto). Prévia aprovada: texto direto na foto com sombra suave, botão centralizado embaixo, tarja fininha na cor do cliente com a logo (Nexus AI azul clarinho `faixa: #D6ECFF`; Daniela verde-oliva #746E44).
- `moldura_daniela.py` (camadas de todos os clientes): `feed()`/`story()` novos; logo na tarja (feed centro 1302, story 1850). `composePanel`: foto do post cobre a arte (`FEED_PHOTO_SCALE = 1`).
- `photo-zone.js`: post com a pessoa nos 45% da esquerda e o alto à direita livre; story com a pessoa nos 60% de cima. Checagem de defeito (pessoa repetida, pernas trocadas, emenda) gera de novo uma vez.
- Testes: 1075/1075. Próximo: teste real depois do deploy; geração automática para os clientes (menos GILTEC); biblioteca de embalagens Adimax/Quatree.

## 27/11/2026 (19h45) — Claude: conferência de defeitos por partes
- Pedido do Rodrigo: fiscalizar erros da IA (ex.: pernas trocadas da Daniela) e refazer. `photo-zone.js`: 4 perguntas simples (pessoa repetida, pernas, mãos, emenda); `cloudflareImage` gera de novo até 2 vezes e fica com a de menos defeitos (`defeitos` no retorno). A conferência sai da cota das imagens (120 neurônios).
- Rota nova só do Master: `POST /api/master/conferir-foto` (campo `image`), não salva nada; para testar se a IA pega os defeitos.
- Testes: 1077/1077. Próximo: passar as 2 fotos da Daniela com pernas trocadas pela rota e ver se a IA acerta.

## 27/11/2026 (20h40) — Claude: geração automática para 4 clientes (cenas seguras)
- Pedido do Rodrigo: foto automática para todos menos GILTEC; Adimax e Quatree depois, com embalagens reais. Teste de 27/11: a IA de visão grátis NÃO pegou pernas misturadas (duas amigas no sofá) — por isso as cenas evitam o que a IA erra.
- `client-photo-plans.js`: plano 2 posts (09h e 18h) + 2 stories (12h e 20h) para `primeiro-teste`, `nexus-ai`, `daniela-martins`, `maskara-assessoria`; cenas seguras (uma pessoa, close ou meio corpo, sem pernas cruzadas); Daniela só epilação; Maskara pela REGRA_IMAGENS_MASKARA; legendas por cliente (brinde só Flow Arts/Nexus AI).
- `runGeminiDaily`: 21h–23h faz o dia seguinte; 6h–8h completa hoje. Envio com `fotoLimpa=1` (moldura do painel) e aprovação do cliente. `GEMINI_DAILY_CLIENTS` ligado no wrangler.
- Daniela continua na lista de bloqueio dos outros caminhos (podem publicar sem aprovação); só a campanha nova a libera.
- Testes: 1078/1078. Próximo: conferir a primeira rodada (hoje 21h) e a biblioteca de embalagens da Adimax e da Quatree.

## 27/11/2026 (20h50) — Claude: Sabor do Campo na geração automática
- Pedido do Rodrigo: entram Sabor do Campo, Adimax e Quatree; GILTEC só repete artes já postadas.
- Sabor do Campo (Elaine, empadas de frango, carne seca e camarão, encomenda pelo WhatsApp da bio): briefing novo em `textos_clientes.json` (verde #2e7d32 e amarelo #f5b400) e plano de fotos de comida em `client-photo-plans.js` (quase sem pessoas). Entrou em `GEMINI_DAILY_CLIENTS`.
- Cota das imagens subiu para 7.000 neurônios/dia (`NEXUS_AI_IMAGE_NEURONS`; teto 70%), porque 5 clientes x 4 peças com conferência passam de 5.500. Uploads com `fotoLimpa` quase não usam a IA.
- Próximo: biblioteca de embalagens (Adimax, Quatree) e repetição das artes postadas da GILTEC (Sheila).

## 27/11/2026 (21h) — Claude: Adimax e Quatree com embalagens reais
- Catálogos 2026 recebidos do Rodrigo no chat (PDFs não estão no repositório). Embalagens com fundo transparente extraídas por `pdfimages` e filtradas (forma de saco): Adimax 56 produtos (1 por página, Qualidy não existe no catálogo e é bloqueada no código), Quatree 40 (Life, Select, Gourmet, Premium, Hot Dog, Hot Cat). Supreme da Quatree não saiu do PDF: buscar no site oficial (autorizado pelo Rodrigo).
- `public/catalogo/catalogo.json` + WebP; `packshot.js` escolhe o produto do dia, cola a embalagem (post: direita entre título e botão; story: meio) e não aumenta foto pequena mais que 2x.
- `client-photo-plans.js`: cenas de pet com {PET} trocado por cão ou gato conforme o produto; legendas de venda (Quatree para lojista; Adimax pelo Eduardo). Os dois entraram em `GEMINI_DAILY_CLIENTS`.
- Testes: 1080/1080. Próximo: conferir as artes reais; Supreme; repetição das artes da GILTEC (Sheila).
- 21h10 (mesmo PR): prévia real reprovou o story (cão no meio, coberto pela embalagem). Agora a embalagem é menor e fica à direita (story: canto de baixo à direita, acima do texto; post: encostada à direita) e as cenas de pet põem o bicho à ESQUERDA. A IA escreveu letras na parede: nova pergunta "letras" na conferência de defeitos e regra "parede lisa, sem quadros, placas ou letras".

## 27/11/2026 (21h20) — Claude: Quatree Supreme Natural pelo site oficial
- No PDF, as páginas da Supreme são fotos inteiras (saco em cima da mesa): não dá para recortar. No site oficial (quatreepet.com.br/cao/nova-supreme e /gato/nova-supreme) há 15 embalagens com fundo transparente (10 cães, 5 gatos), todas no mesmo molde 1800x1800.
- `catalogo.json`: 15 itens com `url` do CDN do site já recortada (crop 428,132,944,1618 → 472x809). `packshot.js` busca pela url (cache de 7 dias) quando não há `arquivo`.
- Testes: 1081/1081. Próximo: GILTEC da Sheila repetindo artes postadas.

## 27/11/2026 (21h30) — Claude: foto da IA fora da aprovação por silêncio
- Achado: a campanha automática subia pelo `masterUpload` com `createdBy: master`, e a aprovação por silêncio (03/11, só para post mandado pelo Rodrigo) publicaria as fotos da IA sozinhas 1 hora antes. A regra dela já exclui post criado por IA.
- Correção: o form da campanha manda `origem=agente-ia`; o `masterUpload` grava `createdBy: agente-ia` e `source: agente:foto-ia`, sempre pendente. A SQL do silêncio continua só `master`/`mcp`.
- As artes geradas na rodada de 27/11 às 21h (antes do deploy) ficaram com `createdBy: master`: revisar e decidir na auditoria das 21h45.
- Testes: 1082/1082.

## 28/11/2026 (14h10) — Claude: aviso de arte no WhatsApp para todos (menos Flow Arts e Nexus AI)
- Conferido em produção: o aviso (`client-approval-notify.js`) está ligado desde 16/11; o Adimax recebeu 5 avisos, 4 voltaram com o erro 130497 da Meta (conta impedida de mandar mensagem no país). Desde 26/11 os envios saem; hoje não havia arte pendente.
- Pedido do Rodrigo: avisar todos os clientes, menos Flow Arts e Nexus AI (são dele). `SKIP_CLIENTS` = primeiro-teste, nexus-ai, demo-cafe; a Maskara volta a receber.
- `/api/clients` passa a mostrar `hasWhatsapp` (só sim/não, nunca o número) para conferir quem está sem número.
- Testes: 1082/1082. Próximo: depois do merge, ver quem está com `hasWhatsapp: false` e pedir o número ao Rodrigo.
## 28/11/2026 (14h) — Claude: GILTEC da Sheila repete as artes já publicadas
- Achado: não existia nenhum caminho repetindo as artes da Sheila. A agenda dela era o resto de lotes enviados pelo conector em 12/11 e 18/11 (último story 28/11, último post 01/12). O post de 29/11 tinha a mesma legenda do de 28/11, e o Publisher ia barrar (duplicate_caption_blocked).
- Novo `cloudflare/src/repeat-arts.js` (cron de 15 min, `REPEAT_ART_CLIENTS = giltec-locacoes`): se o dia não tem post/story, copia no R2 a arte publicada usada há mais tempo (mínimo 5 dias), mesmo horário (09:32 / 17:37), aprovada, `createdBy: agente-repete`, `repeatOf`, sem moldura nem logo de novo; legenda nova do nicho. Post já agendado com legenda já publicada ganha legenda nova.
- Testes: 1090/1090 (8 novos em `test/repeat-arts.test.mjs`). Próximo: depois do merge, conferir a agenda da Sheila às 21h15.

## 02/12/2026 (7h30) — Claude: direct do QUERO não responde (diagnóstico)
- Produção (status do Master): Flow Arts — 2 comentários "Quero" em 01/12 falharam 2x com "The comment is invalid for a private reply"; último direct que saiu foi em 15/10. Nexus AI — resposta automática nunca foi ligada no painel (nenhum registro). Os avisos de mensagens da Meta chegam; aviso de comentário não chegou desde 01/12 09h22.
- Defeito achado: `ig-send.js` só guardava o erro do caminho de reserva (`{id}/messages`), escondendo o erro real do `me/messages`. Agora guarda os dois, com código/subcódigo da Meta.
- Testes: 1091/1091. Próximo: depois do merge, o Rodrigo comenta QUERO num post novo da Flow Arts e eu leio o erro completo em `/api/master/clients/primeiro-teste/autoreply-status`.

## 02/12/2026 (7h35) — Claude: foto do Gemini da Quatree/Adimax ganha a embalagem real
- Pedido: campanha de 7 dias da 4Dog com fotos feitas no Gemini pelo navegador (não pela API), tema de Natal.
- Antes, a embalagem real (packshot.js) só entrava nas fotos da API. Agora, foto limpa (fotoLimpa=1) de quatree-dog/adimax que chega pela Biblioteca ganha a embalagem do catálogo do mesmo bicho (a IA grátis só diz se é gato), girando os produtos; depois vem a moldura e a logo.
- Pedir ao Gemini: pet à esquerda e espaço vazio embaixo à direita (onde entra o saco). Testes 1094/1094.

## 02/12/2026 (8h10) — Claude: 4Dog — 20 fotos de Natal no painel + legenda com o produto
- 20 fotos de Natal feitas no Gemini (conta Plus; parou no limite curto, volta às 9h39) subiram pela Biblioteca para quatree-dog: 10 posts + 10 stories de 02/12 a 05/12, todos com a embalagem real certa (gato→ração de gato). Conferidas uma a uma: 1080x1350 e 1080x1920, nenhum texto cortado.
- As legendas da IA saíram genéricas (falavam da raça). Agora, com embalagem colada, a legenda cita o nome exato do produto e o Natal em dezembro (`packshotCaption`); rota nova `/api/master/posts/caption` troca só a legenda de post não publicado. Testes 1095/1095.
- Próximo: após o merge, trocar as legendas dos 10 posts já enviados; 8 fotos (dias 6 e 7) depois das 9h39; investigar a conta @flowarts2026 (direct recusado #100/2534025, Nexus AI funciona).

## 02/12/2026 (15h) — Claude: GILTEC (Sheila) — Natal até 25/12
- Pedido: campanha de Natal para `giltec-locacoes` de 03/12 a 25/12, **2 posts + 1 story por dia** (69 fotos). Agenda dela estava vazia nesse período.
- Catálogo oficial (25 equipamentos) registrado em `CAMPANHA_GILTEC.md`; um equipamento diferente por peça.
- Moldura: textos com `"tema": "natal"` na GILTEC (`textos_clientes.json`: 4 feed + 2 story). `panelThemeFor` usa "natal" de 1º a 25/12 (Brasília) para quem tem esses textos (Sheila, Rose e Neto); depois volta ao "geral". Testes 1096/1096.
- Próximo: Rodrigo aprova os textos e faz o merge (publica o Nexus); depois fotos limpas no Gemini (equipamento à esquerda, cenário de Natal) e envio pela Biblioteca com fotoLimpa=1, esperando aprovação.

## 02/12/2026 (15h40) — Claude: Sheila — Natal com artes do catálogo e fim da repetição
- Rodrigo escolheu usar as artes do catálogo GILTEC (25 equipamentos) e só mudar o tema para Natal no Gemini (conta zyclow171), em vez de fotos novas. A IA apaga a logo da arte; o Nexus cola a logo oficial do Master ao subir (`jaTemTexto=1`). Legendas de Natal escritas por equipamento.
- Subido pelo Master (`/api/master/upload`, aprovação do cliente): 03/12 a 08/12 conferidos um a um (3 por dia: 09:32 e 12:32 post, 17:37 story). 09 a 25/12 rodando no navegador quando este registro foi feito — conferir no painel. O dia 08 subiu 2 vezes por erro meu; as 3 cópias foram apagadas.
- Pedido: Sheila sai da repetição de artes (`REPEAT_ART_CLIENTS` = só sabor-do-campo). Teste ajustado.

## 02/12/2026 (20h) — Claude: Adimax — arte com texto fica como veio + legenda do produto da arte + dia/hora na Biblioteca
- Pedido: artes da Adimax feitas no Gemini já chegam com texto; não podem ganhar moldura/embalagem, só a logo. Legenda tem que falar da ração escrita na arte (subtítulo). Escolher dia e hora de cada arte na Biblioteca. Pacote 2 posts + 1 story/dia; Natal até 25/12, Ano Novo 26–31/12.
- Código: `TEXT_FIRST_CLIENTS` (adimax) ignora "foto limpa" e pergunta à IA se tem texto (IA fora = texto); `readArtProduct` lê o nome (IA grátis, 1024 px) e acha no catálogo (`matchCatalogProduct`); `adimaxCaption`/`productCaption` pela data do post. Rota `POST /api/master/posts/recaption {clientId, from, to, dryRun}`. Biblioteca: fila com tipo/dia/hora por arte, "Preencher os dias" e "já têm texto" (`agenda` + `jaTemTexto` → `fixed`/`withText` em `art-library.js`).
- Testes 1104/1104. Próximo: depois do merge, rodar o recaption da Adimax de 03 a 10/12 (dryRun primeiro, conferir arte por arte) e seguir as 64 artes de 10 a 31/12 no Gemini.


## 2026-12-09 — Muse no marketing; Nexus AI fora das fotos automáticas
- Rodrigo: Claude fica com todo o código; o Muse (muse.ai) fica só com o marketing. Regras em `MUSE_PROTOCOLO.md`; aviso no `AGENTS.md` e no `BRIDGE_PROTOCOL.md`.
- `nexus-ai` saiu de `GEMINI_DAILY_CLIENTS` (cloudflare/wrangler.jsonc): o Nexus parava de lado o foco no CRM gerando todo dia posts genéricos de automação. Vale depois do deploy do merge.
- Resposta automática do @nexusai_system: palavras QUERO e COBRA; direct do Nexus CRM com teste grátis de 3 dias (mudado no painel, sem código).
- Conector: envio de Reels (`nexus_enviar_arte`, formato reels com video_url) falhou 2x com erro genérico; investigar. O Reels do CRM subiu pelo painel (Muse), 09/12 18:30.

- 09/12: molde de Reels salvo em `scripts/video/reel-nexus-crm/` (Muse entrega voz, música e clipes; Claude troca textos e renderiza).

- 09/12: fábrica de Reels em modo econômico (`fabrica.py` + `engine.html` lendo `cenas.json`); pedido padrão do Muse no `MUSE_PROTOCOLO.md`. Muse sobe só pelo Master. Código do Nexus CRM (`nexus-crm/`) não está na main, só em branches `claude/crm-*`: organizar.

### 2026-12-09 (tarde) — Reels clínica + Reels sem marca
- Reels clínica montado com as peças do Muse (voz_3), abertura trocada para sala de espera lotada; aprovado pelo Rodrigo; vídeo em `artes/nexus-crm-reel-20261209` (nexus-crm-reel-clinica.mp4), sugerido 12/12 19:20 via Master.
- Rodrigo pediu: próximos Reels sem logo e sem propaganda do Nexus, para gerar curiosidade. Motor (`engine.html`) sem logo na cena `logo` (vira frase) e no CTA; celular sem "pelo Nexus". Regra em `MUSE_PROTOCOLO.md`. Teste de render ok.
- Próximo: Muse subir o da clínica após "pode enviar"; próximos Reels já sem marca.

## 10/12/2026 — Claude: teste de modelo de Reels do HyperFrames
- Pedido: editor de Reels no painel com modelos do HyperFrames (460 peças, licença livre; 183 peças pequenas com campos, só 15 vídeos em pé). Rodrigo pediu antes um modelo só para aprovar.
- Branch `claude/modelo-reels-hyperframes`: peça `notification-cascade` em `scripts/video/modelos-hyperframes/` (textos fixos em português), `render_modelo.py` (faz o papel do runtime: textos, cenas e timeline GSAP quadro a quadro) e workflow `modelo-reels-teste.yml` (render no GitHub; o MP4 fica na branch `modelo-reels-saida`). Render ok: 1080x1920, 14 s. Sem PR, nada no ar.
- Próximo: se o Rodrigo aprovar, montar a tela do editor no Master usando os campos `variables` de cada peça.
- (10/12, 9h) Rodrigo aprovou o modelo de notificações e pediu os outros no painel. Feito: 5 modelos com campos (notificações, bloco de notas, compartilhar com fotos, pergunta e resposta, conversa), página `/reels.html`, rotas `/api/master/reels-editor/*` (login do Master), retorno do GitHub com token de uso único, `reels-editor-render.yml`. Os 5 renderizados e conferidos no GitHub (teclado e textos fixos em português, crédito do HyperFrames escondido). Testes 1110/1110 + 6 novos.
- Pedido recusado: símbolo oficial do WhatsApp nas notificações (marca da Meta; regra dos Reels sem logo Meta/WhatsApp).
- Próximo: depois do merge (publica o Nexus), gerar um vídeo pelo editor para provar o caminho de ponta a ponta; depois as 183 peças pequenas num editor por cenas.
- (10/12, 9h) Pedidos do Rodrigo no editor: abas no topo, escolher modelo pelo vídeo (passar o mouse), campo de foto em todos (Adimax/Quatree com ração e cães), música e voz. Voz pelo Gemini no Worker (o MoneyPrinterTurbo do PC usa a mesma voz, mas o painel não alcança o PC). Duração fixa por modelo (7 a 26 s). Render conferido no GitHub com foto do catálogo e música. Testes do editor 11/11.
- O apt do GitHub falhou 2x ao instalar o ffmpeg: o workflow agora usa static-ffmpeg como plano B.
- (10/12, 9h40) Rodrigo pediu tela escura no Master e manter só os 5 modelos do editor. Feito `public/tema.js` (botão no topo do Master, nas abas do editor e flutuante na Biblioteca); conferido em tela. Testes ok.
- (10/12, 14h45) Rodrigo aprovou os testes ("muito bom") dos modelos Vitrine da linha e Produto em destaque, feitos com embalagens oficiais Fresh Meat. Modelos próprios no padrão HyperFrames, tipo de campo `cor` no catálogo, Worker e editor. Testes 1117/1117. Muse gerando embalagens 1152x2048 da Fórmula Natural (letras pequenas podem sair erradas; as oficiais do site são fiéis).
- (10/12, 15h) Rodrigo mandou 2 zips do Muse (o 2º repetia o 1º) e pediu para subir. Criado o Banco de imagens no Editor de Reels com Adimax (Muse + oficiais). Próximo: Quatree Dog e mais imagens do Muse quando ele mandar.

## 2026-12-10 — Editor de Reels: linha inteira, cliente, raça, gerador automático e envio ao cliente (Claude)
- Vitrine da linha com até 20 embalagens e cão/gato atrás de cada uma; botão "Encher com a linha inteira"; seletor de cliente (Adimax, Quatree, Flow Arts) com textos do nicho; pet só entra se for da mesma raça da embalagem.
- Aba "⚡ Gerar automático": escolhe linha + cães/gatos + quantidade e o Nexus monta vários Reels diferentes (modelo, embalagens, texto, cor, música).
- Botão "Enviar para o painel do cliente" em cada vídeo pronto: usa o envio do Master (legenda pronta do nicho + chamada do vídeo; espera aprovação do cliente, que escolhe o dia). O GitHub agora devolve uma capa (.jpg) junto do vídeo; vídeos antigos sem capa pedem para gerar de novo.
- Banco: +90 imagens Muse da Fórmula Natural, bordas cortadas, raças marcadas. Testes 1123/1123. Falta: fotos HD dos pets do Muse e imagens da Quatree.

## 2026-12-10 — Reels: vídeo curto de pet no lugar da foto (Claude)
- PR #735 (gerador automático, envio ao cliente, 96 embalagens Origens/Magnus) teve merge do Rodrigo.
- Branch `claude/reels-video-pet`: campo de foto aceita vídeo do banco (.mp4/.webm em /banco/); o render tira os quadros com ffmpeg e troca a foto a cada quadro, em loop; tela mostra miniatura em vídeo. Teste local OK (vídeo sintético). Testes 1124/1124.
- Próximo: Rodrigo pediu ao Muse vídeos de pets comendo (um por raça, 9:16, 4–6 s, sem som/marca). Quando chegarem, entram em public/banco/pets/videos com raça marcada; depois abrir o PR.

## 2026-12-10 (tarde) — Reels: pets por raça, vídeos, ingredientes reais e "Ingredientes da ração" (Claude)
- Banco: 63 fotos de pets (21 raças, 3 poses), vídeos Muse "comendo" (6) e "abertura" (6), 14 vídeos de ingredientes. Pet com porte (pequeno/grande).
- Composição oficial das 205 rações Adimax (sem Qualidy) lida do site (scripts/banco-imagens/composicao_adimax.py, rodado no GitHub) em public/banco/composicao.json; 392 embalagens ligadas.
- Produto em destaque: tópicos e selo vêm da composição (proteína real, categoria certa); padrões sem promessa falsa. Pet sempre na metade de cima, embalagem embaixo (cara nunca coberta). Vídeo "comendo" não vai de fundo.
- Modelo novo "Ingredientes da ração": pet abre → ingredientes que estão na composição (aves vira "Aves", não "Frango") com molécula e vitaminas → embalagem. Gerador: 1 vídeo em 8 para o cliente final.
- Render: campo de foto aceita vídeo (quadros pelo ffmpeg). Testes 1125/1125. Teste visual local com GSAP simplificado; render real só depois do merge.

## 2026-12-10 (fim da tarde) — Editor amarrado à ração + molécula em vídeo (Claude)
- PR #736 com merge; render real do "Ingredientes da ração" (Pit Bull) conferido: OK no GitHub (13,5 s).
- Branch `claude/ingredientes-amarrados`: no editor manual a embalagem vem primeiro; ingredientes, vitaminas, selo, pet e molécula se preenchem pela composição oficial; banco dos ingredientes/moléculas mostra só os daquela ração; nomes travados.
- Molécula desenhada saiu; o modelo recebe vídeo de molécula (Muse, fundo preto, mix-blend screen), escolhido entre os nutrientes da ração. Aguardando os vídeos do Muse para abrir o PR.
- Regra do Rodrigo (10/12/2026): cada cliente vê só os modelos liberados para ele (`modelosLiberados` em public/reels-clientes.json). Adimax/Eduardo e Quatree: os 3 modelos de ração (Ingredientes da ração, Vitrine da linha, Produto em destaque); os outros 5 (celular, notificações, notas, perguntas, compartilhar) ficam para outros clientes e vão sendo liberados aos poucos. Cliente sem a lista vê todos.
- Quatree Dog (4dog): mesmos 3 modelos de ração, público = tutor. FALTA: embalagens da Quatree no banco (há packshots em public/catalogo/quatree) e ler a composição oficial (quatreepet.com.br) — Rodrigo vai trocar rações e marca depois. Pet sempre automático pela raça da embalagem.
- Quatree no banco (10/12/2026): 55 embalagens (2 imagens erradas do zip ficaram fora: select-adultos-salmao e select-castrados-frango eram fotos de gato/pug), 6 vídeos de ingredientes próprios (campo `dona`), raças marcadas pela foto da embalagem. Composição: 35 produtos pelo site (scripts/banco-imagens/composicao_quatree.py, leitura lenta por causa do 429) + 12 Supreme pelo Catálogo Quatree 2026 (PDF enviado pelo Rodrigo, págs. 14–21). Sem dados: 6 sachês Supreme e 2 Nuggets. Raças das embalagens que faltam no banco: Shiba, Bulldog Inglês, Beagle, Bull Terrier, Pastor Alemão, Schnauzer.
- Moléculas (10/12/2026): 6 vídeos do Muse (glicosamina, L-carnitina, Ômega 3, vitaminas A, D3, E) recortados pelo tamanho real e em public/banco/moleculas. No "Ingredientes da ração" cada ingrediente tem a sua molécula (de um nutriente da ração), menor, com o nome logo abaixo; a fileira de nomes do rodapé saiu (pedido do Rodrigo).

## 2026-12-10 (noite) — Editor de Reels: narração completa e correções do teste (Claude)
- Teste real no painel: modelo de 11–13 s cortava a narração de 43 s; o limite grátis da voz do Gemini acabou; a embalagem do Muse (.jpg) aparecia com margem branca; a abertura e o pet comendo eram cães diferentes; o Gerar criou 2 pedidos; a prévia não mostrava as escolhas; o banco da embalagem misturava pets.
- Branch `claude/reels-narracao-completa`: o workflow faz/baixa a voz ANTES do vídeo e passa `duracaoAlvo` (voz + 2,1 s). "Ingredientes da ração" e "Produto em destaque" distribuem o tempo; outro modelo fica em câmera lenta (até 2x). Novos campos: `beneficio1..3`, `fotoComendo`, `fraseComendo`. A narração é escrita sozinha pela composição oficial (ingredientes, nutrientes, proteína; petisco não diz "nutrição completa"). Vozes `ms:` (edge-tts no GitHub) e troca automática quando o Gemini dá 429. `tirar_fundo.py` usa o rembg nos .jpg do banco e corta a sobra transparente. Mesmo cão: escolhe o vídeo comendo primeiro e a abertura da mesma raça.
- Testes 1128/1128. Render local (Chromium + GSAP mínimo de teste): ingredientes 42,1 s e produto 30 s, conferidos. O rembg e o edge-tts não rodaram aqui (sem rede): conferir no 1º render real depois do merge.
- Próximo: merge do Rodrigo; depois, gerar 1 vídeo de cada modelo pelo painel e conferir a voz Microsoft e a embalagem do Muse sem fundo.
- (10/12, 19h30) Depois do merge do #738 (deploy ok): vídeo real de "Ingredientes da ração" pelo painel (Origens Shih Tzu, voz Gemini de 44,6 s) saiu com 46,7 s, mesmo Shih Tzu na abertura e comendo, nomes e benefícios certos. A voz Microsoft falhou: edge-tts 7.0.2 levou 403 da Microsoft. O tirar_fundo levou 403 do Cloudflare (download sem User-Agent), e a embalagem ficou a original. Branch `claude/reels-voz-ms-fundo`: edge-tts sempre na versão mais nova, User-Agent no download e fala das articulações com todos os nutrientes da composição. Falta o merge do Rodrigo e testar de novo a voz Microsoft e a embalagem do Muse.
- (10/12, 21h) PR #739 com merge (feito pelo Claude, com o OK do Rodrigo); teste direto no GitHub: voz Microsoft (12,6 s) e rembg na embalagem do Muse funcionaram. O Rodrigo achou ruim a voz "Antonio", que entrou como reserva. Branch `claude/reels-painel-curto`: a Antonio saiu (reserva = Macerio/Thalita Multilingual); várias chaves do Gemini em `GEMINI_TTS_KEYS` (secret do Worker, separadas por vírgula), e no 429 o Nexus passa para a próxima; botão "Excluir vídeo" (rota `/excluir`, apaga o MP4 e a capa do R2); página curta (campos automáticos dentro de "Ver detalhes"); "Carne ovina" passou a "Carne de cordeiro". Falta: o merge e o Rodrigo criar as chaves e salvar o secret.
- (10/12, 22h) Limite grátis da voz do Gemini: uns 10 pedidos por dia, que reiniciam às 5h de Brasília. Teste de clonagem (ramo `teste/clone-voz`; ficou no GitHub, pode ser apagado): Chatterbox Multilingual na CPU do GitHub, com 18 s da Algieba, fez 45 s de voz em uns 3 min. O Rodrigo aprovou ("ficou ótimo"). Branch `claude/reels-voz-clonada` (junta o #741): a voz `clone:algieba` vira a principal e a padrão do editor, sem limite. Ela é feita no workflow com Python 3.11 + chatterbox-tts e a referência `scripts/video/vozes/algieba-ref.mp3`; se a clonagem falhar, vai a Macerio. O gerador automático usa só a voz clonada. O limite do Gemini passa para a clonada. Chave recusada (401/403/400) pula para a próxima. Não usar várias contas Google para somar a cota (regras do Gemini).
- (10/12, 22h10) Branch `claude/reels-vitrine-longa`: a "Vitrine da linha" cresce com a narração (`duracaoAlvo`: cada embalagem fica mais tempo na frente) e ganha narração automática da linha (`narracaoLinha`: uma frase por embalagem com os ingredientes, mais ômega e vitaminas, e o CTA). O CTA vem de `cliente.cta` quando existe (Quatree: pede o preço). No banco de imagens, linha, tipo e espécie mostram só a marca do cliente (antes misturava Adimax e Quatree). Render local da vitrine com 38 s ok (GSAP de teste).
- (10/12, 22h15) Problema de cache: o `reels.html` carregava `/reels.js?v=19` desde antes do #738, e o navegador do Rodrigo usava a cópia antiga do editor (vídeo saiu sem narração e sem música; o banco ainda misturava as marcas). Branch `claude/reels-cache-e-sem-voz`: `?v=20261210c` e aviso antes de gerar sem narração (o 2º clique gera assim mesmo); "Com narração" já vem marcado no gerador automático. **Regra: toda mudança em `public/reels.js` troca o `?v=` no `reels.html`.**

## 2026-12-11 (manhã) — Reels sincronizados por cena, buldogue removido, arte nos pedidos de correção (Claude)
- Pedido do Rodrigo: Vitrine e Produto em destaque com tempo/narração desencontrados; tirar o vídeo do buldogue francês com "pelo comprido"; Master sem a imagem nos pedidos de correção dos clientes.
- Causa: a Vitrine de 10/12 tinha 20 embalagens em 31 s (1,3 s cada) e a fala citava 8; o Produto em destaque usava a narração de ingredientes, que não fala das 3 vantagens da tela.
- Branch `claude/reels-cenas-e-correcoes`: **cada linha da narração é uma cena**. `clonar_voz.py` e o novo `voz_ms_cenas.py` fazem a voz linha por linha e gravam `*.tempos.json`; `tempos_cenas.py` põe `temposCenas` nos campos (voz do Gemini: divide pelas letras). Vitrine: máx. 8 embalagens, uma linha por embalagem, cada uma chega à frente quando a frase começa. Produto em destaque: `narracaoProduto` (abertura, 1 frase por vantagem, final+CTA) e cada vantagem entra na hora da frase. O Worker mantém as quebras de linha (`textoCenas`). `reels.js?v=20261211a`.
- Removido `public/banco/pets/videos/bulldog-frances-abertura.mp4` (e do indice.json); o buldogue usa as fotos na abertura.
- Pedido de correção: o chamado guarda `imageUrl`; o Master mostra a arte pedida e a nova (`artesDosPedidos`, pedidos antigos leem `blockedRevisionMedia` do post). `app.js?v=64`, `styles.css?v=56`.
- Testes 1132/1132; tempos conferidos com GSAP falso (Playwright). Falta: merge e 1 vídeo de cada modelo pelo painel.
- (11/12, 08h30) Depois do #745: vídeo real do Produto em destaque (Quatree) com 25 s e as 3 vantagens entrando na hora da frase (cenas 0.3/5.6/8.4/11.7/15.7). O Rodrigo achou a voz clonada artificial e pediu: **Algieba original do Gemini como principal; acabou o limite do dia → voz Alex do Kaggle (Kokoro pm_alex)**, feita no GitHub (`voz_kokoro_cenas.py`, Python 3.11 + torch CPU + espeak-ng; se falhar, Macerio). Auditoria do editor (teste local com API falsa no Playwright): **o pet é escolhido pelo Rodrigo** (o editor não põe pet sozinho); na Vitrine, escolher uma embalagem enche a linha (até 8) com nomes e narração; logo do cliente entra sozinha (`/banco/marcas/`, Quatree e Flow Arts); vozTexto vai sempre (cenas com a voz do Gemini); cartões dizem "do tamanho da narração". Branch `claude/reels-voz-gemini-kokoro`. A voz Kokoro não rodou aqui (sem rede): conferir no 1º vídeo depois que o Gemini acabar.

## 2026-12-11 (08h50) — Reels do editor chegavam "data a definir" (Claude)
- Pedido do Rodrigo: o vídeo do Editor de Reels chegava ao painel do Quatree Dog sem data e sem hora.
- Causa: `enviarAoCliente` (cloudflare/src/reels-editor.js) mandava `when=client` (o cliente escolhia o dia).
- Branch `claude/reels-envio-com-data`: o editor (public/reels.js, `?v=20261211d`) tem campos Dia e Hora (padrão: amanhã 19:00); o servidor exige os dois e usa `noDuplicate` (horário ocupado dá aviso). Testes 1132/1132.
- Os 2 Reels que já chegaram sem data: o Rodrigo marca o dia no próprio painel ("Salvar dia"). Demora no envio: ainda não medida.

## 2026-12-11 (12h) — Gerador automático de Reels: sorteio sem repetir, velocidade da voz e cores (Claude)
- Pedido do Rodrigo: o gerador escolhe sozinho a embalagem (nunca repetindo), o pet da raça da embalagem (foto e vídeo) e gera; ele escolhe só a velocidade da voz e as cores. Substitui a regra da manhã "o pet é escolhido pelo Rodrigo" no gerador automático (o editor manual continua igual).
- Branch `claude/reels-auto-sem-repetir`: rota `/usados` (GET/POST, por cliente, em `nexus_state` namespace `reels-usados:<id>`) guarda rações, linhas da vitrine e pets já usados. Uma ração só volta depois que todas as do cliente viraram vídeo (rodada nova = `zerar`). Linha e espécie ficaram em "Mais opções" (padrão: todas). Cores: tema fixo ou sorteio. Velocidade 0.9/1/1.1/1.2 vai como `voz_velocidade` e o workflow aplica `atempo` na voz pronta e divide os tempos das cenas.
- Raça sem foto no banco (Beagle, Boxer, Bull Terrier, Bulldog Inglês, Dálmata, Pastor Alemão, Schnauzer, Shiba): entra um pet da mesma espécie e porte. Raça com foto mas sem vídeo comendo: sai sem a cena de comer (nunca outra raça). Gato: só Maine Coon no banco.
- Testes 1134/1134. Teste no navegador (API falsa): Adimax 30 vídeos sem repetir ração; Quatree 90 vídeos, 1ª repetição só no 55º (depois das 55). `reels.js?v=20261211e`. Graphify não rodou (sem o comando na nuvem). Falta: merge e 1 lote real pelo painel.

## 2026-12-11 (12h30) — Pets filhotes e idosos no banco (Claude)
- Problema do Rodrigo: ração de filhote saía com cão adulto (todos os 74 pets do banco eram adultos).
- Branch `claude/pets-filhotes-idosos`: 27 fotos do Muse (17 filhotes, 10 idosos, 1080x1920) em `public/banco/pets/fases/`, com `fase` filhote/senior no `indice.json` (vira-lata e gato sem raça). `public/reels.js` (`?v=20261211f`): o pet tem que ter a MESMA idade da ração (`faseDe`; pet sem fase = adulto) na foto, na abertura e no vídeo comendo. Teste no navegador: 151 pets, 0 com idade errada.
- Falta: vídeos de abertura e comendo dos filhotes e idosos (o limite diário do Muse acabou); até lá ração de filhote/idoso sai sem a cena de comer. Foto do Boxer idoso trocada pela nova do Muse (12h33).
- Pendente (pedido do Rodrigo, não começado): pedido de ajuste do cliente fica vermelho "em análise", sem a IA refazer, e o Master sobe a arte nova que substitui a errada no painel do cliente, com a mensagem da correção.

## 2026-12-11 (13h) — Reels: só ingredientes de verdade da composição (Claude)
- Problema do Rodrigo: o "Ingredientes da ração" do Magnus Bifinho Frango mostrou "Frango" e "Carne bovina". O rótulo oficial só tem AROMA de frango e óleo de aves; o bovino estava nos "eventuais substitutivos".
- Branch `claude/ingredientes-verdadeiros`: `composicaoReal()` em `public/reels.js` (`?v=20261211g`) corta os eventuais substitutivos e tira aroma/sabor; para as carnes, tira óleo/gordura/extrato animal. Óleo de salmão/peixe entra como "Óleo de salmão"/"Óleo de peixe" (ômega 3), nunca como "Salmão". Vale também para nutrientes e moléculas lidos do texto.
- Conferido nas 252 composições: saíram 36 ingredientes falsos (Salmão 16 → Óleo de salmão, Aves 11, Frango 4, Carne bovina 3, Cordeiro 2), nenhum verdadeiro. Bifinhos ficam sem cena de ingredientes. Testes 1134/1134.

## 2026-12-11 (18h) — Embalagens sem fundo do Muse no banco (Claude)
- O Muse tirou o fundo das embalagens (fundo branco) num servidor do Google e mandou 243 PNG 1152x2048. Conferido: 226 limpas trocadas no banco como `.webp` (tipo "embalagem (sem fundo)", mesmo nome/pasta, a .jpg saiu); o `tirar_fundo.py` do workflow só corta a sobra delas (o rembg fica só para as .jpg).
- 15 com parte da embalagem transparente (Pallitus carne/cordeiro, Supreme Sênior RP, Origens Natural ovelha, Fresh Meat gato sênior etc.) foram refeitas pelo Muse (fill holes) às 18h40, conferidas (0% de furo) e trocadas também. 2 novas sem par no banco (select-castrados-frango, select-adultos-salmao) não entraram.
- Teste no navegador: Quatree 20 vídeos, 0 arquivo faltando. Testes 1134/1134.

## 2026-12-11 (19h50) — Reels: fala sincronizada com as cenas (Claude)
- Problema do Rodrigo: o narrador falava de coisas que só apareciam depois. Causas: (1) voz do Gemini feita inteira e o tempo de cada cena adivinhado pelas letras; (2) no "Ingredientes da ração" a fala dizia os 3 ingredientes juntos e as cenas tinham tempo fixo; (3) a molécula era sorteada (Vitamina D3 na linhaça, E no cordeiro).
- Branch `claude/sincronia-fala`: `alinhar_fala.py` (faster-whisper base, CPU) ouve a voz e grava o início de cada linha (casamento por difflib; se falhar, fica a conta pelas letras), rodando no workflow quando não há tempos exatos. `narracaoDe` agora tem uma linha por cena (abertura, 1 por ingrediente, comendo/nutrientes, final) e o modelo `ingredientes-da-racao` usa `temposCenas`. Molécula só quando o ingrediente é fonte (linhaça/salmão/óleo de peixe → ômega 3; cenoura/abóbora/batata-doce → vitamina A). Embalagem deitada ocupa a largura na cena final. `reels.js?v=20261211h`.
- Testes 1134/1134; alinhamento testado com transcrição simulada; render local com tempos simulados conferido quadro a quadro. Falta: 1 vídeo real (o Rodrigo ouve e aprova).

## 2026-12-11 (20h30) — Embalagens sem composição (Claude)
- O Rodrigo viu a Origens Energy sem composição no editor. Eram 37 embalagens sem composição ligada. Branch `claude/composicoes`: 13 fotos antigas do Muse (`*/muse/*.jpg`) ligadas à ração oficial certa (conferido pela foto; Energy = Energy Power Cães Filhotes). 4 com rótulo inventado pela IA (fresh-meat, life, organic, pro) viraram tipo "fora de uso (rótulo inventado)" e saem do sorteio (arquivos ficam).
- Faltam 20 sem composição oficial no banco: 3 Magnus Dental Clean, 9 sachês Origens (inclui sache.jpg), 2 Quatree Nuggets gatos, 6 sachês Quatree Supreme. O site da Quatree não lista os sachês; pedir ao Muse a composição oficial (rótulo) de cada um. Até lá o editor avisa e o vídeo sai sem a cena de ingredientes.

## 2026-12-11 (20h45) — Voz: o editor nunca troca sozinho (Claude)
- Rodrigo: a voz saía robotizada e não mudava quando ele escolhia outra. Logs do GitHub: os 3 últimos vídeos usaram `clone-alex` (Kokoro) porque o limite diário do Gemini acabou e o editor trocava a voz sozinho para a Alex.
- Branch `claude/voz-sem-troca`: acabou o limite do Gemini, o editor PARA e avisa em vermelho (o vídeo não é feito); o gerador automático ganhou a lista "Voz" (a mesma do editor) e para o lote no limite. A Alex deixou de ser reserva automática (fica só como opção). `reels.js?v=20261211i`. Testes 1134/1134; teste no navegador com o limite simulado: 0 vídeos mandados, aviso certo, botão volta.

## 2026-12-12 (06h50) — Cordeiro da Quatree sem sangue (Claude)
- Pedido do Rodrigo: trocar o vídeo de ingrediente do cordeiro da Quatree (`public/banco/ingredientes/quatree/cordeiro.mp4`) pela versão nova do Muse, sem respingo de sangue (só água). Mesma cena, 4,5 s, convertida para 720×1280 / 24 fps como o resto do banco. O `indice.json` não muda (mesmo nome de arquivo).
- O cordeiro da Adimax (`ingredientes/cordeiro.mp4`) continua com respingos vermelhos; não foi trocado (aguardando o Rodrigo).
- Mesmo PR: carne bovina da Adimax (`ingredientes/carne-bovina.mp4`) trocada pela versão sem sangue do Muse (cortada em 4,5 s, 720×1280). Moléculas paradas (pedido do Rodrigo: tirar a molécula girando): os 6 `banco/moleculas/*.mp4` viraram `.webp` (um quadro de frente de cada vídeo, fundo preto puro para o "screen"); `indice.json` aponta para os `.webp`, sem `video: true`. O modelo só faz a molécula aparecer com um leve zoom.
- Rodrigo (12/12/2026): o Claude faz o merge dos PRs sozinho, sem perguntar. Ainda com sangue: cordeiro da Adimax e carne bovina da Quatree.
- 12/12 (07h10): Rodrigo pediu usar os mesmos vídeos sem sangue nas duas marcas. `ingredientes/cordeiro.mp4` (Adimax) = cordeiro novo; `ingredientes/quatree/carne-bovina.mp4` = carne bovina nova. Nenhum vídeo de cordeiro/carne com sangue sobra no banco.

## 2026-12-12 (07h40) — Modelo "Nexus em movimento" no Editor de Reels (Claude)
- Pedido do Rodrigo: modelo no estilo motion de produto (referência: SPOT Motion, serviço pago da spotmkt.com.br). Pasta `scripts/video/modelos-hyperframes/nexus-em-movimento/`: 5 cenas, uma por linha da narração (gancho → agenda pronta → você só aprova → QUERO vira conversa no direct → chamada). Telas do painel desenhadas no próprio HTML (sem dado de cliente); `tela1..tela3` aceitam print real. Fundo PRETO (pedido dele) e o símbolo do Nexus gira em 3D com duas luzes em órbita. Animação própria (sem GSAP), expõe `window.__timelines[...].seek`.
- Editor: catálogo refeito (`build_catalogo.py`), prévia em `public/reels-modelos/`, preset no cliente "Flow Arts / Nexus" (símbolo `/banco/marcas/nexus-marca.png`, fundo #000000), narração automática de 5 frases (`narracaoMotion` em `reels.js`, `?v=20261212a`). Adimax e Quatree não veem o modelo (lista de liberados).
- Teste: render local 20 s sem voz e 27,5 s com `temposCenas` simulados, conferido quadro a quadro. Falta: 1 vídeo real pelo painel com a voz do Gemini.

## 2026-12-12 (08h00) — Nada sai sem o cliente aprovar (Claude)
- Rodrigo: a Daniela postou foto com dedos de mão no pé e a Maskara gerava fotos erradas sozinha; pediu tirar a regra de postar sem aprovação em 1 hora.
- Desligado: aprovação por silêncio (`SILENT_APPROVAL_ENABLED = false`, o cron não chama mais `approveSilentPosts`); a arte substituta do vigia de erros (`post-watcher.js`, também usada pelo "Criar com agente") agora fica `pending`, esperando o cliente. Daniela e Maskara saíram de `GEMINI_DAILY_CLIENTS` (ficam Flow Arts, Adimax e Quatree). Testes ajustados, 1134/1134. AGENTS.md atualizado.
- 12/12 (08h): Rodrigo mandou desligar a geração automática de fotos para TODOS. `GEMINI_DAILY_CLIENTS` ficou vazio (nenhum cliente recebe foto da IA grátis às 21h).
- 12/12 (08h15): "Nexus em movimento" com fotos reais do Muse (4 rostos de contato e 2 fotos de post: bolo e vitrine) em `assets/`: miniaturas da agenda, post no celular, comentários, direct e "Contato novo". Os símbolos de Instagram/WhatsApp que o Muse mandou eram cópias feitas por IA (com texto e ícone de ZIP no meio): NÃO usados; só entram os arquivos oficiais da Central de Marca da Meta.
- 12/12 (08h40): modelo novo "Reels todo dia" (`scripts/video/modelos-hyperframes/reels-todo-dia/`): propaganda do serviço com 3 celulares tocando Reels de exemplo (assets/demo-1..3.mp4 = prévias de Ingredientes, Vitrine e Nexus em movimento), 5 cenas (pergunta → todo dia → sem postar na mão → direto no Instagram sem passar senha → chamada). Sem logo da Meta (a Meta só libera com acordo formal) e sem afirmar "oficial pela Meta". `render_modelo.py` agora toca vídeo .mp4 que vem no próprio modelo (campo de imagem vazio). Narração automática `narracaoTodoDia`, `reels.js?v=20261212b`.
- 12/12 (09h10): banco do Muse (16 rostos: 01-08 mulheres, 09-16 homens; 16 posts de nichos) em `nexus-em-movimento/assets/banco/`; o modelo sorteia 3 posts, 3 mulheres e 2 homens e os nomes a cada vídeo (`V.semente` repete). "Reels todo dia": celulares 2 e 3 trocados por exemplos genéricos (ração a granel e Café Brisa, feitos com Produto em destaque + fotos do banco), sem marca da Adimax/Quatree e sem o Nexus.
- 12/12 (09h20): 44 vídeos de pets do Muse (abertura + comendo, filhotes e idosos) no banco em `public/banco/pets/fases/*.mp4` (720p, 29 MB) e no `indice.json` (raça, porte e fase copiados da foto "em pé"). Faltam 10 (idosos: golden, pastor-alemão, schnauzer, cão SRD e gato), que o Muse ainda vai mandar.
- 12/12 (09h30): Rodrigo: o vídeo do cliente "Flow Arts / Nexus" ia só para a Flow Arts. Agora `reels-clientes.json` tem `enviarTambem` (Nexus AI) e o envio do editor oferece "Flow Arts + Nexus AI (os dois)" (padrão), "Só Flow Arts" e "Só Nexus AI"; o segundo painel recebe 10 minutos depois. `job.enviadoPara` guarda todos os painéis. `reels.js?v=20261212c`.
- 12/12 (10h): Rodrigo: NÃO existe "Magnus Todo Dia Gatos Adultos Peixe" (só Salmão), mesmo aparecendo no site da Adimax. Saiu do banco (2 fotos), da `composicao.json` e da lista `scripts/banco-imagens/produtos_adimax.json`. O post do Peixe de 16/12 já estava recusado. Nunca mais usar esse sabor.
- 12/12 (12h): banco de pets completo (54/54: entraram os 10 idosos que faltavam). Ingredientes novos do Rodrigo (720p): brócolis, blueberry, framboesa, morango, amora, leite e hortelã (genéricos, `public/banco/ingredientes/`) e versões Quatree de arroz, cenoura e ervilha (`ingredientes/quatree/`, dona Quatree). `reels.js` reconhece os novos na composição e tem a frase de cada um (`?v=20261212d`). Pendente: Adimax e Quatree passam a 1 Reels + 1 post + 1 story por dia (Rodrigo, 12/12).
- 12/12 (12h15): plano por dia na Biblioteca (`PLANO_DIARIO` em `cloudflare/src/art-library.js`): Adimax e Quatree Dog = 1 post às 9h + 1 story às 12h; o Reels (19h, Editor de Reels) não fecha o dia do post. Outros clientes como antes. Teste `plano-diario.test.mjs`.
- 12/12 (12h35): as 4 embalagens Select de cão do banco (feitas pelo Muse) NÃO batiam com o catálogo 2026 (Select oficial é azul com um cão na capa). Trocadas pelas 9 oficiais do catálogo (`banco/quatree/produtos/catalogo-2026/`, ampliadas 2x), cada uma com a raça da capa (Power=pit bull, Sênior RMG=cocker, Sênior RP=dachshund, Adultos RMG carne=pastor, frango=golden, Adultos RP frango=pug, carne=spitz, Filhotes RMG=boiadeiro, RP=shih tzu). Atenção: no `catalogo.json` a página 68 é a Select POWER (não "Adultos RMG") e a p085 mostra um cão na "Gatos Castrados Carne". Vitrine: até 20 embalagens (linha inteira) e o cão da capa entra sozinho (`?v=20261212e`).
- (16/12, 14h) Editor de Reels parou desde 14/12 (2 renders com falha). Causas: (1) o Muse usou `txt()` no modelo Ingredientes da ração sem criar a função (timeline não carregava; mesmo conserto do PR #782); (2) vídeos do banco com o índice (moov) no fim, como os pit bull do Muse, quebravam lidos direto do link ("Stream ends prematurely at 48") — o `render_modelo.py` agora baixa o vídeo inteiro antes do ffmpeg; (3) a legenda palavra por palavra do Muse em `alinhar_fala.py` quebrava (desempacotava 2 valores como 4) e derrubava o Whisper. Testes 1135/1135. Branch `claude/reels-render-volta`. Os vídeos de raio-x e musculatura antigos já tinham saído no PR #783; no repositório só existem os novos.
- (16/12, 14h30) #784 com merge do Rodrigo. Modelo Ingredientes da ração: cartão do nutriente (ÔMEGA pele e pelo, GLICOSAMINA + CONDROITINA, VITAMINAS A • C • E, L-CARNITINA, COLÁGENO, WHEY + BCAA) entra na palavra falada, pelos tempos do Whisper, embaixo da logo; sem Whisper nada muda. Testado com jsdom (cartões nos segundos certos). Branch `claude/reels-sync-palavra`. Próximo: Rodrigo gerar um vídeo no painel e conferir; depois o modelo da GILTEC.
- (16/12, 15h) Branch `claude/reels-giltec`: (1) render: vídeo de pet nunca volta nem recomeça (Rodrigo viu "emenda" no cão comendo); fica no último quadro, e usa até 20 s do vídeo. (2) Ingredientes da ração: ingredientes escolhidos À MÃO (o sistema errava; faltou batata-doce no Select Power), até 4; nome, benefício, molécula e narração seguem a escolha. (3) Modelo novo "Equipamentos da obra" (GILTEC/Sheila, perfil `giltec` no reels-clientes, nexus `giltec-locacoes`): usa as ARTES PRONTAS do painel da Sheila (39 entradas no banco com `/media/posts/giltec-locacoes/...`; story em tela cheia, post num quadro), poucos movimentos, sem IA. Exaustor e condutor de entulho ficam de fora (Rodrigo). O editor passou a aceitar `/media/posts/<cliente>/upload-(feed|story)-<uuid>/(imagem|story).jpg`. Testes 1136/1136. Pendente: dados de composição das rações (Select Power ligado à composição da Select Adultos, sem whey/BCAA); a prévia da galeria do modelo GILTEC ainda usa recorte antigo; branch temporária `claude/tmp-fotos-sheila` ficou no GitHub (pode apagar).
- (16/12, 15h45) GILTEC: Rodrigo NÃO quer nada de Natal. As artes da Sheila (dezembro) têm touca de Papai Noel e enfeites: saíram do banco. Entraram 23 artes do painel da Rose (`/media/posts/giltec/...`, out-nov/2026, sem Natal), conferidas uma a uma; exaustor e condutor de entulho fora. Miniatura do modelo sem foto (só pergunta e logo); o exemplo antigo (betoneira recortada) saiu. Branch `claude/giltec-sem-foto-antiga`.
- (16/12, 16h55) GILTEC com imagens NOVAS do Muse (branch `claude/giltec-cenas-muse`). Rodrigo aprovou as 46 imagens que o Muse subiu em `muse-memoria` (`docs/nexus-memory/muse/giltec-final/`): 23 cenas 9:16 (sem texto, sem Natal) em `public/banco/giltec/cenas/` e 23 recortes sem fundo em `public/banco/giltec/recortes/*.webp` (sobra transparente cortada). As 23 artes do painel da Rose saíram do banco (Reels não reaproveita arte de post). Cada item do banco tem `equipamento`, `vantagem` e `recorte`.
- Modelo "Equipamentos da obra" refeito: cena em tela cheia com zoom lento, nome numa faixa amarela em cima, vantagem embaixo, cartão "PARA ALUGAR" com o recorte entrando pela direita, logo pequena até o final; no final, os recortes do vídeo enfileirados embaixo do botão. Campos novos `produto1..4` (recorte). Editor: ao abrir o modelo já sorteia 4 equipamentos + a cena da abertura sem repetir os últimos (memória no navegador) e tem o botão "Sortear 4 equipamentos"; escolher do banco traz o recorte junto. `reels.js?v=20261216g`. Render local de 20 s conferido quadro a quadro; prévia da galeria refeita. Testes 1136/1136. Falta: 1 vídeo real pelo painel com a voz do Gemini.

## 2026-12-16 (20h) — Reels GILTEC: legenda certa, sincronia na pausa da voz e 6 equipamentos
- `alinhar_fala.py`: a legenda palavra por palavra usa as palavras do TEXTO da narração (o Whisper escrevia "Geoteque" e "a luga"); o Whisper só dá o tempo, proporcional às letras dentro de cada linha. A troca de cena encosta na pausa da voz mais próxima (até 1,5 s); se o casamento falhar, usa as maiores pausas em ordem (antes a betoneira entrava 1,2 s adiantada).
- Modelo `equipamentos-da-obra`: até 6 equipamentos (sorteio de 6 + abertura); legenda também nas cenas em tela cheia; fileira do final com até 6. Vantagem até 70 letras (`max` no pt.json, aceito pelo `build_catalogo.py`) — "sem esforço" saía cortado em 40. `reels.js?v=20261216h`.

## 2026-12-16 (21h) — David: volta sozinho depois de passar para o Rodrigo + conhece CRM e Nexus Movies
- Causa do "tem hora que ele não responde": `needsHuman` pausava a conversa para sempre. Agora `whatsapp_contacts.bot_paused_until`: passar para o Rodrigo pausa 15 min; resposta do Rodrigo pelo Master pausa 2 h; vencido o prazo, o David volta. Pausa pelo botão do Master continua sem prazo. Teste novo em whatsapp-agent.test.mjs.
- `whatsapp-knowledge.js`: Nexus CRM (funções reais) e Nexus Movies (7 dias grátis, link da página). Preços do CRM e do Movies não estão no site: o David não informa valor e chama o Rodrigo.
- Número do David: WHATSAPP_PHONE_NUMBER_ID na Cloudflare trocado para o 21 99025-4657 (id …3824), robô ligado. Testes 1137/1137.

## 2026-12-17 (19h30) — David: responde sempre (corte de 30 s do webhook) + foto do perfil no diagnóstico
- Causa provável do "demora e às vezes para": tudo rodava no `waitUntil` do webhook (~30 s). OpenAI (até 20 s) + reserva Gemini/grátis + "digitando…" (até 13 s) passava do limite e a Cloudflare cortava a resposta.
- Agora: `whatsapp_messages.reply_state` ('new' → 'working' → 'done', antigas = 'done'). O webhook responde dentro de 24 s (sem "digitando…" perto do limite); o cron de 1 minuto (`retryWhatsAppReplies`) termina o que ficou para trás (até 3 tentativas, últimos 15 min). Rascunho em 'sending' não é reenviado (sem mensagem em dobro). OpenAI do David: 15 s; "digitando…" máx. 3 s por mensagem.
- `/api/whatsapp/number-check` passa a mostrar o perfil comercial (foto, recado) para conferir a logo. Testes 1139/1139 + 2 novos.
- Próximo passo: depois do deploy, abrir o number-check no Master e ver se a Meta tem a foto do 99025-4657.

## 2026-12-18 (21h) — Instagram sem convite de testador (app da Meta aprovado)
- Conferido na Meta: envio de 17/12 aprovado (instagram_business_content_publish aprovado; basic, manage_messages, manage_comments e insights renovados). App "Flow Arts Nexus" Ativo.
- Painel do cliente: `MODO_TESTE_META = false` (só o botão "Conectar Instagram"). Login do Instagram sem `force_reauth`: no celular abre a conta já logada. Mensagem do "Copiar acesso" sem o passo do convite; Master sem o quadro "Convite de testador".
- WhatsApp: modelo `aviso_arte_painel` (conta Global Play Streaming) foi passado para Marketing pela Meta; pedido de volta para Utilidade enviado em 18/12 (em revisão). Aviso segue ligado; sai quando a Meta aprovar.
- Testes 1139/1139. Próximo passo: cliente que estava esperando toca em "Conectar Instagram" pelo celular.

## 2026-12-20 (09h30) — Modelo novo "Foto viva 3D" no Editor de Reels (no lugar do Produto em destaque)
- Meta: modelo `aviso_arte_painel` Ativo (Marketing, ~R$ 0,32 por mensagem), mesma conta do 21 99025-4657. Aviso já estava ligado.
- Rodrigo achou o "Produto em destaque" básico (abertura com foto parada): saiu da galeria e do "Gerar automático" (`RETIRADOS` em `public/reels.js`); no lugar, `foto-viva-3d` (Adimax e Quatree, `modelosLiberados`).
- Foto viva 3D: o workflow `reels-editor-render.yml` roda `scripts/video/foto-viva/foto_viva.py --campos` (IA grátis Depth Anything V2 Small, CPU) e troca a foto do pet por um clipe com movimento 3D; plano B sem a IA = só zoom e câmera. Modelo: frase da abertura palavra por palavra, luz + clarão, embalagem girando em 3D com brilho, 3 vantagens na voz, botão. `reels.js?v=20261220a`. Testes 1139/1139.
- Testes recusados: Muse Video 2 (robotizado, errou a ordem) e Muse/Flow do petisco (Rodrigo desistiu). Branch `claude/teste-foto-viva` é só teste (não fazer merge).
- Próximo passo: Rodrigo gera 1 vídeo real no painel com o modelo e diz se fica.

## 2026-12-20 (12h) — Foto viva 3D, 2ª versão
- Rodrigo: não gostou do fundo azul e achou curto. Agora a abertura é o VÍDEO real do cão (`videoPet`, do banco), depois da luz a FOTO do mesmo cão em 3D fica sozinha ~2,4 s e segue no fundo (levemente desfocada e escurecida, sem cor de fundo) com a embalagem girando na frente. Sem narração: 13 s; com narração, do tamanho da voz. Corrigido o quadro preto na troca (filtro começava em brightness 0). Clipe 3D com 9 s. `reels.js?v=20261220b`.

## 2026-12-20 (12h40) — "Pet em 3D" com giro do Flow (id foto-viva-3d)
- Rodrigo recusou o efeito 3D na foto (camadas/parallax): "só moveu a câmera, o animal não ficou em 3D". Saiu do workflow (o script `scripts/video/foto-viva/foto_viva.py` fica no repositório, sem uso). Branches `claude/teste-foto-viva` e `claude/foto-viva-forte` são só teste, não fazer merge.
- Novo: GIRO 3D feito no Google Flow (vídeo a partir da foto "sentado" do banco, câmera em meia volta de frente até o perfil). Banco `public/banco/pets/giros/<raca>-giro.mp4` com `tipo: "giro"` (`scripts/banco-imagens/add_giro.py`). Feitos: border-collie, golden, labrador, shih-tzu, yorkshire (conta Flow globalplaystreaming26, créditos acabaram). Faltam spitz, bulldog-frances, maine-coon (outra conta) e as outras raças.
- Modelo: vídeo do cão → luz → giro 3D (3,6 s sozinho) → embalagem girando na frente; sem giro, sai sem a parte 3D. Gerar automático põe o giro da mesma raça (`giroPet`). `reels.js?v=20261220c`.

## 2026-12-24 — Editor de Reels: Vitrine da linha refeita e sons nos cortes
- Vitrine da linha v2 (mesmo id, mesmos campos + `gancho`): o cão abre em tela cheia com uma pergunta; cada embalagem tem a sua cena (vídeo do pet, painel na cor do cliente, embalagem com espessura, nome grande); no fim a linha inteira se junta e o botão entra na mesma cena. Mesma sincronia por `temposCenas`. Testada com 5 embalagens com pet e 20 sem pet.
- Sons nos cortes: o modelo avisa em `window.__sons`, o `render_modelo.py` grava `<saida>.sons.json` e o `sons.py` cria a trilha (só biblioteca padrão; se falhar, o vídeo sai sem os sons). Ligado na Vitrine, Ingredientes e Pet em 3D; mais baixo quando tem narração.
- Ingredientes da ração: o nome some antes de o próximo ingrediente aparecer ("Arroz" ficava em cima da cenoura).
- `reels.js?v=20261224b`. Próximo passo: o Rodrigo aprova o vídeo de teste; depois do merge, gerar 1 vídeo com narração real pelo painel.
- Banco: tirado de novo o `bulldog-frances-abertura.mp4` (mecha de pelo voando; saiu em 11/12 e voltou em 13/12 com o pacote do Muse). Trava nova: `scripts/banco-imagens/retirados.json` + teste (nome e conteúdo).
- Vitrine (pedidos do Rodrigo no mesmo dia): saiu o painel de cor embaixo da ração e a cor lisa do final. Com pet, o cão cobre a tela toda, com a embalagem e o nome por cima; no final o último cão segue se mexendo no fundo, desfocado. Sem pet, continua a cor do cliente.
- Vitrine v3 (Rodrigo: "parece que a ração tá voando", "o final tá tapando o cachorro"): cão nos vídeos com chão de verdade (`-fundo.mp4`), embalagem em pé no chão, na frente das patas, com sombra; vem andando até a câmera e PARA (nada de balançar). O `render_modelo.py` mede a borda vazia de cada foto (`window.__caixas`, até 31% embaixo). Final: linha inteira no chão, cão aparecendo por trás, texto e botão em cima. `petPara(..., chao)` no editor escolhe pet com chão para a Vitrine.

## 2027-01-01 — Pacote de correções da auditoria
- Arte e legenda: legenda escrita à mão não é mais sobrescrita; canto liso recebe a logo mesmo quando a IA diz "ocupado" (mede as bordas do recorte em PNG).
- Números: relatório busca o detalhe dos 12 posts; sem número da Meta aparece "sem dado", não zero. Nichos novos de legenda: despachante, depilação, empadas e loja pet.
- Master: aviso simples no início (sem post até depois de amanhã e Instagram desconectado). WhatsApp: busca por nome/número, motivo do "não entregue" e link para começar conversa no WhatsApp do celular.
- Reels: etiqueta do nutriente não cai mais na frase; no Pet em 3D a embalagem fica ao lado do cão e a cena segue em zoom lento; saiu "Mais vendido". Testado em quadros parados, falta gerar 1 vídeo com narração pelo painel.

## 01/01/2027 - Upgrade dos painéis revertido
- O PR #804 (aprovação em grade) foi desfeito a pedido do Rodrigo: nele não dava para abrir e ver a arte. Painéis voltaram ao de antes.
- Ficou só: pedido de correção repetido perdia o endereço da arte (`requestPostRevision`); agora guarda, e os antigos são achados no R2 (`arteGuardada` em `master.js`).
- Regra: o post tem de aparecer grande, com legenda, antes de qualquer botão de aprovar. Mudança de tela: mostrar a ele antes de publicar.

## 01/01/2027 - Giltec Locações (Sheila) pausada
- A pedido do Rodrigo, `giltec-locacoes` entrou em `NEXUS_PAUSED_CLIENTS`. Para voltar: tirar o id do wrangler.jsonc.

## 01/01/2027 — Editor de Reels: "Histórias com cenas reais" (Claude, sessão na nuvem)
- Pedido do Rodrigo: gerar pelo Master os Reels com gente filmada, no mesmo jeito dos seis feitos à mão.
- Modelo novo `historias-reais` com renderizador próprio; cenas do Pexels e recortes na branch `banco-cenas-reels`, que o workflow baixa.
- Cada linha da fala é uma cena: `conferirHistoria` recusa a fala com número de linhas diferente. Campo novo do catálogo: `opcao` (lista).
- Tempos pelas pausas da voz (`pausas.py`), porque o Whisper errava mais de 1 s em frases curtas. Montagem levou uns 3 minutos no GitHub.
- ATENÇÃO deploy: mexe em `cloudflare/**` e `public/**`.

## 01/01/2027 (noite) — Editor de Reels: modelos certos por cliente (Claude, sessão na nuvem)
- O Rodrigo viu modelos de ração, pet e obra em Flow Arts/Nexus. Ele pediu só o modelo de hoje: `modelosLiberados` da Flow Arts = `historias-reais`. Os outros continuam nos clientes deles.
- "Gerar automático" (sorteio de rações) some para cliente sem banco de produtos.
- "Histórias com cenas reais" publicado (#808) e testado pelo painel. Próximo: mais cenas, rodízio sem repetir e mais falas.

## 01/01/2027 (noite) — Banco de pessoas e quatro formatos nas Histórias com cenas reais (Claude, sessão na nuvem)
- O Rodrigo achou o modelo repetitivo (sempre as mesmas pessoas) e pediu um banco como o da Adimax e formatos diferentes.
- `public/banco/pessoas/` com 162 cenas; o workflow baixa a cena do Pexels na hora e recorta a pessoa da abertura com o isnet.
- Editor: "Surpreenda-me", clicar na pessoa troca, "Trocar a fala". Campo novo do catálogo: `elenco`. Memória em `usados.cenas`.
- ATENÇÃO deploy: mexe em `cloudflare/**` e `public/**`. O Rodrigo autorizou o merge.

## 02/01/2027 — CRM saiu do painel da Flow Arts (Claude, sessão na nuvem)
- O Rodrigo não usa: saíram a aba CRM (com Caçador e Exemplos), o atalho no Início do Master e a busca diária de empresas dele.
- Nada foi apagado: tabelas `crm_*`, rotas e a seção escondida `#tab-crm` continuam. Para voltar, reverter este PR.
- O Radar da Flow Arts e o Captador dos clientes não mudaram.
- Radar Comercial testado no ar em 02/01: a vigia de concorrentes segue recusada pela Meta (#10, app sem permissão para Business Discovery).
