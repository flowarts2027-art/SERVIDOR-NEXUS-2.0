# Especificação para o Claude — Logo fixa + componentes sincronizados + raio-X das articulações no gerador de vídeos

Data: 14 dez 2026. Pedido do Rodrigo, aprovado nos vídeos de teste da Quatree (pit bull) e da Adimax (border collie).
Divisão: Muse gera as peças (banco de raio-X por raça, moléculas/cartões); Claude programa o painel/renderizador. Muse não mexe em código.

## O que o Rodrigo quer (regra do modelo de ração)

1. **Logo da marca fixada** discreta no canto de cima à direita, durante o vídeo inteiro.
2. Na cena do cão comendo, **cada componente que o narrador falar aparece na tela na hora da palavra**: detalhe visual do componente (molécula), nome grande e quantidade quando falada. Nada de tela vazia durante a fala.
3. Quando o narrador falar de **articulações, ossos, estrutura ou organismo** (colágeno, glicosamina, condroitina), mostrar o **efeito raio-X**: varredura azul luminosa pelo corpo do cão revelando esqueleto e articulações brilhando, no mesmo cão/raça e mesma cor do vídeo.

## Como entra no painel

### 1. Logo fixa (fácil)
- Usar a logo oficial já salva do cliente (config de marca / logoKey do Master).
- Renderizador sobrepõe a logo em todos os frames: canto superior direito, largura ~230px em 1080x1920, margem ~30px, opacidade ~0.92.
- Logo branca/clara (ex.: Adimax): colocar sobre plaquinha escura arredondada semitransparente, para não sumir em fundo claro.
- Logo colorida com fundo (ex.: Quatree laranja): usar versão recortada transparente.
- Não cobrir título da cena: se o título for centralizado no topo, logo pequena no canto não colide.

### 2. Componentes sincronizados (cartão + molécula)
- O roteiro do modelo já é feito em blocos de narração. Cada bloco de componente ganha metadados:
  `{ componente: "Ômega 3", beneficio: "pele e pelo bonitos", quantidade: null, molecula: "omega-3", gatilho: "componente" }`
  Exemplos reais: Ômega 3 / pele e pelo bonitos; Vitaminas A, C e E / imunidade; Proteína 23% (Quatree) ou 29% (Adimax) / músculos fortes; Colágeno / estrutura do organismo.
- Tempo de entrada/saída do cartão = início/fim do bloco de áudio daquele componente (medir a duração de cada bloco de voz gerado; não precisa transcrever depois).
- Cartão padrão aprovado: faixa escura arredondada embaixo (y≈1450 em 1080x1920), borda amarela, círculo com a molécula/ícone do componente à esquerda, nome grande branco, benefício/quantidade em amarelo. Fade de entrada/saída de ~0,25s. Um componente por vez.
- Molécula: banco de imagens de molécula por componente (ômega 3, vitamina A/C/E, proteína, colágeno, glicosamina, condroitina, fibras, betacaroteno...), com leve animação de pulso/escala no renderizador. Muse gera esse banco uma vez; fica em `public/banco/componentes/` + registro no `indice.json`, igual ao banco de pets.

### 3. Raio-X das articulações (banco por raça)
- Novo tipo de vídeo no banco de pets: `<raca>-raiox.mp4` (1080x1920, ~5s, sem áudio), ao lado de abertura/comendo/fundo, registrado no `indice.json`.
- Geração única por raça (21 raças): mesmo padrão visual aprovado — cão de perfil, corpo inteiro, varredura azul de raio-X da cabeça à cauda revelando esqueleto alinhado, articulações do quadril/joelho/ombro brilhando mais forte no final. Mesma cor/raça do cão do vídeo, sem virar outro cachorro.
- Gatilho no roteiro: bloco com `gatilho: "raiox"` quando a fala citar articulações, ossos, estrutura, organismo, colágeno, glicosamina ou condroitina.
- No render: durante esse bloco, o vídeo de raio-X da raça escolhida substitui a cena do cão comendo (áudio do narrador continua), com o cartão do componente por cima embaixo. Fade de ~0,3s na entrada/saída.
- Se a raça não tiver raio-X no banco: manter a cena comendo + cartão do componente (nunca travar a geração).

## Ordem de implantação sugerida

1. Logo fixa no renderizador (vale para todos os modelos).
2. Metadados de componente nos blocos do modelo "Ingredientes da ração" + cartão sincronizado com molécula.
3. Banco de raio-X: Muse gera as 21 raças e entrega; Claude registra no banco/índice e liga o gatilho no renderizador.
4. Teste de aceitação: gerar Quatree pit bull e Adimax border collie pelo painel e comparar com os vídeos aprovados pelo Rodrigo em 14 dez 2026.

## Cuidados

- Pronúncia: na voz, escrever "Quatri" (tela continua "Quatree").
- Só prometer componente/quantidade que estiver no produto real (proteína 23% Quatree Select Power; 29% Fórmula Natural Fresh Meat).
- Edição toda dentro do painel; única chamada externa é o GitHub (regra do Rodrigo).
