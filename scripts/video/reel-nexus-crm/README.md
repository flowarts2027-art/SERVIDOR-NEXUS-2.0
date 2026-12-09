# Fábrica de Reels do Nexus CRM

## Modo econômico (09/12/2026) — use este
O Muse entrega numa pasta: `cenas.json` + `voz.mp3` + `musica.wav` + clipes. A fábrica monta sozinha.

```
python fabrica.py PASTA --resumo   # 1 imagem com 8 quadros para conferir
python fabrica.py PASTA            # monta PASTA/reel-final.mp4
```
Roda no Claude (nuvem) ou no Claude Code do PC (com `/model sonnet`, que gasta menos).

### Tipos de cena no `cenas.json` (ver `exemplo/cenas.json`)
| tipo | campos |
|---|---|
| `clip` | `clip`, `dur`, `linhas` (1ª em cima, as outras embaixo), opcionais `etiqueta`, `cor_etiqueta`, `cartao` [texto pequeno, texto grande], `contador` [número, texto], `usar_ate` (segundos do clipe) |
| `texto` | `dur`, `linhas`, opcionais `fundo: "vermelho"`, `tempos` (segundo em que cada linha entra) |
| `logo` | `dur`, `texto` (frase de curiosidade, linhas separadas pela barra vertical; sem logo desde 09/12/2026) |
| `celular` | `dur`, `titulo`, `subtitulo`, `msgs` [{`de`: "nexus" ou "cliente", `texto`, `em`, opcional `botao`}], opcional `notif` {`icone`, `titulo`, `texto`, `em`} |
| `quadro` | `dur`, `titulo`, `colunas`, `cartoes` (por coluna: [nome, detalhe]), `move` {`cartao`: [coluna, posição], `para`, `em`}, opcional `total` [rótulo, valor antes, valor depois] |
| `cta` | `dur`, `palavra`, opcionais `clip`, `usar_ate`, `quem`, `selo` |

Cores no texto: `*amarelo*`, `_vermelho_`, `~verde~`. Se a soma dos `dur` não bater com a voz, a fábrica ajusta sozinha.

Regras: sem rosto do Rodrigo, sem logo da Meta/WhatsApp, nada de IPTV, notícia sempre verdadeira, só prometer função que o CRM tem. Sem logo e sem propaganda do Nexus (09/12/2026): o vídeo deixa a pessoa curiosa para comentar ou chamar no direct.

## Modo antigo
`reel.html` + `render.py`: molde fixo do Reels "notícia do Muse" (textos direto no HTML).
