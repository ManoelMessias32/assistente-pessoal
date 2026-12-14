# Meu Negócio IA

Assistente pessoal do seu negócio em um único app web instalável (PWA):
vendas, estoque, clientes, contas a receber, contas a pagar e alertas,
com comandos por voz/chat e leitura de notas por foto (OCR).

A ideia é simples: você fala ou tira uma foto, e o app organiza.

## Como abrir e instalar

O app é uma página web (`index.html`) com suporte a PWA. Para instalar
no celular como aplicativo, ele precisa estar publicado em um endereço
**HTTPS** — por exemplo, no GitHub Pages deste repositório.

1. Abra o endereço publicado no Chrome do celular (Android).
2. Toque em **Configurações → Instalar app** dentro do próprio app, ou
   use o menu do Chrome (**⋮ → Instalar aplicativo / Adicionar à tela
   inicial**).
3. Depois de instalado, ele abre em tela cheia, com ícone próprio, e o
   app abre mesmo sem internet (a leitura de foto por OCR e as fontes
   ainda precisam de conexão).

Abrir o `index.html` direto do arquivo também funciona para testar,
mas sem instalação e sem o modo offline do PWA.

## Onde ficam os dados

Todos os dados (produtos, clientes, vendas, contas) ficam salvos **no
próprio aparelho**, no `localStorage` do navegador, na chave
`my_business_ai_data`. Nada é enviado para um servidor.

Por isso, use o backup: em **Configurações**, **Exportar backup
(JSON)** baixa um arquivo com todos os dados, e **Importar backup
(JSON)** restaura esse arquivo em outro navegador ou aparelho. Faça
isso antes de trocar de celular ou limpar os dados do navegador,
porque limpar o navegador apaga os dados do app.

## Escanear nota ou documento

Toque em **Escanear / Foto** e fotografe a nota. A foto pode estar
**de lado**: o app tenta ler girando a imagem em outras posições e
melhorando o contraste, tudo no próprio aparelho (OCR local, sem
LLM e sem enviar a foto para a nuvem).

Quando reconhece, ele mostra os itens separados por quantidade,
valor unitário e total, com o total geral. **Confira antes de
confirmar**: dá para corrigir nome, quantidade e preço de cada item ou
remover um item errado na prévia. Só depois de confirmar é que os
itens entram no estoque ou em contas a pagar. Se não reconhecer
itens com preço, nada é criado — e dá para abrir **Ver texto lido
na foto** para entender o que foi lido.

Em nota com vários itens, o app só mantém na prévia item cuja conta
quantidade × unitário fecha ou que é claramente produto: fragmento
de cabeçalho e valor irrisório (abaixo de R$ 0,50) são descartados
como lixo de leitura. Recibo simples, com poucos itens, não sofre
esse corte — item barato isolado continua aparecendo para conferência.

Foto muito torta, escura, com reflexo ou texto cortado pode falhar.
Nesse caso, tente outra foto com boa luz e a nota inteira visível.
Como o app pode tentar mais de uma posição, a leitura pode demorar
alguns segundos, principalmente em celular mais fraco.

## Voz e conversa

Em **Configurações → Voz do assistente** você pode:

- ligar ou desligar as respostas faladas;
- escolher a voz em português (pt-BR) entre as instaladas no
  aparelho, ou deixar em **Automática** para o app escolher a mais
  natural disponível;
- ajustar a velocidade da fala e usar **Testar voz** / **Parar fala**.

Ao falar, o app mostra o que está ouvindo em tempo real. Ele entende
comandos como "para o João, adiciona o cabo no carrinho", "quanto eu
vendi?", "quem está me devendo?", "o que tem no estoque?" e "abre
clientes". Diga **"o que você sabe fazer?"** para ouvir exemplos. Se
o pedido estiver ambíguo ou faltar informação, o app pergunta antes
de registrar qualquer coisa.

A qualidade e o timbre da voz dependem das vozes instaladas no
celular/navegador — o app não gera a voz sozinho. Se a voz soar
robótica, instale uma voz em português nas configurações de
acessibilidade/texto para voz do Android e escolha ela aqui.

## Limitações atuais

- Sem sincronização em nuvem e sem login: cada aparelho tem seus
  próprios dados, e a única forma de levar os dados para outro lugar é
  o backup JSON.
- O reconhecimento de voz depende do navegador (funciona melhor no
  Chrome) e a leitura de notas (OCR) usa uma biblioteca carregada da
  internet, então precisa de conexão.
- A "inteligência" da conversa é feita com regras locais no próprio
  aparelho, sem IA em nuvem nesta versão e sem chave de API: ela
  entende os comandos previstos e pergunta quando algo está ambíguo,
  mas não conversa livremente como um chatbot na internet.
- É um PWA, não um app de loja: não está na Play Store/App Store.

## Arquivos

- `index.html` — o app inteiro (interface e regras).
- `manifest.webmanifest` — dados de instalação do PWA.
- `service-worker.js` — cache do app para abrir offline.
- `icon.svg` — ícone do app.
