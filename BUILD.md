# Gerando e distribuindo o Orbit

O endereço do servidor está em `shared/constants.js` e aponta para o servidor hospedado (hoje, `https://orbit-signaling.onrender.com`). Para testar sozinho no PC, abra o app com a variável `ORBIT_SERVER_URL=http://localhost:4732`: ele hospeda o servidor embutido (ver `main.js`). Nunca gere o instalador com essa variável definida.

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

## App de Android

O app fica em `mobile/`, com dependências próprias, e usa o código de conexão e chamadas de `shared/client/`. Ainda está em desenvolvimento e não faz parte das releases.

Precisa do JDK 17 e do Android SDK (plataforma 37.0, build-tools 37.0.0 e NDK 28.2.13676358). Na máquina de desenvolvimento eles ficam em `C:\Android`. No PowerShell:

```powershell
$env:JAVA_HOME = 'C:\Android\jdk-17'
$env:ANDROID_HOME = 'C:\Android\Sdk'
cd mobile
npm ci
npm test
cd android
.\gradlew assembleDebug
```

O APK sai em `mobile/android/app/build/outputs/apk/debug/app-debug.apk` e abre sozinho, sem cabo. Para instalar num celular com a **depuração USB** ligada: `C:\Android\Sdk\platform-tools\adb install -r <caminho do apk>`.

A versão de desenvolvimento abre numa tela de diagnóstico, que testa o microfone e a captura de tela no próprio aparelho.

Mantenha o projeto numa pasta de caminho curto, como `C:\Orbit`: a compilação falha no Windows com caminhos longos.
