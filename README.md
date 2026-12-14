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
na prévia aparece o selo **"Lido com IA — confira antes de salvar"**.
Se a nuvem estiver desligada ou falhar, o app volta sozinho para o
leitor do aparelho (OCR local, que tenta girar a imagem e melhorar o
contraste), com um aviso simples na tela.

Quando reconhece, ele mostra os itens separados por quantidade,
valor unitário e total, com o total geral. **Confira antes de
confirmar**: dá para corrigir nome, quantidade e preço de cada item ou
remover um item errado na prévia. Só depois de confirmar é que os
itens entram no estoque ou em contas a pagar. Se não reconhecer
itens com preço, nada é criado.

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
natural — escolha a voz em **Configurações → IA na nuvem** e use
**Testar voz da nuvem**. Perguntas livres que os comandos locais não
reconhecem (ex.: "qual produto vende mais?", "o que devo repor
primeiro?") também vão para a IA na nuvem, com um resumo do negócio
(totais, produtos, clientes com dívida, contas próximas — sem telefone
nem e-mail). A IA só responde e, no máximo, abre uma aba do app: quem
registra venda ou altera estoque continuam sendo os comandos locais.
Se a nuvem falhar ou estiver desligada, vale a resposta local de
sempre, sem aviso técnico. Sem nuvem, vale a voz do aparelho: a
qualidade depende das vozes instaladas no celular/navegador, e instalar
uma voz em português nas configurações de acessibilidade/texto para voz
do Android costuma melhorar bastante.

Para a voz da nuvem começar mais rápido, a resposta é dividida em
trechos: o primeiro é curto e os demais são gerados em paralelo
enquanto ele toca, sem esperar gerar tudo para começar a falar. Ainda
assim pode haver um pequeno atraso de rede entre escrever e falar.

## Vendas por categoria

Na aba **Vendas**, os produtos ficam organizados em pastas por
categoria: a tela inicial mostra só as pastas (com a quantidade de
produtos e de itens em estoque de cada uma), e tocar numa pasta abre
só os produtos daquela categoria. O botão **← Voltar às categorias**
volta para as pastas. Assim a lista não fica gigante mesmo com 100
produtos ou mais.

Para achar um produto rápido, use o campo **Buscar produto...** no
topo da aba: a busca procura em todas as categorias e mostra em qual
categoria cada resultado está. Limpar a busca volta para as pastas.
Produto sem categoria aparece na pasta **Outros**.

## Preços e valor da venda

- **Alterar preço digitando:** toque no preço (✏️ "toque para alterar")
  no card do catálogo ou na tabela do Estoque e digite o novo valor
  (ex.: `25` ou `25,50`).
- **Alterar preço falando:** diga "muda o preço do cabo HDMI para
  25 reais" ou "altera o valor do keystone para 7,50" (também aceita
  "sete e cinquenta"). Se houver mais de um produto parecido, o app
  pergunta qual é antes de alterar.
- **Valor final de uma venda:** ao tocar em **+ Vender para Cliente**,
  a janela de conferência tem o campo **Valor final desta venda** —
  dá para dar desconto ou acréscimo só naquela venda, sem mudar o
  preço cadastrado do produto.

## IA na nuvem (Gemini + Vercel)

A leitura de nota, a conversa inteligente e a voz natural usam o
**Google Gemini** através de funções na **Vercel** (`api/ler-nota.js`,
`api/conversa.js` e `api/voz.js`, neste mesmo repositório). A chave da API fica **só na Vercel**, como variável de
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
  (foto da nota, texto da conversa e texto falado) para melhorar os
  produtos dele. Se isso incomodar, desligue a nuvem em
  **Configurações → IA na nuvem** — o app volta ao leitor, às respostas
  e à voz do aparelho. Veja também a página `privacidade.html`
  (linkada nas Configurações do app).
- O plano grátis tem **limites de uso** (quota). Se o limite do dia
  acabar, o app avisa e usa o leitor/voz do aparelho até voltar.
- Mesmo com IA, **confira os itens na prévia** antes de salvar: nome,
  quantidade e preço continuam editáveis.

### Se a nuvem não funcionar (diagnóstico)

Em **Configurações → IA na nuvem**, toque em **Verificar nuvem**: o
app mostra só "Nuvem conectada ✓" ou "Nuvem não conectada" — sem
detalhe técnico na tela (limpeza pensando na Play Store). O diagnóstico
detalhado continua aqui no README, para quem mantém o app. Os motivos
mais comuns de queda para o modo local:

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
- Os comandos que alteram dados (vender, adicionar ao carrinho) são
  regras locais no aparelho, com confirmação. A conversa livre usa a
  IA na nuvem só para responder a partir do resumo do negócio; ela não
  registra nada sozinha.
- É um PWA, não um app de loja: ainda não está na Play Store/App Store
  (ver checklist abaixo).

## Checklist Play Store

Limpeza já feita nesta etapa:

- [x] Avisos técnicos fora da interface (sem nome de modelo, código de
  erro ou detalhe de diagnóstico na tela; mensagens simples com
  próximo passo)
- [x] Página `privacidade.html` pública, linkada nas Configurações
  (trocar o e-mail de contato placeholder pelo e-mail real)
- [x] Conversa, leitura de nota e voz na nuvem com reserva local

Pendências para publicar:

- [ ] Conta de desenvolvedor Google Play (US$ 25, pagamento único) e
  verificação de identidade
- [ ] Formulário de **segurança de dados** (Data safety) coerente com a
  política de privacidade: foto da nota, texto da conversa e texto das
  respostas enviados ao Google quando a IA na nuvem está ligada
- [ ] Conta pessoal nova: **teste fechado com pelo menos 12 pessoas por
  14 dias** antes de liberar para produção
- [ ] Empacotamento Android (ex.: Capacitor ou TWA) gerando o pacote da
  loja, com ícone 512×512, imagens da página da loja e descrições
- [ ] **Cota da IA para outros usuários**: hoje a chave é do dono do app
  e o plano é grátis; com outros usuários, eles gastariam essa cota —
  definir limite por usuário, conta própria ou plano pago antes de
  abrir para o público

## Arquivos

- `index.html` — o app inteiro (interface e regras).
- `api/ler-nota.js`, `api/conversa.js` e `api/voz.js` — funções da
  Vercel que chamam o Gemini (leitura da nota, conversa e voz);
  `api/_gemini.js` é o ajudante comum e `api/status.js` diz se a chave
  está configurada, sem revelá-la.
- `privacidade.html` — política de privacidade pública do app.
- `.env.example` — exemplo das variáveis de ambiente (sem chave real).
- `manifest.webmanifest` — dados de instalação do PWA.
- `service-worker.js` — cache do app para abrir offline.
- `icon.svg` — ícone do app.
