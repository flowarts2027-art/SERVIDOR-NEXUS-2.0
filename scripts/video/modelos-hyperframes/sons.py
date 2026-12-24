"""Trilha de sons dos cortes (24/12/2026): vento na troca de cena, batida quando a embalagem chega, etc.

Uso: sons.py SONS.json SAIDA.wav
SONS.json vem do render_modelo.py: {"duracao": s, "sons": [[segundo, tipo, volume], ...]}.
Os sons são próprios do Nexus, feitos por conta neste arquivo (sem direito autoral de ninguém). Só biblioteca padrão.
Sem nenhum som na lista, não cria o arquivo e termina com erro (o vídeo segue sem os sons).
"""
import array, json, math, random, sys, wave

SR = 44100


def ruido(dur, corte, env):
    """ruído filtrado; corte(p) e env(p) recebem a posição de 0 a 1"""
    r, n, a, b, saida = random.Random(7), int(dur * SR), 0.0, 0.0, []
    for i in range(n):
        p = i / n
        k = 1 - math.exp(-2 * math.pi * corte(p) / SR)
        a += k * (r.uniform(-1, 1) - a); b += k * 0.25 * (a - b)   # passa-faixa simples
        saida.append((a - b) * env(p))
    return saida


def tom(dur, freq, env, forma=math.sin):
    n, fase, saida = int(dur * SR), 0.0, []
    for i in range(n):
        p = i / n
        fase += 2 * math.pi * freq(p) / SR
        saida.append(forma(fase) * env(p))
    return saida


def soma(*partes):
    n = max(len(x) for x in partes)
    return [sum(x[i] for x in partes if i < len(x)) for i in range(n)]


def normal(x, pico):
    m = max(abs(v) for v in x) or 1
    return [v / m * pico for v in x]


def fazer(tipo):
    e = math.exp
    if tipo == "vento":
        return normal(ruido(0.55, lambda p: 500 + 5200 * math.sin(math.pi * p) ** 2, lambda p: math.sin(math.pi * p) ** 2.2), 0.42)
    if tipo == "batida":
        return normal(soma(tom(0.55, lambda p: 48 + 95 * e(-p * 16), lambda p: e(-p * 6.5) * (1 - p)),
                           [v * 0.5 for v in ruido(0.09, lambda p: 2600, lambda p: e(-p * 7) * (1 - p))]), 0.8)
    if tipo == "toque":
        return normal(soma(tom(0.14, lambda p: 210 + 330 * e(-p * 9), lambda p: e(-p * 7) * (1 - p)),
                           [v * 0.3 for v in ruido(0.03, lambda p: 5000, lambda p: 1 - p)]), 0.42)
    if tipo == "subida":
        return normal(soma(ruido(0.6, lambda p: 700 + 7000 * p * p, lambda p: p * p * (1 if p < 0.96 else (1 - p) / 0.04)),
                           tom(0.6, lambda p: 180 + 420 * p, lambda p: 0.12 * p * p * (1 if p < 0.96 else (1 - p) / 0.04))), 0.34)
    if tipo == "brilho":
        notas = [(0.0, 1318.5), (0.07, 1760.0), (0.14, 2637.0)]
        return normal(soma(*[[0.0] * int(a * SR) + tom(0.9, lambda p, f=f: f, lambda p: e(-p * 6) * min(1, p * 90) * (1 - p)) for a, f in notas]), 0.22)
    raise KeyError(tipo)


def main():
    d = json.load(open(sys.argv[1]))
    if not d.get("sons"):
        sys.exit("nenhum som na lista")
    mix = array.array("f", bytes(4 * (int(float(d["duracao"]) * SR) + SR)))
    prontos = {}
    for t, tipo, vol in d["sons"]:
        try:
            som = prontos.get(tipo) or prontos.setdefault(tipo, fazer(tipo))
        except KeyError:
            print("som desconhecido:", tipo, file=sys.stderr); continue
        ini = max(0, int(float(t) * SR))
        for i, v in enumerate(som):
            if ini + i >= len(mix):
                break
            mix[ini + i] += v * float(vol)
    pcm = array.array("h", (int(max(-1, min(1, v)) * 32000) for v in mix[:-SR]))
    with wave.open(sys.argv[2], "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
    print("sons:", len(d["sons"]))


if __name__ == "__main__":
    main()
