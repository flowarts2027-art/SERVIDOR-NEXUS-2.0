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
