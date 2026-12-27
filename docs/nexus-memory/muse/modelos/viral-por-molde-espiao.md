# Modelo de vídeo: Viral por Molde (Espião)

> Especificação para o Claude criar este modelo no painel Nexus (Master → Editor de Reels → Modelos).
> Pedido do Rodrigo em 11 dez 2026: ele quer vídeos bons, bonitos e bem elaborados, iguais ao vídeo de referência — não só viralizar, e sim reproduzir o padrão certinho, na hora certa, sincronizado.
> Vídeo de referência: Matheus Borges (@matheus.borges), "Agency Machine", https://www.instagram.com/p/DgRV2CoMzJG/ — Reels vertical 9:16, ~40 s. Transcrição e textos de tela conferidos por Muse em 11 dez 2026 (ver "Exemplo de referência" abaixo).

## 1. Nome do modelo

**Viral por Molde (Espião)**

## 2. O que o modelo faz

1. Recebe um vídeo de referência (link do Instagram ou arquivo enviado) e o tema/conteúdo do usuário.
2. Desmonta o vídeo de referência peça por peça: gancho dos primeiros segundos, ritmo da fala, cores, cortes, textos na tela e duração de cada bloco.
3. Escreve um roteiro NOVO com o conteúdo do usuário, seguindo o mesmo padrão (mesma ordem de blocos, mesmo ritmo, mesmos tipos de cena).
4. Monta o vídeo no mesmo molde, com as durações de cada cena batendo com os blocos da narração.
5. O molde fica salvo para o próximo vídeo do usuário.

Regra: o vídeo dos outros vira molde; o conteúdo é do usuário. Nunca copiar o vídeo de referência — só o padrão.

## 3. Estrutura fixa (8 blocos, em ordem)

| # | Bloco | Função | Duração típica |
|---|-------|--------|----------------|
| 1 | Gancho | Frase forte nos 2 primeiros segundos, com texto grande na tela | ~3–4 s |
| 2 | Método | Como funciona o jeito de resolver (sem dizer o nome do produto) | ~3–4 s |
| 3 | O agente / a peça central | Quem faz ou o que faz (ex.: "um agente chamado Espião", "a cobrança sai sozinha") | ~4 s |
| 4 | As peças | Separar as peças do padrão (gancho, ritmo, cores, cortes / lembrete, Pix, tela única) | ~4 s |
| 5 | Produção | O roteiro novo / o resultado montado no mesmo padrão | ~4 s |
| 6 | Prova | O molde fica salvo / o resultado que o usuário vê (sem inventar números ou casos) | ~3–4 s |
| 7 | Escala | Isso é só um agente / só uma parte; a estrutura completa faz mais | ~3 s |
| 8 | CTA | Uma ação só ("Comenta QUERO" + teste grátis de 3 dias, no caso do Nexus CRM) | ~4 s |

Duração total alvo: 30–40 s. Nunca passar de 45 s.

## 4. Estilo (obrigatório)

- Sem rosto: gravação de tela, texto grande na tela, ou só mãos no celular/computador.
- Um bloco por corte; corte ou movimento a cada 2–3 segundos.
- Texto grande na tela em cada bloco, uma ideia por vez.
- Narração de IA rápida e animada, ritmo de Reels, nunca lenta ou de leitura.
- Legenda palavra por palavra embaixo, grande e legível.
- Música de fundo com batida, baixa atrás da voz.
- Nenhuma tela parada por mais de 3 segundos.
- Nunca falar o nome do produto na voz (no Nexus CRM: nunca dizer "Nexus" nem "Nexus CRM").
- Nunca inventar clientes, resultados, números ou depoimentos.
- Fechar só com o CTA combinado ("Comenta QUERO" + teste grátis de 3 dias).

## 5. Entradas do modelo (o que o usuário informa)

- `video_referencia`: link do Instagram ou arquivo do vídeo de referência (obrigatório).
- `tema`: o assunto do vídeo novo (ex.: cobrança automática de mensalidade).
- `dor`: a dor do público em uma frase.
- `solucao`: o jeito de resolver, sem o nome do produto.
- `cta`: o chamado final (padrão Nexus CRM: "Comenta QUERO" + teste grátis de 3 dias).

## 6. Saídas do modelo (o que o painel gera)

- `roteiro`: 8 blocos de texto, cada um com sua duração medida pela narração.
- `voz.mp3`: narração masculina pt-BR, rápida, blocos com pausas de 0,4 s.
- `musica.wav`: 30–40 s, com batida, livre de direitos.
- `clipes`: 2–3 clipes de IA de 5 s, 9:16, 1080x1920, sem rosto, sem texto, sem logo, conferidos (sem celular com tela dos dois lados, sem mão deformada, sem objeto mudando de forma).
- `cenas.json`: no formato de `scripts/video/reel-nexus-crm/exemplo/cenas.json` (tipos `clip`, `texto`, `logo`, `celular`, `quadro`, `cta`), cada `dur` batendo com o bloco da voz. A cena `logo` é só uma frase de curiosidade no campo `texto` (linhas separadas por `|`), nunca a logo.

## 7. Exemplo de referência (o vídeo Agency Machine, transcrito)

Narração (palavras do autor):
"Vídeo viral tem padrão e dá pra desmontar peça por peça. Meu Claude faz isso toda madrugada, com uma skill de engenharia reversa. Quem faz é um agente chamado Espião. Ele varre as redes e acha o vídeo que mais viralizou no meu nicho. Aí ele separa as peças. O gancho, que segura os primeiros segundos, o ritmo da fala, as cores e os cortes. Com isso, o agente de copy de conteúdo escreve um roteiro novo, e o agente de vídeo monta no mesmo padrão. O vídeo dos outros vira molde. O conteúdo é todo meu e o molde fica salvo pro próximo vídeo. Foi assim que eu viralizei em uma semana. E isso é a skill de um agente só. A estrutura tem 15 agentes que editam vídeo, criam oferta, espionam concorrente e montam página. Chama Agency Machine, um arquivo que você instala no Claude em poucos minutos. Clica aqui abaixo e conhece o Agency Machine na próxima página."

Textos na tela, em ordem: "Vídeo viral tem padrão", "PEÇA POR PEÇA", "VIRAL", "GANCHO", "RITMO", "CORES", "CORTES", "NO MEU CLAUDE", "Skill de engenharia reversa" / "ENGENHARIA REVERSA", "ESPIÃO" / "ESPIÃO DE MERCADO" / "UM AGENTE", "Copy de Conteúdo", "ESCREVE UM ROTEIRO NOVO", "ROTEIRO NOVO · MESMO PADRÃO", "UM AGENTE SÓ", "AGENCY MACHINE", "Instalando o Agency Machine" (barra de progresso em 88%), selo "Claude" no rodapé.

Mapeamento dos blocos do exemplo: 1 Gancho = "Vídeo viral tem padrão…"; 2 Método = "Meu Claude faz isso toda madrugada…"; 3 O agente = "Quem faz é um agente chamado Espião…"; 4 As peças = "Aí ele separa as peças. O gancho… as cores e os cortes."; 5 Produção = "o agente de copy… escreve um roteiro novo, e o agente de vídeo monta no mesmo padrão."; 6 Prova = "O vídeo dos outros vira molde… Foi assim que eu viralizei em uma semana."; 7 Escala = "E isso é a skill de um agente só. A estrutura tem 15 agentes…"; 8 CTA = "Chama Agency Machine… Clica aqui abaixo…".

## 8. O que este modelo NÃO faz

- Não garante viralizar: o molde aumenta a chance, o resultado depende do conteúdo.
- Não copia o vídeo de referência nem usa a imagem, a voz ou a marca de terceiros.
- Não inventa prova ("viralizei em uma semana" é afirmação do autor do vídeo de referência, não deste modelo).
- Não instala nada no Claude sozinho nem depende de serviço externo acordado: tudo acontece dentro do painel, que só chama o GitHub.
