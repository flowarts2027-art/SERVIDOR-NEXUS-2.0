// Editor de Reels (10/12/2026; abas, galeria em vídeo e áudio no mesmo dia).
// Fala só com /api/master/reels-editor/* (precisa do login do Master).
(() => {
  const API = "/api/master/reels-editor";
  const $ = id => document.getElementById(id);
  const abas = { modelos: $("aba-modelos"), editar: $("aba-editar"), videos: $("aba-videos"), auto: $("aba-auto") };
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

  const ehVideo = url => /\.(mp4|webm|mov)(\?|$)/i.test(String(url || ""));
  // miniatura: vídeo do banco (pet comendo) toca sem som e em loop; o resto é foto
  const miniatura = (src, lazy) => ehVideo(src)
    ? el("video", { src, muted: "", autoplay: "", loop: "", playsinline: "", preload: lazy ? "metadata" : "auto" })
    : el("img", { src, alt: "", ...(lazy ? { loading: "lazy" } : {}) });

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
    $("tela-auto").hidden = nome !== "auto";
    if (nome === "auto") prepararAuto();
    if (nome === "videos") carregarVideos();
    window.scrollTo({ top: 0 });
  }
  abas.modelos.onclick = () => abrir("modelos");
  abas.editar.onclick = () => atual && abrir("editar");
  abas.videos.onclick = () => abrir("videos");
  abas.auto.onclick = () => abrir("auto");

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
    const campoPet = c => /^pet\d+$/.test(c.id);
    $("campos").replaceChildren(...m.campos.filter(c => !campoPet(c)).map(c => montarCampo(c)));
    const pets = m.campos.filter(campoPet);
    if (pets.length) {
      const det = el("details", { class: "pets-bloco" }, el("summary", { text: "Fotos dos pets de cada embalagem (o editor escolhe pela raça)" }));
      pets.forEach(c => det.append(montarCampo(c)));
      $("campos").append(det);
    }
    function montarCampo(c) {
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
      const ehPet = c.id === "fotoPet" || /^pet\d+$/.test(c.id);
      doBanco.onclick = (ev) => { ev.preventDefault(); abrirBanco((url, item) => {
        oculto.value = url; input.value = "";
        caixa.querySelector("img")?.remove();
        caixa.append(el("img", { src: url, alt: "" }));
        const alvo = c.id === "imagem" ? "fotoPet" : (c.id.match(/^imagem(\d+)$/) ? "pet" + c.id.slice(6) : "");
        if (alvo && item && !ehPet) porFoto(alvo, petPara(item, 0));
      }, null, ehPet ? { marca: "Pets" } : {}); };
      caixa.append(input, doBanco, oculto);
      return caixa;
    }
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
        body: JSON.stringify({ modelo: atual.id, campos, musica, voz: vozUrl, cliente: cliente.nexus || "" }) });
      aviso("Pedido enviado. Ele fica pronto em uns 3 a 5 minutos na aba 3. Meus vídeos.", "ok");
    } catch (e) { aviso(e.message, "bad"); }
    $("gerar").disabled = false;
  }
  $("gerar").onclick = gerar;

  // ===== Gerador automático: vários vídeos diferentes de uma linha =====
  const sorteia = lista => lista[Math.floor(Math.random() * lista.length)];
  const embaralha = lista => lista.map(v => [Math.random(), v]).sort((a, b) => a[0] - b[0]).map(([, v]) => v);
  const ehOficial = b => /oficial/.test(b.tipo);

  function prepararAuto() {
    const lista = (banco || []).filter(b => b.marca === cliente.banco && /^embalagem/.test(b.tipo));
    const linhas = [...new Set(lista.map(b => b.linha))];
    $("auto-linha").replaceChildren(...linhas.map(l => el("option", { value: l, text: l })));
    if (!cliente.banco) aviso2("Escolha um cliente lá em cima (ex.: Adimax).", "bad");
    else if (!linhas.length) aviso2("Ainda não tem embalagens deste cliente no banco.", "bad");
    else aviso2("");
  }
  function aviso2(t, tipo = "wait") { $("auto-aviso").replaceChildren(t ? el("p", { class: tipo, text: t }) : ""); }

  function trocaTexto(t, linha, especie) {
    const esp = especie === "Cães" ? "cães" : especie === "Gatos" ? "gatos" : "cães e gatos";
    return String(t).replaceAll("{linha}", linha).replaceAll("{LINHA}", linha.toUpperCase()).replaceAll("{especie}", esp);
  }

  function planejar(linha, especie, qtd) {
    const doCliente = (banco || []).filter(b => b.marca === cliente.banco && b.linha === linha);
    const daEspecie = b => !especie || String(b.especie || "").includes(especie) || b.especie === "Cães e Gatos";
    const packs = doCliente.filter(b => /^embalagem/.test(b.tipo) && daEspecie(b));
    const transparentes = packs.filter(ehOficial).length >= 3 ? packs.filter(ehOficial) : packs;
    const brancos = packs.filter(b => !ehOficial(b)).length >= 4 ? packs.filter(b => !ehOficial(b)) : packs;
    if (!packs.length) return [];
    const ordem = ["vitrine-da-linha", "produto-destaque", "notification-cascade", "share-sheet-carousel", "produto-destaque",
      "message-thread-reveal", "ai-chat-reveal", "notes-reveal", "vitrine-da-linha", "produto-destaque"];
    const paleta = cliente.paleta || [[cliente.todos?.corFundo || "#0a4a5c", cliente.todos?.corDestaque || "#f2b705"]];
    const filaProduto = embaralha(transparentes);
    const plano = [];
    for (let i = 0; i < qtd; i++) {
      const m = modelos.find(x => x.id === ordem[i % ordem.length]);
      if (!m) continue;
      const tem = id => m.campos.some(c => c.id === id);
      const campos = { ...(cliente.todos || {}), ...((cliente.modelos || {})[m.id] || {}) };
      for (const [k, op] of Object.entries((cliente.variacoes || {})[m.id] || {})) campos[k] = sorteia(op);
      for (const k of Object.keys(campos)) { if (!tem(k)) delete campos[k]; else campos[k] = trocaTexto(campos[k], linha, especie); }
      const [fundo, destaque] = paleta[i % paleta.length];
      if (tem("corFundo")) campos.corFundo = fundo;
      if (tem("corDestaque")) campos.corDestaque = destaque;
      let resumo = "";
      if (m.id === "vitrine-da-linha") {
        const fila = embaralha(transparentes).slice(0, 12);
        fila.forEach((b, k) => { campos["imagem" + (k + 1)] = b.arquivo; campos["nome" + (k + 1)] = nomeCurto(b.nome);
          const pet = petPara(b, k + i); if (pet) campos["pet" + (k + 1)] = pet.arquivo; });
        for (let k = fila.length + 1; k <= 20; k++) campos["imagem" + k] = "";
        resumo = fila.length + " embalagens";
      } else if (m.id === "produto-destaque") {
        const b = filaProduto[i % filaProduto.length];
        campos.imagem = b.arquivo; campos.titulo = nomeCurto(b.nome);
        const pet = petPara(b, i); if (pet) campos.fotoPet = pet.arquivo;
        resumo = nomeCurto(b.nome);
      } else if (m.id === "share-sheet-carousel") {
        embaralha(brancos).slice(0, 4).forEach((b, k) => { campos["slideImage" + (k + 1)] = b.arquivo; });
        resumo = "4 fotos";
      } else {
        const b = sorteia(brancos);
        const alvo = ["fotoProduto", "cardImage"].find(tem);
        if (alvo) { campos[alvo] = b.arquivo; resumo = nomeCurto(b.nome); }
        if (tem("fotoFundo")) {
          const pet = petPara(sorteia(packs), i) || sorteia(doCliente.filter(x => x.tipo === "cena com pet").concat([null]));
          if (pet) campos.fotoFundo = pet.arquivo;
        }
      }
      const musica = musicas.length ? "biblioteca:" + musicas[i % musicas.length].id : "";
      const voz = (cliente.vozes && cliente.vozes.length) ? trocaTexto(cliente.vozes[i % cliente.vozes.length], linha, especie) : "";
      plano.push({ modelo: m, campos, musica, vozTexto: voz, resumo });
    }
    return plano;
  }

  $("auto-gerar").onclick = async () => {
    const linha = $("auto-linha").value, especie = $("auto-especie").value;
    const qtd = Math.max(2, Math.min(10, Number($("auto-qtd").value) || 6));
    const comVoz = $("auto-voz").checked;
    if (!linha) { prepararAuto(); return; }
    const plano = planejar(linha, especie, qtd);
    if (!plano.length) { aviso2("Não achei embalagens dessa linha para essa escolha.", "bad"); return; }
    $("auto-gerar").disabled = true;
    const itens = plano.map(p => el("li", {}, p.modelo.titulo + " ", el("small", { text: "· " + p.resumo + " · na fila" })));
    $("auto-lista").replaceChildren(...itens);
    let ok = 0;
    for (let i = 0; i < plano.length; i++) {
      const p = plano[i], marca = itens[i].querySelector("small");
      try {
        let voz = "";
        if (comVoz && p.vozTexto) {
          marca.textContent = "· " + p.resumo + " · gerando a voz…";
          const vozes = ["Algieba", "Charon", "Puck", "Kore", "Aoede", "Sulafat"];
          voz = (await api("/voz", { method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ texto: p.vozTexto, voz: vozes[i % vozes.length], jeito: i % 2 ? "animado" : "normal" }) })).url;
        }
        marca.textContent = "· " + p.resumo + " · mandando…";
        await api("/gerar", { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ modelo: p.modelo.id, campos: p.campos, musica: p.musica, voz, cliente: cliente.nexus || "" }) });
        marca.textContent = "· " + p.resumo + " · ✓ enviado"; ok++;
      } catch (e) { marca.textContent = "· " + p.resumo + " · erro: " + e.message; }
      await new Promise(r => setTimeout(r, 1200));
    }
    aviso2(ok + " vídeos mandados para montar. Eles aparecem em \"3. Meus vídeos\" em uns 3 a 6 minutos.", ok ? "ok" : "bad");
    $("auto-gerar").disabled = false;
  };

  // nome curto para a vitrine: tira a marca e o "Super Premium"
  const nomeCurto = n => {
    let t = String(n || "").replace(/^(F[óo]rmula Natural|Origens|Magnus)\s*/i, "")
      .replace(/\b(Super Premium|Premium Especial|Premium)\b\s*/gi, "").replace(/\bPortes?\s+/gi, "")
      .replace(/\bSabor\s+/gi, "").replace(/\s+/g, " ").trim();
    if (t.length > 40) t = t.slice(0, 41).replace(/\s+\S*$/, "");  // corta na palavra, não no meio
    return t;
  };

  // pet da raça da embalagem: mesma raça > mesma fase > mesma espécie (fotos tipo "pet" do banco)
  function petPara(emb, k) {
    const pets = (banco || []).filter(b => b.tipo === "pet");
    if (!pets.length || !emb) return null;
    const especie = String(emb.especie || "");
    const mesmaEspecie = p => !especie || !p.especie || especie.includes(p.especie);
    // embalagem com raça: só cão daquela raça. Sem raça: pet genérico (sem raça) da mesma espécie.
    const racas = emb.raca || [];
    let cand = racas.length ? pets.filter(p => (p.raca || []).some(r => racas.includes(r)))
                            : pets.filter(p => !(p.raca || []).length && mesmaEspecie(p));
    if (!cand.length) return null;
    const naFase = cand.filter(p => p.fase && p.fase === emb.fase);
    if (naFase.length) cand = naFase;
    return cand[k % cand.length];  // varia o cão quando a mesma raça aparece várias vezes
  }

  function porFoto(nomeCampo, item) {
    const oculto = $("campos").querySelector(`input[type=hidden][name="${nomeCampo}"]`);
    if (!oculto) return;
    const caixa = oculto.closest("label");
    caixa?.querySelector("img, video")?.remove();
    oculto.value = item ? item.arquivo : "";
    if (item && caixa) caixa.append(miniatura(item.arquivo));
  }

  function encherLinha(m, lista) {
    const form = $("campos");
    const vagas = m.campos.filter(c => /^imagem\d+$/.test(c.id)).length;
    const usar = lista.slice(0, vagas);
    for (let k = 1; k <= vagas; k++) {
      const b = usar[k - 1];
      const oculto = form.querySelector(`input[type=hidden][name="imagem${k}"]`);
      const nome = form.querySelector(`input[name="nome${k}"]`);
      const caixa = oculto?.closest("label");
      caixa?.querySelector("img, video")?.remove();
      if (oculto) oculto.value = b ? b.arquivo : "";
      if (nome) nome.value = b ? nomeCurto(b.nome) : "";
      if (b && caixa) caixa.append(miniatura(b.arquivo));
      porFoto("pet" + k, b ? petPara(b, k) : null);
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
  async function abrirBanco(escolher, escolherLista, opcoes = {}) {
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
    const marcaFixa = opcoes.marca || cliente.banco;
    if (marcaFixa) {
      if (!marcas.includes(marcaFixa)) {
        aviso(opcoes.marca ? "Ainda não tem fotos de pets no banco. Elas vêm do Muse." : "Ainda não tem imagens deste cliente no banco. Mande as fotos para o Claude acrescentar.", "bad");
        return;
      }
      selMarca.value = marcaFixa; selMarca.disabled = true;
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
        && (!q || q.split(/\s+/).every(p => sem(b.nome + " " + (b.sublinha || "") + " " + (b.especie || "") + " " + (b.raca || []).join(" ")).includes(p))));
      ultimaLista = lista;
      contador.textContent = lista.length + " imagens";
      grade.replaceChildren(...lista.slice(0, 120).map(b => {
        const item = el("button", { type: "button", class: "banco-item", title: b.nome },
          miniatura(b.arquivo, true), el("span", { text: (ehVideo(b.arquivo) ? "🎬 " : "") + b.nome }));
        item.onclick = () => { if (escolher) { escolher(b.arquivo, b); fundo.remove(); } };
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
        const opcoes = clientes.filter(c => c.nexus);
        const sel = el("select", { class: "envio-cliente" }, ...opcoes.map(c => el("option", { value: c.nexus, text: c.nome })));
        if (v.cliente) sel.value = v.cliente;
        const enviar = el("button", { type: "button", class: "send", text: v.enviadoPara ? "✓ Enviado — enviar de novo" : "Enviar para o painel do cliente" });
        const msg = el("p", { class: "hint", text: v.enviadoPara ? "Enviado para " + (opcoes.find(c => c.nexus === v.enviadoPara)?.nome || v.enviadoPara) + ". Espera a aprovação do cliente." : "Vai com a legenda pronta do nicho. O cliente aprova e escolhe o dia." });
        enviar.onclick = async () => {
          enviar.disabled = true; msg.textContent = "Enviando…";
          try {
            await api("/enviar", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: v.id, clientId: sel.value }) });
            msg.textContent = "✓ Enviado. Já está no painel do cliente, esperando a aprovação dele."; enviar.textContent = "✓ Enviado";
          } catch (e) { msg.textContent = e.message; enviar.disabled = false; }
        };
        caixa.append(el("div", { class: "envio" }, el("label", {}, "Cliente", sel), enviar, msg));
      } else if (v.status === "erro") {
        caixa.append(el("p", { class: "alert", text: v.erro || "Deu erro. Tente gerar de novo." }));
      } else {
        caixa.append(el("p", { class: "hint", text: "Montando no GitHub…" }));
      }
      return caixa;
    }));
    if (videos.some(v => v.status === "gerando") && !$("tela-videos").hidden) espera = setTimeout(carregarVideos, 20000);
  }

  fetch("/banco/indice.json", { cache: "no-store" }).then(r => r.json()).then(d => { if (!banco) banco = d.imagens || []; }).catch(() => {});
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
