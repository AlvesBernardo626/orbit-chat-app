# Orbit para Android, etapa 2 (chamadas) — plano de construção

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Do celular dá para ligar, atender e conversar em chamadas 1:1 e em grupo com quem está no PC ou em outro celular, com a tela apagada, trocando de rede, e com a mesma conta aberta nos dois aparelhos.

**Architecture:** O servidor passa a guardar em qual aparelho (sessão de login) cada pessoa está em chamada e entrega os sinais só a ele. A lógica de chamada continua uma só, em `shared/client/`, com um módulo que coordena a 1:1 e a de grupo. No Android, um módulo Kotlin próprio cuida do serviço que mantém a chamada viva, da saída de som, do toque e da ligação comum; as decisões ficam em JavaScript, onde têm teste.

**Tech Stack:** o da etapa 1, sem biblioteca nova. Kotlin e APIs do próprio Android (`AudioManager`, `HeadlessJsTaskService`, `PowerManager`).

**Spec:** `docs/superpowers/specs/2026-12-25-orbit-android-design.md`

## Global Constraints

- O PC 1.6.1 e o 1.7.0 continuam funcionando com o servidor novo: os eventos que já usam mantêm nome e conteúdo; campos novos são só acréscimo.
- `npm test` passa em toda tarefa; `npm run test:calls` nas tarefas 1 a 3; `npx jest` (em `mobile/`) da 4 em diante.
- O microfone nunca liga, nem continua ligado, sem a pessoa saber.
- Limite de reconexão: 30 segundos. Quem liga espera 45; quem recebe toca até 55.
- Frases do desenho, exatas: "Você já está em uma chamada em outro aparelho" e "Ana está em outra chamada" (com o nome da pessoa). Onde o PC já tem uma frase, o celular usa a mesma.
- Android 8 (API 26) ou mais novo. Sem dependência nova, na raiz ou em `mobile/`.
- Repositório público: nenhuma chave, senha, credencial ou dado pessoal.
- Nada vai para a `main` sem o ok do dono: todo push nela atualiza o servidor real.
- Commits terminam com `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Review Focus

1. A pessoa desliga ou sai enquanto o Android ainda pergunta sobre o microfone: ele não fica ligado. (Tarefa 2)
2. Os dois aparelhos atendem no mesmo instante: um entra, o outro para, e a chamada não cai. (Tarefa 1)
3. O app fecha no meio da chamada e reabre: a pessoa não fica "em outra chamada" para sempre. (Tarefa 1)
4. Quem ligou desiste no momento em que o outro atende: ninguém fica sozinho numa chamada "conectada". (Tarefas 1 e 2)
5. Ligação comum chega com o microfone do Orbit já silenciado: ao terminar, continua silenciado. (Tarefa 2)

## Decisões

| Assunto | Escolha | Por quê |
|---|---|---|
| Som e ligação comum | `AudioManager` em módulo próprio, sem o Telecom | O Telecom exige outro caminho no Android 13 ou anterior e a documentação não diz como a chamada volta após uma ligação comum. Custo: botão do fone não atende nem desliga |
| Chamada com a tela apagada | serviço do tipo `microphone` que também é tarefa Headless JS | a etapa 0 mostrou que sem o tipo o Android corta o microfone, e o React Native só mantém temporizadores em segundo plano durante uma tarefa dessas |
| Ligação comum em curso | `getMode() == MODE_IN_CALL`, lido a cada segundo | perder o foco de áudio também acontece com um vídeo ou áudio de outro app, que não deve calar a chamada |
| Permissão de Bluetooth | não pedir | a documentação não a exige para escolher o fone; se a prova no aparelho mostrar o contrário, ela entra com a frase do desenho |
| Queda do servidor em grupo | sair e entrar de novo, como no PC | já funciona e tem teste; custa um ou dois segundos sem som |
| Chamadas automáticas | celular real por Wi-Fi em vez de emulador | testa o áudio e a rede de verdade e não baixa mais nada |

Fica para a etapa 4: tocar com o app fechado e botões Atender e Recusar na
notificação. Fica para a 3: ver e transmitir telas; até lá, quem está no celular
vê "Ana está transmitindo a tela" sem a imagem, que mesmo assim chega e gasta
dados. Nada disso vai para os amigos antes da etapa 4.

## Arquivos

| Caminho | Responsabilidade |
|---|---|
| `server/calls.js` | quem está em chamada, em qual aparelho; prazos |
| `shared/client/calls.js` | coordena 1:1 e grupo; frases de erro |
| `mobile/specs/NativeOrbitCalls.js`, `OrbitCalls.kt`, `OrbitCallService.kt` | serviço, notificação, saída de som, sensor, toque, ligação comum |
| `mobile/specs/NativeOrbitPrefs.js`, `OrbitPrefs.kt` | guardar preferências simples |
| `mobile/src/platform/{calls,audioRoutes,speaking,permissions}.js` | o que a lógica compartilhada pede de cada app |
| `mobile/src/state/callStore.js` | estado e ações de chamada que as telas usam |
| `mobile/src/screens/CallScreen.js`, `mobile/src/components/{IncomingCall,CallBar}.js` | telas |
| `test/e2e/phone.js` | chamada automática entre o app de PC e o celular |

---

### Task 1: Servidor: a chamada pertence a um aparelho

**Files:**
- Create: `server/calls.js`, `test/callRegistry.test.js`, `test/callDevices.test.js`
- Modify: `server/index.js`, `server/db.js` (exporta `sessionId(token)`, o hash já guardado), `test/compat.test.js`

**Interfaces:**
- Produces, em `server/calls.js`: `createCallRegistry({ onExpired(call), ringLimitMs = 60000, graceMs = 35000 })`, sem socket nem banco. `call` é `{ from: { userId, device }, to: { userId, device|null }, answered }`
  - `busy(userId) → boolean`: ligando, tocando, conversando ou em grupo
  - `clear(userId, device) → call|null`: o que este aparelho tinha acabou, porque começou outra coisa
  - `invite({ userId, device }, toId) → call`
  - `answer(userId, device, callerId) → call|null`: só o primeiro aparelho consegue
  - `finish(userId, device, peerId) → call|null`: cancelar, recusar ou desligar; `null` se este aparelho não participa
  - `route(userId, device, toId) → { device }|{ userId }|null`: `{ userId }` quando o servidor não conhece a chamada; `null` quando ela está em outro aparelho
  - `join(groupId, userId, device, socketId)`, `leave(groupId, userId, device) → boolean`, `participants(groupId) → [{ userId, device }]`, `dropSocket(socketId) → [{ groupId, userId }]`
  - `deviceGone(device)` e `deviceBack(device)`: começa e cancela o prazo de `graceMs`
- Produces, para os clientes:
  - `call:invite` pode falhar com `busy` ou `in_call_elsewhere`; `call:accept`, com `call_ended`; `call:group-start` e `call:group-join`, com `in_call_elsewhere`
  - `call:cancelled` ganha `reason: 'answered'|'declined'` quando foi outro aparelho da mesma conta
  - `call:declined` repassa `reason: 'busy'`
  - `call:group-decline { groupId }` (novo) e `call:reconnect { to }` (novo, repassado como `call:reconnect { from }`)

O aparelho é a sessão: `joinSession(user, token)` guarda `db.sessionId(token)` e
entra na sala `device:<id>`; esse valor nunca vai para um cliente. As consultas ao
banco vêm antes; conferir e registrar a chamada acontecem sem `await` no meio, para
dois convites simultâneos não passarem.

Regras que os nomes não dizem:

- Quem começa uma chamada no **mesmo** aparelho em que o servidor ainda vê outra encerra a antiga (o outro lado recebe `call:end`). Em aparelho diferente, recebe `in_call_elsewhere`.
- Sem registro (servidor reiniciou), os sinais seguem como hoje, para todos os aparelhos. A exceção é `call:accept`, que falha.
- Fim do prazo de um aparelho: se tocava, quem recebia ganha `call:cancelled`; se conversava, o registro some em silêncio, porque o som pode continuar direto entre os dois.
- Em grupo, a pessoa sai quando cai o **socket** com que entrou, não outro da mesma sessão. Depois de uma troca de rede o antigo só morre uns 45 segundos mais tarde.
- Outros aparelhos param de tocar em grupo com `call:group-roster` de lista vazia seguido do verdadeiro.
- Chamada em grupo não toca para quem está `busy`; o grupo aparece como ativo.

- [ ] **Passo 1: Escrever os testes.** `callRegistry.test.js` usa `mock.timers`; `callDevices.test.js` usa sockets, com dois da mesma conta em sessões diferentes:

```js
// callRegistry.test.js
test('a call that nobody answers is forgotten after 60 seconds')        // onExpired; busy → false
test('a device back within 35 seconds keeps its call, a missing one frees both people')
test('starting another call on the same device replaces the old one')
test('leaving the group call follows the socket that joined, not an older one')
// callDevices.test.js
test('a call rings on every device and stops on the others once answered')
// ana2 recebe call:cancelled { from, reason: 'answered' }; bia recebe um só call:accepted
test('when two devices answer together only the first gets in')
// o segundo recebe { error: 'call_ended' }; o call:end dele não chega à bia
test('declining on one device stops the others')                        // reason: 'declined'
test('offers, candidates and hang up reach only the device in the call')
test('the call follows the device through a reconnection')              // novo socket, mesmo token
test('answering a call that was just cancelled is refused')             // 'call_ended'
test('a second device of someone in a call can neither call nor join')  // 'in_call_elsewhere', nos três
test('calling someone who is in a call rings nowhere')                  // 'busy', com 1:1 e com grupo
test('a group call does not ring for who is busy but shows as active')
test('answering or declining a group call stops the other devices')     // roster [] e depois o certo
test('reopening the app after closing it in a call does not leave the person busy')
// ana cai e volta com o mesmo token; bia manda call:end; caio consegue ligar para ana
test('only friends and members can use the new events')
// compat.test.js
test('a 1.7.0 client still calls, answers and hangs up with the same payloads')
test('a 1.7.0 client stops ringing when the phone answers')             // call:cancelled e roster vazio
```

- [ ] **Passo 2:** `node --test test/callRegistry.test.js test/callDevices.test.js test/compat.test.js` — Expected: FAIL (`Cannot find module '../server/calls'`; os de compat novos falham só no segundo).
- [ ] **Passo 3: Implementar.** `groupCallParticipants` deixa de existir; `activeCallMemberIds` lê o registro.
- [ ] **Passo 4:** `npm test` e `npm run test:calls` — Expected: tudo PASS, com o PC ainda sem mudança.
- [ ] **Passo 5: Commit** `Route calls to the device that is in them`

### Task 2: Lógica de chamada compartilhada

**Files:**
- Create: `shared/client/calls.js`, `test/calls.test.js`
- Modify: `shared/client/call.js`, `shared/client/groupCall.js`, `test/call.test.js`, `test/groupCall.test.js`, `test/helpers/fakeRtc.js` (erros e `reason` da Tarefa 1; microfone que o teste segura)

**Interfaces:**
- Consumes: eventos e erros da Tarefa 1
- Produces:
  - `createCalls(platform) → { direct, group, active, hold, hangUp, restored }`: `direct` é o `CallManager`, `group` o `GroupCallManager`; `active()` devolve o que não está `idle`, ou `null`; `hold(on)` cala microfone e som enquanto há ligação comum; `hangUp()` encerra, recusa ou cancela o que houver; `restored({ restart = false })` é chamado quando a sessão volta: `group.rejoin()` e, com `restart`, `direct.reconnect()`
  - nos dois gerentes: `setHeld(on)` e o campo `held`; o som efetivo é "não silenciado e não `held`"
  - `CallManager.reconnect()`: quem ligou refaz o ICE; quem atendeu emite `call:reconnect`, e quem ligou refaz ao receber
  - `platform.trackSpeaking(stream, getStats)`: `getStats() → Promise<RTCStatsReport>|null`, do `receiver` da pessoa ou do `sender` do próprio microfone. O PC ignora o segundo argumento

- [ ] **Passo 1: Escrever os testes**

```js
// call.test.js e groupCall.test.js
test('hanging up while the microphone is being asked for leaves it off')
// getMicrophone resolve depois de endCall/leaveCall → faixa parada e localStream null, nos dois
test('answering a call that just ended says so and goes back to idle')  // 'A chamada já tinha terminado'
test('a busy friend is reported by name')           // 'Ana está em outra chamada': erro busy e recusa reason busy
test('being in a call on another device is explained')   // startCall, startGroupCall e joinActiveCall
test('answered on another device stops ringing quietly') // 'Você atendeu em outro aparelho'
test('either side can ask for a reconnection')      // o recebedor chama reconnect(); chega 1 oferta nova
test('a phone call silences both ways and restores what was there')
// silenciado antes → continua depois; mudar durante vale ao terminar; o outro lado vê "mudo"
test('declining a group call tells the server')     // call:group-decline
test('a group call stops ringing after 55 seconds')
// calls.test.js
test('a friend calling during a group call hears that I am busy')       // call:decline { reason: 'busy' }
test('a group call never rings over a 1:1 call')
test('a deleted group ends its call')
test('hangUp ends whatever is going on, ringing included')
```

- [ ] **Passo 2:** `node --test test/call.test.js test/groupCall.test.js test/calls.test.js` — Expected: os novos FAIL.
- [ ] **Passo 3: Implementar.** Depois de esperar o microfone, cada gerente confere se ainda é a mesma chamada (contador que sobe em `_resetIdle`); se não for, para as faixas e não avisa erro. Um microfone recusado mostra "O Orbit precisa do microfone para a chamada".
- [ ] **Passo 4:** `npm test` — Expected: PASS. **Commit** `Share call rules between one-to-one and group calls`

### Task 3: PC com a conta em dois aparelhos

**Files:**
- Modify: `renderer/js/services.js`, `renderer/js/app.js`, `test/e2e/calls.js`, `test/e2e/windows.js` (`ORBIT_OLD_APP`: executável de uma versão publicada para a janela da `bia`)

**Interfaces:**
- Consumes: `createCalls` da Tarefa 2
- Produces: `services.js` exporta `calls` e mantém `callManager` e `groupCallManager`, que os testes de janela usam

- [ ] **Passo 1: Guardar o app publicado.** Copiar `dist/win-unpacked` (1.7.0) para fora do repositório antes de qualquer build novo.
- [ ] **Passo 2: Ampliar `test/e2e/calls.js`** com uma segunda janela da `ana` e estas verificações:
  1. `bia` liga: as duas janelas da `ana` tocam; uma atende, a outra para, e o áudio chega;
  2. a segunda janela tenta ligar e mostra "Você já está em uma chamada em outro aparelho";
  3. `caio` liga para `ana` e lê "ana está em outra chamada", sem nada tocar;
  4. recusar o grupo em uma janela para a outra;
  5. `net.io.engine.close()` na janela em chamada: o áudio volta, sem tocar na outra.
- [ ] **Passo 3:** `npm run test:calls` — Expected: FAIL no item 2.
- [ ] **Passo 4: Implementar.** `services.js` usa `createCalls`; `app.js` chama `calls.restored()` ao voltar e `calls.hangUp()` ao sair da conta, e perde o tratamento próprio de grupo apagado.
- [ ] **Passo 5:** `npm test`, `npm run test:chat`, `npm run test:calls` e `ORBIT_OLD_APP=<cópia>/Orbit.exe npm run test:calls` — Expected: tudo PASS. Com o app antigo, valem os itens 1, 3 e 5.
- [ ] **Passo 6: Commit** `Keep one call per account on the desktop`

### Task 4: Android: chamada viva, som e toque

**Files:**
- Create: `mobile/specs/{NativeOrbitCalls,NativeOrbitPrefs}.js`, `OrbitCalls.kt`, `OrbitCallService.kt` e `OrbitPrefs.kt` em `mobile/android/app/src/main/java/com/orbit/chat/mobile/`, `mobile/src/platform/audioRoutes.js`, `mobile/__tests__/audioRoutes.test.js`
- Modify: `OrbitPackage.kt`, `AndroidManifest.xml`, `mobile/android/app/build.gradle` (`renderer/assets` como pasta de assets, para usar o mesmo `ringtone.mp3`), `mobile/index.js` (tarefa `OrbitCall`), `mobile/src/screens/DiagnosticsScreen.js`

**Interfaces:**
- Produces, `NativeOrbitCalls`:

```js
+start: (title: string) => Promise<void>;   // recusa se o serviço não puder usar o microfone
+update: (title: string, muted: boolean, connectedAt: number) => void; // connectedAt 0: ainda chamando
+stop: () => void;
+setRoute: (id: string) => void;
+ring: (title: string) => void;             // som, vibração e, fora do app, um aviso que o abre
+stopRinging: () => void;
+onRoutes: EventEmitter<{ routes: Array<{ id: string, kind: string, name: string }>, current: string }>;
// kind: 'speaker' | 'earpiece' | 'wired' | 'bluetooth'
+onAction: EventEmitter<string>;            // 'mute' | 'hangUp', dos botões da notificação
+onHold: EventEmitter<boolean>;             // começou ou terminou uma ligação comum
```

- Produces: `NativeOrbitPrefs`: `+get: (key: string) => ?string`, `+set: (key: string, value: ?string) => void`
- Produces: `nextRoute(before, now, current) → id`, em `audioRoutes.js`

Permissões novas no manifesto: `FOREGROUND_SERVICE_MICROPHONE`,
`POST_NOTIFICATIONS`, `WAKE_LOCK`, `VIBRATE` e `BLUETOOTH` com
`maxSdkVersion="30"`. O serviço é `foregroundServiceType="microphone"`, não
exportado.

O que o código nativo faz, por parte:

- **Serviço:** `OrbitCallService` estende `HeadlessJsTaskService`, chama `startForeground` antes da tarefa e devolve `START_NOT_STICKY`: se o processo morrer, a chamada não volta sozinha. A tarefa JS termina em `stop()`. Fechar o app pelos recentes não desliga; a notificação continua.
- **Notificação:** título, cronômetro, "Silenciar" ou "Ativar microfone" e "Sair"; tocar abre o app. O Android recente deixa arrastá-la para o lado; nesse caso ela é mostrada de novo.
- **Som:** `MODE_IN_COMMUNICATION` e foco `AUDIOFOCUS_GAIN_TRANSIENT` do início ao fim, para a música parar e voltar. Saída por `setCommunicationDevice` do Android 12 em diante; antes, `isSpeakerphoneOn` e `startBluetoothSco`. `stop()` desfaz tudo.
- **Sensor:** `PROXIMITY_SCREEN_OFF_WAKE_LOCK` só com a saída `earpiece`.
- **Ligação comum:** ao terminar, emite `onHold(false)` e reaplica a saída escolhida.
- **Toque:** `USAGE_NOTIFICATION_RINGTONE`; respeita silencioso e vibrar.

- [ ] **Passo 1: Escrever os testes de `nextRoute`**

```js
test('starts on the headset when there is one, else on the speaker')   // nunca earpiece
test('a headset connected during the call takes the sound')
test('losing the headset in use goes back to the speaker')
test('losing a headset that was not in use changes nothing')
test('what the person picked stays until the devices change')
```

- [ ] **Passo 2:** `npx jest audioRoutes` — Expected: FAIL. **Passo 3: Implementar** a função, os módulos e o serviço.
- [ ] **Passo 4:** `npx jest` e `./gradlew assembleDebug -PreactNativeArchitectures=arm64-v8a` — Expected: PASS e BUILD SUCCESSFUL.
- [ ] **Passo 5: Provar no aparelho antes de seguir**, pela tela de diagnóstico, que ganha "Testar serviço": inicia o serviço, abre o microfone e conta um temporizador de 1 s. Tela apagada por 3 minutos — Expected: entre 175 e 185 contagens; `adb shell dumpsys audio` mostra a gravação ativa e não silenciada; ao parar, nenhuma gravação e nenhum `WAKE_LOCK` do app em `dumpsys power`. Se os temporizadores pararem, `peerWatch` e o toque passam a usar um relógio do serviço, antes da Tarefa 5.
- [ ] **Passo 6: Commit** `Keep calls alive on Android and route their sound`

### Task 5: Celular: ligar a lógica ao aparelho

**Files:**
- Create: `mobile/src/platform/{calls,speaking,permissions}.js`, `mobile/src/state/callStore.js`, `mobile/__tests__/{callStore,speaking,permissions,reconnect}.test.js`, `mobile/__tests__/helpers/fakeCalls.js`
- Modify: `mobile/__tests__/{media,accountStore}.test.js`, `mobile/src/platform/{media,reconnect}.js`, `mobile/src/state/{createServices,accountStore}.js`, `mobile/src/services.js`, `mobile/jest.setup.js`, `mobile/__tests__/helpers/app.js`

**Interfaces:**
- Consumes: `createCalls`, `NativeOrbitCalls`, `NativeOrbitPrefs`, `nextRoute`, `createIceServers`
- Produces:
  - `createCallStore({ calls, native, prefs, account, askMicrophone, notify }) → { get, subscribe, callFriend(friend), callGroup(group), accept, decline, hangUp, toggleMic, toggleDeafen, setRoute(id), volumeOf(id), setVolume(id, 0..2), isSpeaking(id), makeGroup(group) }`
  - `get()` → `{ kind: null|'direct'|'group', phase: 'idle'|'calling'|'ringing'|'connected', entity, from, people: [{ id, user, muted, sharing }], micMuted, deafened, held, connectedAt, routes, route }`, objeto novo a cada mudança
  - `createTracker(getStats, { now }) → { isSpeaking, stop }`, em `speaking.js`: lê o nível no máximo a cada 250 ms e só enquanto alguém pergunta; `audioLevel` acima de 0,015 acende e segura 400 ms
  - `askPermission({ permission, title, text }) → Promise<boolean>`: explica, pede e, se o Android não pergunta mais, oferece "Abrir configurações"
  - `reconnectSooner(socket)` também refaz a conexão quando a rede muda sem passar por "sem internet"
  - `accountStore`: `call:group-roster` atualiza `activeCallMemberIds` do grupo

Ordem ao começar ou atender: permissão, `native.start`, microfone, servidor. Se o
serviço não começar, a chamada não começa. `getMicrophone` devolve faixas cujo
`stop()` também chama `release()`: nesta biblioteca, `stop()` sozinho não solta o
microfone. `playVoice` não cria elemento de som; silenciar usa `track.enabled` e o
volume, `track._setVolume(0..2)`.

- [ ] **Passo 1: Escrever os testes**

```js
// callStore.test.js, com createCalls de verdade sobre a rede falsa de test/helpers/fakeRtc.js
test('calling asks for the microphone first; refusing starts nothing and says why')
test('the service starts before the microphone opens and stops with the call')
test('if the service cannot start the call does not go on')
test('ringing plays until answered, declined, cancelled or answered elsewhere')
test('the notification buttons mute and hang up, also in the background')
test('a phone call holds the call and lets it go')                     // onHold
test('a headset plugged in takes the sound and the choice of the person is kept')
test('the volume of each person is remembered for the next call')
test('calling while in another call explains instead of calling')      // frases de requestCall do PC
test('calling a group with people already in it joins them')
test('turning a call into a group ends the first and calls everyone')
test('signing out or losing the session hangs up before leaving')      // call:end sai antes de auth:logout
// speaking.test.js
test('asks for the level at most four times a second and never when nobody looks')
test('the light stays on through short pauses and goes off after them')
// media.test.js e accountStore.test.js
test('stopping the microphone releases it')
test('the group shows who is in its call')
// permissions.test.js
test('explains before asking and offers the settings when Android no longer asks')
// reconnect.test.js
test('changing from Wi-Fi to mobile data reconnects at once and only once')
// type muda ou ipAddress muda entre dois valores conhecidos; ipAddress que só chegou depois não conta
```

- [ ] **Passo 2:** `npx jest` — Expected: os novos FAIL. **Passo 3: Implementar.** Ao voltar a sessão, `calls.restored({ restart: true })`; os servidores ICE vêm do login, como no PC.
- [ ] **Passo 4:** `npx jest` e `npm test` — Expected: PASS. **Commit** `Connect the phone to calls`

### Task 6: Celular: telas de chamada

**Files:**
- Create: `mobile/src/screens/CallScreen.js`, `mobile/src/components/{IncomingCall,CallBar,CallButton}.js`, `mobile/__tests__/{call,incoming}.test.js`
- Modify: `mobile/App.js`, `mobile/src/Navigation.js` (rota `Chamada`), `mobile/src/components/Icon.js` (telefone, desligar, microfone, som, viva-voz, fone), `mobile/src/screens/{ChatScreen,ConversationsScreen,PersonScreen,NewGroupScreen,YouScreen}.js`

**Interfaces:**
- Consumes: `callStore` por `useApp().calls`
- Produces: rota `Chamada`; `NovoGrupo { fromCall: true }` já traz a pessoa da chamada marcada e, ao criar, usa `calls.makeGroup(group)`

Como fica, seguindo o esboço do desenho:

- **Chamada:** nome e tempo no topo; avatares em grade, com anel roxo em quem fala e ícone em quem está mudo; embaixo, microfone, som, saída de som e "Sair". Chamando: "Chamando...". Ligação comum: "Em espera por causa de outra ligação".
- **Saída de som:** sem fone, o botão alterna viva-voz e ouvido; com fone, abre a lista.
- **Tocar em uma pessoa** abre o volume dela, de 0% a 200%. Em chamada 1:1 há "Adicionar pessoas".
- **Recebendo:** cobre qualquer tela, com foto, nome, "Atender" e "Recusar"; em grupo, "Ana iniciou uma chamada em grupo".
- **Barra de retorno** no topo de todas as outras telas enquanto houver chamada.
- **Conversa:** botão de telefone; em grupo com chamada ativa, "Entrar" e quantas pessoas estão nela. A lista de conversas mostra "Em chamada".
- **Aviso de notificações:** uma vez, após o login: "O Orbit mostra a chamada em andamento nas notificações, com botões para silenciar e sair."

- [ ] **Passo 1: Escrever os testes**

```js
test('the phone button calls and opens the call screen')
test('going back keeps the call and the bar brings it back')
test('the call screen closes by itself when the call ends')
test('an incoming call covers the screen and can be answered or declined')
test('a group with a call going on offers to join it')
test('each person shows if muted and speaking')
test('with a headset the sound button lists where the sound can go')
test('the volume of a person goes from 0 to 200%')
test('adding people creates the group and moves the call there')
test('the reason for notifications is shown once, and refusing blocks nothing')
test('someone sharing a screen is announced without breaking the call')   // 'Ana está transmitindo a tela'
```

- [ ] **Passo 2:** `npx jest` — Expected: FAIL. **Passo 3: Implementar.** Botões de pelo menos 56 px, com nome para leitor de tela.
- [ ] **Passo 4:** `npx jest` e build — Expected: PASS e BUILD SUCCESSFUL. Olhar cada tela no aparelho com letra normal e letra grande. **Commit** `Add the call screens to the phone app`

### Task 7: Chamadas automáticas entre PC e celular

**Files:**
- Create: `test/e2e/phone.js`
- Modify: `package.json` (`"test:phone"`), `test/e2e/windows.js` se faltar algo para reaproveitar

**Interfaces:**
- Consumes: janelas de `test/e2e/windows.js`, contas de `test/e2e/server.js`, celular em depuração com a versão `ORBIT_SERVER=local`

O script escolhe o aparelho por `adb devices`, faz `adb reverse`, lê a tela com
`uiautomator dump` e só age com o Orbit à frente. Sem aparelho, termina dizendo
o que falta. Não roda no GitHub.

- [ ] **Passo 1: Escrever as verificações**, com limite de 180 s:
  1. PC liga, celular atende, e o áudio chega aos dois (`getStats` no PC e nível no celular);
  2. celular liga, PC atende;
  3. "Silenciar" no celular aparece no PC;
  4. tela apagada por 60 s: o áudio continua chegando ao PC;
  5. grupo com PC, celular e uma terceira janela: todos se ouvem;
  6. a mesma conta no PC e no celular: tocam os dois, um atende, o outro para;
  7. ao desligar, `dumpsys audio` não mostra gravação do app.
- [ ] **Passo 2:** `npm run test:phone` — Expected: PASS. O que falhar vira teste na tarefa de origem antes da correção.
- [ ] **Passo 3: Commit** `Check calls between the desktop and a real phone`

### Task 8: Prova com o dono

**Files:**
- Modify: este plano (resultados)

O servidor local só é alcançado pelo Wi-Fi de casa. As provas em dados móveis
precisam do servidor real com a parte nova, então ficam depois da publicação.

- [ ] **Passo 1: Provar no Galaxy A54 com o servidor local**

| Prova em casa | Resultado |
|---|---|
| 15 minutos com a tela apagada, em Wi-Fi | OK: áudio nos dois sentidos o tempo todo, nenhuma falha |
| Wi-Fi desligado e religado no meio, tendo ligado e tendo atendido: volta em até 30 s | OK cortando a rede só do app: 10 s fora, volta em 0,8 s (atendeu) e 1,8 s (ligou); 18 s fora, volta em 6,7 s. Desligar o Wi-Fi derruba também o caminho ao servidor local, então a troca real fica para o passo 5 |
| Fone Bluetooth: conectar antes, no meio e desligar no meio | NÃO PROVADO em aparelho: o dono está sem fone. A escolha da saída só tem testes |
| Fone com fio, se houver | NÃO PROVADO, sem fone |
| No ouvido, a tela apaga; no viva-voz, não | OK, visto pelo dono; o sensor só responde com o som no ouvido |
| Ligação comum no meio: cala, e volta como estava | OK: calado durante a ligação, e 2 s depois dela de volta ao viva-voz com o microfone aberto |
| Música tocando para no início e volta no fim | OK, relatado pelo dono |
| Fechar pelos recentes: a chamada segue e "Sair" funciona | OK: a faixa volta ao reabrir, e sair solta o microfone |
| Notificações recusadas: a chamada funciona | OK |
| Bateria e dados gastos em 15 minutos | 3 pontos (54% para 51%, 115 mAh), 4,7 MB recebidos e 4,8 MB enviados |

- [ ] **Passo 2: Revisão independente** do conjunto, correções com teste e a suíte inteira: `npm test`, `npm run test:chat`, `npm run test:calls` (também com o 1.7.0), `npx jest`, `npm run test:phone` — Expected: tudo PASS.
- [ ] **Passo 3: Commit** `Record the phone results of the calls stage`
- [ ] **Passo 4: Pedir o ok do dono** para publicar PC e servidor como 1.8.0. Sem ele, a etapa para aqui.
- [ ] **Passo 5: Provar com o servidor real**, com a versão do celular que aponta para ele. O PC e o celular ficam em redes diferentes; a depuração por Wi-Fi não alcança o celular em dados, então o resultado vem do que se ouve e dos registros lidos depois.

| Prova em dados móveis | Resultado |
|---|---|
| 15 minutos com a tela apagada | NÃO PROVADO: o celular do dono está sem dados móveis |
| Wi-Fi para dados e de volta, tendo ligado e tendo atendido: volta em até 30 s | NÃO PROVADO: sem dados móveis |
| Mesma conta no PC e no celular: tocam os dois, um atende, o outro para | OK com o servidor local (`npm run test:phone`); com o real, não provado |

## O que é preciso do dono

Depuração por Wi-Fi ligada (Tarefas 4, 6, 7 e 8), um fone Bluetooth, alguém que
faça uma ligação comum para o celular e, no fim, dados móveis e a conta real dele
em uma chamada com um amigo.

## Fim da etapa

Publicada como 1.8.0 em 25/12/2026. A revisão independente não achou nada
crítico; estes pontos foram corrigidos, cada um com um teste que falhava antes:

- oferta abre o microfone antes de atender (cliente)
- servidor repassa oferta/candidatos antes do atendimento
- app aberto duas vezes no PC continua tocando
- atendida que nunca conecta não acaba
- participante fantasma ao cair entrando
- tela de chamada não se fecha por baixo de outra / segunda tela pela faixa

### Decisões tomadas durante a construção

- Tarefa 1: createCallRegistry também tem together() e closeGroup(); clear() devolve {call}|{groupId}|null — faltavam no plano para checar amizade, apagar grupo e encerrar grupo antigo — custo se errado: nenhum visível
- Tarefa 2: o servidor trata os eventos de chamada de cada conexão em ordem (handleCall) — desistir logo após ligar podia chegar antes do convite e deixar o outro tocando — custo se errado: um sinal lento atrasa os seguintes daquela pessoa
- Tarefa 2: call_ended encerra só localmente, sem call:end — o aviso atrasado recusaria uma ligação nova da mesma pessoa — custo: nenhum, o servidor já esqueceu a chamada
- Tarefa 2: frases num módulo próprio, callProblem.js, usado pelos dois gerentes — evita import circular
- Tarefa 3: o teste de janelas já passava antes de mudar o app.js, porque as frases e regras ficaram na lógica compartilhada (tarefa 2, vistas falhar lá) — sem RED próprio nesta tarefa
- Tarefa 4: serviço comum + HeadlessJsTaskContext no módulo, em vez de estender HeadlessJsTaskService — a classe base não encerra a tarefa quando o serviço para, e o toque também precisa dos temporizadores — custo: nenhum visível
- Tarefa 4: ring(title, text) em vez de ring(title) — a notificação precisa dizer se é grupo
- Tarefa 4: celular fora da rede; a prova do passo 5 fica para antes da tarefa 7 e as tarefas 5 e 6 seguem com testes — se os temporizadores pararem, muda só o módulo nativo e o relógio do peerWatch
- Tarefa 5: se o microfone for recusado ou o serviço falhar ao atender, a ligação continua tocando em vez de ser recusada — a pessoa ainda pode permitir e atender — custo: quem liga espera um pouco mais
- Tarefa 5: session.onLeaving() novo, chamado antes de esquecer o login — sem ele o call:end sairia depois de auth:logout
- Tarefa 5: a notificação só tem "Silenciar" depois que alguém atende — antes não há microfone para silenciar
- Tarefa 6: "Você" não mudou — o plano citava o arquivo sem dizer o quê, e o aviso de notificações aparece sozinho na primeira entrada
- Tarefa 6: volume com botões de 10% e toque na linha, sem biblioteca de controle deslizante
- Tarefa 6: formatDuration foi para shared/client/labels.js, usado pelos dois apps
- Tarefa 7: durante a chamada os botões são achados pela cor na imagem, não por uiautomator — o relógio muda a cada segundo e o uiautomator só lê tela parada — se errado, o roteiro quebra ao mudar cor ou posição dos botões
- Tarefa 7: limite de 240 s em vez de 180 s — instalar por Wi-Fi e 60 s de tela apagada não cabem com folga em 180 s — se errado, uma falha demora 1 min a mais para aparecer
- Tarefa 7: CallScreen com a grade de pessoas num View próprio — alignContent não centralizava dentro da rolagem — se errado, só aparência
- Tarefa 7: calls.js, people.js — createAccounts/exposeCalls foram para test/e2e/people.js, em vez de vir de server.js — os dois roteiros precisam das mesmas contas — se errado, só organização
- Revisão: PC sem requestSingleInstanceLock — o servidor agora avisa as outras janelas da mesma sessão, o que resolve o toque; travar em uma janela mudaria o app para quem usa --profile — custo se errado: duas janelas abertas seguem possíveis
- Revisão: tocar com o app fechado e atender pela notificação — fica para a etapa 4, como no desenho — custo: até lá só toca com o Orbit aberto ou em segundo plano
- Revisão: transmitir a tela pelo celular — etapa 3, como no desenho — custo: nenhum nesta etapa
- Revisão: comportamento no aparelho — coberto por test:phone e pelas provas da tarefa 8 — custo: fone e troca para dados móveis seguem sem prova
- Revisão: entrar num grupo com a lista desatualizada e ficar esperando sozinho — já era assim no PC, a pessoa vê que está só e pode sair — custo: espera à toa
- Revisão: redefinir a senha ou a sessão vencer durante a chamada — a chamada segue direto entre os aparelhos, e ao sair da conta o app a encerra (session.onLeaving) — não provado em aparelho — custo: chamada continua até desligar
- Revisão: promessas rejeitadas em _onOffer/_onAnswer se a chamada acaba no meio — viram só registro no console, a chamada já foi limpa — custo: ruído no registro
- Revisão: outro app de chamadas (WhatsApp, por exemplo) disputando o microfone — não é tratado: o Orbit só se cala numa ligação comum, porque perder o foco de áudio também acontece com um vídeo — custo: os dois sons juntos, ou o microfone mudo sem aviso; não provado em aparelho
- Revisão: phone-proofs.js não versionado — era temporário, apagado — custo: nenhum
- Tarefa 8: a queda do Wi-Fi foi provada cortando a rede só do app — desligar o Wi-Fi derruba a depuração e o caminho ao servidor local — custo se errado: a troca real de rede (Wi-Fi para dados) só se prova com o servidor real
- Tarefa 8: seguir sem a prova do fone Bluetooth/com fio — o dono está sem fone e o celular ainda não é distribuído (etapa 4) — custo se errado: som sair no lugar errado com fone, só no celular
- Tarefa 8: etapa fechada sem a prova em dados móveis — o dono está sem dados neste celular e decidiu seguir — custo se errado: chamadas do celular entre redes diferentes podem não conectar ou não voltar ao trocar de rede

### Pontos menores, para depois

- quem entra num grupo em andamento não sabe quem já estava mudo (já era assim no PC)
- o status "Não perturbe" promete "sem notificações de chamada", mas PC e celular tocam do mesmo jeito (já era assim)
- se o celular perder o servidor no instante em que o outro desliga, só desiste pelo limite de 30 s do peerWatch (igual ao PC) — medir com phone-probe.js
- os dois se ligam ao mesmo tempo: a frase mostrada é a errada
- um grupo tocando recusa ligações 1:1 como "ocupado" por até 55 s
- no celular, se o pedido de permissão nunca responder, não dá para ligar até reabrir o app
- handleCall no servidor não tem limite de tempo se o banco travar
- OrbitCallService guarda o ouvinte ao recarregar e pode ficar iniciado por um "Sair" atrasado
- compatibilidade provada só com 1.7.0; com 1.6.1 foi por leitura
