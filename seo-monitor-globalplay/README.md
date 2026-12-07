# Monitor de SEO — globalplay.fun

Robô de **monitoramento** do site no Google. Ele só lê o Search Console
e avisa quando alguma coisa muda. Nada aqui publica, aprova ou envia
nada para o Google.

## O que ele faz

Todo dia (ou quando rodar), ele lê, pela API do Search Console, com a
conta **playprimetrafego@gmail.com** (a conta que tem acesso a
globalplay.fun no Search Console):

- quantas páginas estão indexadas e quantas não estão, e o motivo
  (noindex, robots.txt, redirecionamento, canônica, 404);
- cliques, impressões e posição média dos últimos 28 dias;
- se o sitemap `https://globalplay.fun/sitemap.xml` está processado;
- se apareceu ação manual nova.

Ele compara com o último estado salvo (`state.json`) e avisa quando:
páginas indexadas caem, um motivo de "não indexada" cresce, o site
aparece na busca e não recebe clique, a posição média piora, o sitemap
dá erro, ou aparece ação manual.

## O que ele NÃO faz (importante)

- **Não sobe a posição do site.** Ninguém pode garantir 1º lugar no
  Google — o próprio Google diz isso. Quem promete 1º lugar, o Google
  manda desconfiar.
- **Não manda mensagem para o Google.** Não existe canal para pedir
  para subir no ranking.
- **Não pede indexação em massa.** Pedir a mesma URL de novo não faz
  o Google rastrear mais rápido (pode levar dias a semanas).
- **Não usa a API de Indexação.** Ela só serve para vaga de emprego
  (`JobPosting`) e vídeo ao vivo (`BroadcastEvent`). O site não tem
  nenhum dos dois.

O que traz cliente é o trabalho de SEO: corrigir as páginas com
problema, conteúdo que responde o que as pessoas buscam, e o site
sendo clicado. O robô só mostra se isso está funcionando.

## Linha de base — 07/12/2026

Verificação pública feita em 7 dez 2026 (números do Search Console
ainda não verificados):

- Site no ar, robots.txt correto (Allow: /), sitemap com **6 URLs**
  (home + 5 guias, de 2 a 7 dez 2026)
- Busca `site:globalplay.fun`: **0 resultados**
- Guia da LG não aparece no Google — só concorrentes

Esses números estão em `baseline-2026-12-07.json` e são a referência
da primeira comparação. Arquivo `state.json` (estado da última rodada)
**não** vai para o repositório — é dado da conta, não código.

## Como ligar

1. No Google Cloud, crie uma credencial OAuth2 (ou conta de serviço)
   com o escopo `https://www.googleapis.com/auth/webmasters.readonly`
   e adicione essa conta como usuária da propriedade
   `globalplay.fun` no Search Console.
2. Rode com o token na variável
   `GOOGLE_SEARCH_CONSOLE_ACCESS_TOKEN` (nunca no código):

```
GOOGLE_SEARCH_CONSOLE_ACCESS_TOKEN=... node check.mjs
```

3. A primeira rodada só salva o estado, sem alarme. Da segunda em
   diante, ele compara e avisa.

## Próximo passo para trazer cliente

1. Verificar no Search Console quantas das 6 páginas estão indexadas.
2. Pedir indexação manual das 6 URLs do sitemap.
3. Diferenciar os guias dos concorrentes: dizer qual aplicativo a
   equipe indica e o teste pelo WhatsApp.
4. Colocar preço/teste grátis na primeira página, com texto.
