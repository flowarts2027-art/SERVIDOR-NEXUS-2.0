"""Voz da Microsoft (edge-tts) feita cena por cena (11/12/2026).

Uso: voz_ms_cenas.py VOZ TEXTO.txt SAIDA.wav

Cada LINHA do texto é uma cena. Grava SAIDA.wav e SAIDA.wav.tempos.json com o segundo em que
cada linha começa a ser falada (igual ao clonar_voz.py).
"""
import json, subprocess, sys, tempfile, os

voz, texto_arq, saida = sys.argv[1], sys.argv[2], sys.argv[3]
cenas = [l.strip() for l in open(texto_arq, encoding="utf-8").read().splitlines() if l.strip()]
pasta = tempfile.mkdtemp()
SR, PAUSA = 24000, 0.25


def duracao(arq):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", arq],
                         capture_output=True, text=True, check=True).stdout
    return float(out.strip())


partes, tempos, t = [], [], 0.0
for i, cena in enumerate(cenas):
    txt = os.path.join(pasta, f"c{i}.txt"); mp3 = os.path.join(pasta, f"c{i}.mp3"); wav = os.path.join(pasta, f"c{i}.wav")
    open(txt, "w", encoding="utf-8").write(cena)
    for tentativa in range(3):
        if subprocess.run(["edge-tts", "--voice", voz, "--rate=+6%", "-f", txt, "--write-media", mp3]).returncode == 0:
            break
    else:
        sys.exit("edge-tts falhou na cena %d" % i)
    # cada cena com a pausa no fim, no mesmo formato, para juntar sem emenda
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", mp3, "-af", f"apad=pad_dur={PAUSA}", "-ar", str(SR), "-ac", "1", wav], check=True)
    tempos.append(round(t, 2))
    t += duracao(wav)
    partes.append(wav)

lista = os.path.join(pasta, "lista.txt")
open(lista, "w").write("".join(f"file '{p}'\n" for p in partes))
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", lista, "-c", "copy", saida], check=True)
json.dump(tempos, open(saida + ".tempos.json", "w"))
print("voz Microsoft:", len(cenas), "cenas,", round(t, 1), "s", flush=True)
