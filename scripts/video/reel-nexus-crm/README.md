# Fábrica de Reels do Nexus CRM (09/12/2026)

Molde do Reels "notícia + chamada" (o do Muse, 28 s, 9:16, sem rosto). Divisão combinada com o Rodrigo:
o **Muse** entrega roteiro, narração (`voz.mp3`), música (`musica.wav`) e clipes de IA; o **Claude** só troca
textos e tempos aqui e renderiza. Assim o vídeo não é feito do zero a cada vez.

## Cenas (`reel.html`)
| # | Cena | O que trocar |
|---|---|---|
| 0 | Gancho: etiqueta NOVIDADE + frase palavra por palavra | `#s1` (w1 a w6) |
| 1 | Notícia: cartão + 3 tópicos + destaque grande | `#s2` (`#news`, `#c1`-`#c3`, `#h24`) |
| 2 | Virada: "MAS..." + frase + mensagens de "já pago amanhã" | `#s3` e a lista `bt` no script |
| 3 | Produto: logo → celular com cobrança e "Pix recebido" → quadro A pagar/Vence hoje/Atrasado/Pago | `#s4`, listas `cols` e `names` |
| 4 | Chamada: "Comenta PALAVRA" + teste grátis | `#s5` e a palavra em `scene(4)` |

Tempos: `window.DUR` no `reel.html` **e** `DUR` no `render.py` (iguais). Para achar os tempos, meça as pausas da voz:
`ffmpeg -i voz.mp3 -af silencedetect=n=-35dB:d=0.18 -f null -`

## Como gerar
1. Ponha `voz.mp3` e `musica.wav` nesta pasta.
2. Confira antes: `python render.py --shots 2 8 14 20 26` (gera `shot_*.jpg`).
3. Renderize: `python render.py` → `reel-final.mp4`. Para refazer só uma cena: `python render.py 3`.

Regras: sem rosto do Rodrigo, sem logo da Meta/WhatsApp, nada de IPTV, notícia sempre verdadeira.
Os arquivos gerados (`scene*.mp4`, `video.mp4`, `reel-final.mp4`, `shot_*.jpg`, áudios) não vão para o GitHub.
