// Editor de Reels (10/12/2026; abas, galeria em vídeo e áudio no mesmo dia).
// Fala só com /api/master/reels-editor/* (precisa do login do Master).
(() => {
  const API = "/api/master/reels-editor";
  const $ = id => document.getElementById(id);
  const abas = { modelos: $("aba-modelos"), editar: $("aba-editar"), videos: $("aba-videos") };
  let modelos = [];
  let atual = null;
  let clientes = [];
  let cliente = { id: "geral", banco: "", todos: {}, modelos: {} };
  let musicas = [];
  let vozes = [];
  let musica = "";         // "", "biblioteca:<id>" ou link de arquivo que subiu
  let voz = { url: "", chave: "" }; // voz gerada e o texto/voz/jeito que a geraram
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

  function abrir(nome) {
    for (const [k, b] of Object.entries(abas)) b.setAttribute("aria-selected", String(k === nome));
    $("tela-modelos").hidden = nome !== "modelos";
    $("tela-editar").hidden = nome !== "editar";
    $("tela-videos").hidden = nome !== "videos";
    if (nome === "videos") carregarVideos();
    window.scrollTo({ top: 0 });
  }
  abas.modelos.onclick = () => abrir("modelos");
  abas.editar.onclick = () => atual && abrir("editar");
  abas.videos.onclick = () => abrir("videos");

  function aviso(texto, tipo = "wait") {
    $("aviso").replaceChildren(texto ? el("p", { class: tipo, text: texto }) : "");
  }

  const previa = id => "/reels-modelos/" + id + ".mp4";

  function mostrarGaleria() {
    $("galeria").replaceChildren(...modelos.map(m => {
      const v = el("video", { src: previa(m.id), poster: "/reels-modelos/" + m.id + ".jpg", muted: "", loop: "", playsinline: "", preload: "metadata" });
      v.muted = true;
      const b = el("button", { type: "button", class: "modelo", title: m.descricao }, v,
        el("span", {}, m.titulo, el("small", { text: (m.duracaoVariavel ? "até " : "") + Math.round(m.duracao) + " segundos" })));
      const tocar = () => v.play().catch(() => {});
      const parar = () => { v.pause(); v.currentTime = 0; };
      b.onmouseenter = tocar; b.onfocus = tocar; b.onmouseleave = parar; b.onblur = parar;
      b.ontouchstart = tocar; // no celular, tocar no vídeo também mostra
      b.onclick = () => escolher(m);
      return b;
    }));
  }

  function escolher(m) {
    atual = m;
    musica = ""; voz = { url: "", chave: "" };
    $("musica-arquivo").value = ""; $("voz-texto").value = ""; $("voz-player").replaceChildren();
    mostrarMusicas();
    abas.editar.disabled = false;
    $("editar-titulo").textContent = m.titulo;
    $("editar-dur").textContent = (m.duracaoVariavel ? "até " : "") + String(Math.round(m.duracao));
    $("previa").src = previa(m.id);
    $("campos").replaceChildren(...m.campos.map(c => {
      if (c.tipo === "cor") {
        return el("label", {}, c.rotulo,
          el("input", { type: "color", name: c.id, value: c.padrao || "#000000", class: "cor-campo" }));
      }
      if (c.tipo === "texto") {
        return el("label", {}, c.rotulo,
          el("input", { type: "text", name: c.id, placeholder: c.padrao || "", maxlength: String(c.max || 120) }));
      }
      const caixa = el("label", { class: "img-campo" }, c.rotulo + (c.padrao === null ? " (vazio: usa a foto do modelo)" : ""));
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
      const doBanco = el("button", { type: "button", class: "send secundario banco-botao", text: "Escolher do banco" });
      doBanco.onclick = (ev) => { ev.preventDefault(); abrirBanco(url => {
        oculto.value = url; input.value = "";
        caixa.querySelector("img")?.remove();
        caixa.append(el("img", { src: url, alt: "" }));
      }); };
      caixa.append(input, doBanco, oculto);
      return caixa;
    }));
    const preset = { ...(cliente.todos || {}), ...((cliente.modelos || {})[m.id] || {}) };
    for (const [k, v] of Object.entries(preset)) {
      const campo = $("campos").querySelector(`input[name="${k}"]:not([type=hidden])`);
      if (campo) campo.value = v;
    }
    if (cliente.voz) $("voz-texto").value = cliente.voz;
    const vagas = m.campos.filter(c => /^imagem\d+$/.test(c.id)).length;
    if (vagas >= 6 && m.campos.some(c => c.id === "nome1")) {
      const b = el("button", { type: "button", class: "send", text: "Encher com a linha inteira (até " + vagas + " embalagens)" });
      b.onclick = () => abrirBanco(null, lista => encherLinha(m, lista));
      $("campos").prepend(el("div", { class: "linha-inteira" }, b,
        el("p", { class: "hint", text: "Escolha a marca, a linha e o tipo no banco; as fotos e os nomes entram sozinhos, na ordem." })));
    }
    aviso("");
    abrir("editar");
  }

  function mostrarMusicas() {
    const opcoes = [{ id: "", nome: "Sem música" }, ...musicas];
    $("musicas").replaceChildren(...opcoes.map(m => {
      const valor = m.id ? "biblioteca:" + m.id : "";
      const b = el("button", { type: "button", class: "musica", "aria-pressed": String(musica === valor) }, m.nome);
      if (m.id) b.append(el("small", { text: "▶ passe o mouse para ouvir" }));
      const a = m.id ? new Audio("/reels-musicas/" + m.id + ".mp3") : null;
      if (a) { b.onmouseenter = () => a.play().catch(() => {}); b.onmouseleave = () => { a.pause(); a.currentTime = 0; }; }
      b.onclick = () => { musica = valor; $("musica-arquivo").value = ""; mostrarMusicas(); };
      return b;
    }));
  }

  $("musica-arquivo").onchange = async () => {
    const f = $("musica-arquivo").files?.[0];
    if (!f) return;
    aviso("Subindo a música…");
    try {
      const fd = new FormData(); fd.append("audio", f);
      const r = await api("/audio", { method: "POST", body: fd });
      musica = r.url; mostrarMusicas();
      aviso("Sua música está pronta para usar.", "ok");
    } catch (e) { aviso(e.message, "bad"); $("musica-arquivo").value = ""; }
  };

  const chaveVoz = () => [$("voz-texto").value.trim(), $("voz-nome").value, $("voz-jeito").value].join("|");

  async function prepararVoz() {
    const texto = $("voz-texto").value.trim();
    if (!texto) { voz = { url: "", chave: "" }; return ""; }
    if (voz.url && voz.chave === chaveVoz()) return voz.url;
    aviso("Gerando a voz…");
    const r = await api("/voz", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ texto, voz: $("voz-nome").value, jeito: $("voz-jeito").value }) });
    voz = { url: r.url, chave: chaveVoz() };
    const dur = atual ? Math.round(atual.duracao) : 0;
    $("voz-player").replaceChildren(el("audio", { src: r.url, controls: "" }),
      el("p", { class: "hint", text: "A voz tem " + r.segundos + " s. O vídeo tem " + dur + " s." + (r.segundos > dur ? " Encurte o texto para caber." : "") }));
    aviso("");
    return r.url;
  }

  $("voz-gerar").onclick = async () => {
    $("voz-gerar").disabled = true;
    try { const u = await prepararVoz(); if (!u) aviso("Escreva o texto da narração primeiro.", "bad"); else $("voz-player").querySelector("audio")?.play(); }
    catch (e) { aviso(e.message, "bad"); }
    $("voz-gerar").disabled = false;
  };

  async function gerar() {
    if (!atual) return;
    const campos = {};
    new FormData($("campos")).forEach((v, k) => { if (typeof v === "string" && v.trim()) campos[k] = v.trim(); });
    $("gerar").disabled = true;
    try {
      const vozUrl = await prepararVoz();
      aviso("Mandando para montar…");
      await api("/gerar", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ modelo: atual.id, campos, musica, voz: vozUrl }) });
      aviso("Pedido enviado. Ele fica pronto em uns 3 a 5 minutos na aba 3. Meus vídeos.", "ok");
    } catch (e) { aviso(e.message, "bad"); }
    $("gerar").disabled = false;
  }
  $("gerar").onclick = gerar;

  // nome curto para a vitrine: tira a marca e o "Super Premium"
  const nomeCurto = n => String(n || "").replace(/^(F[óo]rmula Natural|Origens|Magnus)\s*/i, "")
    .replace(/\b(Super Premium|Premium Especial|Premium)\b\s*/gi, "").replace(/\s+/g, " ").trim().slice(0, 40);

  function encherLinha(m, lista) {
    const form = $("campos");
    const vagas = m.campos.filter(c => /^imagem\d+$/.test(c.id)).length;
    const usar = lista.slice(0, vagas);
    for (let k = 1; k <= vagas; k++) {
      const b = usar[k - 1];
      const oculto = form.querySelector(`input[type=hidden][name="imagem${k}"]`);
      const nome = form.querySelector(`input[name="nome${k}"]`);
      const caixa = oculto?.closest("label");
      caixa?.querySelector("img")?.remove();
      if (oculto) oculto.value = b ? b.arquivo : "";
      if (nome) nome.value = b ? nomeCurto(b.nome) : "";
      if (b && caixa) caixa.append(el("img", { src: b.arquivo, alt: "" }));
    }
    const linhas = [...new Set(usar.map(b => b.linha))];
    const t2 = form.querySelector('input[name="titulo2"]');
    if (t2 && linhas.length === 1) {
      const esp = [...new Set(usar.map(b => b.especie))];
      t2.value = ("Linha " + linhas[0] + (esp.length === 1 && esp[0] !== "Cães e Gatos" ? " " + esp[0] : "")).slice(0, 40);
    }
    aviso(usar.length + " embalagens na fila." + (lista.length > vagas ? " Ficaram de fora " + (lista.length - vagas) + ": use a busca para escolher uma parte da linha." : ""), "ok");
  }

  // Banco de imagens (fotos prontas por cliente e linha, em /banco/indice.json)
  let banco = null;
  async function abrirBanco(escolher, escolherLista) {
    if (!banco) {
      try { banco = (await (await fetch("/banco/indice.json", { cache: "no-store" })).json()).imagens || []; }
      catch { aviso("Não consegui abrir o banco de imagens.", "bad"); return; }
    }
    const fundo = el("div", { class: "banco-fundo", role: "dialog", "aria-label": "Banco de imagens" });
    const caixa = el("div", { class: "banco-caixa" });
    const marcas = [...new Set(banco.map(b => b.marca))];
    const linhas = [...new Set(banco.map(b => b.linha))];
    const tipos = [...new Set(banco.map(b => b.tipo))];
    const selMarca = el("select", {}, ...marcas.map(m => el("option", { value: m, text: m })));
    if (cliente.banco) {
      if (!marcas.includes(cliente.banco)) { aviso("Ainda não tem imagens deste cliente no banco. Mande as fotos para o Claude acrescentar.", "bad"); return; }
      selMarca.value = cliente.banco; selMarca.disabled = true;
    }
    const selLinha = el("select", {}, el("option", { value: "", text: "Todas as linhas" }), ...linhas.map(m => el("option", { value: m, text: m })));
    const selTipo = el("select", {}, el("option", { value: "", text: "Todos os tipos" }), ...tipos.map(m => el("option", { value: m, text: m })));
    const especies = [...new Set(banco.map(b => b.especie).filter(Boolean))];
    const selEsp = el("select", {}, el("option", { value: "", text: "Cães e gatos" }), ...especies.map(m => el("option", { value: m, text: m })));
    const busca = el("input", { type: "text", placeholder: "Procurar (ex.: fresh meat, filhote)" });
    const grade = el("div", { class: "banco-grade" });
    const contador = el("strong", { class: "banco-contador" });
    let ultimaLista = [];
    const fechar = el("button", { type: "button", class: "send secundario", text: "Fechar" });
    const sem = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    function mostrar() {
      const q = sem(busca.value);
      const lista = banco.filter(b => b.marca === selMarca.value && (!selLinha.value || b.linha === selLinha.value)
        && (!selTipo.value || b.tipo === selTipo.value) && (!selEsp.value || b.especie === selEsp.value)
        && (!q || q.split(/\s+/).every(p => sem(b.nome + " " + (b.sublinha || "") + " " + (b.especie || "")).includes(p))));
      ultimaLista = lista;
      contador.textContent = lista.length + " imagens";
      grade.replaceChildren(...lista.slice(0, 120).map(b => {
        const item = el("button", { type: "button", class: "banco-item", title: b.nome },
          el("img", { src: b.arquivo, alt: "", loading: "lazy" }), el("span", { text: b.nome }));
        item.onclick = () => { if (escolher) { escolher(b.arquivo); fundo.remove(); } };
        if (!escolher) item.style.cursor = "default";
        return item;
      }));
      if (!lista.length) grade.replaceChildren(el("p", { class: "hint", text: "Nada encontrado." }));
    }
    [selMarca, selLinha, selTipo, selEsp].forEach(s => s.onchange = mostrar);
    busca.oninput = mostrar;
    fechar.onclick = () => fundo.remove();
    fundo.onclick = ev => { if (ev.target === fundo) fundo.remove(); };
    const acoes = el("div", { class: "banco-acoes" }, fechar);
    if (escolherLista) {
      const usar = el("button", { type: "button", class: "send", text: "Usar estas na fila" });
      usar.onclick = () => { escolherLista(ultimaLista); fundo.remove(); };
      acoes.prepend(usar);
    }
    caixa.append(el("h2", { text: escolherLista ? "Escolha a linha" : "Banco de imagens" }),
      el("div", { class: "banco-filtros" }, selMarca, selLinha, selTipo, selEsp, busca), contador, grade, acoes);
    fundo.append(caixa);
    document.body.append(fundo);
    mostrar();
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
      const caixa = el("div", { class: "video" }, el("strong", { text: v.titulo }), el("small", { class: "hint", text: " · " + dataBR(v.criadoEm) }));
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
    if (videos.some(v => v.status === "gerando") && !$("tela-videos").hidden) espera = setTimeout(carregarVideos, 20000);
  }

  fetch("/reels-clientes.json", { cache: "no-store" }).then(r => r.json()).then(d => {
    clientes = d.clientes || [];
    let salvo = "";
    try { salvo = localStorage.getItem("reels-cliente") || ""; } catch { salvo = ""; }
    $("cliente").replaceChildren(...clientes.map(c => el("option", { value: c.id, text: c.nome })));
    const trocar = id => {
      cliente = clientes.find(c => c.id === id) || clientes[0] || cliente;
      $("cliente").value = cliente.id;
      try { localStorage.setItem("reels-cliente", cliente.id); } catch { /* sem memória do navegador */ }
      if (atual) escolher(atual); // reabre o modelo com os textos do cliente
    };
    $("cliente").onchange = () => trocar($("cliente").value);
    trocar(salvo || "geral");
  }).catch(() => {});

  api("/modelos").then(d => {
    modelos = d.modelos || []; musicas = d.musicas || []; vozes = d.vozes || [];
    $("voz-nome").replaceChildren(...vozes.map(v => el("option", { value: v.id, text: v.nome })));
    mostrarGaleria();
  })
    .catch(e => $("galeria").replaceChildren(el("p", { class: "alert", text: e.message })));
})();
