"""Voz Algieba clonada com o Chatterbox Multilingual (CPU). Aprovada pelo Rodrigo em 10/12/2026.

Uso: clonar_voz.py REF.wav TEXTO.txt SAIDA.wav

Cada LINHA do texto é uma cena do vídeo (11/12/2026). O programa grava, ao lado da saída,
SAIDA.wav.tempos.json com o segundo em que cada linha começa a ser falada, para o modelo
mostrar a embalagem ou a vantagem certa na hora certa.
"""
import json, re, sys, time
import torch, torchaudio as ta
from chatterbox.mtl_tts import ChatterboxMultilingualTTS

ref, texto_arq, saida = sys.argv[1], sys.argv[2], sys.argv[3]
texto = open(texto_arq, encoding="utf-8").read().strip()
cenas = [l.strip() for l in texto.splitlines() if l.strip()]
t0 = time.time()
modelo = ChatterboxMultilingualTTS.from_pretrained(device="cpu")
print("modelo carregado em", round(time.time() - t0), "s", flush=True)


def pedacos_da_cena(cena):
    """frases curtas: o modelo fica mais estável em trechos de até ~240 caracteres"""
    frases, atual = [], ""
    for f in re.split(r"(?<=[.?!])\s+", cena):
        if len(atual) + len(f) > 240 and atual:
            frases.append(atual); atual = f
        else:
            atual = (atual + " " + f).strip()
    if atual:
        frases.append(atual)
    return frases


audio, tempos, amostras = [], [], 0
pausa = torch.zeros(1, int(modelo.sr * 0.25))
t1 = time.time()
for cena in cenas:
    tempos.append(round(amostras / modelo.sr, 2))
    for f in pedacos_da_cena(cena):
        wav = modelo.generate(f, language_id="pt", audio_prompt_path=ref, exaggeration=0.5, cfg_weight=0.5)
        audio += [wav, pausa]
        amostras += wav.shape[1] + pausa.shape[1]
        print("ok:", f[:50], flush=True)
ta.save(saida, torch.cat(audio, dim=1), modelo.sr)
json.dump(tempos, open(saida + ".tempos.json", "w"))
print("voz clonada em", round(time.time() - t1), "s para", len(texto), "caracteres;", len(cenas), "cenas", flush=True)
