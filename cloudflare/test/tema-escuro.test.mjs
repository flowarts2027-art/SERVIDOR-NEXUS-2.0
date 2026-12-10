import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const ler = f => fs.readFileSync(new URL("../../public/" + f, import.meta.url), "utf8");

test("tela escura: botão no Master, no editor e na Biblioteca, e escolha guardada", () => {
  const tema = ler("tema.js");
  assert.match(tema, /localStorage\.setItem\(CHAVE/);
  assert.match(tema, /try \{ salvo = localStorage/, "navegador sem memória não quebra a página");
  assert.match(tema, /html\.tema-escuro img, html\.tema-escuro video/, "fotos e vídeos mantêm as cores");
  assert.match(ler("index.html"), /<script src="\/tema\.js\?v=1"><\/script>[\s\S]*data-tema-botao/);
  assert.match(ler("reels.html"), /tema\.js/);
  assert.match(ler("biblioteca.html"), /tema\.js/);
});
