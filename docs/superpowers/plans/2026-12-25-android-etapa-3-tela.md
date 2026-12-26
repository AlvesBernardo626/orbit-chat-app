# Orbit para Android, etapa 3 (tela) — plano de construção

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** No celular dá para ver, com som e em tela cheia, a tela de quem transmite, e transmitir a do próprio celular para até 4 pessoas numa chamada 1:1 ou em grupo.

**Architecture:** O servidor não muda. A lógica de transmissão continua em `shared/client/`, que ganha três correções úteis também ao PC: ofertas que se cruzam, som da tela calado ao ensurdecer e aviso de transmissão encerrada. No celular, `callStore` passa a expor quem transmite e as ações de transmitir; a chamada mostra a tela dentro dela e uma tela própria a mostra inteira.

**Tech Stack:** o da etapa 2, sem biblioteca nova. A captura é a de `react-native-webrtc` 155.0.2; girar e esconder as barras, a de `@react-navigation/native-stack`.

**Spec:** `docs/superpowers/specs/2026-12-25-orbit-android-design.md`

## Global Constraints

- O PC 1.7.0 e o 1.8.0 continuam vendo e transmitindo telas com quem já atualizou. Nenhum evento muda de nome ou conteúdo.
- `npm test` e `npx jest` (em `mobile/`) passam em toda tarefa; `npm run test:calls` na 1.
- Qualidades do desenho, exatas: "Jogos e vídeos" 720p a 30 quadros, até 2,5 Mbps; "Texto nítido" 1080p a 15, até 2 Mbps; "Internet lenta" 480p a 20, até 800 kbps. Total de envio: 5 Mbps, dividido entre quem assiste.
- Alvo garantido: 4 pessoas assistindo. Com mais, até 9, reduz quadros e resolução antes de travar.
- Em dados móveis a opção inicial é "Internet lenta", com aviso de consumo.
- A tela nunca é transmitida, nem continua sendo, sem a pessoa saber: a confirmação é sempre a do Android, e a notificação tem "Parar".
- Só a imagem é transmitida; o som do celular fica para depois.
- Android 8 (API 26) ou mais novo. Sem dependência nova, na raiz ou em `mobile/`.
- Repositório público: nenhuma chave, senha, credencial ou dado pessoal.
- Nada vai para a `main` sem o ok do dono: todo push nela atualiza o servidor real.
- Commits terminam com `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Review Focus

1. Os dois lados começam a transmitir no mesmo instante: cada um vê a tela do outro. (Tarefa 1)
2. A chamada termina, ou a pessoa sai, com a confirmação do Android aberta: a captura para e a notificação some. (Tarefa 3)
3. Celular bloqueado ou transmissão encerrada pelo aviso do Android: a chamada segue, os outros deixam de ver a tela, e a pessoa fica sabendo ao voltar. (Tarefas 1 e 3)
4. Celular em pé transmitindo para outro celular: a imagem aparece em pé, inteira, e acompanha quando ele gira. (Tarefa 5)
5. Quem se vê em tela cheia quando a transmissão ou a chamada acaba: volta sozinho para a tela anterior, na vertical. (Tarefa 5)

## Decisões

| Assunto | Escolha | Por quê |
|---|---|---|
| Quadros por segundo | cortar no envio, com `maxFramerate` | a captura ignora o limite e chegou a 120 no A54 (etapa 0) |
| Mais de 4 assistindo | 15 quadros e metade da largura e da altura | cada pessoa é uma codificação a mais no aparelho; a tarefa 6 mede e ajusta |
| Notificação | "Parar" na da chamada; a da biblioteca fica só como aviso, sem som | o Android exige o serviço dela antes da captura, e ela não aceita botões. Refazer o serviço não muda nada para a pessoa |
| Tela inteira | captura sempre a tela toda, não um app só | no Android 14 ou mais novo a pessoa poderia escolher um app só, e os outros não apareceriam ao trocar |
| Ofertas cruzadas | quem ligou (1:1) ou fez a primeira oferta (grupo) ignora a oferta que cruza; o outro responde e reenvia a sua | é a "negociação perfeita" do WebRTC, e os papéis já existem para o reinício da conexão |
| Ensurdecer | cala também o som da tela, no PC e no celular | hoje só cala as vozes; numa ligação comum o som da tela tocaria por cima |
| Girar ao assistir | horizontal se a imagem for mais larga que alta; senão, vertical | a tela de um celular em pé ficaria minúscula na horizontal |
| Assistir em dados móveis | sem limite novo | quem transmite é que escolhe a qualidade; limitar exige mudar o PC. Fica anotado |

Fica para depois: som do celular na transmissão, janela flutuante e trocar a
qualidade no meio da transmissão (no PC também não dá).

## Arquivos

| Caminho | Responsabilidade |
|---|---|
| `shared/client/{call,groupCall}.js` | ofertas cruzadas, som da tela, fim da transmissão |
| `shared/client/shareQuality.js` | limites de quadros e de resolução no envio |
| `mobile/src/platform/media.js` | captura na qualidade escolhida, solta ao parar |
| `mobile/src/platform/shareChoice.js` | qualidade guardada, dados móveis, consumo |
| `mobile/src/state/callStore.js` | quem transmite, transmitir, parar, volume da tela |
| `mobile/src/components/{SharedScreen,ShareSheet,Zoom}.js` | imagem da tela, escolha da qualidade, pinça |
| `mobile/src/screens/{CallScreen,WatchScreen}.js` | tela dentro da chamada e tela cheia |
| `OrbitCallService.kt`, `OrbitCalls.kt`, `specs/NativeOrbitCalls.js` | "Parar" na notificação, tela acesa ao assistir |
| `test/e2e/phone.js`, `test/e2e/people.js` | transmissão automática entre PC e celular |

---

### Task 1: Transmissão confiável no código compartilhado

**Files:**
- Modify: `shared/client/call.js`, `shared/client/groupCall.js`, `renderer/js/services.js`, `test/helpers/fakeRtc.js`
- Test: `test/call.test.js`, `test/groupCall.test.js`, `test/e2e/calls.js`

**Interfaces:**
- Produces, chamados se o app os fornecer em `platform`:
  - `onShareEnded()`: a transmissão desta pessoa acabou sem ela pedir pelo Orbit
  - `onScreenSound(userId, track)`: chegou o som da tela de alguém
- `toggleScreenShare()` continua igual para quem chama; passa a ignorar um segundo pedido enquanto o primeiro espera a escolha da tela.

- [ ] **Passo 1: Ensinar o servidor WebRTC de mentira** (`fakeRtc.js`) a se comportar como o real quando chega uma oferta com `signalingState === 'have-local-offer'`: desfaz a oferta local, e as faixas dela só chegam ao outro lado numa oferta ou resposta seguinte que as inclua. Uma resposta só leva faixas que a oferta respondida comporta: uma de vídeo por seção de vídeo da oferta.
- [ ] **Passo 2: Testes que falham**, em 1:1 e em grupo:

```js
test('two people who start sharing together see each other', async () => {
  const { ana, bia } = await connected();
  await Promise.all([ana.call.toggleScreenShare(), bia.call.toggleScreenShare()]);
  await settle();
  for (const person of [ana, bia]) {
    assert.equal(person.call.remoteScreenStream.getVideoTracks().length, 1);
    assert.equal(person.connections[0].signalingState, 'stable');
  }
});

test('deafening and phone calls silence the shared screen too', async () => {
  // ana transmite com som; bia ouve
  const [sound] = bia.call.remoteScreenStream.getAudioTracks();
  assert.equal(sound.enabled, true);
  bia.call.toggleDeafen(); assert.equal(sound.enabled, false);
  bia.call.toggleDeafen(); assert.equal(sound.enabled, true);
  bia.call.setHeld(true); assert.equal(sound.enabled, false);
});

test('a share that Android or Windows ends is told once, and the call goes on', async () => {
  let told = 0;
  ana.platform.onShareEnded = () => { told += 1; };
  ana.call.localScreenStream.getVideoTracks()[0].onended();
  await settle();
  assert.deepEqual([told, ana.call.sharingLocal, bia.call.remoteSharing, ana.call.state], [1, false, false, 'connected']);
  // e parar pelo botão não avisa
});

test('asking twice while the screen is being chosen captures once', async () => { /* captureScreen chamado 1 vez */ });
```

- [ ] **Passo 3: Ver falhar.** `node --test test/call.test.js test/groupCall.test.js` — Expected: os novos falham, os antigos passam.
- [ ] **Passo 4: Implementar.** Em `_onOffer`, oferta cruzada = `signalingState !== 'stable'` ou uma oferta local sendo criada. O lado que ignora é `_isCaller` (1:1) ou `entry.isOfferer` (grupo); o outro responde e, em seguida, envia nova oferta. Candidatos da oferta ignorada são descartados sem erro. O som da tela passa por uma função só, `_applyScreenSound()`, chamada quando a faixa chega, ao ensurdecer e em `setHeld`.
- [ ] **Passo 5: Ver passar**, e a suíte inteira: `npm test` — Expected: 0 falhas.
- [ ] **Passo 6: Com janelas reais**, em `test/e2e/calls.js`: caso "os dois transmitem juntos" em 1:1, repetido 5 vezes, com `flows(pc, 'video')` nos dois lados. Rodar `npm run test:calls`, também com `ORBIT_OLD_APP` no 1.8.0 — Expected: CALLS PASS nas duas. Com a versão antiga, o caso novo só roda entre janelas novas.
- [ ] **Passo 7: Commit** `Keep screen sharing right when both sides start or one is cut off`

### Task 2: Qualidade no envio

**Files:**
- Create: `mobile/src/platform/shareChoice.js`, `mobile/__tests__/shareChoice.test.js`
- Modify: `shared/client/shareQuality.js`, `mobile/src/platform/media.js`, `mobile/src/platform/calls.js`
- Test: `test/shareQuality.test.js`, `mobile/__tests__/media.test.js`

**Interfaces:**
- Produces:
  - `shareLimits(profile, quality, viewers) → { maxBitrate, maxFramerate?, scaleResolutionDownBy? }`; sem os dois últimos no perfil do PC, que já limita na captura
  - `captureScreen(quality, size = screenPixels()) → Promise<MediaStream>`; parar a faixa solta a captura
  - `createShareChoice(prefs, netInfo)` → `{ initial() → Promise<{ quality, mobileData }>, save(quality) }`
  - `usagePerMinute(quality) → number`: MB por minuto para cada pessoa
  - `createCallPlatform(prefs, share)`, em que `share.quality` é a escolhida para a transmissão atual

- [ ] **Passo 1: Testes que falham:**

```js
assert.deepEqual(shareLimits(MOBILE_PRESETS, 'smooth', 1), { maxBitrate: 2_500_000, maxFramerate: 30 });
assert.deepEqual(shareLimits(MOBILE_PRESETS, 'smooth', 4), { maxBitrate: 1_250_000, maxFramerate: 30 });
assert.deepEqual(shareLimits(MOBILE_PRESETS, 'smooth', 5), { maxBitrate: 1_000_000, maxFramerate: 15, scaleResolutionDownBy: 2 });
assert.deepEqual(shareLimits(DESKTOP_PRESETS, 'smooth', 5), { maxBitrate: 2_400_000 });
```

  E ainda: de 5 para 4 pessoas, `setParameters` recebe os encodings sem a redução; `captureScreen('light', { width: 1080, height: 2340 })` pede `resolutionScale` 480/1080 e `createConfigForDefaultDisplay: true`; parar a faixa chama `release`; `initial()` devolve a guardada no Wi-Fi e `'light'` com `mobileData: true` em rede celular, sem apagar a guardada; `usagePerMinute` dá 19, 15 e 6.
- [ ] **Passo 2: Ver falhar.** `node --test test/shareQuality.test.js` e `npx jest shareChoice media` — Expected: FAIL.
- [ ] **Passo 3: Implementar.** Apagar `maxFramerate` e `scaleResolutionDownBy` dos encodings quando não se aplicam, em vez de deixar o valor anterior.
- [ ] **Passo 4: Ver passar.** `npm test` e `npx jest` — Expected: 0 falhas.
- [ ] **Passo 5: Commit** `Limit what the phone sends when sharing its screen`

### Task 3: Transmitir, parar e ser avisado

**Files:**
- Modify: `mobile/src/state/callStore.js`, `mobile/src/state/createServices.js`, `mobile/specs/NativeOrbitCalls.js`, `OrbitCallService.kt`, `OrbitCalls.kt`, `mobile/android/app/src/main/res/values/strings.xml`, `mobile/jest.setup.js`, `mobile/__tests__/helpers/fakeCalls.js`
- Test: `mobile/__tests__/callStore.test.js`

**Interfaces:**
- Consumes: `onShareEnded`, `onScreenSound` (Tarefa 1); `captureScreen`, `createShareChoice` (Tarefa 2).
- Produces, no `callStore`:
  - no estado: `sharing` (esta pessoa transmite), `shareCut` (parou sem ela pedir; volta a `false` ao transmitir de novo, dispensar ou sair) e `screens: [{ id, user, url }]`, uma por tela que está chegando
  - `shareScreen(quality) → Promise<void>`, `stopSharing()`, `dismissShareCut()`
  - `screenVolumeOf(id)`, `setScreenVolume(id, volume)`, guardado à parte do volume da voz
- Produces, em `NativeOrbitCalls`: `update(title, muted, connectedAt, sharing)`, ação `'stopSharing'` em `onAction`, `keepScreenOn(on)`.

- [ ] **Passo 1: Testes que falham:** transmitir chama `captureScreen` com a qualidade e depois `update(..., true)`; "Parar" na notificação para e não marca `shareCut`; `onShareEnded` marca `shareCut` e a chamada segue; desligar com a escolha aberta para a faixa que chegar depois e não chama `update(..., true)`; recusar a confirmação não mostra erro; `screens` some quando a pessoa para e segue a ordem de quem começou; em grupo, `rejoin()` não derruba `sharing`; o volume guardado é aplicado quando o som da tela chega.
- [ ] **Passo 2: Ver falhar.** `npx jest callStore` — Expected: FAIL.
- [ ] **Passo 3: Implementar a parte JavaScript** e ver passar.
- [ ] **Passo 4: Android.** Com `sharing`, a notificação da chamada diz "Transmitindo a tela" e tem "Silenciar", "Parar" e "Sair". Criar o canal `OngoingConferenceChannel` da biblioteca antes da primeira captura, com importância baixa e o nome "Transmissão de tela", para não apitar; textos dela: "Orbit" e "Sua tela está sendo transmitida". `keepScreenOn` usa `FLAG_KEEP_SCREEN_ON` na janela, na thread principal.
- [ ] **Passo 5:** `npx jest` e `./gradlew assembleDebug` — Expected: 0 falhas e build OK.
- [ ] **Passo 6: Commit** `Share the phone's screen during a call`

### Task 4: Botão, escolha da qualidade e tela dentro da chamada

**Files:**
- Create: `mobile/src/components/ShareSheet.js`, `mobile/src/components/SharedScreen.js`
- Modify: `mobile/src/screens/CallScreen.js`, `mobile/src/components/Icon.js`, `mobile/jest.setup.js` (`RTCView`)
- Test: `mobile/__tests__/share.test.js`

**Interfaces:**
- Consumes: o estado e as ações da Tarefa 3.
- Produces: `SharedScreen({ url, label, onPress, onSize })`, a imagem inteira sem cortar (`objectFit: 'contain'`).

- [ ] **Passo 1: Testes que falham**, pelo que a pessoa lê e toca:
  - "Transmitir a tela" só fica ativo com a chamada conectada; abre "Jogos e vídeos", "Texto nítido" e "Internet lenta", com a inicial marcada; tocar em uma já pede a tela.
  - Em dados móveis: "Você está nos dados móveis. Transmitir gasta cerca de 6 MB por minuto para cada pessoa que assiste.", com o número da opção marcada.
  - Mais de 4 pessoas assistindo: "Com mais de 4 pessoas assistindo, a imagem perde qualidade."
  - Transmitindo: o botão vira "Parar de transmitir" e a tela diz "Você está transmitindo a tela". A própria tela não aparece, porque se repetiria sem fim.
  - `shareCut`: "O Android encerrou a transmissão da sua tela. A chamada continua.", com "Entendi".
  - Alguém transmite: a imagem aparece com "Tela de Ana", e tocar abre `Tela`. Com duas ou mais, uma imagem por pessoa.
- [ ] **Passo 2: Ver falhar.** `npx jest share` — Expected: FAIL.
- [ ] **Passo 3: Implementar.** Cinco botões cabem na linha em 360 dp com a letra em 1,5; se a legenda não couber, ela some antes de o botão encolher abaixo de 48 dp.
- [ ] **Passo 4: Ver passar.** `npx jest` — Expected: 0 falhas.
- [ ] **Passo 5: Commit** `Add sharing and shared screens to the call screen`

### Task 5: Assistir em tela cheia

**Files:**
- Create: `mobile/src/screens/WatchScreen.js`, `mobile/src/components/Zoom.js`, `mobile/src/state/zoom.js`
- Modify: `mobile/src/Navigation.js` (rota `Tela`, com `{ id }`)
- Test: `mobile/__tests__/zoom.test.js`, `mobile/__tests__/share.test.js`, `mobile/__tests__/callNavigation.test.js`

**Interfaces:**
- Consumes: `SharedScreen`, `screens`, `screenVolumeOf`, `setScreenVolume`, `keepScreenOn`.
- Produces, em `state/zoom.js`, sem React: `pinch(view, { fromDistance, toDistance, center, size }) → view`, `pan(view, { dx, dy, size }) → view`, com `view = { scale, x, y }`.

- [ ] **Passo 1: Testes que falham:**
  - `zoom`: escala entre 1 e 4; o ponto entre os dedos fica parado; arrastar não mostra nada além da borda; voltar à escala 1 centraliza.
  - Tela: gira para a horizontal se a imagem for mais larga que alta, senão vertical, e acompanha quando muda; barras do sistema escondidas; controles somem 3 segundos depois do último toque e voltam com outro; com o leitor de tela ligado, não somem; tocar duas vezes alterna entre 1 e 2; vários transmitindo mostram o nome de cada um para trocar; a que está sendo vista acaba e há outra: passa para ela; não há outra, ou a chamada acaba: a tela se fecha, mesmo com outra por cima; `keepScreenOn(true)` ao entrar e `false` ao sair; o volume é o da tela, não o da voz.
- [ ] **Passo 2: Ver falhar.** `npx jest zoom share callNavigation` — Expected: FAIL.
- [ ] **Passo 3: Implementar.** Gestos com `PanResponder` e `Animated`; o zoom é uma transformação na caixa que contém o vídeo, com os controles fora dela.
- [ ] **Passo 4: Ver passar.** `npx jest` — Expected: 0 falhas.
- [ ] **Passo 5: No A54**, com uma janela do PC transmitindo: zoom acompanha os dedos, controles ficam por cima do vídeo, girar e voltar não deixa a chamada deitada. Conferir por imagem, só com o Orbit à frente, com a letra em 1,15 e 1,5.
- [ ] **Passo 6: Commit** `Watch shared screens in full on the phone`

### Task 6: Provar com o celular e medir

**Files:**
- Modify: `test/e2e/phone.js`, `test/e2e/people.js` (mais duas pessoas no grupo), `package.json` (`test:phone:share`)

**Interfaces:**
- Consumes: tudo o que veio antes.
- Produces: `npm run test:phone:share`, separado de `test:phone` para cada um caber em cerca de 4 minutos.

- [ ] **Passo 1: Roteiro.** Cada item com nome impresso: PC transmite e o celular mostra (cor conhecida na imagem) e recebe som; ensurdecer cala o som da tela; o celular transmite nas três qualidades e a janela confirma largura, altura e quadros com folga de 10%; "Parar" na notificação; girar o celular muda a imagem; os dois transmitem juntos; em grupo com 4 janelas todas recebem vídeo; quem entra depois também; bloquear o celular encerra a transmissão, e a chamada segue.
  A confirmação do Android é tocada pelo roteiro, e só ela: ele procura a janela de confirmação de captura do próprio sistema pelo nome da atividade e toca em nada mais fora do Orbit.
- [ ] **Passo 2: Rodar.** `npm run test:phone:share` e `npm run test:phone` — Expected: PHONE PASS nos dois.
- [ ] **Passo 3: Medir por 10 minutos** com 4 janelas e a tela em movimento, em "Jogos e vídeos": quadros por segundo e resolução em cada janela, temperatura (`dumpsys battery`), aviso de calor (`dumpsys thermalservice`), bateria, dados e memória do app no começo e no fim. Repetir por 2 minutos com 9 envios, os 5 restantes por conexões extras abertas pelo próprio roteiro numa das janelas. Expected: 24 quadros ou mais com 4; com 9, sem travar nem fechar. Se não der com 4, ajustar o limite de `shareLimits` e registrar.
- [ ] **Passo 4: Commit** `Check screen sharing between the desktop and a real phone`

### Task 7: Prova com o dono

**Files:**
- Modify: este plano (resultados)

- [ ] **Passo 1: No Galaxy A54**

| Prova | Resultado |
|---|---|
| Ver um vídeo com som transmitido por um PC, em tela cheia: imagem e som juntos | Passou, dito pelo dono |
| Zoom com os dedos e troca entre duas pessoas transmitindo | Passou, dito pelo dono; as duas transmissões juntas aparecem no registro |
| Transmitir o celular abrindo outros apps e um jogo; quem está no PC acompanha | Passou; no registro, 720x1560 caindo até 480x1040, e a imagem deita com o celular |
| Parar pela notificação e pelo aviso do próprio Android | Passou na segunda sessão, pelos dois caminhos, com a chamada seguindo. Na primeira, "Parar" e "Silenciar" estavam brancos sobre branco no tema escuro; corrigido |
| Bloquear o celular no meio: a transmissão para, a chamada segue, o aviso aparece ao voltar | Passou na segunda sessão, com o bloqueio automático de volta ao normal |
| Ligação comum no meio de uma transmissão que se assiste: o som da tela cala e volta | Sem prova em aparelho; coberto por teste de unidade |
| 10 minutos para 4 pessoas sem travar (medido na Tarefa 6) | Passou: 28 a 30 quadros em 720x1552, 38,5 a 41,7 °C, aquecimento moderado, memória estável, bateria de 31% a 26% |

- [ ] **Passo 2: Revisão independente** do conjunto, correções com teste e a suíte inteira: `npm test`, `npx jest`, `npm run test:chat`, `npm run test:calls` (também com o 1.8.0), `npm run test:phone`, `npm run test:phone:share` — Expected: tudo PASS.
- [ ] **Passo 3: Commit** `Record the phone results of the screen stage`
- [ ] **Passo 4: Pedir o ok do dono** para publicar o PC como 1.9.0. Sem ele, a etapa para aqui.

## O que é preciso do dono

- Aprovar que o roteiro da Tarefa 6 toque na confirmação de captura do Android por ele, só durante os testes e com o Orbit de teste. A imagem vai apenas para janelas neste PC.
- Depuração sem fio ligada e o celular desbloqueado nas Tarefas 5, 6 e 7. Durante a medição, tudo o que aparecer no celular é transmitido para este PC; melhor não usá-lo.
- Cerca de 10 minutos dele nas provas da Tarefa 7.

## Pendências da etapa 2

Seguem sem prova em aparelho: fone Bluetooth ou com fio e troca de Wi-Fi para
dados móveis. Entram aqui se um fone ou um chip com dados aparecer.

## Resultado

Com 9 pessoas assistindo, o celular mandava a imagem inteira para quase todas:
o codificador do aparelho ignora o pedido de imagem menor. O Orbit passou a
encolher o quadro antes (`VideoCodecs.kt`): 360x776 a 15 quadros para todas.

A revisão independente cobriu até `76ff108`. Vieram depois, e só têm teste:
as correções dela, `VideoCodecs.kt` e as cores dos botões da notificação.

### Decisões tomadas na construção

- callStore grava share.quality antes de toggleScreenShare — sem mudar o contrato do PC — custo: nenhum
- o defeito das ofertas cruzadas é menor que o do plano — provado em janelas reais (oferta atrasada 200 ms, 5 cruzamentos): a imagem já chegava aos dois; o que se perde é o som da tela de quem transmite com som contra quem transmite sem. O teste passa a exigir que os dois lados terminem com a mesma negociação — custo se errado: nenhum, a correção cobre os dois casos
- módulo novo shared/client/negotiation.js, usado por call.js e groupCall.js, em vez de repetir a regra nos dois — ofertas, respostas e candidatos de uma conexão em fila — custo: mexe no caminho de toda chamada, coberto por test:calls
- oferta sem resposta há mais de 5 s conta como perdida — sem isso, quem ligou e perdeu o servidor ao transmitir ignoraria para sempre as ofertas do outro — custo: em rede com mais de 5 s de atraso, volta ao comportamento de hoje
- as janelas de teste abrem com o freio de janelas cobertas do Chrome desligado — sem isso a imagem sintética parava e o teste media de 0 a 14 s ao acaso; com ele, a tela aparece em ~0,5 s sozinha ou cruzando — custo: os testes de janela não veem problemas que só apareçam com a janela coberta
- em dados móveis a escolha não é guardada — senão escolher "Internet lenta" na rua mudaria o padrão do Wi-Fi — custo: quem sempre usa dados escolhe toda vez
- callStore ganha shareEnded(), screenSound() e shareOptions(), ligados em createServices — é por onde os avisos da lógica compartilhada chegam ao estado — custo: nenhum
- legendas curtas ("Mic", "Tela") e com aumento de letra limitado a 1,3, em vez de sumirem — cinco botões em 360 dp dão 68 dp cada, e legenda sumida deixa só o ícone — custo: quem usa letra muito grande lê a legenda um pouco menor; o leitor de tela diz o nome completo
- o som da tela no celular é provado pelos relatórios de recepção que o celular devolve ao PC; ensurdecer fica nos testes de unidade e na prova do dono — o PC não tem como medir o que o celular toca — custo: uma falha só no alto-falante apareceria na prova do dono
- girar a imagem no PC é provado pelo dono, com o celular na mão — a biblioteca só segue o sensor de inclinação, não a tela; mudar isso pede um remendo na biblioteca — custo: com o celular parado numa mesa e um app que force a tela deitada, quem assiste vê a imagem menor, com faixas pretas, até alguém mexer no celular
- a cor de telas de teste (canvas) muda um pouco em alguns decodificadores do celular; conferir com tela real na prova do dono — custo: cores levemente diferentes ao assistir
- quem transmite na 1.8.0 não aparece para quem entra depois — o defeito está na versão publicada; some quando todos atualizarem — custo: até lá, a pessoa precisa parar e transmitir de novo
- respostas não são ligadas ao convite exato — igual ao que já era e se recupera sozinho — custo: raro atraso ao ligar e desligar rápido
- a tela segue transmitida durante uma ligação telefônica comum — só o som para; a notificação com "Parar" continua — custo: quem assiste vê a tela da ligação
- fechar o app pelos recentes mantém chamada e transmissão — decidido na etapa 2, "Parar" segue visível — custo: alguém pode achar que fechou tudo
- se o Android destruir a tela do Orbit com a pergunta aberta, transmitir só volta ao reabrir o app — limite da biblioteca, raro — custo: reabrir o app
- sem limite de dados ao assistir em rede móvel — o plano já adiava — custo: consumo alto para quem assiste no 4G
- VideoCodecs.kt encolhe o quadro antes do codificador do aparelho (fora do plano; exige registrar também os decodificadores da biblioteca) — custo: se a biblioteca mudar suas fábricas, revisar este arquivo. Prova no A54: "com cinco assistindo…" RED (720x1552) → GREEN (360x776). Revisor independente não viu este arquivo.
- os botões da notificação têm cor própria, a mesma no tema claro e no escuro — no claro só a conta de contraste garante a leitura, sem prova em aparelho — custo: trocar a cor

### Ficou para depois

- em grupo a imagem do celular leva ~25 s para chegar à nitidez cheia
- reconexão no meio fecha a tela cheia de quem assiste
- aviso de que o Android encerrou a transmissão só aparece na tela da chamada, sem anúncio para leitor de tela
- consumo em dados móveis mostrado só para a opção marcada
- transformar conversa a dois em grupo encerra a transmissão sem avisar
- sensor de inclinação pode ficar ligado depois de parar (suspeita)
