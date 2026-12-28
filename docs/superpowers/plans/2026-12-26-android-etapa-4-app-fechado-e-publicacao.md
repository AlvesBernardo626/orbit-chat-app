# Orbit para Android, etapa 4 (app fechado, atualização e publicação) — plano de construção

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Um amigo instala o Orbit por um link, recebe chamadas e avisos de mensagem com o app fechado e o celular bloqueado, e atualiza o app por dentro dele; PC e Android passam a sair juntos.

**Architecture:** O servidor ganha um módulo que envia avisos pelo Firebase e passa a saber quais celulares estão dormindo. No celular, uma parte nativa mostra a chamada e a mensagem sem ligar o JavaScript; ao atender, o app abre, pergunta ao servidor se a chamada ainda vale e entra nela. A publicação monta o APK assinado antes de liberar a release do PC.

**Tech Stack:** o da etapa 3, mais `com.google.firebase:firebase-messaging` (BoM 35.3.0) só no Android. No servidor, HTTP v1 do Firebase com `fetch` e `crypto` do Node, sem dependência nova.

**Spec:** `docs/superpowers/specs/2026-12-25-orbit-android-design.md`

## Global Constraints

- O PC 1.8.0 e o 1.9.0 seguem funcionando com o servidor novo. Nenhum evento existente muda de nome ou conteúdo.
- Sem as credenciais do Firebase, servidor e app funcionam como hoje, só sem avisos.
- Repositório público: nenhuma chave, senha, credencial ou dado pessoal, nem em teste ou registro. O dono cria e cola os valores; quem desenvolve não os vê nem os imprime.
- O aviso passa pelo Google: leva nome de quem chama ou escreve e do grupo, **nunca** o texto da mensagem.
- Builds de branches e de pull requests não têm acesso à chave de assinatura.
- O microfone nunca liga sem a pessoa tocar em Atender ou Ligar.
- Atualizar nunca interrompe uma chamada.
- Android 8 (API 26) ou mais novo. Textos em português.
- `npm test` e `npx jest` (em `mobile/`) passam em toda tarefa; `npm run test:calls` na 2.
- Nada vai para a `main` sem o ok do dono: todo push nela atualiza o servidor real.
- Commits terminam com `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Review Focus

1. Quem liga desiste antes de o aviso chegar, ou enquanto o app abre: não sobra celular tocando, e quem tocou em Atender lê "A chamada já tinha terminado". (Tarefas 2 e 4)
2. Atender com o celular bloqueado: só a chamada aparece; as conversas continuam atrás do bloqueio, inclusive ao voltar e quando a chamada acaba. (Tarefa 4)
3. Sair da conta sem internet, ou entrar com outra: o celular não recebe mais avisos da conta anterior. (Tarefas 1 e 4)
4. O aviso chega com o app aberto ou ainda conectado: toca uma vez só. (Tarefas 3 e 4)
5. Atualização cortada no meio, corrompida ou sem espaço: nada é instalado, a pessoa lê o motivo e pode tentar de novo. (Tarefa 6)

## Decisões

| Assunto | Escolha | Por quê |
|---|---|---|
| Identificador do aparelho | o novo do Firebase (`fid`, `register()`/`onRegistered`) | o antigo (`getToken`) está marcado como obsoleto desde este ano |
| Formato do aviso | só dados, `android.priority: "high"` | o Orbit desenha a notificação. O Google anunciou `android_v2` no lugar de `android`, sem data; a troca fica num arquivo só |
| Onde o identificador fica | no registro da sessão de login | sair, expirar ou redefinir a senha já apagam a sessão, e o aviso morre junto |
| Desconectar em segundo plano | o celular avisa que saiu da tela e o **servidor** desliga depois de 30 s | o Android congela os temporizadores do app; o servidor não depende deles |
| Toque com o app fechado | som do próprio canal da notificação, repetindo, por até 45 s | continua tocando mesmo se o Android congelar o Orbit |
| Recusar com o app fechado | pedido HTTP com um bilhete que vem no aviso e só serve para recusar aquela chamada | não é preciso abrir o app nem ler o login guardado |
| Atender com o celular bloqueado | sem pedir a senha do celular, mostrando só a chamada | é o que se espera de uma ligação |
| Avisos de mensagem | um por conversa, com som no máximo uma vez por minuto em cada; abrir o Orbit limpa todos | um grupo movimentado apitaria sem parar |
| App de testes | pacote separado, `com.orbit.chat.mobile.dev` | convive com o Orbit de verdade no celular do dono e deixa o nome definitivo intocado até o registro |
| Dados do Firebase no app | `google-services.json` fora do repositório, lido na montagem | não é segredo segundo o Google, mas o repositório é público e a regra é não ter chave nenhuma |
| Número da versão no Android | `maior*10000 + menor*100 + correção`, do `package.json` da raiz | uma versão só para PC e Android |
| APK | um arquivo com `arm64-v8a` e `armeabi-v7a` | cobre os celulares; os outros dois formatos são de emulador |

Fica para depois: foto de quem liga na notificação, responder pela notificação,
limpar no celular o aviso de algo lido no PC e atualizar sem confirmação.

## O que mudou no Google desde o desenho

Conferido em 26/12/2026 nas páginas oficiais:

- **As páginas se contradizem sobre o Brasil.** Uma diz que apps não registrados deixaram de instalar em 30/09/2026; as perguntas frequentes, mais recentes, dizem que instalar direto por um arquivo só passa a exigir registro em 2027. O plano registra o app agora, o que serve nos dois casos, e a Tarefa 8 mostra o que acontece num celular real.
- **Só entram nomes de pacote nunca vistos num Android.** O `com.orbit.chat.mobile` já rodou no celular do dono, instalado por cabo. Se o Google recusar, o nome muda **antes** da primeira publicação, quando ainda não custa nada: por isso o registro é o primeiro pedido ao dono.
- **Cada celular é autorizado uma vez**, até 50: o dono manda um link (vale 7 dias), o amigo confirma que o conhece e recebe um código, e o dono digita o código no painel. Depois disso instala e atualiza normalmente.

## Arquivos

| Caminho | Responsabilidade |
|---|---|
| `server/push.js` | falar com o Firebase: login, envio, identificadores mortos |
| `server/alerts.js` | a quem avisar, de quê: mensagens, chamadas, fim de chamada, bilhetes |
| `server/{db,calls,index,start}.js` | guardar o identificador, chamadas de grupo tocando, celular dormindo, eventos novos |
| `mobile/android/.../push/OrbitMessaging.kt` | recebe avisos do Firebase e entrega o identificador |
| `mobile/android/.../push/IncomingCalls.kt` | notificação de chamada: mostrar, tirar, recusar |
| `mobile/android/.../push/IncomingCallActivity.kt` | tela de chamada sobre o bloqueio, sem JavaScript |
| `mobile/android/.../push/MessageAlerts.kt` | notificações de mensagem |
| `mobile/android/.../OrbitAlerts.kt`, `mobile/specs/NativeOrbitAlerts.js` | ponte: identificador, como o app foi aberto, bloqueio, o que falta permitir |
| `mobile/android/.../OrbitUpdates.kt`, `mobile/specs/NativeOrbitUpdates.js` | baixar, conferir e instalar uma versão |
| `mobile/src/platform/background.js` | avisar o servidor ao sair da tela e ao voltar |
| `mobile/src/state/{alertStore,updateStore}.js` | registro, abertura por notificação; versão nova |
| `mobile/src/components/{LockedCover,UpdateSheet}.js`, `mobile/src/screens/AlertsScreen.js` | capa sobre o bloqueio, oferta de atualização, página de permissões |
| `.github/workflows/release.yml`, `mobile/scripts/release-info.js` | APK assinado e `orbit-android.json` na release |

---

### Task 1: servidor avisa de mensagens

**Files:** Create `server/push.js`, `server/alerts.js`, `test/push.test.js`, `test/alerts.test.js`; Modify `server/{db,index,start}.js`, `render.yaml`, `test/helpers/{fakeMongo,server}.js`

**Interfaces — Produces:**
- `createPush({ serviceAccount, fetch, now }) -> { enabled, send(ids, data, { ttlSeconds }) -> Promise<{ delivered: string[], gone: string[] }> }`. `serviceAccount`: o JSON como texto. Valores de `data` são sempre texto.
- `startServer(uri, { port, host, push })`; sem `push`, usa `FIREBASE_SERVICE_ACCOUNT`.
- `db.setPushId(sessionId, pushId | null)`, `db.pushIds(userId) -> [{ device, pushId }]`, `db.forgetPushIds(ids)`.
- Eventos: `push:register { pushId: string | null }` e `app:background { background: boolean }`, resposta `{ ok: true }`.
- Aviso de mensagem: `{ type: 'message', kind: 'dm' | 'group', id, title, text }`. 1:1: `title` "Ana", `text` "Enviou uma mensagem". Grupo: `title` "turma", `text` "Ana enviou uma mensagem". Validade de 1 dia.
- `awake(userId) -> boolean` e `awakeDevice(device) -> boolean` dentro de `index.js`: há conexão que não esteja em segundo plano.

- [ ] **Passo 1: Testes de `push.js`** com `fetch` falso e uma chave RSA gerada no teste:
  - `asks Google for one login and reuses it until it is about to expire` — dois envios, um pedido a `https://oauth2.googleapis.com/token`; o JWT tem escopo `https://www.googleapis.com/auth/firebase.messaging` e assinatura válida.
  - `sends data only, urgent and with a time limit` — corpo exato: `{ message: { fid, data, android: { priority: 'high', ttl: '45s' } } }` em `https://fcm.googleapis.com/v1/projects/<projeto>/messages:send`.
  - `tells which phones are gone` — 404 com `UNREGISTERED` entra em `gone`; 500 e tempo esgotado (5 s) não entram em nenhum dos dois.
  - `without credentials, or with broken ones, it is off and says so once` — `enabled === false`, `send` devolve vazios, e o registro não contém nada do valor recebido.
- [ ] **Passo 2:** Run: `node --test test/push.test.js` — Expected: FAIL, módulo inexistente. Implementar. Run de novo — Expected: PASS.
- [ ] **Passo 3: Testes de `alerts.test.js`** com o servidor de teste e um `push` falso que guarda os envios:
  - `a message reaches a phone whose app is closed, without its text` — o envio é exatamente o aviso definido acima, e o texto da mensagem não aparece em nenhum campo.
  - `nobody is alerted while connected on any device` — PC conectado, celular registrado e desconectado: nenhum envio.
  - `a phone in the background is alerted and disconnected after a while` — `app:background` e mensagem: um envio; após o prazo (injetável, 30 s de verdade), o socket cai e os amigos recebem `offline`.
  - `coming back in time keeps the connection`.
  - `do not disturb silences messages`.
  - `signing out, a new password and another account on the same phone stop the alerts` — os três casos, sem envio para a conta antiga.
  - `a phone that is gone is forgotten` — após `gone`, o próximo aviso não tenta esse identificador.
  - `editing a message and repeating a send alert nobody`.
  - `a wrong pushId is refused` — não texto, vazio ou com mais de 4096 caracteres: `invalid_request`.
- [ ] **Passo 4:** Run: `node --test test/alerts.test.js` — Expected: FAIL. Implementar. O envio nunca atrasa nem derruba a resposta de `message:send`. O prazo de 30 s não desliga um aparelho que esteja em chamada.
- [ ] **Passo 5:** `render.yaml` ganha `FIREBASE_SERVICE_ACCOUNT` com `sync: false`; `start.js` registra `Avisos no celular: ligados` ou `desligados`.
- [ ] **Passo 6:** Run: `npm test` — Expected: PASS.
- [ ] **Passo 7: Commit** `Alert closed phones about new messages`

### Task 2: servidor chama celulares fechados

**Files:** Modify `server/{alerts,calls,index}.js`, `test/callRegistry.test.js`; Create `test/callAlerts.test.js`

**Interfaces:**
- Consumes: `push`, `db.pushIds`, `awakeDevice` da Tarefa 1.
- Produces:
  - Avisos, com validade de 45 s: `{ type: 'call', kind: 'direct' | 'group', id, title, text, ticket }` (`id`: de quem liga ou do grupo; `text`: "Chamada de voz" ou "Ana iniciou uma chamada em grupo") e `{ type: 'callOver', kind, id }`.
  - `call:pending {}` → reenvia **só a esta conexão** o `call:incoming` ou `call:group-incoming` que ainda vale e depois responde `{ ringing: boolean }`.
  - `POST /calls/decline` com `{ ticket }` → 204, ou 404 se o bilhete não existe mais.
  - Em `calls.js`: `ringGroup(groupId, fromId, userIds)`, `groupRingFor(userId) -> { groupId, fromId } | null`, `stopGroupRing(groupId, userId?)`.

- [ ] **Passo 1: Testes que falham**, em `callAlerts.test.js`:
  - `calling someone whose app is closed rings the phone` — resposta `{ ok: true }` em vez de `offline`; aviso exato, com bilhete de 32 bytes aleatórios.
  - `offline only when no device can be reached` — sem identificador, com `push` desligado ou com todos os envios recusados: `offline`, e quem ligou pode ligar para outra pessoa em seguida.
  - `connected and closed devices ring together` — PC conectado recebe `call:incoming`, celular recebe o aviso.
  - `the phone stops when the call is cancelled, answered or declined elsewhere, or runs out of time` — um `callOver` em cada caso, nunca para o aparelho que atendeu.
  - `a phone that opens asks and gets the call` — login, `call:pending`: chega `call:incoming` e a resposta é `ringing: true`; `call:accept` funciona.
  - `asking too late says no` — após cancelar: `ringing: false` e nada chega.
  - `declining without opening the app tells the caller` — `POST` com o bilhete: quem liga recebe `call:declined`; repetir dá 404; o bilhete de uma chamada não recusa outra.
  - `a group call rings closed phones of whoever is free` — quem está em outra chamada não é avisado; vale 45 s; recusar por bilhete para só os aparelhos daquela pessoa; quando todos saem, `callOver` para quem ainda tocava.
  - `do not disturb still rings`.
  - `a 1.9.0 desktop app calls a closed phone` — a sequência de eventos do cliente antigo, sem `call:pending`.
- [ ] **Passo 2:** Run: `node --test test/callAlerts.test.js test/callRegistry.test.js` — Expected: FAIL.
- [ ] **Passo 3: Implementar.** O convite é registrado antes do envio; a resposta a `call:invite` espera o resultado do aviso apenas quando nenhum aparelho está conectado.
- [ ] **Passo 4:** Run: `npm test` e `npm run test:calls`, este também com o 1.9.0 em algumas janelas (`ORBIT_OLD_APP`) — Expected: PASS.
- [ ] **Passo 5: Commit** `Ring phones whose app is closed`

### Task 3: o Android toca e avisa sem abrir o app

**Files:** Create `push/{OrbitMessaging,IncomingCalls,IncomingCallActivity,MessageAlerts}.kt`, `OrbitAlerts.kt`, `mobile/specs/NativeOrbitAlerts.js`, `mobile/android/app/src/debug/` (receptor de teste); Modify `OrbitCalls.kt`, `MainActivity.kt`, `MainApplication.kt`, `OrbitPackage.kt`, `AndroidManifest.xml`, `app/build.gradle`, `mobile/.gitignore`, `test/e2e/phoneControls.js`

**Interfaces:**
- Consumes: os avisos das Tarefas 1 e 2.
- Produces, em `NativeOrbitAlerts`:
  - `register(serverUrl: string): Promise<?string>` — guarda o endereço, que a recusa sem JavaScript usa, e devolve o identificador, ou `null` sem Firebase ou sem Google Play; `unregister(): Promise<void>`; evento `onRegistered: string`.
  - `takeOpening(): ?{ action: 'answer' | 'call' | 'conversation', kind, id }` — como o app foi aberto, entregue uma vez; evento `onOpening` quando já estava aberto.
  - `isLocked(): boolean`, evento `onLocked: boolean`, `askUnlock(): void`, `callOverLock(on: boolean): void`.
  - `clearMessages(): void`.

- [ ] **Passo 1: Montagem.** `debug` usa `applicationIdSuffix ".dev"` e nome "Orbit teste". O Gradle lê `mobile/android/app/google-services.json`, se existir, escolhe o cliente do pacote e grava os quatro valores como recursos; sem o arquivo, os recursos ficam vazios e a montagem passa. `MainApplication` inicia o Firebase por código só se houver valores. No manifesto: `firebase_messaging_installation_id_enabled` verdadeiro; início automático e análise desligados. `.gitignore` ganha `google-services.json` e `*.keystore`, menos o `debug.keystore`.
- [ ] **Passo 2: Receptor de teste** só em `src/debug`, protegido pela permissão `android.permission.DUMP` (o adb tem, outros apps não): entrega ao mesmo código do Firebase um aviso recebido por `adb shell am broadcast`.
- [ ] **Passo 3: Verificação que falha.** Em `phoneControls.js`, o pacote passa a ser o `.dev` e entra `sendAlert(data)`; em `test/e2e/phoneAlerts.js` (`npm run test:phone:alerts`), parte `native`: com o app **morto** (`am kill` após sair da tela), `call` faz aparecer a notificação com "Atender" e "Recusar", legíveis pela conta de contraste já existente; `callOver` a tira; `callOver` seguido do `call` da mesma chamada não toca; `message` aparece com título e texto, e duas da mesma conversa viram uma. Run — Expected: FAIL.
- [ ] **Passo 4: Implementar.**
  - Chamada: canal "Chamadas recebidas" de importância máxima com `ringtone.mp3`, uso de toque e vibração; `CallStyle.forIncomingCall`, repetição do som, prazo de 45 s e `setFullScreenIntent` para `IncomingCallActivity`.
  - `IncomingCallActivity`: aparece sobre o bloqueio e acende a tela; nome, texto, Recusar e Atender nas cores do app; fecha quando a chamada some.
  - Atender abre `MainActivity` direto. Recusar: se o JavaScript está tocando, usa `onAction('hangUp')`; senão, `POST /calls/decline`.
  - `OrbitCalls.ring()` fora da tela passa a usar a mesma notificação. Um aviso que chega com o app tocando, ou à frente, é ignorado.
  - Sem permissão de notificação, o toque pelo app ainda aberto continua como hoje.
- [ ] **Passo 5:** Run: `npm run test:phone:alerts native` — Expected: PASS. Conferir com o celular bloqueado que a tela acende e mostra a chamada.
- [ ] **Passo 6:** Run: `npx jest` e `npm run test:phone` — Expected: PASS.
- [ ] **Passo 7: Commit** `Show calls and messages without opening the phone app`

### Task 4: abrir pela notificação, atender bloqueado, dormir

**Files:** Create `mobile/src/platform/background.js`, `mobile/src/state/alertStore.js`, `mobile/src/components/LockedCover.js`, `mobile/__tests__/{alertStore,background,lockedCover}.test.js`; Modify `mobile/src/{services,Navigation}.js`, `mobile/src/state/{createServices,session}.js`, `mobile/src/platform/reconnect.js`, `mobile/src/screens/CallScreen.js`, `mobile/jest.setup.js`

**Interfaces:**
- Consumes: `NativeOrbitAlerts`; `push:register`, `app:background`, `call:pending`.
- Produces: `createAlertStore({ api, native, calls, session, notify }) -> { get(): { locked, conversation }, subscribe, opened(), takeConversation() }`; `watchBackground({ socket, emit, appState, inCall, onCallsChange })`.

- [ ] **Passo 1: Testes que falham:**
  - `every sign-in tells the server where to alert this phone` — e de novo quando o identificador muda.
  - `leaving the account stops the alerts even without a connection` — `unregister()` é chamado sem esperar o servidor.
  - `leaving the screen is told at once, but not during a call` — ao desligar em segundo plano, avisa nessa hora; ao reconectar sozinho em segundo plano, avisa de novo.
  - `a phone put to sleep only connects again when the person is back` — `io server disconnect` seguido de mudança de rede em segundo plano: nenhum `connect`; volta à tela: um.
  - `answering from the notification joins the call once connected` — abertura `answer`: espera o login, emite `call:pending`, chama `accept()` uma vez e mostra a chamada; o toque não recomeça.
  - `answering too late says so` — `ringing: false`: aviso "A chamada já tinha terminado".
  - `opening from the call without answering keeps it ringing in the app`.
  - `answering while signed out` — vai para o login, sem erro.
  - `tapping a message opens its conversation` — com o app fechado e aberto; conversa que não existe mais: fica na lista.
  - `a locked phone shows nothing but the call` — `locked` e fora da tela da chamada: só `LockedCover`, com "Desbloquear"; com a chamada na frente, sem botão que leve a outras telas; ao desbloquear, tudo volta; ao desligar, `callOverLock(false)`.
  - `coming to the front clears the message notifications`.
- [ ] **Passo 2:** Run: `cd mobile && npx jest` — Expected: FAIL nos novos.
- [ ] **Passo 3: Implementar.** Run: `npx jest` — Expected: PASS.
- [ ] **Passo 4: No aparelho**, parte `answer` de `test:phone:alerts`: o servidor local recebe um `push` cujo `send` entrega cada aviso por `sendAlert`, sem passar pelo Google: app morto, a janela do PC liga, o aviso chega, o roteiro toca em Atender, e o PC ouve o celular; repetir com o celular bloqueado sem senha; cancelar durante a abertura. Run — Expected: PASS. **Se o Android recusar o microfone sobre a tela bloqueada**, Atender passa a pedir o desbloqueio, e isso é dito ao dono.
- [ ] **Passo 5: Commit** `Answer calls from a closed or locked phone`

### Task 5: o que falta permitir

**Files:** Create `mobile/src/screens/AlertsScreen.js`, `mobile/__tests__/alertsScreen.test.js`; Modify `OrbitAlerts.kt`, `NativeOrbitAlerts.js`, `mobile/src/platform/permissions.js`, `mobile/src/screens/YouScreen.js`, `mobile/src/Navigation.js`, `renderer/index.html`

**Interfaces — Produces:** `getMissing(): Promise<Array<'google' | 'notifications' | 'calls' | 'messages' | 'fullScreen' | 'battery'>>` e `openSetting(name): void`.

- [ ] **Passo 1: Testes que falham:** cada item faltando mostra uma frase e um botão que chama `openSetting` com o nome certo; nada faltando mostra "Tudo certo para receber chamadas"; a lista é refeita ao voltar das configurações; "Você" mostra a linha "Receber chamadas" com um ponto de atenção quando falta algo; sem Google Play, diz que o celular só recebe chamadas com o Orbit aberto.
- [ ] **Passo 2: Implementar.** Em celulares Samsung, Xiaomi, Motorola e outros que encerram apps, o item da bateria explica em uma frase o que marcar. O pedido de notificações passa a dizer: "O Orbit avisa quando alguém liga ou escreve, mesmo com o app fechado."
- [ ] **Passo 3:** O status Não perturbe promete hoje "Sem notificações de chamada", o que nunca foi verdade. No celular e no PC passa a dizer "Chamadas ainda tocam", e no celular também "Sem avisos de mensagem".
- [ ] **Passo 4:** Run: `npx jest`, `npm test` — Expected: PASS. No aparelho, retirar cada permissão e ver o item aparecer e o botão abrir a página certa.
- [ ] **Passo 5: Commit** `Show what a phone still needs to receive calls`

### Task 6: atualizar por dentro do app

**Files:** Create `OrbitUpdates.kt`, `mobile/specs/NativeOrbitUpdates.js`, `mobile/src/state/updateStore.js`, `mobile/src/components/UpdateSheet.js`, `mobile/__tests__/updateStore.test.js`; Modify `mobile/src/server/{hosted,local}.js`, `mobile/App.js`, `mobile/src/screens/YouScreen.js`, `AndroidManifest.xml`

**Interfaces — Produces:**
- `orbit-android.json`: `{ version: '1.10.0', versionCode: 11000, size: <bytes>, sha256: '<hex>' }`.
- `RELEASES_URL` em `@server`: o GitHub Releases do repositório, ou `http://localhost:4733` na versão de testes, servido pelo roteiro através do adb. O endereço do APK é montado a partir dele e da versão, nunca lido do arquivo.
- `NativeOrbitUpdates`: `current(): { version, versionCode }`, `download(url, size, sha256): Promise<void>`, evento `onProgress: number` (0 a 1), `mayInstall(): boolean`, `askToInstall(): void`, `install(): Promise<void>`.
- `createUpdateStore({ native, fetch, calls, prefs }) -> { get(): { phase: 'none' | 'offered' | 'downloading' | 'ready' | 'failed', version, progress, problem }, check(), accept(), later() }`.

- [ ] **Passo 1: Testes que falham:**
  - `offers only a newer version` — igual, mais velha, 404, resposta estranha e sem internet: `none`, em silêncio.
  - `nothing is offered or installed during a call` — a oferta espera a chamada acabar; se ela começa durante o download, o instalador só abre depois.
  - `later stays quiet for a day` — e "Você" continua mostrando "Atualizar para 1.10.0".
  - `a broken or cut download is thrown away and can be repeated` — hash errado, tamanho errado, sem espaço: `failed` com frase própria para cada um.
  - `asks for Android's permission to install the first time` — e continua sozinho quando a pessoa volta com ela dada.
  - `cancelling Android's installer goes back to ready`.
- [ ] **Passo 2:** Run: `npx jest updateStore` — Expected: FAIL. Implementar: arquivo no cache do app, apagado antes de cada tentativa e após instalar; instalação por `PackageInstaller`. Run — Expected: PASS.
- [ ] **Passo 3: No aparelho**, com o dono confirmando no instalador: versão de testes instalada, outra de número maior servida pelo PC; atualizar mantém o login. Repetir com um arquivo alterado: recusado.
- [ ] **Passo 4: Commit** `Update the phone app from inside it`

### Task 7: versão assinada e publicação conjunta

**Files:** Modify `mobile/android/app/build.gradle`, `.github/workflows/release.yml`, `README.md`, `BUILD.md`; Create `mobile/scripts/release-info.js`, `test/releaseInfo.test.js`, `docs/instalar-no-android.md`

- [ ] **Passo 1: Teste que falha** de `releaseInfo(version, apk: Buffer)`: devolve o JSON da Tarefa 6; `1.10.0` → `11000`, `2.0.3` → `20003`; menor ou correção acima de 99 dá erro.
- [ ] **Passo 2: Montagem.** Versão e número lidos do `package.json` da raiz. `release` assina com `ORBIT_KEYSTORE`, `ORBIT_KEYSTORE_PASSWORD` e apelido `orbit`; sem eles, `assembleRelease` **falha** com frase clara, em vez de usar a chave de testes. Falha também sem o `google-services.json`: uma versão publicada não pode sair sem avisos. Só os dois formatos de celular.
- [ ] **Passo 3: Publicação.** Um job diz se a versão já saiu. Outro, só na `main`, no ambiente `publicacao` do GitHub, grava a chave e o `google-services.json` a partir do que o dono cadastrou, monta o APK, confere com `apksigner` que a assinatura não é a de testes e que o pacote e o número estão certos. A release espera os dois apps e o servidor, e sobe tudo de uma vez: instalador, `Orbit-<versão>.apk` e `orbit-android.json`. Se um falhar, nada sai.
- [ ] **Passo 4: Verificar sem publicar.** Localmente, com uma chave descartável: `assembleRelease` gera um APK que abre no celular, fala só por HTTPS e entra no servidor real; sem a chave, falha. Run: `npm test` — Expected: PASS. O fluxo do GitHub só se prova inteiro na publicação; as partes em `node` e `gradle` rodam antes aqui.
- [ ] **Passo 5: Textos.** `docs/instalar-no-android.md` para os amigos: autorizar o celular, baixar, permitir a instalação, o que o Android pergunta. `README.md` refeito, porque descreve um app sem grupos nem servidor. `BUILD.md`: chaves, segredos, Firebase e como publicar.
- [ ] **Passo 6: Commit** `Publish the signed phone app together with the desktop one`

### Task 8: provas, revisão e publicação

- [ ] **Passo 1: Avisos de verdade.** Com os arquivos do dono, o servidor local usa o Firebase real. O roteiro lê o arquivo da credencial e não mostra nada dele.

| Prova no celular do dono | Resultado |
|---|---|
| App fechado pelos recentes: a chamada toca, Atender conecta e os dois se ouvem | Tocou em 27/12 fechado à mão pelo dono; fechado por comando, tocou, atendeu e o PC ouviu o celular |
| Celular bloqueado e parado há uma hora: toca | Passou em 27/12 com o sono profundo do Android forçado, em vez de uma hora de relógio |
| Bloqueado com senha: atender mostra só a chamada; ao desligar, volta o bloqueio | Passou em 27/12, pelo Google real |
| Recusar pela notificação: quem liga fica sabendo | Passou em 27/12, pelo Google real |
| PC e celular tocam; atender no PC cala o celular | Passou em 27/12, pelo Google real |
| Chamada em grupo com o app fechado | Passou em 27/12, pelo Google real |
| Quem liga desiste: para de tocar em até 3 s | Passou em 27/12, pelo Google real: 1,3 s |
| Mensagem com o app fechado: aviso sem o texto; tocar abre a conversa | Passou em 27/12, pelo Google real |
| Não perturbe: mensagem não avisa, chamada toca | Passou em 27/12, pelo Google real |
| Celular no silencioso: vibra ou fica quieto, como numa ligação | Não conferido: o dono preferiu pular (27/12). Pronto para rodar: `test:phone:alerts silent` |
| Sair da conta: nada mais chega | Passou em 27/12, pelo Google real: o Google já nem aceita avisos para o celular |
| Conversar, ligar e transmitir como antes (`test:phone`, `test:phone:share`) | Passou em 27/12 |

- [ ] **Passo 2: Revisão independente** do conjunto, correções com teste e a suíte inteira: `npm test`, `npx jest`, `npm run test:chat`, `npm run test:calls` (também com o 1.9.0), `npm run test:phone`, `test:phone:share`, `test:phone:alerts` — Expected: tudo PASS.
- [ ] **Passo 3: Commit** `Record the phone results of the closed app stage`
- [ ] **Passo 4: Pedir o ok do dono** para publicar PC, servidor e Android como **1.10.0**. Sem ele, a etapa para aqui.
- [ ] **Passo 5: Depois de publicada:** desinstalar do celular o app antigo de testes e instalar pelo link, como um amigo faria; conferir a assinatura e o hash; ligar do PC real com o app fechado; anotar o que o Android disse ao instalar, num celular autorizado e, se houver, num que não esteja.

## O que é preciso do dono

Tudo é gratuito. Quando chegar a hora de cada item, o passo a passo vem junto, com os comandos prontos.

1. **Já no começo — conta do Google para distribuir apps.** Conta de distribuição limitada no Android Developer Console, com verificação em duas etapas e um perfil de pagamentos com nome e endereço legais. O registro do pacote precisa da impressão digital da chave do item 2.
2. **Já no começo — chave de assinatura.** Um comando pronto pede uma senha, que só o dono digita, e cria o arquivo em `%USERPROFILE%\Orbit-chaves`, fora do repositório. Guardar uma cópia do arquivo e da senha em outro lugar: **perdê-los obriga todos a desinstalar e instalar de novo.**
3. **Antes da Tarefa 8 — projeto no Firebase**, com dois apps: `com.orbit.chat.mobile` e `com.orbit.chat.mobile.dev`. Baixar o `google-services.json` e a credencial do servidor para `Orbit-chaves`. Aprovar este plano inclui deixar os programas de teste, neste PC, usarem esses dois arquivos sem mostrar o conteúdo.
4. **Antes de publicar — colar os valores:** a credencial do Firebase em `FIREBASE_SERVICE_ACCOUNT`, no Render; a chave e a senha nos segredos do ambiente `publicacao`, no GitHub, limitado à `main`; o `google-services.json` em outro segredo do mesmo ambiente (uma variável apareceria nos registros públicos).
5. **Celular com depuração por Wi-Fi** nas Tarefas 3 a 6 e 8, e confirmar as instalações da Tarefa 6.
6. **Depois de publicar — autorizar o celular de cada amigo** no painel do Google, pelo link e código.

Os itens 1 a 4 não travam as Tarefas 1 a 6.
