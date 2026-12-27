# Gerando e distribuindo o Orbit

O endereço do servidor está em `shared/constants.js` e aponta para o servidor hospedado (hoje, `https://orbit-signaling.onrender.com`). Para testar sozinho no PC, abra o app com a variável `ORBIT_SERVER_URL=http://localhost:4732`: ele hospeda o servidor embutido (ver `main.js`). Nunca gere o instalador com essa variável definida.

## Modelo de distribuição: instalador + atualização automática

Desde a versão 1.1.0 o Orbit não é mais distribuído como um `.exe` portátil avulso. Agora é um **instalador de verdade** (NSIS): instala uma única vez em `%LOCALAPPDATA%\Programs\Orbit`, cria atalho na área de trabalho e no menu iniciar, e a partir daí o próprio app verifica sozinho (a cada hora, e ao abrir) se existe uma versão mais nova publicada no GitHub Releases deste repositório. Se existir, baixa em segundo plano e instala na próxima vez que o app for fechado e reaberto — sem precisar mandar um `.exe` novo pra ninguém.

Isso só funciona para quem instalou pelo instalador (não existe mais o modo portátil). O repositório precisa continuar **público** no GitHub para o app conseguir checar releases sem precisar de nenhum token.

## Lançar uma nova versão

A publicação é automática (`.github/workflows/release.yml`):

1. Suba a versão: `npm version 1.11.0 --no-git-tag-version` (sempre maior que a anterior, senão ninguém recebe a atualização). Os dois últimos números vão até 99. Vale para o Windows e para o Android.
2. Faça commit e push na `main`.

A partir daí o GitHub roda os testes, gera e assina o APK, gera o instalador, espera o Render colocar esse mesmo commit no ar e só então publica a release com tudo junto: os 3 arquivos que o auto-update do Windows usa, o `Orbit-<versão>.apk` e o `orbit-android.json`, por onde os celulares descobrem a versão nova. Se uma parte falhar, nada é publicado. Acompanhe na aba **Actions** do repositório.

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

O app fica em `mobile/`, com dependências próprias, e usa o código de conexão e chamadas de `shared/client/`. Para os amigos instalarem, mande [este passo a passo](docs/instalar-no-android.md).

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

Essa é a versão de testes: aparece como **Orbit teste**, ao lado do Orbit de verdade, sem mexer nele. Montada com `$env:ORBIT_SERVER = 'local'`, ela usa o servidor deste computador (`npm run server:test`), pelo caminho aberto com `adb reverse tcp:4732 tcp:4732`.

Mantenha o projeto numa pasta de caminho curto, como `C:\Orbit`: a compilação falha no Windows com caminhos longos.

### Chave de assinatura

O Android só atualiza um app por outro assinado com a mesma chave. **Se a chave ou a senha se perderem, todos terão de desinstalar e instalar de novo**: guarde uma cópia das duas fora do computador. Elas nunca entram neste repositório, que é público.

A chave é criada uma vez só. O comando pede a senha, sem mostrá-la:

```powershell
New-Item -ItemType Directory -Force "$env:USERPROFILE\Orbit-chaves" | Out-Null; & "C:\Android\jdk-17\bin\keytool.exe" -genkeypair -keystore "$env:USERPROFILE\Orbit-chaves\orbit.keystore" -alias orbit -keyalg RSA -keysize 4096 -validity 10950 -dname "CN=Orbit"
```

### Avisos com o app fechado (Firebase)

Chegam pelo Firebase Cloud Messaging, que é gratuito. São dois arquivos do mesmo projeto do Firebase:

- `google-services.json`, com os apps `com.orbit.chat.mobile` e `com.orbit.chat.mobile.dev`: vai em `mobile/android/app/`, já ignorado pelo Git. Sem ele a versão de testes funciona, mas só recebe chamadas aberta.
- A credencial do servidor (**Configurações do projeto > Contas de serviço > Gerar nova chave privada**): o conteúdo do arquivo vai na variável `FIREBASE_SERVICE_ACCOUNT` do Render. É secreta. Sem ela, o servidor funciona e não avisa ninguém.

### O que o GitHub precisa para publicar

Em **Settings > Environments**, um ambiente chamado `publicacao`, com **Deployment branches and tags** limitado à `main`:

| Nome | Tipo | Valor |
|---|---|---|
| `ORBIT_KEYSTORE` | secret | o arquivo da chave em base64, copiado pelo comando abaixo |
| `ORBIT_KEYSTORE_PASSWORD` | secret | a senha da chave |
| `GOOGLE_SERVICES` | secret | o conteúdo do `google-services.json`. Não é secreto para o Google, mas uma variável comum apareceria nos registros públicos |

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$env:USERPROFILE\Orbit-chaves\orbit.keystore")) | Set-Clipboard
```

### Autorizar celulares

O pacote `com.orbit.chat.mobile` é registrado no Android Developer Console com uma conta de **distribuição limitada**, gratuita e para até 50 aparelhos. Cada celular é autorizado uma vez: mande o link gerado no painel, que vale 7 dias, e digite lá o código que a pessoa receber.
