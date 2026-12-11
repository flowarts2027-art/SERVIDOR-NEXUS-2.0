"""Voz Alex (Kokoro, a mesma que o Muse testou no Kaggle) feita cena por cena (11/12/2026).

O Rodrigo achou a voz do Kaggle (Kokoro, voz pm_alex) muito boa. Ela é a reserva quando o limite
diário do Gemini (Algieba original) acaba. Leve: roda na CPU do GitHub em poucos segundos.

Uso: voz_kokoro_cenas.py TEXTO.txt SAIDA.wav [VOZ]

Cada LINHA do texto é uma cena. Grava SAIDA.wav e SAIDA.wav.tempos.json com o segundo em que
cada linha começa a ser falada (igual ao clonar_voz.py e ao voz_ms_cenas.py).
"""
import json, sys, time
import numpy as np
import soundfile as sf
from kokoro import KPipeline

texto_arq, saida = sys.argv[1], sys.argv[2]
voz = sys.argv[3] if len(sys.argv) > 3 else "pm_alex"
cenas = [l.strip() for l in open(texto_arq, encoding="utf-8").read().splitlines() if l.strip()]
SR, PAUSA = 24000, 0.25

t0 = time.time()
pipeline = KPipeline(lang_code="p")  # "p" = português do Brasil
partes, tempos, amostras = [], [], 0
silencio = np.zeros(int(SR * PAUSA), dtype=np.float32)
for cena in cenas:
    tempos.append(round(amostras / SR, 2))
    for _, _, audio in pipeline(cena, voice=voz, speed=1.0):
        a = audio.numpy() if hasattr(audio, "numpy") else np.asarray(audio)
        partes.append(a.astype(np.float32)); amostras += len(a)
    partes.append(silencio); amostras += len(silencio)
    print("ok:", cena[:50], flush=True)
if not amostras:
    sys.exit("Kokoro não gerou áudio")
sf.write(saida, np.concatenate(partes), SR)
json.dump(tempos, open(saida + ".tempos.json", "w"))
print("voz Kokoro em", round(time.time() - t0), "s;", len(cenas), "cenas,", round(amostras / SR, 1), "s", flush=True)
