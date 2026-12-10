// Tela escura do Master (Rodrigo, 10/12/2026). Inverte as cores da página e desfaz a inversão em fotos,
// vídeos e logos, para elas continuarem com as cores certas. A escolha fica guardada neste navegador.
(() => {
  const CHAVE = "nexus-tema";
  const raiz = document.documentElement;
  let salvo = "";
  try { salvo = localStorage.getItem(CHAVE) || ""; } catch { salvo = ""; }
  const aplicar = escuro => {
    raiz.classList.toggle("tema-escuro", escuro);
    document.querySelectorAll("[data-tema-botao]").forEach(b => {
      b.textContent = escuro ? "☀ Tela clara" : "🌙 Tela escura";
      b.setAttribute("aria-pressed", String(escuro));
    });
  };
  const estilo = document.createElement("style");
  estilo.textContent = `
    html.tema-escuro { background: #eef0f3; filter: invert(.92) hue-rotate(180deg); }
    html.tema-escuro img, html.tema-escuro video, html.tema-escuro canvas, html.tema-escuro iframe,
    html.tema-escuro [style*="background-image"], html.tema-escuro .sem-inverter,
    html.tema-escuro .sidebar, html.tema-escuro .barra{ filter: invert(1) hue-rotate(180deg); }
    html.tema-escuro .sidebar img, html.tema-escuro .barra img { filter: none; }
    .tema-botao { font: inherit; font-weight: 700; cursor: pointer; border-radius: 10px; padding: 8px 12px;
      border: 1px solid #b6c4d8; background: #fff; color: #172231; white-space: nowrap; }
    .tema-flutuante { position: fixed; right: 14px; bottom: 14px; z-index: 50; box-shadow: 0 6px 20px #0003; }`;
  document.head.append(estilo);
  aplicar(salvo === "escuro");
  const montar = () => {
    let botao = document.querySelector("[data-tema-botao]");
    if (!botao) { // páginas sem lugar marcado ganham um botão flutuante no canto
      botao = document.createElement("button");
      botao.className = "tema-botao tema-flutuante";
      botao.setAttribute("data-tema-botao", "");
      document.body.append(botao);
    }
    document.querySelectorAll("[data-tema-botao]").forEach(b => {
      b.type = "button";
      b.onclick = () => {
        const escuro = !raiz.classList.contains("tema-escuro");
        try { localStorage.setItem(CHAVE, escuro ? "escuro" : "claro"); } catch { /* sem memória do navegador */ }
        aplicar(escuro);
      };
    });
    aplicar(raiz.classList.contains("tema-escuro"));
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", montar); else montar();
})();
