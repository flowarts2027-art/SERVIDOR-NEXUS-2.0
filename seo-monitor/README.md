# Monitor de SEO — flowarts.com.br

Robô de **monitoramento** do site no Google. Ele só lê o Search Console
e avisa quando alguma coisa muda. Nada aqui publica, aprova ou envia
nada para o Google.

## O que ele faz

Todo dia (ou quando rodar), ele lê, pela API do Search Console, com a
conta **flowarts2027@gmail.com**:

- quantas páginas estão indexadas e quantas não estão, e o motivo
  (noindex, robots.txt, redirecionamento, canônica, 404);
- cliques, impressões e posição média dos últimos 28 dias;
- se o sitemap `https://flowarts.com.br/sitemap.xml` está processado;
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
  o Google rastrear mais rápido (pode levar dias a semanas) e tentar
  burlar o limite pode fazer o site perder o acesso.
- **Não usa a API de Indexação.** Ela só serve para vaga de emprego
  (`JobPosting`) e vídeo ao vivo (`BroadcastEvent`). O site não tem
  nenhum dos dois.

O que sobe a posição é o trabalho de SEO: corrigir as páginas com
problema, conteúdo que responde o que as pessoas buscam, e o site
sendo clicado. O robô só mostra se isso está funcionando.

## Linha de base — 07/12/2026

Leitura feita no painel do Search Console (conta flowarts2027@gmail.com):

- Indexadas: **10** · Não indexadas: **36** (19 noindex, 6 canônica,
  5 redirecionamento, 4 robots.txt, 2 404)
- Últimos 28 dias: **0 cliques, 93 impressões, posição média 10,6**
- Sitemap processado, 8 páginas · Nenhuma ação manual, nenhum problema
  de segurança · Nenhuma validação resolvida

Esses números estão em `baseline-2026-12-07.json` e são a referência
da primeira comparação. Arquivo `state.json` (estado da última rodada)
**não** vai para o repositório — é dado da conta, não código.

## Como ligar

1. No Google Cloud, crie uma credencial OAuth2 (ou conta de serviço)
   com o escopo `https://www.googleapis.com/auth/webmasters.readonly`
   e adicione essa conta como usuária da propriedade
   `flowarts.com.br` no Search Console.
2. Gere um access token e rode (o token **nunca** vai para o repo):
   ```bash
   GOOGLE_SEARCH_CONSOLE_ACCESS_TOKEN="<token>" \
   SEO_MONITOR_URLS="https://flowarts.com.br/,https://flowarts.com.br/postagem-automatica-instagram" \
   node seo-monitor/check.mjs
   ```
   `SEO_MONITOR_URLS` é a lista de URLs do sitemap para inspecionar
   (no máximo 20 por rodada; o site tem 8 no sitemap).
3. Para rodar todo dia, agende a mesma linha num cron (o Muse já tem
   um monitoramento diário do site; este robô é a versão dentro do
   repositório, com os dados do Search Console).

Saída: `0` = tudo certo, `1` = erro novo ou queda de indexação,
`2` = falha ao ler a API. A primeira rodada só salva o estado, sem
alarme.

## Testes

```bash
node --test seo-monitor/seo-monitor.test.mjs
```

Os testes são só das funções puras (ler e comparar estados) e não
chamam a API do Google — não precisam de token nem de internet.
