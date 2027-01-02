"""Acha o começo e o fim de cada linha da fala pelas pausas da voz (01/01/2027).

Uso: pausas.py VOZ TEXTO.txt CAMPOS.json   (grava temposCenas e finsCenas; apaga legendaPalavras)
As histórias têm frases curtas, e o Whisper errava a entrada em mais de 1 s. Aqui cada linha termina numa pausa
de verdade: entre todas as combinações, fica a que melhor combina tamanho da frase com tempo de fala.
"""
import json, re, subprocess, sys, unicodedata
import numpy as np
ATRASO = 0.3; Q = 0.01


def pausas(voz, lim=0.045, menor=0.07):
    b = subprocess.run(["ffmpeg", "-v", "error", "-i", voz, "-ac", "1", "-ar", "16000", "-f", "s16le", "-"], capture_output=True, check=True).stdout
    s = np.frombuffer(b, np.int16).astype(np.float32); n = int(16000 * Q)
    e = np.sqrt((s[:len(s) // n * n].reshape(-1, n) ** 2).mean(1)); alto = e > max(np.percentile(e, 95) * lim, 1)
    idx = np.flatnonzero(alto); ini, fim = idx[0] * Q, (idx[-1] + 1) * Q
    P = [(a * Q, c * Q) for a, c in zip(idx[:-1] + 1, idx[1:]) if (c - a) * Q >= menor]
    # "E o post", "A legenda": a vogal solta do começo fica entre duas pausas; quem separa as frases é a maior
    return ini, fim, [p for i, p in enumerate(P) if not (i and p[0] - P[i - 1][1] < 0.22 and P[i - 1][1] - P[i - 1][0] > p[1] - p[0])]


def peso(l):  # sílabas contam mais que letras no tempo de fala
    t = "".join(ch for ch in unicodedata.normalize("NFD", l.lower()) if unicodedata.category(ch) != "Mn")
    return 1.0 + len(re.findall(r"[aeiouy]+", t)) + 0.12 * len(re.findall(r"[a-z]", t))


def linhas_no_tempo(voz, linhas):
    ini, fim, P = pausas(voz); n = len(linhas)
    if len(P) < n - 1: return None
    w = [peso(l) for l in linhas]; fala = fim - ini - sum(b - a for a, b in sorted(P, key=lambda p: p[0] - p[1])[:n - 1]); k = fala / sum(w)
    dentro = lambda a, b: sum(d - c for c, d in P if c > a and d < b)
    # M[j] = menor custo terminando a linha atual na pausa j
    M = {-1: (0.0, [])}
    for i in range(n):
        N = {}
        for j, (c, cam) in M.items():
            a = ini if j < 0 else P[j][1]
            for z in ([len(P)] if i == n - 1 else range(j + 1, len(P))):
                b = fim if z == len(P) else P[z][0]
                esp = k * w[i]; d = b - a - 0.7 * dentro(a, b)
                if d < 0.15: continue
                custo = c + (abs(np.log(d / esp))) ** 2 * 3 + 4.0 * dentro(a, b) - (0 if z == len(P) else 1.0 * min(0.5, P[z][1] - P[z][0]))
                if z not in N or custo < N[z][0]: N[z] = (custo, cam + [(a, b)])
        M = N
    if len(P) not in M: return None
    # começo fraco ("O", "A", "E"): com o ouvido mais fino, recua até 0,24 s dentro da mesma pausa
    _, _, fino = pausas(voz, 0.022, 0.05); r = M[len(P)][1]; ant = [0] + [b for _, b in r]
    return [(min([d for _, d in fino if max(a - 0.24, z) < d <= a] or [a]), b) for (a, b), z in zip(r, ant)]


if __name__ == "__main__":
    voz, txt, arq = sys.argv[1:4]
    L = [l.strip() for l in open(txt, encoding="utf-8").read().splitlines() if l.strip()]
    r = linhas_no_tempo(voz, L)
    if not r: sys.exit("as pausas não bastam: ficam os tempos do Whisper")
    c = json.load(open(arq))
    c["temposCenas"] = ",".join(f"{a + ATRASO:.2f}" for a, _ in r); c["finsCenas"] = ",".join(f"{b + ATRASO:.2f}" for _, b in r); c["legendaPalavras"] = "[]"
    json.dump(c, open(arq, "w"), ensure_ascii=False); print("pausas:", c["temposCenas"])
