# Gerando e distribuindo o Orbit

O app troca entre dois modos pela constante `SERVER_URL` em `shared/constants.js`:

- **Dev local**: `SERVER_URL = 'http://localhost:4732'` — o app tenta hospedar o servidor embutido (ver `main.js`), do jeito que era usado pra testar sozinho no PC.
- **Build de distribuição**: `SERVER_URL` apontando para o servidor hospedado (hoje, `https://orbit-signaling.onrender.com`) — o app nunca tenta hospedar servidor local, só se conecta a esse endereço. É esse modo que deve estar ativo antes de gerar o instalador.

## Modelo de distribuição: instalador + atualização automática

Desde a versão 1.1.0 o Orbit não é mais distribuído como um `.exe` portátil avulso. Agora é um **instalador de verdade** (NSIS): instala uma única vez em `%LOCALAPPDATA%\Programs\Orbit`, cria atalho na área de trabalho e no menu iniciar, e a partir daí o próprio app verifica sozinho (a cada hora, e ao abrir) se existe uma versão mais nova publicada no GitHub Releases deste repositório. Se existir, baixa em segundo plano e instala na próxima vez que o app for fechado e reaberto — sem precisar mandar um `.exe` novo pra ninguém.

Isso só funciona para quem instalou pelo instalador (não existe mais o modo portátil). O repositório precisa continuar **público** no GitHub para o app conseguir checar releases sem precisar de nenhum token.

## Lançar uma nova versão

A publicação é automática (`.github/workflows/release.yml`):

1. Suba a versão: `npm version 1.5.3 --no-git-tag-version` (sempre maior que a anterior, senão ninguém recebe a atualização).
2. Faça commit e push na `main`.

A partir daí o GitHub roda os testes, gera o instalador, espera o Render colocar esse mesmo commit no ar e só então publica a release com os 3 arquivos que o auto-update usa. Acompanhe na aba **Actions** do repositório.

Um push na `main` sem mudar a versão atualiza só o servidor. Isso basta quando a mudança está apenas em `server/`.

O deploy do servidor é feito pelo Render e depende de **Settings → Auto-Deploy** estar em **On Commit** no serviço `orbit-signaling`. Fazer deploy de um commit específico pelo painel desliga essa opção.

## Alguém esqueceu a senha

Cada conta tem um código de recuperação, mostrado ao criar a conta e em *Perfil → Código de recuperação*. Com ele, a pessoa redefine a senha em *Esqueci minha senha*, na tela de login.

Quem não tem nem a senha nem o código precisa de um código gerado por você, o dono do servidor:

1. Crie na raiz do projeto o arquivo `atlas-credentials.env` (já ignorado pelo Git) com a mesma `MONGODB_URI` configurada no Render:
   ```
   MONGODB_URI=mongodb+srv://...
   ```
2. Rode, trocando pelo nome de usuário da pessoa (sem a tag):
   ```
   npm run recovery-code -- nome
   ```
3. Envie o código **somente para a própria pessoa**: quem tiver o código consegue trocar a senha. Ele vale por 24 horas e uma única vez, e cancela o código anterior.

## Servidor TURN (chamadas em qualquer rede)

Sem TURN, a chamada depende de conexão P2P direta, que falha em várias redes (4G, roteadores com CGNAT, redes corporativas). O servidor entrega a lista de ICE servers ao cliente no login (`server/turn.js`), então as credenciais nunca vão dentro do instalador.

Configuração recomendada — **Cloudflare Realtime TURN** (grátis até 1 TB/mês):

1. Em [dash.cloudflare.com](https://dash.cloudflare.com) → **Realtime** → **TURN Server** → **Create**.
2. Copie o **Turn Token ID** e o **API Token**.
3. No Render, em *orbit-signaling → Environment*, defina `CF_TURN_KEY_ID` e `CF_TURN_API_TOKEN`.
4. No log do deploy deve aparecer `TURN: cloudflare`.

Alternativa: qualquer TURN próprio (ex: coturn) via `TURN_URLS` (separadas por vírgula), `TURN_USERNAME` e `TURN_CREDENTIAL`. Sem nenhuma dessas variáveis, o log mostra `TURN: stun-only`.
