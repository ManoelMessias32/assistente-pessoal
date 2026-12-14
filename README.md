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
`my_business_ai_data`. A única exceção é a IA na nuvem (abaixo): com ela
ligada, a foto da nota e o texto das respostas são enviados ao Google
para leitura e voz; com ela desligada, nada sai do aparelho.

Por isso, use o backup: em **Configurações**, **Exportar backup** baixa um arquivo com todos os dados, e **Importar backup** restaura esse arquivo em outro navegador ou aparelho. Faça
isso antes de trocar de celular ou limpar os dados do navegador,
porque limpar o navegador apaga os dados do app.

## Escanear nota ou documento

Toque em **Escanear / Foto** e fotografe a nota. A foto pode estar
**de lado**. Com a **IA na nuvem** ligada (padrão), a foto é enviada ao
Gemini, que separa os produtos com quantidade, valor unitário e total —
na prévia aparece o selo **"Lido com IA na nuvem — confira antes de
salvar"**. Se a nuvem estiver desligada ou falhar, o app volta sozinho
para o leitor do aparelho (OCR local, que tenta girar a imagem e
melhorar o contraste) e avisa o motivo na tela.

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

Com a **IA na nuvem** ligada, a voz é gerada pelo Gemini com timbre
natural — escolha a voz em **Configurações → IA na nuvem (Gemini)** e
use **Testar voz da nuvem**. Sem nuvem, vale a voz do aparelho: a
qualidade depende das vozes instaladas no celular/navegador, e instalar
uma voz em português nas configurações de acessibilidade/texto para voz
do Android costuma melhorar bastante.

## IA na nuvem (Gemini + Vercel)

A leitura de nota e a voz natural usam o **Google Gemini** através de
funções na **Vercel** (`api/ler-nota.js` e `api/voz.js`, neste mesmo
repositório). A chave da API fica **só na Vercel**, como variável de
ambiente — ela nunca vai para o código, para o GitHub ou para o celular.

Para ligar (uma vez só):

1. Crie a chave gratuita no Google AI Studio:
   <https://aistudio.google.com/apikey> (entre com sua conta Google e
   toque em **Create API key**).
2. Na Vercel, abra o projeto deste app → **Settings** →
   **Environment Variables**.
3. Adicione a variável **`GEMINI_API_KEY`** com o valor da chave,
   marcada para **Production**, e salve.
4. Faça um **Redeploy** do projeto (aba **Deployments** → menu do
   último deploy → **Redeploy**) para a variável entrar em vigor.
5. Use o app pelo **endereço da Vercel** (`*.vercel.app`): é lá que as
   funções da nuvem rodam. No GitHub Pages o app continua funcionando,
   mas só no modo local (leitor e voz do aparelho).

Opcionais, também como variáveis na Vercel, se o Google mudar os nomes
dos modelos: `GEMINI_MODEL` (leitura da nota; normalmente não precisa,
porque o app primeiro lista os modelos que a sua chave pode usar e lê a
nota com o melhor flash disponível, em 2 chamadas curtas) e
`GEMINI_TTS_MODEL` (voz; padrão
`gemini-2.5-flash-preview-tts`).

Cuidados:

- **Nunca cole a chave no código, no GitHub ou em chat.** Se ela vazar,
  apague a chave no AI Studio e crie outra.
- No **plano grátis** do Gemini, o Google pode usar o conteúdo enviado
  (foto da nota e texto falado) para melhorar os produtos dele. Se isso
  incomodar, desligue a nuvem em **Configurações → IA na nuvem
  (Gemini)** — o app volta ao leitor e à voz do aparelho.
- O plano grátis tem **limites de uso** (quota). Se o limite do dia
  acabar, o app avisa e usa o leitor/voz do aparelho até voltar.
- Mesmo com IA, **confira os itens na prévia** antes de salvar: nome,
  quantidade e preço continuam editáveis.

### Se a nuvem não funcionar (diagnóstico)

Em **Configurações → IA na nuvem (Gemini)**, toque em
**Verificar nuvem**: o app mostra se a chave está configurada na Vercel
e quais modelos serão usados para nota e voz (a chave em si nunca é
mostrada). Quando a leitura ou a voz caem para o modo local, o aviso
agora diz o **motivo**. Os mais comuns:

- **Chave não configurada na Vercel** — falta a variável
  `GEMINI_API_KEY` em **Settings → Environment Variables**, marcada
  para **Production**; depois de adicionar, faça **Redeploy**.
- **Chave recusada pelo Google** — a chave colada está errada,
  incompleta ou com espaço. Crie outra em
  <https://aistudio.google.com/apikey>, atualize a variável na Vercel
  e faça Redeploy. Nunca cole a chave no código ou em chat.
- **Sem permissão** — a chave é de um projeto sem acesso ao Gemini.
  Use a chave do projeto criado no Google AI Studio.
- **Modelo não encontrado** — o Google mudou o nome do modelo. Na
  leitura da nota, o app primeiro pergunta ao Google quais modelos a
  sua chave pode usar e lê com o melhor flash disponível (caminho
  curto, para não estourar o tempo da função); só se essa listagem
  falhar ele tenta até 2 modelos fixos atuais. Se ainda falhar, o
  aviso lista os modelos tentados e o código do erro; ajuste
  `GEMINI_MODEL` / `GEMINI_TTS_MODEL` na Vercel e faça Redeploy.
- **Limite gratuito atingido** — a quota grátis do dia/minuto acabou.
  Espere um pouco; enquanto isso o app usa o leitor e a voz do
  aparelho.
- **Função não encontrada neste endereço** — você está no GitHub Pages
  ou em outro endereço sem as funções. Use o endereço `*.vercel.app`.

Diagnóstico rápido pelo navegador: abrir
`https://SEU-APP.vercel.app/api/status` mostra
`chaveConfigurada: true/false` e os modelos — sem revelar a chave.

## Limitações atuais

- Sem sincronização em nuvem e sem login: cada aparelho tem seus
  próprios dados, e a única forma de levar os dados para outro lugar é
  o backup JSON.
- O reconhecimento de voz depende do navegador (funciona melhor no
  Chrome) e a leitura de notas (OCR) usa uma biblioteca carregada da
  internet, então precisa de conexão.
- A "inteligência" da conversa continua feita com regras locais no
  próprio aparelho: ela entende os comandos previstos e pergunta quando
  algo está ambíguo, mas não conversa livremente como um chatbot na
  internet. A nuvem (Gemini) é usada só para ler a foto da nota e gerar
  a voz.
- É um PWA, não um app de loja: não está na Play Store/App Store.

## Arquivos

- `index.html` — o app inteiro (interface e regras).
- `api/ler-nota.js` e `api/voz.js` — funções da Vercel que chamam o
  Gemini (leitura da nota e voz); `api/_gemini.js` é o ajudante comum.
- `.env.example` — exemplo das variáveis de ambiente (sem chave real).
- `manifest.webmanifest` — dados de instalação do PWA.
- `service-worker.js` — cache do app para abrir offline.
- `icon.svg` — ícone do app.
