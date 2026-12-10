// Editor de Reels (10/12/2026). Fala só com /api/master/reels-editor/* (precisa do login do Master).
(() => {
  const API = "/api/master/reels-editor";
  const $ = id => document.getElementById(id);
  let modelos = [];
  let atual = null;
  let espera = null;

  const el = (tag, attrs = {}, ...filhos) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "text") e.textContent = v; else if (v !== undefined && v !== null) e.setAttribute(k, v);
    }
    filhos.forEach(f => f && e.append(f));
    return e;
  };

  async function api(path, opts = {}) {
    const r = await fetch(API + path, { credentials: "same-origin", ...opts });
    if (r.status === 401) { location.href = "/api/master/access"; throw new Error("login"); }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.message || "Não deu certo. Tente de novo.");
    return data;
  }

  function aviso(texto, tipo = "wait") {
    $("aviso").replaceChildren(texto ? el("p", { class: tipo, text: texto }) : "");
  }

  function mostrarModelos() {
    const lista = $("modelos");
    lista.replaceChildren(...modelos.map(m => {
      const b = el("button", { type: "button", class: "modelo", "aria-pressed": String(atual?.id === m.id) },
        el("strong", { text: m.titulo }), el("small", { text: m.descricao + " (" + Math.round(m.duracao) + " s)" }));
      b.onclick = () => { atual = m; mostrarModelos(); mostrarCampos(); };
      return b;
    }));
  }

  function mostrarCampos() {
    $("campos-card").hidden = !atual;
    if (!atual) return;
    const form = $("campos");
    form.replaceChildren(...atual.campos.map(c => {
      if (c.tipo === "texto") {
        return el("label", {}, c.rotulo,
          el("input", { type: "text", name: c.id, placeholder: c.padrao || "", maxlength: String(c.max || 120) }));
      }
      const caixa = el("label", { class: "img-campo" }, c.rotulo + (c.padrao === "" ? "" : " (vazio: usa a foto do modelo)"));
      const input = el("input", { type: "file", accept: "image/jpeg,image/png,image/webp" });
      const oculto = el("input", { type: "hidden", name: c.id });
      input.onchange = async () => {
        const f = input.files?.[0];
        if (!f) return;
        aviso("Subindo a imagem…");
        try {
          const fd = new FormData(); fd.append("imagem", f);
          const r = await api("/imagem", { method: "POST", body: fd });
          oculto.value = r.url;
          caixa.querySelector("img")?.remove();
          caixa.append(el("img", { src: r.url, alt: "" }));
          aviso("");
        } catch (e) { aviso(e.message, "bad"); }
      };
      caixa.append(input, oculto);
      return caixa;
    }));
    aviso("");
    window.scrollTo({ top: $("campos-card").offsetTop - 10, behavior: "smooth" });
  }

  async function gerar() {
    if (!atual) return;
    const campos = {};
    new FormData($("campos")).forEach((v, k) => { if (typeof v === "string" && v.trim()) campos[k] = v.trim(); });
    $("gerar").disabled = true;
    aviso("Mandando para montar…");
    try {
      await api("/gerar", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ modelo: atual.id, campos }) });
      aviso("Pedido enviado. O vídeo aparece no passo 3 em uns 3 a 5 minutos.", "ok");
      carregarVideos();
    } catch (e) { aviso(e.message, "bad"); }
    $("gerar").disabled = false;
  }

  function dataBR(iso) {
    try { return new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }); } catch { return ""; }
  }

  async function carregarVideos() {
    clearTimeout(espera);
    let videos = [];
    try { videos = (await api("/videos")).videos || []; } catch (e) { $("videos").replaceChildren(el("p", { class: "alert", text: e.message })); return; }
    if (!videos.length) { $("videos").replaceChildren(el("p", { class: "hint", text: "Nenhum vídeo ainda." })); return; }
    $("videos").replaceChildren(...videos.map(v => {
      const caixa = el("div", { class: "video" }, el("strong", { text: v.titulo + " · " + dataBR(v.criadoEm) }));
      if (v.status === "pronto") {
        caixa.append(el("video", { src: v.videoUrl, controls: "", playsinline: "", preload: "metadata" }),
          el("a", { href: v.videoUrl, download: "reel-" + v.id + ".mp4", text: "Baixar vídeo" }));
      } else if (v.status === "erro") {
        caixa.append(el("p", { class: "alert", text: v.erro || "Deu erro. Tente gerar de novo." }));
      } else {
        caixa.append(el("p", { class: "hint", text: "Montando no GitHub…" }));
      }
      return caixa;
    }));
    if (videos.some(v => v.status === "gerando")) espera = setTimeout(carregarVideos, 20000);
  }

  $("gerar").onclick = gerar;
  api("/modelos").then(d => { modelos = d.modelos || []; mostrarModelos(); })
    .catch(e => $("modelos").replaceChildren(el("p", { class: "alert", text: e.message })));
  carregarVideos();
})();
