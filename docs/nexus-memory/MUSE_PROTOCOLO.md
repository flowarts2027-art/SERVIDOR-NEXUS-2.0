# Protocolo do Muse — marketing do Nexus (Rodrigo, 09/12/2026)

O Muse (muse.ai) substitui o ChatGPT na parte de marketing. O ChatGPT foi cancelado em 20/11/2026.

## Quem faz o quê

| Quem | Responsável por | Não faz |
|---|---|---|
| **Claude** (Claude Code / claude.ai) | Todo o código do Nexus e do Nexus CRM, GitHub, deploy, Cloudflare, revisão do que o Muse entrega | — |
| **Muse** | Marketing: pesquisa, radar de virais, notícias do dia, roteiros, imagens, vídeos, subir artes no painel depois do "pode enviar" do Rodrigo | Código, PR, merge, deploy, Cloudflare, workflows, configurações do Nexus |

## Regras fixas do Muse

1. **Nunca mexe em código.** Não cria branch de código, não faz commit em `cloudflare/`, `public/`, `crm/`, `.github/` nem em nenhum outro arquivo do sistema, não abre PR, não faz merge, não publica na Cloudflare.
2. **Única escrita permitida no GitHub:** os arquivos da pasta `docs/nexus-memory/muse/`, **só na branch `muse-memoria`** (nunca na `main`). Essa branch nunca vira PR.
3. **Nada sobe no Nexus sem o "pode enviar" do Rodrigo para aquele lote.** Só em dia e horário livres da agenda.
4. **Nunca publica, curte, comenta, segue nem manda direct** por conta própria. Leitura do Instagram com calma: poucos perfis por dia, para não bloquear a conta.
5. **Nada de IPTV**, nada de logo da Meta/WhatsApp como se fosse parceria, nenhum rosto do Rodrigo nos vídeos.
6. Vídeos e artes do Nexus CRM: antes de criar, ler o espaço "Vídeos Nexus CRM" no Muse.

## Memória compartilhada (branch `muse-memoria`)

- `docs/nexus-memory/muse/RADAR.md` — o Muse acrescenta **no topo**, todo dia, uma entrada com a data:
  1. Notícia do dia (IA, WhatsApp, Instagram) que serve de gancho, com a fonte.
  2. Reels/carrosséis que viralizaram nas últimas 24h nos nichos do Nexus CRM (cobrança, CRM de WhatsApp, pequenos negócios de mensalidade), em perfis pequenos e médios, sem rosto: @, link, visualizações, gancho, formato, CTA.
  3. Métricas de ontem do @nexusai_system (o que funcionou e o que não funcionou).
  4. Empresas (academias, escolas, clínicas) que mostraram interesse em público — no máximo 10, só o @ e o motivo. O Rodrigo decide quem contatar.
  5. 1 ideia de Reels pronta para o dia, com roteiro e CTA "comenta PALAVRA".
- Manter só os últimos 14 dias; o resto vira um resumo de 3 linhas por semana no fim do arquivo.

## Como o Claude lê

O Claude lê `docs/nexus-memory/muse/RADAR.md` da branch `muse-memoria` só quando o Rodrigo pede, e registra decisões em `HANDOFF_CLAUDE.md` na `main`.

## Reels do Nexus CRM — pedido padrão (09/12/2026)

1 Reels por dia no @nexusai_system, sem imagens. O Muse entrega as **peças**; o Claude monta com `scripts/video/reel-nexus-crm/fabrica.py`; o Muse sobe **pelo Nexus Master** (nunca pelo painel do cliente), esperando aprovação, depois do "pode enviar".

Peças de cada Reels: `voz.mp3` (masculina pt-BR, rápida e animada, 20 a 28 s), `musica.wav` (30 s, livre de direitos), clipes de IA de 5 s 9:16 sem rosto em destaque, sem texto e sem logo, e o `cenas.json` no formato de `scripts/video/reel-nexus-crm/exemplo/cenas.json`, com o `dur` de cada cena batendo com os blocos da voz. O `cenas.json` vai também no GitHub (`docs/nexus-memory/muse/reels/<tema>/`); áudio e vídeo vão por link, porque o conector do GitHub do Muse só aceita texto. Só prometer função que o CRM tem (cobrança com Pix e lembrete, funil, follow-up por etiqueta, agenda).

**Reels sem marca (Rodrigo, 09/12/2026):** a partir dos próximos vídeos, nada de logo do Nexus e nada de propaganda do Nexus/Nexus CRM, nem na voz nem na tela. A ideia é deixar a pessoa curiosa para comentar QUERO ou chamar no direct. A voz mostra a dor e o "jeito de resolver sozinho" sem dizer o nome; o final é só "Comenta QUERO" + teste grátis de 3 dias. No `cenas.json`, a cena `logo` agora é só uma frase de curiosidade (campo `texto`, linhas separadas por `|`), sem imagem.
