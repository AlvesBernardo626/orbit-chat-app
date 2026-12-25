# Orbit para Android, etapa 0 (base) — plano de construção

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Um app Orbit que abre num Android, fala com o servidor e prova que microfone e captura de tela funcionam, com PC e celular usando o mesmo código de chamadas.

**Architecture:** A lógica de conexão e chamadas sai de `renderer/js/` para `shared/client/` e recebe de fora tudo que depende da plataforma. O app de PC passa a usá-la primeiro. O app React Native fica em `mobile/`, com dependências próprias, e importa a mesma pasta pelo Metro.

**Tech Stack:** Electron 45, Node 22+, `node --test`; React Native 0.89.1 (CLI, JavaScript, Hermes), react-native-webrtc 155.0.2, JDK 17, Android SDK 37, NDK 28.2.13676358, Jest 29.

**Spec:** `docs/superpowers/specs/2026-12-25-orbit-android-design.md`

As etapas 1 a 4 ganham plano próprio quando a anterior estiver testada no celular.

## Global Constraints

- O app de PC não pode piorar: `npm test` e o teste de chamadas passam ao fim de cada tarefa que toca nele.
- `mobile/` tem `package.json` próprio; a raiz não ganha dependência do celular nem usa workspaces.
- Pacote `com.orbit.chat.mobile`; `minSdkVersion = 26` (Android 8).
- Textos em português; fundo `#17161f`, roxo `#7c3aed`, texto `#edebf5`; Bricolage Grotesque nos títulos, DM Sans no resto.
- O app só fala com o servidor por HTTPS. HTTP só na versão de desenvolvimento.
- O repositório é público: nenhuma chave, senha ou credencial entra nele.
- Nada é publicado para os amigos nesta etapa. `main` não recebe push sem o ok do dono: todo push nela atualiza o servidor real.
- Commits terminam com `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Review Focus

1. Servidor dormindo ou celular sem internet ao abrir: aparece "Acordando o servidor..." e o app tenta sozinho, nunca tela em branco. (Tarefa 5)
2. Microfone ou captura de tela recusados: mensagem clara e o app segue funcionando. (Tarefa 6)
3. Candidatos de rede que chegam antes da oferta: são guardados e usados, sem perder a conexão. (Tarefa 3)
4. Ensurdecer e voltar a ouvir com o microfone já silenciado: continua silenciado. (Tarefa 3)
5. A chamada termina enquanto a pessoa escolhe a tela: a captura para e nada é transmitido. (Tarefa 3)

## Arquivos

| Caminho | Responsabilidade |
|---|---|
| `shared/client/connection.js`, `peerWatch.js` | movidos de `renderer/js/`, sem mudança |
| `shared/client/api.js` | junta socket e sessão: `createApi(socket)` |
| `shared/client/iceServers.js` | lista ICE: `createIceServers(emit)` |
| `shared/client/shareQuality.js` | níveis, divisão de banda e ajuste dos envios |
| `shared/client/call.js`, `groupCall.js` | `CallManager` e `GroupCallManager`, sem tocar em `document`, `window` ou `navigator` |
| `renderer/js/platform.js` | o que o PC fornece aos gerenciadores |
| `renderer/js/services.js` | cria e exporta as instâncias únicas do PC |
| `test/e2e/calls.js` | três janelas reais em chamada |
| `mobile/` | o app Android |

---

### Task 0: Pasta curta e ferramentas (com o dono)

As tarefas 1 a 3 só precisam dos passos 2 e 3. Os demais podem esperar o ok do
dono e um celular, até a Tarefa 4.

**Files:** nenhum no repositório.

**Interfaces:**
- Produces: repositório em `C:\Orbit`; `ANDROID_HOME=C:\Android\Sdk`; `JAVA_HOME` do JDK 17; um aparelho visível em `adb devices`.

- [ ] **Passo 1: Pedir o ok do dono** para: instalar o JDK 17 (Microsoft Build of OpenJDK, via winget) e as ferramentas de linha de comando do Android (dl.google.com), aceitar as licenças do Android SDK em nome dele e criar `C:\Orbit` e `C:\Android`. Informar o tamanho antes de baixar. Sem o ok, parar aqui.
- [ ] **Passo 2: Clonar para a pasta curta.** `git clone -b feature/android <pasta atual> C:\Orbit`, depois `git remote set-url origin https://github.com/AlvesBernardo626/orbit-chat-app`, `npm ci` e `node node_modules/electron/install.js`. A pasta antiga fica intacta.
- [ ] **Passo 3: Verificar.** `npm test` em `C:\Orbit`. Esperado: 35 testes passam, 0 falham.
- [ ] **Passo 4: Instalar JDK e SDK.** Pacotes: `platform-tools`, `platforms;android-37`, `build-tools;37.0.0`, `ndk;28.2.13676358`. Verificar com `java -version` (17) e `adb version`.
- [ ] **Passo 5: Conectar o celular do dono** com a depuração USB ligada, guiando-o. Esperado: `adb devices` mostra um aparelho como `device`. A instalação por USB dispensa o registro no Google.
- [ ] **Passo 6: Emulador, só se possível.** `emulator -accel-check`. Se a aceleração exigir mudar um recurso do Windows e reiniciar, perguntar antes; sem ela, seguir só com o celular.

### Task 1: Teste de chamadas dentro do projeto

Hoje o teste com três janelas existe só como rascunho fora do repositório. Ele é a garantia de que as próximas tarefas não quebram o PC.

**Files:**
- Create: `test/e2e/calls.js`
- Modify: `shared/constants.js`, `package.json`, `.github/workflows/release.yml`
- Test: `test/constants.test.js`

**Interfaces:**
- Produces: `npm run test:calls`, saída 0 se tudo passa; variável `ORBIT_SERVER_URL`, que troca o servidor.

- [ ] **Passo 1: Escrever o teste que falha** em `test/constants.test.js`, carregando `shared/constants.js` em um processo filho para cada caso:

```js
test('ORBIT_SERVER_URL points the app at another server', () => {
  assert.equal(load({ ORBIT_SERVER_URL: 'http://localhost:4732' }).SERVER_URL, 'http://localhost:4732');
});
test('without it the app uses the hosted server', () => {
  assert.equal(load({}).SERVER_URL, 'https://orbit-signaling.onrender.com');
});
```

- [ ] **Passo 2: Rodar** `node --test test/constants.test.js`. Esperado: o primeiro falha, o segundo passa.
- [ ] **Passo 3: Implementar** em `shared/constants.js`: `SERVER_URL = process.env.ORBIT_SERVER_URL || 'https://orbit-signaling.onrender.com'`.
- [ ] **Passo 4: Rodar de novo.** Esperado: os dois passam.
- [ ] **Passo 5: Trazer o rascunho** para `test/e2e/calls.js`, legível e com `ORBIT_SERVER_URL` no lugar da edição de arquivo. Casos, cada um com nome impresso: 1:1 toca e conecta; áudio chega; reinício de ICE; queda do servidor; transmissão "Jogos e vídeos" com som e "Internet lenta" sem som; fechar o outro app encerra; grupo de três; queda no grupo mantém mudo e transmissão; toque para quando a chamada esvazia. Usa perfis `claude-call-0..2` e os apaga no fim; nunca abre `profile-default`.
- [ ] **Passo 6: Rodar** `npm run test:calls`. Esperado: `CALLS PASS`, saída 0, em até 2 minutos.
- [ ] **Passo 7: Proteger a publicação.** No passo "Gerar o instalador" do workflow, falhar se `ORBIT_SERVER_URL` estiver definida.
- [ ] **Passo 8: Commit** `Add the three-window call test to the project`.

### Task 2: Conexão e qualidade compartilhadas

**Files:**
- Create: `shared/client/{api,iceServers,shareQuality}.js`, `renderer/js/services.js`
- Move: `renderer/js/{connection,peerWatch}.js` → `shared/client/`
- Modify: `renderer/js/{app,call,groupCall}.js`, `test/{connection,peerWatch,shareQuality}.test.js`
- Delete: `renderer/js/{api,iceServers,shareQuality}.js`
- Test: `test/iceServers.test.js`

**Interfaces:**
- Produces:
  - `createApi(socket) -> { socket, connection, emit(event, payload), on(event, handler) -> off }`
  - `createIceServers(emit) -> { get() -> list, start(initial), stop() }`
  - `DESKTOP_PRESETS`, `MOBILE_PRESETS`: objetos `{ presets: { smooth, sharp, light }, maxTotalBitrate }`
  - `shareBitrate(profile, quality, viewers) -> number`
  - `getPreset(profile, quality) -> preset`
  - `tuneShareSenders(profile, quality, videoSender, audioSender, viewers) -> Promise<void>`
  - `renderer/js/services.js` exporta `socket, connection, emit, on, iceServers` com esses nomes.

- [ ] **Passo 1: Escrever os testes que falham:**

```js
test('a phone sharing to four people stays within its upload limit', () => {
  assert.ok(shareBitrate(MOBILE_PRESETS, 'smooth', 4) * 4 <= 5_000_000);
});
test('phone presets are lighter than the desktop ones', () => {
  assert.deepEqual(pick(getPreset(MOBILE_PRESETS, 'smooth')), { height: 720, frameRate: 30, bitrate: 2_500_000 });
  assert.deepEqual(pick(getPreset(MOBILE_PRESETS, 'sharp')), { height: 1080, frameRate: 15, bitrate: 2_000_000 });
  assert.deepEqual(pick(getPreset(MOBILE_PRESETS, 'light')), { height: 480, frameRate: 20, bitrate: 800_000 });
});
test('the last known ICE list is kept when a refresh fails', async (t) => { /* emit rejeita após 4 h simuladas */
  assert.deepEqual(ice.get(), initial);
});
```

  Os testes atuais de qualidade passam a receber `DESKTOP_PRESETS`, com os mesmos valores esperados.
- [ ] **Passo 2: Rodar** `npm test`. Esperado: os novos falham por módulo inexistente.
- [ ] **Passo 3: Implementar e trocar os imports.** `captureScreen` e a qualidade salva no `localStorage` ficam no PC, em `renderer/js/platform.js`. `index.html` não muda; o empacotamento já inclui `shared/**`.
- [ ] **Passo 4: Rodar** `npm test` e `npm run test:calls`. Esperado: tudo passa.
- [ ] **Passo 5: Commit** `Share connection and quality code between apps`.

### Task 3: Chamadas compartilhadas

**Files:**
- Move: `renderer/js/{call,groupCall}.js` → `shared/client/`
- Modify: `renderer/js/{platform,services,app}.js`
- Test: `test/call.test.js`, `test/groupCall.test.js`, `test/helpers/fakeRtc.js`

**Interfaces:**
- Consumes: `createApi`, `createIceServers`, `watchPeer` da Tarefa 2.
- Produces: `new CallManager(platform)` e `new GroupCallManager(platform)`, com os mesmos métodos públicos de hoje, menos `setRemoteShareVolume` e `setPeerShareVolume`, que passam para `renderer/js/platform.js` como `setShareVolume(volume)`. O contrato de `platform`:

```js
{
  emit, on, socket,                     // de createApi
  getIceServers: () => list,
  toast: (text, kind) => void,
  rtc: { RTCPeerConnection, RTCSessionDescription, MediaStream },
  getMicrophone: () => Promise<MediaStream>,
  captureScreen: () => Promise<MediaStream>,
  tuneShare: (videoSender, audioSender, viewers) => Promise<void>,
  playVoice: (userId, stream, { muted }) => ({ setMuted(bool), setVolume(0..1), stop() }),
  trackSpeaking: (stream) => ({ isSpeaking() -> bool, stop() }),
}
```

  `playVoice` aplica o volume salvo daquela pessoa. `services.js` exporta `callManager` e `groupCallManager`.

- [ ] **Passo 1: Criar `fakeRtc.js`:** `createPair()` devolve dois `platform` ligados por um servidor falso, com `RTCPeerConnection` falso que registra faixas, descrições e candidatos.
- [ ] **Passo 2: Escrever os testes que falham**, para 1:1 e, onde se aplica, grupo:

```js
test('a call connects both sides and plays the other voice', ...)      // state 'connected' nos dois; playVoice chamado com o id do outro
test('ICE candidates that arrive before the offer are not lost', ...)  // addIceCandidate recebe todos, em ordem
test('undeafening keeps a mic that was already muted', ...)            // micMuted === true depois de mutar, ensurdecer, voltar
test('a call that ends while a screen is being chosen shares nothing', ...) // track.stop chamado; sharingLocal === false
test('the second audio from a peer is the shared screen sound', ...)   // vai para remoteScreenStream; playVoice chamado uma vez
test('rejoining a group keeps the mic muted', ...)                     // micMuted === true e call:group-mic-state reenviado
```

- [ ] **Passo 3: Rodar** `node --test test/call.test.js test/groupCall.test.js`. Esperado: falham por módulo inexistente.
- [ ] **Passo 4: Implementar** a troca de globais por `platform`, sem mudar o comportamento.
- [ ] **Passo 5: Conferir o isolamento.** `grep -nE "\b(document|window|navigator|localStorage)\b" shared/client/*.js` não encontra nada.
- [ ] **Passo 6: Rodar** `npm test` e `npm run test:calls`. Esperado: tudo passa.
- [ ] **Passo 7: Conferir o instalador.** Gerar numa cópia limpa com `npm run dist -- --publish never`, abrir o app empacotado num perfil temporário e confirmar que conecta ao servidor.
- [ ] **Passo 8: Commit** `Share call logic between apps`.

### Task 4: App Android vazio

**Files:**
- Create: `mobile/` (modelo `@react-native-community/cli` 21.1.2, `--version 0.89.1`, nome `Orbit`, pacote `com.orbit.chat.mobile`), sem a pasta `ios/`
- Modify: `mobile/metro.config.js`, `mobile/android/build.gradle`, `.gitignore`
- Test: `mobile/__tests__/shared.test.js`

**Interfaces:**
- Produces: `npm run android` e `npm test` dentro de `mobile/`; o alias `@shared/*` → `shared/client/*` no Metro, no Babel e no Jest.

- [ ] **Passo 1: Gerar o projeto** e fixar `minSdkVersion = 26`. Se a versão exata do modelo não existir mais, usar a última 0.89.x e anotar no commit.
- [ ] **Passo 2: Escrever o teste que falha:**

```js
import { shareBitrate, MOBILE_PRESETS } from '@shared/shareQuality';
test('the phone app uses the shared code', () => {
  expect(shareBitrate(MOBILE_PRESETS, 'smooth', 1)).toBe(2_500_000);
});
```

- [ ] **Passo 3: Rodar** `npm test` em `mobile/`. Esperado: falha ao resolver `@shared`.
- [ ] **Passo 4: Configurar** `watchFolders` e o alias. Rodar de novo; esperado: passa.
- [ ] **Passo 5: Ícone, nome e fontes** do Orbit; as fontes entram no app, sem baixar da internet, com suas licenças (OFL).
- [ ] **Passo 6: Instalar no aparelho** com `npm run android`. Esperado: abre com fundo `#17161f` e "Orbit" em Bricolage Grotesque. Conferir por captura de tela do `adb`.
- [ ] **Passo 7: Conferir a separação.** `npm ci --omit=dev` numa cópia da raiz não instala `react-native`; `npx asar list` do app de PC não lista `mobile/`.
- [ ] **Passo 8: Commit** `Add an empty Orbit app for Android`.

### Task 5: Conexão com o servidor

**Files:**
- Create: `mobile/src/services.js`, `mobile/src/screens/StartScreen.js`
- Modify: `mobile/App.js`, `mobile/android/app/src/debug/AndroidManifest.xml`
- Test: `mobile/__tests__/StartScreen.test.js`

**Interfaces:**
- Consumes: `createApi(socket)`.
- Produces: `services.js` exporta `socket, connection, emit, on`; `StartScreen({ socket, onReady })`.

- [ ] **Passo 1: Escrever os testes que falham:**

```js
test('says the server is waking up while there is no connection', ...) // texto 'Acordando o servidor...'
test('says so when the phone has no internet, and keeps trying', ...)  // texto 'Sem internet. Tentando de novo...'
test('moves on as soon as the server answers', ...)                    // onReady chamado uma vez
```

- [ ] **Passo 2: Rodar.** Esperado: falham por componente inexistente.
- [ ] **Passo 3: Implementar** com `socket.io-client` ^4.8.4, `transports: ['websocket']` e reconexão sem limite; a falta de internet vem de `@react-native-community/netinfo`. HTTP liberado só no manifesto de `debug`, para testar com o servidor local por `adb reverse tcp:4732 tcp:4732`.
- [ ] **Passo 4: Rodar os testes.** Esperado: passam.
- [ ] **Passo 5: No aparelho:** com o servidor local ligado, avança; em modo avião, mostra "Sem internet. Tentando de novo..." e avança ao voltar.
- [ ] **Passo 6: Commit** `Connect the Android app to the server`.

### Task 6: Provar microfone e captura de tela

A maior incerteza do projeto é esta biblioteca no React Native 0.89 em aparelhos reais. Melhor descobrir agora do que na etapa 3.

**Files:**
- Create: `mobile/src/platform/media.js`, `mobile/src/screens/DiagnosticsScreen.js`
- Modify: `mobile/android/app/src/main/AndroidManifest.xml`, `MainActivity`
- Test: `mobile/__tests__/media.test.js`

**Interfaces:**
- Produces: `getMicrophone() -> Promise<MediaStream>` e `captureScreen() -> Promise<MediaStream>`; ao recusar, rejeitam com `name === 'NotAllowedError'`, como no PC. `DiagnosticsScreen` só existe na versão de desenvolvimento.

- [ ] **Passo 1: Escrever os testes que falham:**

```js
test('refusing the microphone is reported like on the desktop', ...) // rejeita com name 'NotAllowedError'
test('refusing the screen capture is reported like on the desktop', ...)
```

- [ ] **Passo 2: Rodar.** Esperado: falham.
- [ ] **Passo 3: Implementar** com react-native-webrtc 155.0.2. Permissões: `INTERNET`, `ACCESS_NETWORK_STATE`, `CHANGE_NETWORK_STATE`, `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MEDIA_PROJECTION`; remover `CAMERA` do manifesto final. Ligar `enableMediaProjectionService` no `onCreate`.
- [ ] **Passo 4: Tela de diagnóstico:** duas conexões no próprio aparelho, uma enviando microfone e tela para a outra; mostra a imagem recebida, bytes de áudio e vídeo por segundo, quadros e resolução.
- [ ] **Passo 5: No aparelho:** áudio e vídeo crescem por 60 segundos; a captura segue com o app em segundo plano; recusar cada permissão mostra uma mensagem e não fecha o app. Anotar modelo, versão do Android e números no fim deste plano.
- [ ] **Passo 6: Decisão.** Se a captura ou o áudio falhar por causa da biblioteca, parar e levar ao dono as opções antes de seguir.
- [ ] **Passo 7: Commit** `Prove microphone and screen capture on Android`.

### Task 7: Testes do celular no GitHub

**Files:**
- Modify: `.github/workflows/release.yml`, `BUILD.md`

**Interfaces:**
- Produces: job `android` (ubuntu-latest) com `npm ci`, `npm test` e `./gradlew assembleDebug`, e o APK de desenvolvimento como artefato por 7 dias.

- [ ] **Passo 1: Adicionar o job**, sem segredos, com cache do Gradle, limite de 45 minutos e JDK 17. Ele ainda **não** bloqueia a release do PC; isso muda na etapa 4.
- [ ] **Passo 2: Documentar em `BUILD.md`** como rodar o app Android e os testes, em português.
- [ ] **Passo 3: Commit** `Build and test the Android app on every push`.
- [ ] **Passo 4: Com o ok do dono, enviar a branch** `feature/android`. O Render só publica a `main`, então o servidor não muda. Esperado: jobs `test` e `android` verdes e nenhuma release nova.

## Fim da etapa

- [ ] `npm test`, `npm run test:calls` e `npm test` em `mobile/` passam.
- [ ] O dono abriu o app no celular dele e viu o diagnóstico funcionando.
- [ ] Os números da Tarefa 6 estão anotados aqui.
- [ ] Escrever o plano da etapa 1 (conta e conversas).

## Resultado no aparelho (25/12/2026)

Samsung Galaxy A54 (SM-A546E), Android 16, instalado e medido por Wi-Fi.

- Abre em 1 segundo e conecta ao servidor hospedado.
- Recusar o microfone ou a tela mostra a mensagem e o app continua aberto.
- 65 leituras seguidas com o app na frente: áudio de 2,8 a 3,6 KB/s, sem parar;
  vídeo de 13 a 268 KB/s, conforme o movimento; 720x1552.
- Com o app em segundo plano por cerca de 15 segundos, a tela continuou sendo
  transmitida: 5 MB com páginas passando na tela inicial.

**Decisão: a biblioteca serve.** Quatro pontos para as próximas etapas:

1. **Microfone em segundo plano (etapa 2).** O Android silencia o microfone assim
   que o app sai da frente. A chamada precisa do serviço com o tipo `microphone`,
   além do de captura de tela.
2. **Temporizadores em segundo plano (etapa 2).** O React Native pausa
   `setTimeout` e `setInterval` com o app fora da frente. Disso dependem o toque,
   `peerWatch.js` e a renovação dos servidores ICE. A chamada precisa rodar numa
   tarefa que os mantenha ligados (Headless JS com serviço).
3. **Quadros por segundo (etapa 3).** A captura chega a 120 por segundo e ignora
   o limite pedido. O corte tem de ser feito no envio, com `maxFramerate`.
4. **Aviso de transmissão (etapa 2).** O app ainda não pede permissão de
   notificações (Android 13 ou mais novo). Conferir então se o aviso aparece.

Em modo avião aparece "Sem internet. Tentando de novo..." e, ao voltar a
conexão, o app avança sozinho (conferido pelo dono).

## Revisão final

Revisão independente de `main..ca3b123`: nada crítico nem importante; o app de PC
mudou de estrutura sem mudar de comportamento. Pontos menores, para depois:

- `DiagnosticsScreen.js` (só em desenvolvimento): parar o teste no meio de uma
  leitura pode deixar o botão preso em "Parar teste", e dois toques rápidos em
  "Começar teste" iniciam dois testes. Reabrir o app resolve.
- Etapa 4: a versão final ainda está configurada com a chave pública de testes do
  React Native. Trocar pela chave do Orbit antes de distribuir.
- `ORBIT_SERVER_URL` também vale no app de PC instalado, se alguém a definir.
