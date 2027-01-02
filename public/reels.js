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

  async function apiCru(path, opts = {}) {
    const r = await fetch(API + path, { credentials: "same-origin", ...opts });
    if (r.status === 401) { location.href = "/api/master/access"; throw new Error("login"); }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(data.message || "Não deu certo. Tente de novo."); e.codigo = data.error || ""; throw e; }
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

  // modelos liberados para o cliente (Rodrigo, 10/12/2026): a Adimax começa só com "Ingredientes da ração";
  // cliente sem a lista vê todos. Para liberar mais, acrescente o id em "modelosLiberados" no reels-clientes.json.
  // 20/12/2026: Rodrigo tirou o "Produto em destaque" (abertura com foto parada, básico e curto demais); no lugar entrou
  // o "Foto viva 3D". Some da galeria e do "Gerar automático" para todos. Os vídeos já feitos continuam em "Meus vídeos".
  const RETIRADOS = new Set(["produto-destaque"]);
  const liberado = m => !RETIRADOS.has(m.id) && (!m.soPara || m.soPara.includes(cliente.id)) && (!cliente.modelosLiberados || cliente.modelosLiberados.includes(m.id));
  // 11/12/2026: estes modelos crescem até o tamanho da narração; o tempo do exemplo (11 s, 13 s) confundia
  const SEGUE_VOZ = new Set(["ingredientes-da-racao", "produto-destaque", "foto-viva-3d", "vitrine-da-linha", "nexus-em-movimento", "reels-todo-dia", "historias-reais"]);
  function duracaoTexto(m) {
    if (SEGUE_VOZ.has(m.id)) return "do tamanho da narração (uns 20 a 45 segundos)";
    return (m.duracaoVariavel ? "até " : "") + Math.round(m.duracao) + " segundos";
  }
  function mostrarGaleria() {
    $("galeria").replaceChildren(...modelos.filter(liberado).sort((a, b) => Boolean(b.historias) - Boolean(a.historias)).map(m => {
      const v = el("video", { src: previa(m.id), poster: "/reels-modelos/" + m.id + ".jpg", muted: "", loop: "", playsinline: "", preload: "metadata" });
      v.muted = true;
      const b = el("button", { type: "button", class: "modelo", title: m.descricao }, v,
        el("span", {}, m.titulo, el("small", { text: duracaoTexto(m) })));
      const tocar = () => v.play().catch(() => {});
      const parar = () => { v.pause(); v.currentTime = 0; };
      b.onmouseenter = tocar; b.onfocus = tocar; b.onmouseleave = parar; b.onblur = parar;
      b.ontouchstart = tocar; // no celular, tocar no vídeo também mostra
      b.onclick = () => escolher(m);
      return b;
    }));
  }

  function escolher(m) {
    atual = m; embAtual = null; vozAuto = ""; enviadoChave = "";
    musica = ""; voz = { url: "", chave: "" };
    $("musica-arquivo").value = ""; $("voz-texto").value = ""; $("voz-player").replaceChildren();
    mostrarMusicas();
    abas.editar.disabled = false;
    $("editar-titulo").textContent = m.titulo;
    $("editar-dur").textContent = (m.duracaoVariavel ? "até " : "") + String(Math.round(m.duracao));
    $("previa").src = previa(m.id);
    const campoPet = c => /^pet\d+$/.test(c.id);
    // Página curta (Rodrigo, 10/12/2026): em cima só o essencial (embalagem, nome, pet). O que o editor
    // preenche sozinho fica fechado em "Ver detalhes"; continua indo junto no vídeo.
    const AVANCADO = /^(etiqueta|selo|pergunta|tituloIngredientes|ingrediente\d|nomeIngrediente\d|beneficio\d|molecula\d|nomeMolecula\d|nutriente\d|fotoComendo|fraseComendo|vantagem\d|botao|rodape|logo|brandLogo|corFundo|corDestaque|nome\d+|final\d|imagem([5-9]|1\d|20))$/;
    const avancado = c => !m.historias && AVANCADO.test(c.id);  // histórias: são só 3 campos, tudo à vista
    const essenciais = m.campos.filter(c => !campoPet(c) && !avancado(c));
    const avancados = m.campos.filter(c => !campoPet(c) && avancado(c));
    $("campos").replaceChildren(...essenciais.map(c => montarCampo(c)));
    if (avancados.length) {
      const det = el("details", { class: "pets-bloco detalhes" },
        el("summary", { text: "Ver detalhes (o editor preenche sozinho: ingredientes, benefícios, vantagens, botão e cores)" }));
      avancados.forEach(c => det.append(montarCampo(c)));
      $("campos").append(det);
    }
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
      if (c.tipo === "elenco") return el("input", { type: "hidden", name: c.id });
      if (c.tipo === "opcao") {
        const s = el("select", { name: c.id, class: "opcao-campo" }, ...c.opcoes.map(o => el("option", { value: o.id, text: o.nome })));
        s.value = c.padrao;
        return el("label", {}, c.rotulo, s);
      }
      if (c.tipo === "texto") {
        // nome do ingrediente e vitaminas: só a composição oficial preenche (Rodrigo, 10/12/2026: tudo amarrado)
        if (/^(nomeIngrediente|nutriente|nomeMolecula|beneficio)\d$/.test(c.id)) {
          return el("label", {}, c.rotulo + " (automático)",
            el("input", { type: "text", name: c.id, readonly: "", class: "travado", placeholder: "Sai da composição da ração escolhida" }));
        }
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
          aviso(""); mostrarPrevia();
        } catch (e) { aviso(e.message, "bad"); }
      };
      const doBanco = el("button", { type: "button", class: "send secundario banco-botao", text: "Escolher do banco" });
      const ehPet = c.id === "fotoPet" || c.id === "videoPet" || c.id === "giroPet" || /^pet\d+$/.test(c.id);
      if (/^molecula\d$/.test(c.id)) {
        doBanco.onclick = (ev) => {
          ev.preventDefault();
          if (!embAtual) { aviso("Escolha primeiro a embalagem da ração.", "bad"); return; }
          const mols = moleculasDe(embAtual);
          if (!mols.length) { aviso("Ainda não tem molécula em vídeo de nenhum nutriente desta ração.", "bad"); return; }
          abrirBanco((url, item) => {
            porFoto(c.id, { arquivo: url });
            const nome = $("campos").querySelector(`[name="nomeMolecula${c.id.slice(8)}"]`); if (nome) nome.value = nomeMol(item);
          }, null, { marca: "Moléculas", somente: mols.map(m => m.arquivo) });
        };
        caixa.append(el("small", { class: "hint", text: "Só aparecem moléculas de vitaminas e nutrientes desta ração." }), doBanco, oculto);
        return caixa;
      }
      if (/^ingrediente\d$/.test(c.id)) {
        doBanco.onclick = (ev) => {
          ev.preventDefault();
          abrirBanco((url, item) => {
            const k = c.id.slice(11);
            const def = INGREDIENTES.find(x => x[0] === item?.ingrediente);
            const nome = def ? def[2] : String(item?.nome || "").replace(/\s*\(.*\)\s*$/, "");
            porFoto(c.id, { arquivo: url });
            const n = $("campos").querySelector(`[name="nomeIngrediente${k}"]`); if (n) n.value = nome;
            const b = $("campos").querySelector(`[name="beneficio${k}"]`); if (b) b.value = beneficioDe({ nome });
            atualizarIngredientes();
          }, null, { marca: "Ingredientes" });
        };
        const tirar = el("button", { type: "button", class: "send secundario", text: "Tirar" });
        tirar.onclick = (ev) => { ev.preventDefault(); const k = c.id.slice(11); porFoto(c.id, null);
          for (const n of ["nomeIngrediente", "beneficio"]) { const i = $("campos").querySelector(`[name="${n}${k}"]`); if (i) i.value = ""; }
          atualizarIngredientes(); };
        caixa.append(el("small", { class: "hint", text: "Escolha o vídeo do ingrediente. O nome, o benefício e a narração entram sozinhos." }), doBanco, tirar, oculto);
        return caixa;
      }
      doBanco.onclick = (ev) => { ev.preventDefault(); abrirBanco((url, item) => {
        oculto.value = url; input.value = "";
        caixa.querySelector("img, video")?.remove();
        caixa.append(miniatura(url));
        if (c.id === "imagem" && item) embAtual = item;
        // Equipamentos da obra (GILTEC, 16/12/2026): o equipamento escolhido traz nome e vantagem, e a narração acompanha
        if (/^equipamento\d$/.test(c.id) && item && item.tipo === "equipamento") {
          const k = c.id.slice(11);
          const n = $("campos").querySelector(`[name="nomeEquipamento${k}"]`); if (n) n.value = item.equipamento || item.nome;
          const v = $("campos").querySelector(`[name="vantagem${k}"]`); if (v) v.value = item.vantagem || "";
          porFoto("produto" + k, item.recorte ? { arquivo: item.recorte } : null);  // recorte do equipamento no cartão
          escreverNarracaoEquip();
        }
        if (c.id === "imagem" && item && atual?.id === "ingredientes-da-racao") preencherIngredientes(item);
        if (c.id === "imagem" && item) {  // Produto em destaque: tópicos e selo com os dados oficiais da ração
          const q = qualidade(item);
          for (const [k, v] of Object.entries(q)) { const inp = $("campos").querySelector(`[name="${k}"]`); if (inp && v) inp.value = v; }
          const tit = $("campos").querySelector('[name="titulo"]'); if (tit) tit.value = nomeCurto(item.nome);
          // 11/12/2026: o pet (foto e vídeo) quem escolhe é o Rodrigo; a embalagem só preenche textos e narração
          escreverNarracao(item);  // narração dos benefícios desta ração (Rodrigo, 10/12/2026)
        }
        // Vitrine (11/12/2026): escolheu uma embalagem, a linha dela entra inteira (até 8), com nomes e narração
        if (/^imagem\d+$/.test(c.id) && item && atual?.id === "vitrine-da-linha" && /^embalagem/.test(item.tipo || "")) encherLinha(atual, linhaDe(item));
        // escolheu o pet da abertura: o vídeo comendo, se ainda estiver vazio, sai da mesma raça (nunca dois cães diferentes)
        const vazio = n => !$("campos").querySelector(`input[type=hidden][name="${n}"]`)?.value;
        // fotoComendo é escolha manual do Rodrigo (qualquer vídeo do banco): não preencher/sobrescrever pelo automático por raça/composição
        if (false)
          porFoto("fotoComendo", (banco || []).find(b => b.tipo === "pet" && /comendo/.test(b.arquivo) && racaDe(b) === racaDe(item) && faseDe(b) === faseDe(item)) || null);
        mostrarPrevia();
      }, null, ehPet || c.id === "fotoComendo" || c.id === "videoArticulacoes" || c.id === "videoMusculatura" ? { marca: "Pets" }
        : ehEmbalagem(c.id) ? { filtro: b => /^embalagem/.test(b.tipo), ordem: b => (ehOficial(b) ? 0 : 1) }
        : /^equipamento\d$|^fotoAbertura$/.test(c.id) && atual?.id === "equipamentos-da-obra" ? { filtro: b => b.tipo === "equipamento" } : {}); };
      caixa.append(input, doBanco, oculto);
      return caixa;
    }
    const preset = { ...(cliente.todos || {}), ...((cliente.modelos || {})[m.id] || {}) };
    for (const [k, v] of Object.entries(preset)) {
      const campo = $("campos").querySelector(`input[name="${k}"]:not([type=hidden])`);
      if (campo) campo.value = v;
      // foto fixa do cliente (ex.: logo em /banco/marcas/) entra já escolhida (11/12/2026)
      else if (/^\/banco\//.test(String(v))) porFoto(k, { arquivo: v });
    }
    if (cliente.voz) { $("voz-texto").value = cliente.voz; vozAuto = cliente.voz; }
    // Nexus em movimento (12/12/2026): uma frase por cena (gancho, agenda, aprovar, QUERO, chamada)
    if (m.id === "nexus-em-movimento") { const t = narracaoMotion(); $("voz-texto").value = t; vozAuto = t; }
    // Equipamentos da obra (16/12/2026): já abre com 6 equipamentos sorteados (sem repetir os últimos vídeos)
    if (m.id === "equipamentos-da-obra") {
      const b = el("button", { type: "button", class: "send", text: "Sortear 6 equipamentos" });
      b.onclick = () => sortearEquipamentos();
      $("campos").prepend(el("div", { class: "linha-inteira" }, b,
        el("p", { class: "hint", text: "Escolhe 6 equipamentos diferentes e a cena da abertura, sem repetir os dos últimos vídeos. Dá para trocar um por um no \"Escolher do banco\"." })));
      sortearEquipamentos();
    }
    // Reels todo dia (12/12/2026): propaganda do serviço, uma frase por cena
    if (m.historias) prepararHistoria(m);
    for (const id of ["som-musicas", "dica-fala", "dica-racao", "dica-campos"]) $(id).hidden = Boolean(m.historias);
    if (m.id === "reels-todo-dia") { const t = narracaoTodoDia(); $("voz-texto").value = t; vozAuto = t; }
    mostrarPrevia();
    const vagas = m.campos.filter(c => /^imagem\d+$/.test(c.id)).length;
    if (vagas >= 6 && m.campos.some(c => c.id === "nome1")) {
      const b = el("button", { type: "button", class: "send", text: "Encher com a linha inteira" });
      b.onclick = () => abrirBanco(null, lista => encherLinha(m, lista));
      $("campos").prepend(el("div", { class: "linha-inteira" }, b,
        el("p", { class: "hint", text: "Escolha a marca, a linha e o tipo no banco; as fotos e os nomes entram sozinhos, na ordem." })));
    }
    aviso("");
    abrir("editar");
  }

  // Histórias com cenas reais (01/01/2027, pedido do Rodrigo): gente diferente em cada vídeo, como as rações da Adimax.
  // O Nexus lembra (usados.cenas) as pessoas, falas, formatos e cores que já saíram e usa primeiro as que nunca saíram.
  // Cada linha da fala é uma cena; as palavras podem mudar, a quantidade de linhas não.
  let pessoas = null, cenasUsadas = [], elencoAtual = {}, falaAtual = 0;
  const PAPEIS = { noite: "Cliente no celular à noite", preoc: "Preocupado", sorri: "Cliente feliz", dono: "Dono do negócio", trab: "Trabalhando", familia: "Em família", fome: "Cliente com fome", come: "Comendo" };
  const campoHist = n => $("campos").querySelector(`[name="${n}"]`);
  // nunca usado primeiro (embaralhado); depois, o usado há mais tempo
  const menosUsados = (lista, chave = x => x) => embaralha(lista).sort((a, b) => cenasUsadas.indexOf(chave(a)) - cenasUsadas.indexOf(chave(b)));
  function candidatos(papel, abertura) {
    const ramo = campoHist("ramo").value;
    let l = pessoas.filter(p => p.papel === papel && (!["trab", "dono"].includes(papel) || ramo === "geral" || p.ramo === ramo));
    if (papel === "dono" && ramo !== "geral" && l.length < 4) l = l.concat(pessoas.filter(p => p.papel === "dono" && p.ramo === "geral"));
    if (abertura) l = l.filter(p => p.cab >= .14 && p.cab <= .55);  // a palavra grande passa atrás da cabeça
    return menosUsados(l, p => p.id).map(p => p.id);
  }
  function sortearElenco() {
    if (!pessoas) return;
    const h = atual.historias[campoHist("historia").value];
    elencoAtual = {};
    for (const [papel, n] of Object.entries(h.elenco)) {
      const abre = papel === h.abre ? candidatos(papel, true).slice(0, 1) : [];
      elencoAtual[papel] = abre.concat(candidatos(papel).filter(i => !abre.includes(i))).slice(0, n);
    }
    mostrarElenco();
  }
  function mostrarElenco() {
    const h = atual.historias[campoHist("historia").value];
    campoHist("elenco").value = Object.entries(elencoAtual).filter(([, v]) => v.length).map(([k, v]) => k + ":" + v.join(",")).join(";");
    const ordem = Object.keys(elencoAtual).sort((a, b) => (b === h.abre) - (a === h.abre));
    $("elenco").replaceChildren(...ordem.flatMap(papel => elencoAtual[papel].map((id, k) => {
      const abre = papel === h.abre && k === 0;
      const b = el("button", { type: "button", class: "pessoa" + (abre ? " abre" : ""), title: "Clique para trocar" },
        el("img", { src: "/banco/pessoas/" + id + ".jpg", alt: PAPEIS[papel], loading: "lazy" }), el("span", { text: abre ? "Abertura" : PAPEIS[papel] }));
      b.onclick = () => {
        // próxima pessoa da fila do mesmo papel que ainda não está no vídeo
        const pode = candidatos(papel), fila = pessoas.filter(p => p.papel === papel && pode.includes(p.id) && (!abre || p.cab >= .06)).map(p => p.id);
        const dentro = Object.values(elencoAtual).flat(), i0 = fila.indexOf(id);
        const nova = fila.slice(i0 + 1).concat(fila.slice(0, i0 + 1)).find(i => !dentro.includes(i));
        if (nova) { elencoAtual[papel][k] = nova; mostrarElenco(); }
      };
      return b;
    })));
  }
  function falasDe(h, ramo) {
    const troca = h.trocas?.[ramo] || [];
    return [troca.concat(h.linhas.slice(troca.length)), ...(h.versoes || [])];
  }
  function escreverFala() {
    const hid = campoHist("historia").value, todas = falasDe(atual.historias[hid], campoHist("ramo").value);
    falaAtual %= todas.length;
    $("voz-texto").value = todas[falaAtual].join("\n").replaceAll("*", "");
    vozAuto = $("voz-texto").value;
    $("fala-qual").textContent = "Fala " + (falaAtual + 1) + " de " + todas.length;
  }
  const falaNova = () => {
    const hid = campoHist("historia").value, n = falasDe(atual.historias[hid], campoHist("ramo").value).length;
    falaAtual = Number(menosUsados([...Array(n).keys()].map(k => "fala-" + hid + "-" + k))[0].split("-").pop());
  };
  // "sortear" vira um formato e uma cor de verdade na hora de gerar, sem repetir o último
  function fecharSorteio(campos) {
    for (const n of ["formato", "cor"]) {
      if (campos[n] && campos[n] !== "sortear") continue;
      campos[n] = menosUsados(atual.campos.find(c => c.id === n).opcoes.map(o => o.id).filter(i => i !== "sortear"), i => n + "-" + i)[0];
    }
  }
  async function guardarHistoria(campos) {
    const novas = Object.values(elencoAtual).flat().concat("hist-" + campos.historia, "fala-" + campos.historia + "-" + falaAtual, "formato-" + campos.formato, "cor-" + campos.cor);
    cenasUsadas = cenasUsadas.filter(x => !novas.includes(x)).concat(novas);
    // o vídeo já foi mandado: se a memória falhar, só avisa no console
    await api("/usados", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ cliente: cliente.id, cenas: novas }) }).catch(e => console.warn("memória do elenco", e));
    sortearElenco(); falaNova(); escreverFala();  // já deixa o próximo vídeo diferente
  }
  function prepararHistoria(m) {
    const hist = campoHist("historia"), ramo = campoHist("ramo");
    let antes = ramo.value;
    const travarRamo = () => {
      const h = m.historias[hist.value];
      if (h.ramo) { if (!ramo.disabled) antes = ramo.value; ramo.value = h.ramo; ramo.disabled = true; }
      else if (ramo.disabled) { ramo.disabled = false; ramo.value = antes; }
    };
    const mudar = () => { travarRamo(); falaNova(); escreverFala(); sortearElenco(); };
    hist.onchange = mudar; ramo.onchange = mudar;
    const surpresa = el("button", { type: "button", class: "send", text: "🎲 Surpreenda-me (tudo diferente)" });
    surpresa.onclick = () => {
      hist.value = menosUsados(Object.keys(m.historias).filter(h => h !== hist.value), h => "hist-" + h)[0];
      if (!m.historias[hist.value].ramo) { ramo.disabled = false; ramo.value = antes = sorteia([...ramo.options].map(o => o.value)); }
      campoHist("formato").value = "sortear"; campoHist("cor").value = "sortear";
      mudar(); aviso("");
    };
    const outraFala = el("button", { type: "button", class: "send secundario", text: "Trocar a fala" });
    outraFala.onclick = () => { falaAtual++; escreverFala(); };
    const outras = el("button", { type: "button", class: "send secundario", text: "Trocar todas as pessoas" });
    outras.onclick = () => {
      const agora = Object.values(elencoAtual).flat(), guarda = cenasUsadas;
      cenasUsadas = cenasUsadas.filter(x => !agora.includes(x)).concat(agora); sortearElenco(); cenasUsadas = guarda;
    };
    $("campos").prepend(el("div", { class: "linha-inteira" }, surpresa,
      el("p", { class: "hint", text: "Ou escolha você mesmo aqui embaixo. A música e os sons entram sozinhos. O Nexus lembra quem já apareceu e usa primeiro quem nunca saiu." })));
    $("campos").append(el("div", { class: "linha-inteira" }, el("h3", { text: "Quem aparece (clique na pessoa para trocar)" }), el("div", { id: "elenco", class: "elenco" }), outras,
      el("h3", { text: "O que é falado" }), outraFala, el("span", { id: "fala-qual", class: "hint" }),
      el("p", { class: "hint", text: "Na fala, pode trocar as palavras, mas deixe uma frase em cada linha." })));
    falaAtual = 0; travarRamo(); escreverFala();
    Promise.all([pessoas || fetch("/banco/pessoas/indice.json", { cache: "no-store" }).then(r => r.json()).then(d => d.cenas),
      api("/usados?cliente=" + encodeURIComponent(cliente.id)).then(d => d.usados?.cenas || []).catch(() => [])])
      .then(([p, u]) => { pessoas = p; cenasUsadas = u; if (atual === m) { falaNova(); escreverFala(); sortearElenco(); } })
      .catch(() => aviso("Não consegui abrir o banco de pessoas. O vídeo sai com pessoas sorteadas.", "bad"));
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

  const ehMs = v => /^(ms|clone):/.test(String(v || ""));  // voz feita no GitHub (não gasta o Gemini)
  // troca a voz do Gemini pela da Microsoft do mesmo jeito (homem/mulher) quando o limite do dia acaba
  const AVISO_LIMITE = "Acabou o limite de hoje da voz do Gemini (volta amanhã de manhã). O vídeo não foi feito. Escolha na lista uma voz \"sem limite\" e gere de novo, ou espere até amanhã.";
  // devolve { url } (voz pronta do Gemini) ou { texto, ms } (a voz da Microsoft é feita no GitHub)
  async function prepararVoz() {
    const texto = $("voz-texto").value.trim();
    if (!texto) { voz = { url: "", chave: "" }; return {}; }
    if (ehMs($("voz-nome").value)) return { texto, ms: $("voz-nome").value };
    if (voz.url && voz.chave === chaveVoz()) return { url: voz.url };
    aviso("Gerando a voz…");
    let r;
    try {
      r = await apiCru("/voz", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ texto, voz: $("voz-nome").value, jeito: $("voz-jeito").value }) });
    } catch (e) {
      // 11/12/2026 (Rodrigo): nunca trocar a voz sozinho (a Alex saía robotizada sem ele escolher)
      if (e.codigo === "limite_gemini") { const x = new Error(AVISO_LIMITE); x.codigo = "limite_gemini"; throw x; }
      throw e;
    }
    voz = { url: r.url, chave: chaveVoz() };
    $("voz-player").replaceChildren(el("audio", { src: r.url, controls: "" }),
      el("p", { class: "hint", text: "A voz tem " + r.segundos + " s. O vídeo vai ter uns " + Math.round(r.segundos + 2) + " s (do tamanho da voz)." }));
    aviso("");
    return { url: r.url };
  }

  $("voz-gerar").onclick = async () => {
    $("voz-gerar").disabled = true;
    try {
      const u = await prepararVoz();
      if (!u.url && !u.texto) aviso("Escreva o texto da narração primeiro.", "bad");
      else if (u.url) $("voz-player").querySelector("audio")?.play();
      else $("voz-player").replaceChildren(el("p", { class: "hint", text: "Esta voz é feita na hora de montar o vídeo (não tem prévia aqui) e não tem limite por dia." }));
    }
    catch (e) { aviso(e.message, "bad"); }
    $("voz-gerar").disabled = false;
  };

  // Gerar (10/12/2026): um clique manda UM vídeo. O botão trava enquanto manda, o aviso fica embaixo dele
  // e o mesmo vídeo não sai de novo sem querer (o 2º clique igual só avisa; mude algo ou clique outra vez).
  let enviadoChave = "", confirmarRepetido = false, confirmarSemVoz = false;
  const avisoGerar = (t, tipo = "wait") => $("aviso-gerar").replaceChildren(t ? el("p", { class: tipo, text: t }) : "");
  async function gerar() {
    if (!atual || $("gerar").disabled) return;
    const campos = {};
    new FormData($("campos")).forEach((v, k) => { if (typeof v === "string" && v.trim()) campos[k] = v.trim(); });
    // sem narração o vídeo sai mudo e curto: avisa antes (Rodrigo, 10/12/2026); 2º clique gera assim mesmo
    if (!$("voz-texto").value.trim() && !confirmarSemVoz) {
      confirmarSemVoz = true;
      avisoGerar("Atenção: está sem narração, o vídeo vai sair sem voz e curto. Escreva a narração ou clique de novo para gerar assim.", "bad");
      return;
    }
    confirmarSemVoz = false;
    const chave = JSON.stringify([atual.id, campos, musica, chaveVoz()]);
    if (chave === enviadoChave && !confirmarRepetido) {
      confirmarRepetido = true;
      avisoGerar("Este vídeo já foi mandado. Se quiser uma cópia igual, clique de novo em Gerar vídeo.", "bad");
      return;
    }
    confirmarRepetido = false;
    $("gerar").disabled = true; $("gerar").textContent = "Mandando…";
    try {
      if (atual.historias) fecharSorteio(campos);
      avisoGerar("Preparando a voz…");
      const v = await prepararVoz();
      avisoGerar("Mandando para montar…");
      await api("/gerar", { method: "POST", headers: { "content-type": "application/json" },
        // vozTexto vai sempre (11/12/2026): com a voz do Gemini, o GitHub usa o texto para saber onde começa cada cena
        body: JSON.stringify({ modelo: atual.id, campos, musica, voz: v.url || "", vozTexto: v.texto || (v.url ? $("voz-texto").value.trim() : ""), vozMs: v.ms || "", cliente: cliente.nexus || "" }) });
      enviadoChave = chave;
      if (atual.historias) await guardarHistoria(campos);
      avisoGerar("✓ Pedido enviado (1 vídeo). Fica pronto em uns " + (atual.historias ? "5 a 8" : "4 a 6") + " minutos na aba 3. Meus vídeos.", "ok");
    } catch (e) { avisoGerar(e.message, "bad"); }
    $("gerar").disabled = false; $("gerar").textContent = "Gerar vídeo";
  }
  $("gerar").onclick = gerar;

  // ===== Gerador automático: vários vídeos diferentes de uma linha =====
  const sorteia = lista => lista[Math.floor(Math.random() * lista.length)];
  const embaralha = lista => lista.map(v => [Math.random(), v]).sort((a, b) => a[0] - b[0]).map(([, v]) => v);
  const ehOficial = b => /oficial/.test(b.tipo);

  // Sorteio sem repetir (Rodrigo, 11/12/2026): o Nexus guarda por cliente as rações e os pets já usados.
  let usadosAuto = { produtos: [], linhas: [], pets: [] }, usadosDe = "", corAuto = "sortear";
  const semAcento = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  // a mesma ração pode estar no banco em duas fotos (oficial e Muse): conta como uma só
  const chaveProduto = b => semAcento(b.marca + "|" + b.linha + "|" + nomeCurto(b.nome) + "|" + (b.especie || ""));
  const NOMES_CORES = ["Tema 1", "Tema 2", "Tema 3", "Tema 4", "Tema 5", "Tema 6", "Tema 7", "Tema 8"];

  function mostrarCores() {
    const paleta = cliente.paleta || [];
    const botao = (valor, rotulo, cores) => {
      const b = el("button", { type: "button", class: "cor-op", role: "radio", "aria-checked": String(corAuto === valor) },
        ...cores.map(c => { const i = el("i"); i.style.background = c; return i; }), rotulo);
      b.onclick = () => { corAuto = valor; mostrarCores(); };
      return b;
    };
    if (corAuto !== "sortear" && !paleta[Number(corAuto)]) corAuto = "sortear";
    $("auto-cores").replaceChildren(botao("sortear", "🎲 Sortear cores", []),
      ...paleta.map((p, k) => botao(String(k), NOMES_CORES[k] || "Tema " + (k + 1), p)));
  }

  async function carregarUsados() {
    if (!cliente.banco) return;
    try { usadosAuto = (await api("/usados?cliente=" + encodeURIComponent(cliente.id))).usados || usadosAuto; usadosDe = cliente.id; }
    catch { usadosAuto = { produtos: [], linhas: [], pets: [] }; usadosDe = ""; }
  }

  async function prepararAuto() {
    const lista = (banco || []).filter(b => b.marca === cliente.banco && /^embalagem/.test(b.tipo));
    const linhas = [...new Set(lista.map(b => b.linha))];
    $("auto-linha").replaceChildren(el("option", { value: "", text: "Todas as linhas (sorteio)" }),
      ...linhas.map(l => el("option", { value: l, text: l })));
    mostrarCores();
    if (!$("auto-voz-nome").options.length) $("auto-voz-nome").replaceChildren(...[...$("voz-nome").options].map(o => el("option", { value: o.value, text: o.textContent })));
    if (!cliente.banco) { aviso2("Escolha um cliente lá em cima (ex.: Adimax).", "bad"); return; }
    if (!linhas.length) { aviso2("Ainda não tem embalagens deste cliente no banco.", "bad"); return; }
    aviso2("");
    await carregarUsados();
    const total = new Set(lista.map(chaveProduto)).size;
    const usadas = new Set(usadosAuto.produtos).size;
    aviso2("Rações deste cliente que já viraram vídeo: " + Math.min(usadas, total) + " de " + total + ".", "ok");
  }
  function aviso2(t, tipo = "wait") { $("auto-aviso").replaceChildren(t ? el("p", { class: tipo, text: t }) : ""); }

  function trocaTexto(t, linha, especie) {
    const esp = especie === "Cães" ? "cães" : especie === "Gatos" ? "gatos" : "cães e gatos";
    return String(t).replaceAll("{linha}", linha).replaceAll("{LINHA}", linha.toUpperCase()).replaceAll("{especie}", esp);
  }

  // Uma foto por ração (prefere a oficial, de fundo transparente). Devolve a fila das que ainda não viraram
  // vídeo, embaralhada; quando acabam, começa a rodada nova (zerar) com as outras, sem repetir as desta vez.
  function filaSemRepetir(packs, qtd, usados) {
    const porChave = new Map();
    for (const b of embaralha(packs)) {
      const k = chaveProduto(b), ja = porChave.get(k);
      if (!ja || (!ehOficial(ja) && ehOficial(b))) porChave.set(k, b);
    }
    const unicos = [...porChave.values()];
    const ja = new Set(usados || []);
    let fila = embaralha(unicos.filter(b => !ja.has(chaveProduto(b))));
    let zerar = false;
    if (fila.length < qtd) {
      zerar = true;  // todas já foram usadas: rodada nova, as últimas usadas vão para o fim da fila
      const recentes = (usados || []).slice(-Math.floor(unicos.length / 2));
      const resto = embaralha(unicos.filter(b => !fila.includes(b)));
      resto.sort((a, b) => recentes.indexOf(chaveProduto(a)) - recentes.indexOf(chaveProduto(b)));
      fila = fila.concat(resto);
    }
    return { fila, zerar, unicos };
  }

  function planejar(linha, especie, qtd, usados = { produtos: [], linhas: [], pets: [] }) {
    const doCliente = (banco || []).filter(b => b.marca === cliente.banco && (!linha || b.linha === linha));
    const daEspecie = b => !especie || String(b.especie || "").includes(especie) || b.especie === "Cães e Gatos";
    const packs = doCliente.filter(b => /^embalagem/.test(b.tipo) && daEspecie(b));
    const brancos = packs.filter(b => !ehOficial(b)).length >= 4 ? packs.filter(b => !ehOficial(b)) : packs;
    if (!packs.length) return [];
    const ordem = ["vitrine-da-linha", "ingredientes-da-racao", "foto-viva-3d", "notification-cascade", "ingredientes-da-racao",
      "share-sheet-carousel", "foto-viva-3d", "message-thread-reveal", "ingredientes-da-racao", "ai-chat-reveal", "notes-reveal", "vitrine-da-linha"];
    const paletaToda = cliente.paleta || [[cliente.todos?.corFundo || "#0a4a5c", cliente.todos?.corDestaque || "#f2b705"]];
    // cores: o tema que o Rodrigo escolheu em todos os vídeos, ou sorteadas (sem repetir seguido)
    const paleta = corAuto !== "sortear" && paletaToda[Number(corAuto)] ? [paletaToda[Number(corAuto)]] : embaralha(paletaToda);
    const { fila: filaProduto, zerar } = filaSemRepetir(packs, qtd, usados.produtos);
    // pets: evita os usados nos últimos vídeos e não repete o mesmo pet neste lote
    petsEvitar = new Set(usados.pets || []);
    const inicio = Math.floor(Math.random() * 12);  // cada lote começa num modelo diferente
    const plano = [];
    for (let i = 0; i < qtd; i++) {
      // Adimax: 90% revenda, 10% cliente final (Rodrigo, 10/12/2026). O vídeo do cliente final é Produto ou Vitrine.
      // cliente que vende ao dono do pet (Quatree): todo vídeo fala com o tutor
      const paraFinal = cliente.publico === "final" || (Boolean(cliente.final) && i % 8 === 7);
      const ordemLiberada = ordem.filter(id => liberado({ id }));
      const escolhaFinal = (cliente.publico === "final" || i % 16 === 7 || !liberado({ id: "foto-viva-3d" })) ? "ingredientes-da-racao" : "foto-viva-3d";
      // só a Adimax (que tem o bloco "final") força o modelo do vídeo de cliente final; a Quatree alterna normal
      const m = modelos.find(x => x.id === (paraFinal && cliente.final && liberado({ id: escolhaFinal }) ? escolhaFinal
        : (ordemLiberada.length ? ordemLiberada[(i + inicio) % ordemLiberada.length] : ordem[(i + inicio) % ordem.length])));
      if (!m) continue;
      const tem = id => m.campos.some(c => c.id === id);
      const campos = { ...(cliente.todos || {}), ...((cliente.modelos || {})[m.id] || {}) };
      for (const [k, op] of Object.entries((cliente.variacoes || {})[m.id] || {})) campos[k] = sorteia(op);
      if (paraFinal) for (const [k, op] of Object.entries((cliente.final?.variacoes || {})[m.id] || {})) campos[k] = sorteia(op);
      for (const k of Object.keys(campos)) { if (!tem(k)) delete campos[k]; else campos[k] = trocaTexto(campos[k], linha, especie); }
      const [fundo, destaque] = paleta[i % paleta.length];
      if (tem("corFundo")) campos.corFundo = fundo;
      if (tem("corDestaque")) campos.corDestaque = destaque;
      let resumo = "", narr = "";
      const usadosAqui = [], linhasAqui = [];
      if (m.id === "vitrine-da-linha") {
        // a linha da próxima ração da fila; a linha que já teve vitrine vai para o fim
        const chaveLinha = b => semAcento(b.marca + "|" + b.linha + "|" + (especie || ""));
        const linhasFeitas = new Set((usados.linhas || []).concat(plano.flatMap(p => p.linhas)));
        const lider = filaProduto.find(b => !linhasFeitas.has(chaveLinha(b))) || filaProduto[i % filaProduto.length];
        const daLinha = packs.filter(b => b.linha === lider.linha);
        const oficiais = daLinha.filter(ehOficial).length >= 3 ? daLinha.filter(ehOficial) : daLinha;
        const vistos = new Set([chaveProduto(lider)]);
        const fila = [lider].concat(embaralha(oficiais).filter(b => !vistos.has(chaveProduto(b)) && vistos.add(chaveProduto(b)))).slice(0, MAX_VITRINE);
        linhasAqui.push(chaveLinha(lider));
        fila.forEach((b, k) => { campos["imagem" + (k + 1)] = b.arquivo; campos["nome" + (k + 1)] = nomeCurto(b.nome);
          const pet = petPara(b, k + i, true); if (pet) campos["pet" + (k + 1)] = pet.arquivo; });
        for (let k = fila.length + 1; k <= 20; k++) campos["imagem" + k] = "";
        resumo = fila.length + " embalagens";
        narr = narracaoLinha(fila, paraFinal);
      } else if (m.id === "produto-destaque" || m.id === "foto-viva-3d") {
        const b = proximaRacao(filaProduto, plano, () => true);
        usadosAqui.push(chaveProduto(b));
        campos.imagem = b.arquivo; campos.titulo = nomeCurto(b.nome);
        Object.assign(campos, qualidade(b));
        const pet = petPara(b, i); if (pet) campos.fotoPet = pet.arquivo;
        if (m.id === "foto-viva-3d" && pet && /\.mp4$/i.test(pet.arquivo)) {
          // 20/12/2026: o vídeo do cão abre o Reels e a FOTO do mesmo cão (mesma raça) vira 3D no fundo
          campos.videoPet = pet.arquivo;
          const fotos = (banco || []).filter(x => x.tipo === "pet" && !x.video && !/\.mp4$/i.test(x.arquivo) && racaDe(x) && racaDe(x) === racaDe(pet));
          const naFase = fotos.filter(x => faseDe(x) === faseDe(pet));
          const foto = escolhePet(naFase.length ? naFase : fotos, i);
          campos.fotoPet = foto ? foto.arquivo : "";
        }
        if (m.id === "foto-viva-3d") {  // giro 3D do Flow da mesma raça do cão (20/12/2026); sem giro, sai sem a parte 3D
          const r = racaDe(pet) || (b.raca || [])[0];
          const giros = (banco || []).filter(x => x.tipo === "giro" && r && racaDe(x) === r);
          const g = giros.length ? escolhePet(giros, i) : null;
          campos.giroPet = g ? g.arquivo : "";
        }
        if (m.id === "foto-viva-3d") {  // frase da abertura (20/12/2026): fala com o lojista ou com o tutor
          const bicho = /gato/i.test(String(b.especie || "")) && !/c[ãa]es/i.test(String(b.especie || "")) ? "gato" : "cão";
          const raca = racaDe(pet); const nomeRaca = raca ? (racasNomes[raca] || "").split(" (")[0] : "";
          campos.gancho = sorteia(paraFinal
            ? ["Seu " + bicho + " merece o melhor", nomeRaca ? "Tem um " + nomeRaca + " em casa?" : "Energia para o dia todo", "Pelo bonito e saudável"]
            : ["A ração que o tutor procura", "Qualidade para a sua prateleira", nomeRaca ? "O tutor de " + nomeRaca + " procura isso" : "Ração de marca para a sua loja"]);
        }
        resumo = nomeCurto(b.nome);
        narr = narracaoProduto(b, paraFinal, [campos.vantagem1, campos.vantagem2, campos.vantagem3]);
      } else if (m.id === "ingredientes-da-racao") {
        // ração com ingredientes conhecidos; sem nenhum, cai para o Produto em destaque
        const b = proximaRacao(filaProduto, plano, x => ingredientesDe(x).length > 0);
        usadosAqui.push(chaveProduto(b));
        const ings = ingredientesDe(b);
        campos.imagem = b.arquivo; campos.titulo = nomeCurto(b.nome);
        const q = qualidade(b); if (q.selo) campos.selo = q.selo;
        ings.forEach((g, k) => { campos["ingrediente" + (k + 1)] = g.arquivo; campos["nomeIngrediente" + (k + 1)] = g.nome;
          campos["beneficio" + (k + 1)] = beneficioDe(g); });
        for (let k = ings.length + 1; k <= 4; k++) campos["ingrediente" + k] = "";
        const dupla = duplaDoPet(b, i); campos.fotoComendo = dupla.comendo ? dupla.comendo.arquivo : "";
        const molsIng = moleculasDosIngredientes(b, ings);
        for (let k = 1; k <= 4; k++) {
          const mo = molsIng[k - 1] || null;
          campos["molecula" + k] = mo ? mo.arquivo : ""; campos["nomeMolecula" + k] = mo ? nomeMol(mo) : "";
        }
        const pet = dupla.pet; if (pet) campos.fotoPet = pet.arquivo;
        const raca = racaDe(pet) || (b.raca || [])[0];
        const nomeRaca = raca ? (racasNomes[raca] || "").split(" (")[0] : "";
        campos.pergunta = paraFinal ? (nomeRaca ? "Tem um " + nomeRaca + " em casa?" : "O que vai na tigela do seu pet?")
                                    : (nomeRaca ? "O tutor de " + nomeRaca + " procura isso" : "Qualidade para a sua prateleira");
        resumo = nomeCurto(b.nome) + " · " + (ings.map(g => g.nome).join(", ") || "sem ingrediente em vídeo");
        narr = narracaoDe(b, paraFinal);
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
      const listaVozes = paraFinal ? (cliente.final?.vozes || cliente.vozes || []) : (cliente.vozes || []);
      // ração com composição: a narração fala dos benefícios dela; senão, a frase pronta do cliente
      const voz = narr || (listaVozes.length ? trocaTexto(listaVozes[i % listaVozes.length], linha, especie) : "");
      const pets = ["fotoPet", "fotoComendo", "fotoFundo"].map(k => campos[k]).concat(
        Object.keys(campos).filter(k => /^pet\d+$/.test(k)).map(k => campos[k])).filter(Boolean);
      plano.push({ modelo: m, campos, musica, vozTexto: voz, resumo: resumo + (paraFinal ? " · cliente final" : " · revenda"),
        produtos: usadosAqui, linhas: linhasAqui, pets });
    }
    petsEvitar = null;
    if (plano.length) plano[0].zerar = zerar;
    return plano;
  }

  // a próxima ração da fila que ainda não entrou neste lote (de preferência uma que sirva ao modelo)
  function proximaRacao(fila, plano, serve) {
    const ja = new Set(plano.flatMap(p => p.produtos));
    return fila.find(b => !ja.has(chaveProduto(b)) && serve(b)) || fila.find(b => !ja.has(chaveProduto(b)))
      || fila.find(serve) || fila[0];
  }

  $("auto-gerar").onclick = async () => {
    const linha = $("auto-linha").value, especie = $("auto-especie").value;
    const qtd = Math.max(2, Math.min(10, Number($("auto-qtd").value) || 6));
    const comVoz = $("auto-voz").checked;
    const velocidade = $("auto-vel").value || "1";
    if (!cliente.banco) { prepararAuto(); return; }
    if (usadosDe !== cliente.id) await carregarUsados();
    const plano = planejar(linha, especie, qtd, usadosAuto);
    if (!plano.length) { aviso2("Não achei embalagens dessa linha para essa escolha.", "bad"); return; }
    $("auto-gerar").disabled = true;
    const itens = plano.map(p => el("li", {}, p.modelo.titulo + " ", el("small", { text: "· " + p.resumo + " · na fila" })));
    $("auto-lista").replaceChildren(...itens);
    let ok = 0, semGemini = false, zerado = false;
    for (let i = 0; i < plano.length; i++) {
      const p = plano[i], marca = itens[i].querySelector("small");
      try {
        let voz = "", vozTexto = "", vozMs = "";
        if (comVoz && p.vozTexto) {
          // 11/12/2026 (Rodrigo): a voz é a que ele escolheu. Acabou o limite do Gemini: para o lote e avisa
          // (nunca troca sozinho para outra voz).
          const escolhida = $("auto-voz-nome").value || "Algieba";
          if (ehMs(escolhida)) vozMs = escolhida;
          else {
            marca.textContent = "· " + p.resumo + " · gerando a voz…";
            try {
              voz = (await apiCru("/voz", { method: "POST", headers: { "content-type": "application/json" },
                body: JSON.stringify({ texto: p.vozTexto, voz: escolhida, jeito: "normal" }) })).url;
            } catch (e) { if (e.codigo !== "limite_gemini") throw e; semGemini = true; marca.textContent = "· " + p.resumo + " · não feito"; break; }
          }
          // com a voz do Gemini o texto também vai: o GitHub usa para saber onde começa cada cena
          vozTexto = p.vozTexto;
        }
        marca.textContent = "· " + p.resumo + " · mandando…";
        await api("/gerar", { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ modelo: p.modelo.id, campos: p.campos, musica: p.musica, voz, vozTexto, vozMs, velocidade, cliente: cliente.nexus || "" }) });
        marca.textContent = "· " + p.resumo + " · ✓ enviado"; ok++;
        // guarda no Nexus o que este vídeo usou, para o próximo sorteio não repetir
        const zerar = { produtos: Boolean(plano[0].zerar && !zerado) };
        zerado = zerado || zerar.produtos;
        try {
          usadosAuto = (await api("/usados", { method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ cliente: cliente.id, produtos: p.produtos, linhas: p.linhas, pets: p.pets, zerar }) })).usados || usadosAuto;
        } catch { /* sem a memória, o próximo lote ainda evita os deste */ }
      } catch (e) { marca.textContent = "· " + p.resumo + " · erro: " + e.message; }
      await new Promise(r => setTimeout(r, 1200));
    }
    if (semGemini) { $("auto-gerar").disabled = false; aviso2(ok + " vídeos mandados. " + AVISO_LIMITE.replace("O vídeo não foi feito.", "Os outros não foram feitos."), "bad"); return; }
    aviso2((plano[0].zerar ? "Todas as rações já tinham virado vídeo: começou uma rodada nova. " : "") + ok + " vídeos mandados para montar. Eles aparecem em \"3. Meus vídeos\" em uns 4 a 8 minutos." + (semGemini ? " O limite do Gemini acabou: os outros foram com a voz Alex do Kaggle." : ""), ok ? "ok" : "bad");
    $("auto-gerar").disabled = false;
  };

  // nome curto para a vitrine: tira a marca e o "Super Premium"
  const nomeCurto = n => {
    let t = String(n || "").split(",")[0].replace(/^(F[óo]rmula Natural|Origens|Magnus|Quatree)\s*/i, "")
      .replace(/\b(Super Premium|Premium Especial|Premium)\b\s*/gi, "").replace(/\bPortes?\s+/gi, "")
      .replace(/\bSabor\s+/gi, "").replace(/\s+/g, " ").trim();
    if (t.length > 40 && /\bRaças\b/.test(t)) t = t.replace(/\bCães\s+/, "");  // "Raças ..." já diz que é cão
    if (t.length > 40) t = t.slice(0, 41).replace(/\s+\S*$/, "");  // corta na palavra, não no meio
    return t.replace(/[\s,;:.\-–]+$/, "").replace(/\s+(e|de|da|do|com|para|sabor)$/i, "");
  };

  // pet da raça da embalagem: mesma raça > mesma fase > mesma espécie (fotos tipo "pet" do banco)
  // Idade do pet = idade da ração (Rodrigo, 11/12/2026): filhote com filhote, idoso com idoso, adulto com adulto.
  // Pet antigo do banco, sem "fase", é adulto. Os vídeos (abertura e comendo) por enquanto são só de adultos.
  const faseDe = b => (b?.fase === "filhote" || b?.fase === "senior") ? b.fase : "adulto";
  let petsEvitar = null;  // pets usados nos últimos vídeos (só durante o sorteio do gerador automático)
  function escolhePet(cand, k) {
    if (!cand.length) return null;
    const novos = petsEvitar ? cand.filter(p => !petsEvitar.has(p.arquivo)) : [];
    const lista = novos.length ? novos : cand;
    const p = lista[k % lista.length];
    if (petsEvitar && p) petsEvitar.add(p.arquivo);
    return p;
  }
  // Vitrine (24/12/2026): a embalagem fica em pé no chão, então o pet precisa estar num cenário com chão de verdade.
  // 1º vídeo "fundo" (ou o de filhote/idoso), 2º foto da raça sentada ou em pé; o close "abertura" só se não houver outro.
  const comChao = lista => { const v = lista.filter(p => /-fundo\.mp4$|\/fases\/[^/]*\.mp4$/.test(p.arquivo)); if (v.length) return v;
    const f = lista.filter(p => /\/(racas|fases)\/[^/]*(sentado|em-pe)[^/]*\.(jpg|png|webp)$/.test(p.arquivo)); return f.length ? f : lista; };
  function petPara(emb, k, chao = false) {
    // vídeo "comendo" não vai de fundo: o cão mexe a cabeça e a embalagem acabaria tampando a cara (10/12/2026)
    const pets = (banco || []).filter(b => b.tipo === "pet" && !/comendo/.test(b.arquivo) && faseDe(b) === faseDe(emb));
    if (!pets.length || !emb) return null;
    const especie = String(emb.especie || "");
    const mesmaEspecie = p => !especie || !p.especie || especie.includes(p.especie);
    // embalagem com raça: só cão daquela raça. Sem raça: pet genérico (sem raça) da mesma espécie.
    // embalagem sem raça: qualquer raça bonita da mesma espécie, de preferência do mesmo porte (10/12/2026)
    const racas = emb.raca || [];
    let cand = racas.length ? pets.filter(p => (p.raca || []).some(r => racas.includes(r))) : [];
    // 12/12/2026: a raça da capa vem antes da fase (ex.: cocker na Select Sênior, sem cocker idoso no banco: usa o cocker adulto)
    if (racas.length && !cand.length) cand = (banco || []).filter(p => p.tipo === "pet" && !/comendo/.test(p.arquivo) && (p.raca || []).some(r => racas.includes(r)));
    // sem foto dessa raça no banco (ex.: Beagle): um pet da mesma espécie e do mesmo porte (11/12/2026)
    if (!cand.length) cand = pets.filter(p => mesmaEspecie(p) && (p.especie || "") !== "");
    if (!cand.length) return null;
    const nome = String(emb.nome || "").toLowerCase();
    const porte = /mini|pequen/.test(nome) ? "pequeno" : /m[eé]dio/.test(nome) ? "medio" : /grande|gigante/.test(nome) ? "grande" : "";
    // porte médio (10/12/2026): raças médias de verdade, não o Boiadeiro (gigante)
    const noPorte = porte === "medio" ? cand.filter(p => (p.raca || []).some(r => RACAS_MEDIAS.includes(r)))
      : porte === "grande" ? cand.filter(p => p.porte === "grande" && !(p.raca || []).some(r => RACAS_MEDIAS.includes(r)))
      : porte ? cand.filter(p => p.porte === porte) : [];
    if (noPorte.length) cand = noPorte;
    // gerador automático: primeiro os pets que ainda não apareceram (antes de preferir vídeo), para variar o cão
    if (chao) cand = comChao(cand);
    const frescos = petsEvitar ? cand.filter(p => !petsEvitar.has(p.arquivo)) : [];
    if (frescos.length) cand = frescos;
    const emVideo = cand.filter(p => p.video);  // pet se mexendo chama mais atenção: vídeo primeiro
    if (emVideo.length) cand = emVideo;
    const naFase = cand.filter(p => p.fase && p.fase === emb.fase);
    if (naFase.length) cand = naFase;
    return escolhePet(cand, k);  // varia o cão quando a mesma raça aparece várias vezes
  }

  const RACAS_MEDIAS = ["border-collie", "cocker", "corgi", "pit-bull", "beagle", "schnauzer", "bull-terrier", "bulldog-ingles", "dalmata", "boxer", "shiba"];
  const sorte = () => Math.floor(Math.random() * 1000);
  // pet comendo na vasilha (vídeo do Muse): mesma espécie e porte da ração; varia a cada vídeo
  function comendoPara(emb, k) {
    const todos = (banco || []).filter(b => b.tipo === "pet" && /comendo/.test(b.arquivo) && faseDe(b) === faseDe(emb));
    if (!todos.length || !emb) return null;
    const especie = String(emb.especie || "");
    let cand = todos.filter(p => !especie || !p.especie || especie.includes(p.especie));
    const racas = emb.raca || [];
    const daRaca = cand.filter(p => (p.raca || []).some(r => racas.includes(r)));
    if (daRaca.length) cand = daRaca;
    // tem foto dessa raça, mas não comendo: o vídeo sai sem a cena de comer (nunca outra raça no lugar)
    else if (racas.length && (banco || []).some(b => b.tipo === "pet" && faseDe(b) === faseDe(emb) && (b.raca || []).some(r => racas.includes(r)))) return null;
    else {
      const nome = String(emb.nome || "").toLowerCase();
      const porte = /mini|pequen/.test(nome) ? "pequeno" : /m[eé]dio|grande|gigante/.test(nome) ? "grande" : "";
      const noPorte = porte ? cand.filter(p => p.porte === porte) : [];
      if (noPorte.length) cand = noPorte;
    }
    return escolhePet(cand, k);
  }

  // Mesmo cão do começo ao fim (Rodrigo, 10/12/2026: o cão da abertura tem que ser o mesmo que come a ração).
  // Escolhe primeiro o vídeo "comendo" (são poucas raças) e a abertura usa a MESMA raça; sem vídeo comendo
  // dessa raça, o vídeo sai sem a cena de comer (nunca com dois cães diferentes).
  const racaDe = p => (p?.raca || [])[0] || "";
  function aberturaDaRaca(raca, k, fase = "adulto") {
    const da = (banco || []).filter(b => b.tipo === "pet" && !/comendo/.test(b.arquivo) && racaDe(b) === raca && faseDe(b) === fase);
    const vid = da.filter(b => b.video);
    return escolhePet(vid.length ? vid : da, k);
  }
  function duplaDoPet(emb, k) {
    const com = comendoPara(emb, k);
    if (com) {
      const ab = aberturaDaRaca(racaDe(com), k, faseDe(emb));
      if (ab) return { pet: ab, comendo: com };
    }
    return { pet: petPara(emb, k), comendo: null };
  }

  // ===== Narração dos benefícios (Rodrigo, 10/12/2026: o cliente quer que o vídeo fale dos benefícios da ração) =====
  // Só fala do que está na composição oficial. Frases simples, sem promessa de cura.
  const BENEFICIOS = {
    "Frango": ["Proteína para músculos fortes", "O frango é proteína de verdade, que ajuda a manter os músculos fortes."],
    "Aves": ["Proteína para músculos fortes", "As aves trazem proteína de verdade, que ajuda a manter os músculos fortes."],
    "Carne bovina": ["Proteína e energia para o dia", "A carne bovina traz proteína e energia para o dia a dia."],
    "Cordeiro": ["Proteína nobre e saborosa", "O cordeiro é uma proteína nobre e muito saborosa."],
    "Ovelha": ["Proteína nobre e saborosa", "A carne de ovelha é uma proteína nobre e saborosa."],
    "Carne de cordeiro": ["Proteína nobre e saborosa", "A carne de cordeiro é uma proteína nobre e saborosa."],
    "Óleo de salmão": ["Ômega 3 para pele e pelo", "O óleo de salmão traz ômega 3, que ajuda a deixar a pele e o pelo bonitos."],
    "Óleo de peixe": ["Ômega 3 para pele e pelo", "O óleo de peixe traz ômega 3, que ajuda a deixar a pele e o pelo bonitos."],
    "Salmão": ["Ômega 3 para pele e pelo", "O salmão traz ômega 3, que ajuda a deixar a pele e o pelo bonitos."],
    "Peixe": ["Proteína leve e saborosa", "O peixe é uma proteína leve e saborosa."],
    "Arroz": ["Energia de fácil digestão", "O arroz dá energia e é fácil de digerir."],
    "Batata-doce": ["Energia que dura mais", "A batata-doce dá energia que dura mais."],
    "Abóbora": ["Fibras que ajudam a digestão", "A abóbora tem fibras, que ajudam na digestão."],
    "Aveia": ["Fibras para o intestino", "A aveia traz fibras, que ajudam o intestino."],
    "Banana": ["Potássio e energia natural", "A banana traz potássio e energia natural."],
    "Brócolis": ["Vitaminas e antioxidantes", "O brócolis traz vitaminas e antioxidantes."],
    "Blueberry": ["Antioxidantes naturais", "O blueberry tem antioxidantes naturais."],
    "Framboesa": ["Antioxidantes e sabor", "A framboesa traz antioxidantes e um sabor que eles adoram."],
    "Morango": ["Vitamina C e sabor", "O morango traz vitamina C e muito sabor."],
    "Amora": ["Antioxidantes naturais", "A amora tem antioxidantes naturais."],
    "Leite": ["Cálcio e sabor", "O leite traz cálcio e um sabor que eles adoram."],
    "Hortelã": ["Hálito mais fresco", "A hortelã ajuda a deixar o hálito mais fresco."],
    "Cenoura": ["Betacaroteno para a visão", "A cenoura tem betacaroteno, que ajuda a cuidar da visão."],
    "Ervilha": ["Fibras e proteína vegetal", "A ervilha traz fibras e proteína vegetal."],
    "Maçã": ["Fibras e antioxidantes", "A maçã traz fibras e antioxidantes."],
    "Linhaça": ["Ômega para o pelo brilhante", "A linhaça tem ômega, que ajuda no pelo brilhante."],
    "Quinoa": ["Proteína e fibras naturais", "A quinoa traz proteína e fibras naturais."]
  };
  const beneficioDe = g => (BENEFICIOS[g.nome] || [""])[0];
  // nome para falar: marca e linha, sem o resto (ex.: "Fórmula Natural Fresh Meat")
  const nomeFala = emb => String(emb?.nome || "").split(",")[0].split(/\s+(?:C[ãa]es|Gatos|Filhotes?|Adultos?|para)\b/i)[0].trim() || "esta ração";
  function narracaoDe(emb, paraFinal, escolhidos) {
    if (!emb) return "";
    const ings = escolhidos || ingredientesDe(emb);
    const c = composicao[emb.composicao] || {};
    const gato = /Gato/.test(String(emb.especie || "")) && !/C[ãa]es/.test(String(emb.especie || ""));
    const pet = gato ? "gato" : "cão";
    const nome = nomeFala(emb);
    // Uma LINHA por cena (11/12/2026: a fala citava os 3 ingredientes antes de eles aparecerem). Linha 0 = abertura
    // com o pet; depois uma linha por ingrediente (na mesma ordem da tela); depois a linha do pet comendo; por fim a
    // embalagem com o botão. O modelo troca a cena no segundo em que a linha começa a ser falada.
    const linhas = [(gato ? "Você sabe o que vai no pote do seu gato?" : "Você sabe o que vai na tigela do seu cachorro?")
      + (ings.length ? " Olha o que tem na " + nome + "." : " A " + nome + " foi pensada para a nutrição completa do seu " + pet + ".")];
    ings.slice(0, 4).forEach(g => linhas.push((BENEFICIOS[g.nome] || [])[1] || g.nome + "."));
    // todos os nutrientes da composição (sem o corte de 4 da molécula), para a fala bater com a molécula do vídeo
    const txtComp = composicaoReal(c);
    const extrasComp = [["Colágeno", /col[aá]geno/], ["Glicosamina", /glicosamina/], ["Condroitina", /condroitina/]].filter(([, re]) => re.test(txtComp)).map(([n]) => n);
    const nut = [...new Set([...(c.nutrientes || []), ...extrasComp])];
    const junta = l => l.length > 1 ? l.slice(0, -1).join(", ") + " e " + l[l.length - 1] : (l[0] || "");
    const falas = [];
    if (nut.some(n => /^[ÔO]mega/.test(n))) falas.push("ômega, que ajuda a deixar a pele e o pelo bonitos");
    const art = nut.filter(n => /Glicosamina|Condroitina|Col[aá]geno/.test(n)).map(n => n.toLowerCase());
    if (art.length) falas.push(junta(art) + ", que " + (art.length > 1 ? "ajudam" : "ajuda") + " a cuidar das articulações");
    if (nut.some(n => /L-?carnitina/i.test(n))) falas.push("L-carnitina, que ajuda a manter o peso ideal");
    const vit = nut.filter(n => /^Vitamina/.test(n)).map(n => n.replace("Vitamina ", ""));
    if (vit.length) falas.push((vit.length > 1 ? "vitaminas " : "vitamina ") + junta(vit.slice(0, 3)) + ", que ajudam na imunidade");
    const prot = c.proteina ? String(c.proteina).replace(/,0+$/, "") : "";
    const temProt = prot && parseFloat(prot.replace(",", ".")) >= 15;
    linhas.push(falas.length ? "Ela ainda tem " + falas.join("; ") + "." + (temProt ? " São " + prot.replace(".", ",") + " por cento de proteína." : "")
      : temProt ? "São " + prot.replace(".", ",") + " por cento de proteína." : "É um sabor que o seu " + pet + " aprova.");
    const petisco = /bifinho|petisco|biscoit|cookie|snack|osso|palito|sach[eê]|cremoso/i.test(String(emb.nome || ""));
    linhas.push((petisco ? "É o petisco que o seu " + pet + " adora, para dar como recompensa. "
                         : "É sabor que o seu " + pet + " gosta, com nutrição completa em cada refeição. ")
      + (cliente.cta ? String(cliente.cta)
        : paraFinal ? "Quer saber onde comprar? Comenta QUERO que eu te mando no direct."
                    : "Quer comprar ou revender? Comenta QUERO que eu te mando no direct."));
    return linhas.join("\n").slice(0, 1200);
  }
  // Vitrine da linha (11/12/2026): no máximo 8 embalagens. Com 20, cada uma ficava 1,3 s e a voz não acompanhava.
  const MAX_VITRINE = 20;  // 12/12/2026: a linha inteira (o modelo tem 20 lugares)
  // Produto em destaque (11/12/2026): uma frase para cada vantagem que aparece na tela, na mesma ordem
  const FRASE_VANTAGEM = [
    [/sem corantes/i, () => "Não tem corantes artificiais."],
    [/t[áa]rtaro/i, () => "Ajuda a reduzir o tártaro dos dentes."],
    [/antioxidante/i, () => "Tem antioxidantes naturais, que ajudam a proteger o organismo."],
    [/articula/i, () => "Ajuda a cuidar das articulações."],
    [/flora intestinal|intestin/i, () => "Ajuda a manter o intestino saudável."],
    [/pele|pela?gem|pelo/i, () => "Ajuda a deixar a pele saudável e o pelo bonito."],
    [/^vitaminas? (.+)/i, m => "Tem vitaminas " + m[1] + ", que ajudam na imunidade."],
    [/[ôo]mega/i, () => "Tem ômega 3, que deixa a pele e o pelo bonitos."],
    [/^(\d+(?:,\d+)?)% de prote/i, m => "São " + m[1] + " por cento de proteína, para músculos fortes."],
    [/^com (.+)/i, m => "É feita com " + m[1].toLowerCase() + "."],
    [/ingredientes selecionados/i, () => "É feita com ingredientes selecionados."],
    [/sabor/i, () => "Tem um sabor que o pet adora."],
    [/confian/i, () => "É de uma marca de confiança."]];
  const fraseVantagem = v => {
    const t = String(v || "").trim();
    for (const [re, f] of FRASE_VANTAGEM) { const m = t.match(re); if (m) return f(m); }
    return t ? t.replace(/[.!]*$/, ".") : "";
  };
  const VANTAGENS_PADRAO = ["Ingredientes selecionados", "Sabor que o pet ama", "Marca de confiança"];
  // Equipamentos da obra: uma linha por cena (abertura, um equipamento por linha, final)
  function escreverNarracaoEquip() {
    const atualTxt = $("voz-texto").value.trim();
    if (atualTxt && atualTxt !== vozAuto && atualTxt !== String(cliente.voz || "")) return;
    const f = $("campos"); const val = n => (f.querySelector(`[name="${n}"]`)?.value || "").trim();
    const base = String(cliente.voz || "").split("\n").map(x => x.trim()).filter(Boolean);
    const linhas = [base[0] || "Sua obra precisa de equipamento? A gente aluga para você."];
    for (let k = 1; k <= 6; k++) {
      if (!f.querySelector(`input[type=hidden][name="equipamento${k}"]`)?.value) continue;
      const nome = val("nomeEquipamento" + k), van = val("vantagem" + k);
      if (nome) linhas.push(nome + (van ? ": " + van.charAt(0).toLowerCase() + van.slice(1) : "") + ".");
    }
    linhas.push(base[base.length - 1] && base.length > 1 ? base[base.length - 1] : "Chama no WhatsApp e peça o seu orçamento.");
    const t = linhas.join("\n"); $("voz-texto").value = t; vozAuto = t;
  }
  // Sorteio dos equipamentos (GILTEC, 16/12/2026; 6 desde a noite de 16/12): 6 cenas diferentes + 1 para a abertura, evitando as usadas nos
  // últimos vídeos (memória neste navegador). Cada escolha traz nome, vantagem e recorte.
  async function sortearEquipamentos() {
    if (!banco) {
      try { banco = (await (await fetch("/banco/indice.json", { cache: "no-store" })).json()).imagens || []; }
      catch { aviso("Não consegui abrir o banco de imagens.", "bad"); return; }
    }
    const todos = banco.filter(b => b.marca === cliente.banco && b.tipo === "equipamento");
    if (todos.length < 7) { aviso("Ainda não tem equipamentos suficientes no banco deste cliente.", "bad"); return; }
    const chave = "nexus-reels-equip-" + (cliente.id || "");
    let usados = [];
    try { usados = JSON.parse(localStorage.getItem(chave) || "[]"); } catch { usados = []; }
    if (!Array.isArray(usados)) usados = [];
    let livres = todos.filter(b => !usados.includes(b.arquivo));
    if (livres.length < 7) { usados = []; livres = todos.slice(); }  // já passou por todos: começa de novo
    const embaralhar = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const escolha = embaralhar(livres).slice(0, 7);
    const f = $("campos");
    escolha.slice(0, 6).forEach((item, i) => {
      const k = i + 1;
      porFoto("equipamento" + k, item);
      porFoto("produto" + k, item.recorte ? { arquivo: item.recorte } : null);
      const n = f.querySelector(`[name="nomeEquipamento${k}"]`); if (n) n.value = item.equipamento || item.nome;
      const v = f.querySelector(`[name="vantagem${k}"]`); if (v) v.value = item.vantagem || "";
    });
    porFoto("fotoAbertura", escolha[6]);
    try { localStorage.setItem(chave, JSON.stringify([...usados, ...escolha.map(b => b.arquivo)].slice(-60))); } catch { /* sem memória: só sorteia */ }
    escreverNarracaoEquip();
    mostrarPrevia();
  }
  function narracaoTodoDia() {
    return ["Você quer um Reels assim no seu Instagram?",
      "Todo dia, um vídeo novo, feito para o seu negócio.",
      "Sem você gravar nada e sem postar na mão. Você só aprova.",
      "Ele publica direto no seu Instagram, e você não passa a senha para ninguém.",
      "Quer o seu Reels todo dia no automático? Comenta QUERO."].join("\n");
  }
  function narracaoMotion() {
    return ["Você ainda posta no Instagram na mão, todo dia?",
      "Com o Nexus, os posts do seu negócio ficam prontos e agendados para a semana toda.",
      "Você só abre o painel e aprova. Ele publica sozinho, no horário certo.",
      "E quando alguém comenta QUERO, ele responde no direct na hora, e o contato cai no seu painel.",
      "Quer o seu Instagram no automático? Comenta QUERO."].join("\n");
  }
  function narracaoProduto(emb, paraFinal, vantagens) {
    if (!emb) return "";
    const gato = /Gato/.test(String(emb.especie || "")) && !/C[ãa]es/.test(String(emb.especie || ""));
    const pet = gato ? "gato" : "cão";
    const q = qualidade(emb);
    const vs = [1, 2, 3].map(k => (vantagens && vantagens[k - 1]) || q["vantagem" + k] || VANTAGENS_PADRAO[k - 1]);
    const petisco = /bifinho|petisco|biscoit|cookie|snack|osso|palito|sach[eê]|cremoso/i.test(String(emb.nome || ""));
    return [
      (gato ? "Procurando a ração certa para o seu gato? " : "Procurando a ração certa para o seu cachorro? ") + "Conheça a " + nomeFala(emb) + ".",
      ...vs.map(fraseVantagem),
      (petisco ? "É o petisco que o seu " + pet + " adora. " : "É sabor que o seu " + pet + " gosta, com nutrição completa. ")
        + (cliente.cta ? String(cliente.cta) : paraFinal ? "Quer saber onde comprar? Comenta QUERO que eu te mando no direct."
                                                         : "Quer comprar ou revender? Comenta QUERO que eu te mando no direct.")
    ].join("\n").slice(0, 1200);
  }
  // Vitrine da linha (10/12/2026): narração da linha inteira, uma frase curta por embalagem (o que tem dentro)
  function narracaoLinha(lista, paraFinal) {
    const itens = (lista || []).filter(Boolean);
    if (!itens.length) return "";
    const linhas = [...new Set(itens.map(b => b.linha).filter(Boolean))];
    const marca = itens[0].marca || "";
    const partes = [linhas.length === 1 ? "Conheça a linha " + linhas[0] + (marca ? " da " + marca : "") + "." : "Conheça as rações " + (marca ? "da " + marca : "da linha") + "."];
    const junta = l => l.length > 1 ? l.slice(0, -1).join(", ") + " e " + l[l.length - 1] : (l[0] || "");
    // 11/12/2026: cada linha é uma cena. Linha 0 = abertura, uma linha por embalagem (na ordem do vídeo),
    // depois os benefícios da linha (tela final) e o convite. O vídeo mostra cada embalagem quando ela é falada.
    let antes = "";
    itens.slice(0, MAX_VITRINE).forEach(b => {
      const ings = ingredientesDe(b).slice(0, 2).map(g => g.nome.toLowerCase());
      const nome = nomeCurto(b.nome), com = junta(ings);
      // mesma receita da anterior: fala "também com" para não soar repetido
      partes.push(!ings.length ? nome + "." : com === antes ? nome + ", também com " + com + "." : nome + ", feita com " + com + ".");
      antes = ings.length ? com : antes;
    });
    const nut = new Set();
    itens.forEach(b => { const c = composicao[b.composicao] || {}; (c.nutrientes || []).forEach(n => nut.add(n)); });
    const vit = [...nut].filter(n => /^Vitamina/.test(n)).map(n => n.replace("Vitamina ", "")).slice(0, 3);
    const fim = [];
    if ([...nut].some(n => /^[ÔO]mega/.test(n))) fim.push("Tem ômega, que ajuda a deixar a pele e o pelo bonitos.");
    if (vit.length) fim.push((vit.length > 1 ? "Vitaminas " : "Vitamina ") + junta(vit) + ", que ajudam na imunidade.");
    fim.push("Tem opção para cada fase e cada porte do seu pet.");
    partes.push(fim.join(" "));
    partes.push(cliente.cta ? String(cliente.cta)
      : paraFinal ? "Quer saber onde comprar? Comenta QUERO que eu te mando no direct."
                  : "Quer comprar ou revender? Comenta QUERO que eu te mando no direct.");
    return partes.join("\n").slice(0, 1200);
  }
  function escreverNarracaoLinha(lista) {
    const atualTxt = $("voz-texto").value.trim();
    if (atualTxt && atualTxt !== vozAuto && atualTxt !== String(cliente.voz || "")) return;
    const t = narracaoLinha(lista, cliente.publico === "final");
    if (t) { $("voz-texto").value = t; vozAuto = t; }
  }
  // escreve a narração sozinha, sem apagar o que o Rodrigo escreveu à mão
  let vozAuto = "";
  function escreverNarracao(emb) {
    const atualTxt = $("voz-texto").value.trim();
    if (atualTxt && atualTxt !== vozAuto && atualTxt !== String(cliente.voz || "")) return;
    const vant = [1, 2, 3].map(k => $("campos").querySelector(`[name="vantagem${k}"]`)?.value || "");
    const t = (atual?.id === "produto-destaque" || atual?.id === "foto-viva-3d") ? narracaoProduto(emb, cliente.publico === "final", vant)
                                             : narracaoDe(emb, cliente.publico === "final", atual?.id === "ingredientes-da-racao" ? ingsEscolhidos() : undefined);
    if (!t) return;
    $("voz-texto").value = t; vozAuto = t;
  }

  // Prévia com as fotos escolhidas (o vídeo do lado é só o exemplo do modelo)
  const ehEmbalagem = id => /^(imagem\d{0,2}|fotoProduto|cardImage)$/.test(id);
  function mostrarPrevia() {
    const f = $("campos");
    if (!f) return;
    const pegar = n => f.querySelector(`input[type=hidden][name="${n}"]`)?.value || "";
    const itens = [["fotoPet", "Pet"], ["imagem", "Embalagem"], ["fotoComendo", "Comendo"]]
      .map(([k, r]) => [pegar(k), r, k]).filter(([u]) => u);
    $("minha-previa").hidden = !itens.length;
    $("minha-previa-fotos").replaceChildren(...itens.map(([u, r, k]) =>
      el("figure", { class: k === "imagem" ? "emb" : "" }, miniatura(u), el("figcaption", { text: r }))));
    $("minha-previa-titulo").textContent = f.querySelector('[name="titulo"]')?.value || "";
  }

  // embalagem escolhida no editor manual: os ingredientes e vitaminas saem só da composição dela
  let embAtual = null;
  // Ingredientes à mão (Rodrigo, 16/12/2026: "o sistema erra muito", faltou a batata-doce no Select Power).
  // A embalagem só limpa os 4 lugares; o Rodrigo escolhe cada ingrediente do banco e o nome, o benefício,
  // a molécula e a narração acompanham o que ele escolheu.
  function ingsEscolhidos() {
    const f = $("campos"); if (!f) return [];
    const r = [];
    for (let k = 1; k <= 4; k++) {
      const arq = f.querySelector(`input[type=hidden][name="ingrediente${k}"]`)?.value || "";
      const nome = f.querySelector(`[name="nomeIngrediente${k}"]`)?.value || "";
      if (arq && nome) r.push({ nome, arquivo: arq, k });
    }
    return r;
  }
  function atualizarIngredientes() {
    const form = $("campos"); if (!form || !embAtual) return;
    const ings = ingsEscolhidos();
    const mols = moleculasDosIngredientes(embAtual, ings);
    for (let k = 1; k <= 4; k++) {
      const i = ings.findIndex(g => g.k === k), mo = i >= 0 ? mols[i] : null;
      porFoto("molecula" + k, mo ? { arquivo: mo.arquivo } : null);
      const nm = form.querySelector(`[name="nomeMolecula${k}"]`); if (nm) nm.value = mo ? nomeMol(mo) : "";
    }
    escreverNarracao(embAtual);
  }
  function preencherIngredientes(emb) {
    const form = $("campos");
    for (let k = 1; k <= 4; k++) {
      porFoto("ingrediente" + k, null); porFoto("molecula" + k, null);
      for (const n of ["nomeIngrediente", "beneficio", "nomeMolecula"]) { const i = form.querySelector(`[name="${n}${k}"]`); if (i) i.value = ""; }
    }
    const sugestao = ingredientesDe(emb).map(g => g.nome);
    const q = qualidade(emb);
    const selo = form.querySelector('[name="selo"]'); if (selo && q.selo) selo.value = q.selo;
    const tit = form.querySelector('[name="titulo"]'); if (tit) tit.value = nomeCurto(emb.nome);
    aviso("Agora escolha os ingredientes do banco (até 4)." + (sugestao.length ? " Na composição aparecem: " + sugestao.join(", ") + "." : ""), "ok");
  }

  function porFoto(nomeCampo, item) {
    const oculto = $("campos").querySelector(`input[type=hidden][name="${nomeCampo}"]`);
    if (!oculto) return;
    const caixa = oculto.closest("label");
    caixa?.querySelector("img, video")?.remove();
    oculto.value = item ? item.arquivo : "";
    if (item && caixa) caixa.append(miniatura(item.arquivo));
  }

  function linhaDe(emb) {
    const mesma = b => b !== emb && b.marca === emb.marca && b.linha === emb.linha && /^embalagem/.test(b.tipo || "")
      && (b.especie || "") === (emb.especie || "");
    // uma foto por produto: a oficial (sem fundo) antes da do Muse, sem repetir o mesmo nome
    const vistos = new Set([nomeCurto(emb.nome)]);
    const resto = (banco || []).filter(mesma).sort((a, b) => (ehOficial(a) ? 0 : 1) - (ehOficial(b) ? 0 : 1))
      .filter(b => { const n = nomeCurto(b.nome); if (vistos.has(n)) return false; vistos.add(n); return true; });
    return [emb, ...resto];
  }
  function encherLinha(m, lista) {
    const form = $("campos");
    const vagas = m.campos.filter(c => /^imagem\d+$/.test(c.id)).length;
    const usar = lista.slice(0, Math.min(vagas, MAX_VITRINE));  // 11/12/2026: cada embalagem com a sua frase
    for (let k = 1; k <= vagas; k++) {
      const b = usar[k - 1];
      const oculto = form.querySelector(`input[type=hidden][name="imagem${k}"]`);
      const nome = form.querySelector(`input[name="nome${k}"]`);
      const caixa = oculto?.closest("label");
      caixa?.querySelector("img, video")?.remove();
      if (oculto) oculto.value = b ? b.arquivo : "";
      if (nome) nome.value = b ? nomeCurto(b.nome) : "";
      if (b && caixa) caixa.append(miniatura(b.arquivo));
      // 12/12/2026: o cão da capa entra sozinho (vídeo primeiro); dá para trocar no campo do pet
      porFoto("pet" + k, b ? petPara(b, k, true) : null);
    }
    const linhas = [...new Set(usar.map(b => b.linha))];
    const t2 = form.querySelector('input[name="titulo2"]');
    if (t2 && linhas.length === 1) {
      const esp = [...new Set(usar.map(b => b.especie))];
      t2.value = ("Linha " + linhas[0] + (esp.length === 1 && esp[0] !== "Cães e Gatos" ? " " + esp[0] : "")).slice(0, 40);
    }
    escreverNarracaoLinha(usar);
    aviso(usar.length + " embalagens na fila." + (lista.length > usar.length ? " Ficaram de fora " + (lista.length - usar.length) + ": use a busca para escolher quais entram." : ""), "ok");
  }

  // Banco de imagens (fotos prontas por cliente e linha, em /banco/indice.json)
  let banco = null;
  let racasNomes = {};
  async function abrirBanco(escolher, escolherLista, opcoes = {}) {
    if (!banco) {
      try { banco = (await (await fetch("/banco/indice.json", { cache: "no-store" })).json()).imagens || []; }
      catch { aviso("Não consegui abrir o banco de imagens.", "bad"); return; }
    }
    const fundo = el("div", { class: "banco-fundo", role: "dialog", "aria-label": "Banco de imagens" });
    const caixa = el("div", { class: "banco-caixa" });
    const base0 = opcoes.filtro ? banco.filter(opcoes.filtro) : banco;
    const marcas = [...new Set(banco.map(b => b.marca))];
    const selMarca = el("select", {}, ...marcas.map(m => el("option", { value: m, text: m })));
    const marcaFixa = opcoes.marca || cliente.banco;
    if (marcaFixa) {
      if (!marcas.includes(marcaFixa)) {
        aviso(opcoes.marca ? "Ainda não tem fotos de pets no banco. Elas vêm do Muse." : "Ainda não tem imagens deste cliente no banco. Mande as fotos para o Claude acrescentar.", "bad");
        return;
      }
      selMarca.value = marcaFixa; selMarca.disabled = true;
    }
    // Linha, tipo e espécie só da marca escolhida (Rodrigo, 10/12/2026: a Adimax mostrava as linhas da Quatree)
    const selLinha = el("select", {}), selTipo = el("select", {}), selEsp = el("select", {});
    function opcoesDaMarca() {
      const daMarca = base0.filter(b => b.marca === selMarca.value);
      const uniq = f => [...new Set(daMarca.map(f).filter(Boolean))];
      selLinha.replaceChildren(el("option", { value: "", text: "Todas as linhas" }), ...uniq(b => b.linha).map(m => el("option", { value: m, text: m })));
      selTipo.replaceChildren(el("option", { value: "", text: "Todos os tipos" }), ...uniq(b => b.tipo).map(m => el("option", { value: m, text: m })));
      selEsp.replaceChildren(el("option", { value: "", text: "Cães e gatos" }), ...uniq(b => b.especie).filter(e => e !== "Cães e Gatos").map(m => el("option", { value: m, text: m })));
    }
    opcoesDaMarca();
    const busca = el("input", { type: "text", placeholder: "Procurar (ex.: fresh meat, filhote)" });
    const grade = el("div", { class: "banco-grade" });
    const contador = el("strong", { class: "banco-contador" });
    let ultimaLista = [];
    const fechar = el("button", { type: "button", class: "send secundario", text: "Fechar" });
    const sem = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    function mostrar() {
      const q = sem(busca.value);
      const lista = banco.filter(b => (!opcoes.somente || opcoes.somente.includes(b.arquivo)) && (!opcoes.filtro || opcoes.filtro(b)) && b.marca === selMarca.value && (!selLinha.value || b.linha === selLinha.value)
        && (!selTipo.value || b.tipo === selTipo.value) && (!selEsp.value || String(b.especie || "").includes(selEsp.value) || b.especie === "Cães e Gatos")
        && (!q || q.split(/\s+/).every(p => sem(b.nome + " " + (b.sublinha || "") + " " + (b.especie || "") + " " + (b.raca || []).join(" ")).includes(p))));
      if (opcoes.ordem) lista.sort((a, b) => opcoes.ordem(a) - opcoes.ordem(b));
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
    [selLinha, selTipo, selEsp].forEach(s => s.onchange = mostrar);
    selMarca.onchange = () => { opcoesDaMarca(); mostrar(); };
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
        // Painéis juntos (Rodrigo, 12/12/2026): "Flow Arts / Nexus" vai para os DOIS painéis (Flow Arts e Nexus AI).
        // O valor da opção pode ter vários ids separados por vírgula; dá para mandar só para um também.
        const opcoes = [];
        clientes.filter(c => c.nexus).forEach(c => {
          const extra = Array.isArray(c.enviarTambem) ? c.enviarTambem.filter(x => x && x.id) : [];
          if (!extra.length) { opcoes.push({ nexus: c.nexus, nome: c.nome }); return; }
          const nomes = [c.nome.split("/")[0].trim(), ...extra.map(x => x.nome || x.id)];
          opcoes.push({ nexus: [c.nexus, ...extra.map(x => x.id)].join(","), nome: nomes.join(" + ") + " (os dois)" });
          opcoes.push({ nexus: c.nexus, nome: "Só " + nomes[0] });
          extra.forEach(x => opcoes.push({ nexus: x.id, nome: "Só " + (x.nome || x.id) }));
        });
        const nomeDe = id => (opcoes.find(o => o.nexus === id)?.nome || id);
        const sel = el("select", { class: "envio-cliente" }, ...opcoes.map(c => el("option", { value: c.nexus, text: c.nome })));
        if (v.cliente) { const o = opcoes.find(o => o.nexus.split(",")[0] === v.cliente); if (o) sel.value = o.nexus; }
        // Dia e hora (Rodrigo, 11/12/2026): o Reels chega ao painel já com data. Padrão: amanhã às 19h.
        const amanha = new Date(Date.now() - 3 * 3600000 + 86400000).toISOString().slice(0, 10);
        const dia = el("input", { type: "date", class: "envio-dia", value: amanha });
        const hora = el("input", { type: "time", class: "envio-hora", value: "19:00" });
        const enviar = el("button", { type: "button", class: "send", text: v.enviadoPara ? "✓ Enviado — enviar de novo" : "Enviar para o painel do cliente" });
        const msg = el("p", { class: "hint", text: v.enviadoPara ? "Enviado para " + String(v.enviadoPara).split(",").map(nomeDe).join(" e ") + ". Espera a aprovação do cliente." : "Vai com a legenda pronta do nicho, no dia e hora escolhidos. O cliente só aprova." });
        enviar.onclick = async () => {
          if (!dia.value || !hora.value) { msg.textContent = "Escolha o dia e a hora."; return; }
          enviar.disabled = true; msg.textContent = "Enviando…";
          // Dois painéis: o segundo sai 10 minutos depois (clientes nunca publicam no mesmo minuto).
          const ids = sel.value.split(",").filter(Boolean), feitos = [], erros = [];
          for (let i = 0; i < ids.length; i++) {
            const [hh, mm] = hora.value.split(":").map(Number), tot = hh * 60 + mm + i * 10;
            const h = String(Math.floor(tot / 60) % 24).padStart(2, "0") + ":" + String(tot % 60).padStart(2, "0");
            try {
              await api("/enviar", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: v.id, clientId: ids[i], dia: dia.value, hora: h }) });
              feitos.push(nomeDe(ids[i]).replace(/^Só /, "") + " às " + h);
            } catch (e) { erros.push(nomeDe(ids[i]).replace(/^Só /, "") + ": " + e.message); }
          }
          if (feitos.length) { enviar.textContent = "✓ Enviado"; }
          msg.textContent = (feitos.length ? "✓ Enviado para " + feitos.join(" e ") + ". Espera a aprovação. " : "") + erros.join(" ");
          if (erros.length) enviar.disabled = false;
        };
        caixa.append(el("div", { class: "envio" }, el("label", {}, "Cliente", sel), el("label", {}, "Dia", dia), el("label", {}, "Hora", hora), enviar, msg));
      } else if (v.status === "erro") {
        caixa.append(el("p", { class: "alert", text: v.erro || "Deu erro. Tente gerar de novo." }));
      } else {
        caixa.append(el("p", { class: "hint", text: "Montando no GitHub…" }));
      }
      // Excluir (Rodrigo, 10/12/2026): 1º clique pede confirmação no próprio botão; o 2º apaga.
      // O que já foi enviado ao painel do cliente continua lá (é uma cópia).
      const excluir = el("button", { type: "button", class: "excluir", text: "Excluir vídeo" });
      let armado = null;
      excluir.onclick = async () => {
        if (!armado) {
          excluir.textContent = "Clique de novo para excluir"; excluir.classList.add("armado");
          armado = setTimeout(() => { armado = null; excluir.textContent = "Excluir vídeo"; excluir.classList.remove("armado"); }, 4000);
          return;
        }
        clearTimeout(armado); excluir.disabled = true; excluir.textContent = "Excluindo…";
        try { await api("/excluir", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: v.id }) }); caixa.remove(); }
        catch (e) { excluir.disabled = false; excluir.textContent = "Excluir vídeo"; caixa.append(el("p", { class: "alert", text: e.message })); }
        armado = null;
      };
      caixa.append(excluir);
      return caixa;
    }));
    if (videos.some(v => v.status === "gerando") && !$("tela-videos").hidden) espera = setTimeout(carregarVideos, 20000);
  }

  // Composição oficial de cada ração (site da Adimax, 10/12/2026): tópicos e selo verdadeiros, nada inventado
  let composicao = {};
  fetch("/banco/composicao.json", { cache: "no-store" }).then(r => r.json()).then(d => { composicao = d || {}; }).catch(() => {});
  function qualidade(emb) {
    const c0 = emb && composicao[emb.composicao];
    if (!c0) return {};
    const c = { ...c0, proteina: c0.proteina ? String(c0.proteina).replace(/,0+$/, "").replace(/(,\d)0$/, "$1") : "" };
    const nut = (c.nutrientes || []).filter(n => /^Vitamina/.test(n)).slice(0, 3).map(n => n.replace("Vitamina ", ""));
    const extra = [];
    if (nut.length >= 2) extra.push("Vitaminas " + nut.slice(0, -1).join(", ") + " e " + nut[nut.length - 1]);
    if ((c.nutrientes || []).includes("Ômega 3")) extra.push("Com Ômega 3");
    if (c.proteina && parseFloat(c.proteina.replace(",", ".")) >= 15) extra.push(c.proteina + "% de proteína");
    const topicos = [...(c.curtos || []), ...extra].filter((v, i, a) => v && a.indexOf(v) === i).slice(0, 3);
    const nome = String(emb.composicao);
    const cat = /super premium/i.test(nome) ? "Super Premium" : /premium especial/i.test(nome) ? "Premium Especial" : /premium/i.test(nome) ? "Premium" : "";
    const prot = c.proteina && parseFloat(c.proteina.replace(",", ".")) >= 15 ? "Proteína " + c.proteina + "%" : "";
    const out = {};
    if (prot || cat) out.selo = prot || cat;
    topicos.forEach((t, i) => { out["vantagem" + (i + 1)] = t.slice(0, 40); });
    return out;
  }

  // Ingredientes de verdade: só entra o que está escrito na composição oficial, na ordem dela (o principal primeiro)
  // Composição de verdade (Rodrigo, 11/12/2026: o Bifinho de frango saiu com "Frango" e "Carne bovina", mas ele só
  // tem AROMA de frango, e o bovino estava nos "eventuais substitutivos"). Corta os substitutos, tira aroma e sabor e,
  // para as carnes, tira óleo/gordura animal (gordura não é carne). Troca por espaços para manter a ordem do rótulo.
  const ANIMAL_RE = "(?:aves|frango|su[ií]nos?|bovinos?|peixes?|salm[aã]o|ovinos?|cordeiro|ovelha)";
  const apaga = (t, re) => t.replace(re, m => " ".repeat(m.length));
  function composicaoReal(c) {
    let t = String(c?.composicao || "").toLowerCase();
    t = t.split(/eventuais substitu/)[0];
    t = apaga(t, /\b(?:aromatizantes?|aromas?|sabor)\b[^,;.]*/g);
    // plasma/sangue não é carne e "fibra de ervilha" não é ervilha (11/12/2026: sachê de peixe saía com "Carne bovina")
    t = apaga(t, /\b(?:plasma|sangue|fibras?\s+de)\b[^,;.]*/g);
    return t;
  }
  const semGorduraAnimal = t => apaga(t, new RegExp("(?<![a-zà-ú])(?:[oó]leos?|gorduras?|sebo|extratos?|caldos?)\\s+(?:refinad[oa]s?\\s+)?de\\s+" + ANIMAL_RE, "g"));
  const INGREDIENTES = [
    // óleo de salmão/peixe é ingrediente de verdade e traz ômega 3: entra com o nome certo, nunca como "Salmão"
    ["salmao", /[oó]leos?\s+(?:refinad[oa]s?\s+)?de\s+salm[aã]o/, "Óleo de salmão", "oleo"],
    ["peixe", /[oó]leos?\s+(?:refinad[oa]s?\s+)?de\s+peixes?/, "Óleo de peixe", "oleo"],
    ["frango", /\bfrango\b/, "Frango"], ["frango", /\baves\b/, "Aves"], ["carne-bovina", /bovin/, "Carne bovina"],
    ["cordeiro", /cordeiro/, "Cordeiro"], ["cordeiro", /ovelha/, "Ovelha"], ["cordeiro", /\bovin/, "Carne de cordeiro"]  /* "carne ovina" no rótulo: o cliente entende melhor "cordeiro" (Rodrigo, 10/12/2026) */,
    ["salmao", /salm[aã]o/, "Salmão"], ["peixe", /\bpeixe/, "Peixe"], ["arroz", /arroz/, "Arroz"], ["batata-doce", /batata[- ]doce/, "Batata-doce"],
    ["abobora", /ab[oó]bora/, "Abóbora"], ["aveia", /aveia/, "Aveia"], ["banana", /banana/, "Banana"],
    ["cenoura", /cenoura/, "Cenoura"], ["ervilha", /ervilha/, "Ervilha"], ["maca", /\bma[cç][aã]\b/, "Maçã"],
    ["linhaca", /linha[cç]a/, "Linhaça"], ["quinoa", /quinoa/, "Quinoa"],
    // 12/12/2026: vídeos novos do Rodrigo
    ["brocolis", /br[oó]colis/, "Brócolis"], ["blueberry", /blueberry|mirtilo/, "Blueberry"], ["framboesa", /framboesa/, "Framboesa"],
    ["morango", /morango/, "Morango"], ["amora", /\bamoras?\b/, "Amora"], ["leite", /\bleite\b/, "Leite"], ["hortela", /hortel[aã]/, "Hortelã"]];
  function ingredientesDe(emb) {
    const c = emb && composicao[emb.composicao];
    const real = composicaoReal(c);
    if (!real.trim()) return [];
    const carnes = semGorduraAnimal(real);
    const vistos = new Set(), achados = [];
    for (const [id, re, nome, tipo] of INGREDIENTES) {
      const m = (tipo === "oleo" ? real : carnes).match(re);
      if (!m || vistos.has(id)) continue;
      if (tipo === "oleo" && INGREDIENTES.some(([i2, r2, , t2]) => i2 === id && !t2 && r2.test(carnes))) continue;
      // vídeo do próprio cliente primeiro (ex.: ingredientes da Quatree), senão o geral
      const opcoes = (banco || []).filter(b => b.tipo === "ingrediente" && b.ingrediente === id);
      const video = opcoes.find(b => b.dona && b.dona === emb.marca) || opcoes.find(b => !b.dona);
      if (!video) continue;
      vistos.add(id); achados.push({ pos: m.index, nome, arquivo: video.arquivo });
    }
    return achados.sort((a, b) => a.pos - b.pos).slice(0, 3);
  }
  function nutrientesDe(emb) {
    const c = emb && composicao[emb.composicao];
    const txt = composicaoReal(c);
    const extras = [["Colágeno", /col[aá]geno/], ["Glicosamina", /glicosamina/], ["Condroitina", /condroitina/]]
      .filter(([, re]) => re.test(txt)).map(([n]) => n);
    const n = [...(c?.nutrientes || []), ...extras];
    return [...n.filter(x => !/^Vitamina/.test(x)), ...n.filter(x => /^Vitamina/.test(x))].filter((v, i, a) => a.indexOf(v) === i).slice(0, 4);
  }
  // molécula em vídeo (Muse) de um nutriente que está na ração; nunca de um que ela não tem
  const slugNut = n => String(n).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const nomeMol = b => String(b?.nome || "").replace(/\s*\(ilustrativa\)\s*$/, "");
  // Molécula certa para cada ingrediente (Rodrigo, 11/12/2026: saiu "Vitamina D3" na linhaça e "Vitamina E" no
  // cordeiro). Só aparece quando o ingrediente é fonte daquele nutriente E a ração tem esse nutriente; carne e grão
  // ficam sem molécula.
  const MOLECULA_DO_INGREDIENTE = { "Linhaça": "omega-3", "Óleo de salmão": "omega-3", "Óleo de peixe": "omega-3",
    "Salmão": "omega-3", "Peixe": "omega-3", "Cenoura": "vitamina-a", "Abóbora": "vitamina-a", "Batata-doce": "vitamina-a",
    // 12/12/2026 (Rodrigo: "as moléculas não aparecem"): carne ganha a molécula de proteína (aminoácido) e grão a de
    // carboidrato (glicose). Toda ração tem proteína e carboidrato, então essas duas não dependem da lista de nutrientes.
    "Frango": "proteina", "Carne bovina": "proteina", "Cordeiro": "proteina",
    "Arroz": "carboidrato", "Aveia": "carboidrato", "Quinoa": "carboidrato" };
  const MOLECULA_DE_TODA_RACAO = ["proteina", "carboidrato"];
  function moleculasDosIngredientes(emb, ings) {
    const mols = moleculasDe(emb), usadas = new Set();
    return ings.map(g => {
      const alvo = MOLECULA_DO_INGREDIENTE[g.nome];
      const mo = alvo && !usadas.has(alvo) ? mols.find(m => m.nutriente === alvo) : null;
      if (mo) usadas.add(alvo);
      return mo || null;
    });
  }
  function moleculasDe(emb) {
    const c = emb && composicao[emb.composicao];
    const txt = composicaoReal(c);
    const todos = [...(c?.nutrientes || []), ...[["Colágeno", /col[aá]geno/], ["Glicosamina", /glicosamina/], ["Condroitina", /condroitina/]]
      .filter(([, re]) => re.test(txt)).map(([n]) => n)];
    const slugs = todos.map(slugNut);
    return (banco || []).filter(b => b.tipo === "molecula" && (slugs.includes(b.nutriente) || MOLECULA_DE_TODA_RACAO.includes(b.nutriente)));
  }

  fetch("/banco/indice.json", { cache: "no-store" }).then(r => r.json()).then(d => { if (!banco) banco = d.imagens || []; racasNomes = d.racas || {}; }).catch(() => {});
  fetch("/reels-clientes.json", { cache: "no-store" }).then(r => r.json()).then(d => {
    clientes = d.clientes || [];
    let salvo = "";
    try { salvo = localStorage.getItem("reels-cliente") || ""; } catch { salvo = ""; }
    $("cliente").replaceChildren(...clientes.map(c => el("option", { value: c.id, text: c.nome })));
    const trocar = id => {
      cliente = clientes.find(c => c.id === id) || clientes[0] || cliente;
      $("cliente").value = cliente.id;
      try { localStorage.setItem("reels-cliente", cliente.id); } catch { /* sem memória do navegador */ }
      if (modelos.length) mostrarGaleria();
      // "Gerar automático" sorteia rações do banco: sem banco de produtos (Flow Arts, geral) o botão não serve
      abas.auto.hidden = !cliente.banco;
      if (!cliente.banco && !$("tela-auto").hidden) abrir("modelos");
      if (atual && !liberado(atual)) { atual = null; abrir("modelos"); }
      if (atual) escolher(atual); // reabre o modelo com os textos do cliente
      corAuto = "sortear";
      if (!$("tela-auto").hidden) prepararAuto();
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
