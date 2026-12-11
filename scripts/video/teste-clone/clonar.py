"""Teste de clonagem (10/12/2026): clona a voz Algieba do Gemini com o Chatterbox Multilingual (CPU)."""
import sys, time, torch, torchaudio as ta
from chatterbox.mtl_tts import ChatterboxMultilingualTTS

ref, texto_arq, saida = sys.argv[1], sys.argv[2], sys.argv[3]
texto = open(texto_arq, encoding="utf-8").read().strip()
t0 = time.time()
modelo = ChatterboxMultilingualTTS.from_pretrained(device="cpu")
print("modelo carregado em", round(time.time() - t0), "s", flush=True)
# frases curtas: o modelo fica mais estável em trechos de até ~250 caracteres
import re
frases, atual = [], ""
for f in re.split(r"(?<=[.?!])\s+", texto):
    if len(atual) + len(f) > 240 and atual:
        frases.append(atual); atual = f
    else:
        atual = (atual + " " + f).strip()
if atual: frases.append(atual)
pedacos = []
t1 = time.time()
for f in frases:
    wav = modelo.generate(f, language_id="pt", audio_prompt_path=ref, exaggeration=0.5, cfg_weight=0.5)
    pedacos += [wav, torch.zeros(1, int(modelo.sr * 0.25))]
    print("ok:", f[:50], flush=True)
ta.save(saida, torch.cat(pedacos, dim=1), modelo.sr)
print("voz clonada em", round(time.time() - t1), "s para", len(texto), "caracteres", flush=True)
