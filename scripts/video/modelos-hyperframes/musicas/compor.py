"""Compõe as músicas próprias do Editor de Reels (sem direito autoral: tudo sintetizado aqui).

Uso: python compor.py PASTA_SAIDA   ->  gera animada.mp3, calma.mp3, corporativa.mp3, urgente.mp3 (32 s cada)
Precisa: numpy, scipy e ffmpeg.
"""
import pathlib, subprocess, sys
import numpy as np
from scipy.signal import lfilter, butter

SR = 44100
DUR = 32.0
N = int(SR * DUR)
rng = np.random.default_rng(7)


def nota(n):  # número MIDI -> Hz
    return 440.0 * 2 ** ((n - 69) / 12)


def env(n, a=0.005, d=0.15, s=0.0, r=0.05):
    t = np.arange(n) / SR
    e = np.minimum(1, t / max(a, 1e-4))
    e = e * (s + (1 - s) * np.exp(-np.maximum(0, t - a) / max(d, 1e-4)))
    rel = int(r * SR)
    if rel and rel < n:
        e[-rel:] *= np.linspace(1, 0, rel)
    return e


def osc(f, n, tipo="sine"):
    t = np.arange(n) / SR
    ph = 2 * np.pi * f * t
    if tipo == "saw":
        return sum(np.sin(k * ph) / k for k in range(1, 12)) * 0.6
    if tipo == "square":
        return sum(np.sin(k * ph) / k for k in range(1, 12, 2)) * 0.8
    if tipo == "tri":
        return sum(((-1) ** ((k - 1) // 2)) * np.sin(k * ph) / k ** 2 for k in range(1, 12, 2)) * 0.8
    return np.sin(ph)


def por(buf, inicio, som, ganho=1.0):
    i = int(inicio * SR)
    if i >= len(buf):
        return
    fim = min(len(buf), i + len(som))
    buf[i:fim] += som[: fim - i] * ganho


def lowpass(x, fc):
    b, a = butter(2, fc / (SR / 2))
    return lfilter(b, a, x)


def eco(x, atraso=0.3, fb=0.35, mix=0.25):
    d = int(atraso * SR)
    y = x.copy()
    for k in range(1, 5):
        y[d * k:] += x[: len(x) - d * k] * (fb ** k) * mix * 3
    return y


def kick(n=int(0.35 * SR)):
    t = np.arange(n) / SR
    f = 50 + 90 * np.exp(-t * 30)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 9)


def snare(n=int(0.25 * SR)):
    t = np.arange(n) / SR
    return (rng.standard_normal(n) * 0.6 + np.sin(2 * np.pi * 190 * t) * 0.4) * np.exp(-t * 18)


def hat(n=int(0.06 * SR)):
    x = rng.standard_normal(n)
    x = x - lowpass(x, 7000)
    return x * np.exp(-np.arange(n) / SR * 60)


def acorde(buf, t0, dur, notas, tipo="saw", ganho=0.08, fc=2500, a=0.02, d=1.0, s=0.6):
    n = int(dur * SR)
    som = sum(osc(nota(m), n, tipo) for m in notas) * env(n, a, d, s, 0.1)
    por(buf, t0, lowpass(som, fc), ganho)


def faixa(bpm, prog, estilo):
    """prog: lista de acordes (notas MIDI) de 1 compasso cada, repetida até o fim."""
    beat = 60 / bpm
    bar = beat * 4
    L = np.zeros(N)
    t = 0.0
    i = 0
    while t < DUR:
        ac = prog[i % len(prog)]
        raiz = ac[0] - 12
        if estilo == "animada":
            acorde(L, t, bar, ac, "saw", 0.05, 1800, d=0.4, s=0.5)
            for b in range(4):
                por(L, t + b * beat, kick(), 0.55)
                por(L, t + b * beat + beat / 2, hat(), 0.12)
                if b % 2: por(L, t + b * beat, snare(), 0.25)
                por(L, t + b * beat + beat / 2, osc(nota(raiz), int(beat / 2 * SR), "square") * env(int(beat / 2 * SR), d=0.12), 0.09)
            for k in range(8):
                m = ac[k % len(ac)] + 12
                por(L, t + k * beat / 2, osc(nota(m), int(0.18 * SR), "tri") * env(int(0.18 * SR), d=0.08), 0.06)
        elif estilo == "calma":
            acorde(L, t, bar, ac, "tri", 0.07, 1200, a=0.3, d=2.0, s=0.7)
            por(L, t, kick(), 0.3); por(L, t + 2.5 * beat, kick(), 0.22)
            por(L, t + beat, snare() * 0.5, 0.15); por(L, t + 3 * beat, snare() * 0.5, 0.15)
            for b in range(8): por(L, t + b * beat / 2, hat(), 0.05)
            for k, m in enumerate([ac[2] + 12, ac[1] + 12, ac[0] + 12]):
                por(L, t + k * beat * 1.25, osc(nota(m), int(0.6 * SR)) * env(int(0.6 * SR), d=0.4), 0.06)
            por(L, t, osc(nota(raiz), int(bar * SR)) * env(int(bar * SR), a=0.05, d=2, s=0.5), 0.12)
        elif estilo == "corporativa":
            acorde(L, t, bar, ac, "sine", 0.07, 3000, a=0.01, d=0.9, s=0.3)
            for k in range(8):
                m = ac[(k * 2) % len(ac)] + 12
                por(L, t + k * beat / 2, osc(nota(m), int(0.3 * SR), "tri") * env(int(0.3 * SR), d=0.18), 0.07)
            for b in range(4):
                por(L, t + b * beat, kick(), 0.4)
                por(L, t + b * beat + beat / 2, hat(), 0.08)
            por(L, t + beat, snare(), 0.18); por(L, t + 3 * beat, snare(), 0.18)
            por(L, t, osc(nota(raiz), int(bar * SR), "tri") * env(int(bar * SR), d=1.5, s=0.4), 0.12)
        else:  # urgente
            acorde(L, t, bar, ac, "saw", 0.045, 2200, a=0.005, d=0.2, s=0.7)
            for k in range(16):
                por(L, t + k * beat / 4, osc(nota(raiz), int(beat / 4 * SR), "saw") * env(int(beat / 4 * SR), d=0.06), 0.07)
                por(L, t + k * beat / 4, hat(), 0.07)
            for b in range(4):
                por(L, t + b * beat, kick(), 0.6)
                if b % 2: por(L, t + b * beat, snare(), 0.3)
        t += bar
        i += 1
    L = eco(L, beat * 0.75, 0.3, 0.12)
    # entrada e saída suaves
    fade = int(0.8 * SR)
    L[:fade] *= np.linspace(0, 1, fade)
    L[-int(2 * SR):] *= np.linspace(1, 0, int(2 * SR))
    L = L / (np.max(np.abs(L)) + 1e-9) * 0.85
    R = np.roll(L, int(0.012 * SR)) * 0.9 + L * 0.1  # um pouco de largura estéreo
    return np.stack([L, R], 1)


FAIXAS = {
    "animada": (124, [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]),   # Am F C G
    "calma": (82, [[60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 65]]),  # Cmaj7 Am7 Fmaj7 G7
    "corporativa": (104, [[60, 64, 67], [55, 59, 62], [57, 60, 64], [53, 57, 60]]),  # C G Am F
    "urgente": (128, [[52, 55, 59], [52, 55, 59], [48, 52, 55], [50, 54, 57]]),   # Em Em C D
}

if __name__ == "__main__":
    out = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else ".")
    out.mkdir(parents=True, exist_ok=True)
    for nome, (bpm, prog) in FAIXAS.items():
        st = faixa(bpm, prog, nome)
        raw = (st * 32767).astype("<i2").tobytes()
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "s16le", "-ar", str(SR), "-ac", "2", "-i", "-",
                        "-c:a", "libmp3lame", "-b:a", "128k", str(out / f"{nome}.mp3")], input=raw, check=True)
        print("ok", nome)
