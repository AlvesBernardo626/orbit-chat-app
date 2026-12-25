# Orbit para Android, etapa 1 (conta e conversas) — plano de construção

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** No celular dá para criar conta ou entrar, cuidar dos amigos, grupos e perfil e conversar com texto, imagens e arquivos, com as conversas e as não lidas iguais às do PC.

**Architecture:** O servidor passa a guardar até onde cada pessoa leu, a fornecer a lista de conversas e a avisar os outros aparelhos da mesma conta; tudo em eventos novos, que as versões atuais do PC ignoram. A lógica de conversa vira um módulo em `shared/client/`, usado primeiro pelo PC e depois pelo celular. As telas do celular leem de dois "stores" e não falam com o servidor diretamente.

**Tech Stack:** o da etapa 0, mais, só em `mobile/`: `@react-navigation/native` 7.5, `bottom-tabs` 7.24 e `native-stack` 7.22, `react-native-screens` 4.31, `react-native-svg` 15.16, `react-native-keychain` 11.0, `react-native-image-picker` 8.3, `@react-native-documents/picker` 12.1, `@react-native-clipboard/clipboard` 1.17.

**Spec:** `docs/superpowers/specs/2026-12-25-orbit-android-design.md`

## Global Constraints

- O PC 1.6.1 continua funcionando com o servidor novo: os eventos que ele já usa mantêm nome, conteúdo e destinatários.
- O app de PC não pode piorar: `npm test` passa em toda tarefa; `npm run test:calls` passa nas tarefas 3 e 4.
- `mobile/` tem `package.json` próprio; a raiz não ganha dependência.
- Textos em português; cores e fontes de `mobile/src/theme.js`. Onde o PC já tem uma mensagem de erro, o celular usa a mesma frase.
- O token fica no Keystore, fora do backup. HTTP só na versão de desenvolvimento.
- Mensagens de até 4000 caracteres; até 10 anexos de até 10 MB; grupos de até 10 pessoas; histórico das últimas 200 mensagens, como no PC.
- Repositório público: nenhuma chave, senha, credencial ou dado pessoal.
- Nada vai para a `main` sem o ok do dono: todo push nela atualiza o servidor real.
- Commits terminam com `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Review Focus

1. A internet cai no meio do envio: a mensagem sai quando a conexão volta, uma única vez. (Tarefas 1 e 3)
2. Mensagem chega com a conversa aberta mas o celular bloqueado, ou com o PC em segundo plano: continua não lida. (Tarefas 4 e 6)
3. Mensagem chega enquanto a lista ou o histórico ainda carrega: aparece, sem sumir nem duplicar. (Tarefa 3)
4. Pessoa adicionada a um grupo antigo: entra com zero não lidas, não com centenas. (Tarefa 1)
5. Servidor falhando na abertura com sessão salva: o app espera e tenta de novo; só um token recusado leva ao login. (Tarefa 5)

## Arquivos

| Caminho | Responsabilidade |
|---|---|
| `server/reads.js` | até onde cada pessoa leu; contagem de não lidas |
| `server/media.js` | validar fotos, trocar imagem embutida por endereço |
| `shared/client/chatText.js` | regras de texto: menções, prévia, datas, tamanhos |
| `shared/client/chatStore.js` | estado das conversas, igual no PC e no celular |
| `mobile/src/server/{hosted,local}.js` | endereço do servidor, escolhido no build |
| `mobile/src/state/` | `session.js`, `accountStore.js`, `AppContext.js`, `useStore.js` |
| `mobile/src/platform/` | `secureStore.js`, `files.js`, `downloads.js` |
| `mobile/src/components/` | `Avatar`, `Button`, `Field`, `Icon`, `Sheet`, `Notice` |
| `mobile/src/screens/` | uma tela por arquivo |

---

### Task 1: Servidor: não lidas, lista de conversas e os outros aparelhos

**Files:**
- Create: `server/reads.js`, `test/conversations.test.js`, `test/compat.test.js`
- Modify: `server/db.js`, `server/index.js`, `test/helpers/fakeMongo.js` (upsert com `$setOnInsert` e `$max`, `limit`, `countDocuments`; o que não existir continua lançando erro), `test/malformed.test.js` (eventos novos na lista)

**Interfaces:**
- Produces (eventos novos):
  - `conversations:list` → `{ conversations: [{ type: 'dm'|'group', id, lastMessage: Message|null, unread: number, mentioned: boolean }] }`, uma por amigo e por grupo
  - `conversation:read` `{ type, id, upTo }` → `{ unread, mentioned }`; os outros aparelhos da conta recebem `conversation:read` `{ type, id, unread, mentioned }`
  - `message:own` `{ message }` aos outros aparelhos de quem enviou ou editou
  - `account:updated` `{ user }` aos outros aparelhos de quem mudou perfil ou status; pedido de amizade enviado gera neles o `friend:updated` que já existe
  - `message:send` e `group:message:send` aceitam `clientId` (texto de até 64): repetir devolve a mesma mensagem e não avisa ninguém de novo
- Produces (`createReads(db)`): `markRead(userId, key, at)`, `summary(userId, key, scope) → { unread, mentioned }`, `forget(key)`; chaves `dm:<id do outro>` e `group:<id>`

Regras: a marca só anda para a frente e nunca passa do relógio do servidor. Sem
marca, vale o instante em que o servidor novo ligou pela primeira vez, gravado
uma vez em `settings` (`{ id: 'unreadSince', at }`): o que já existia conta como
lido. Enviar uma mensagem marca a conversa como lida, o que cobre os PCs antigos.
Criar grupo ou adicionar pessoas grava a marca delas em "agora"; apagar o grupo
apaga as marcas. Índices novos: `{from, to, createdAt}`, `{groupId, createdAt}`,
`{from, clientId}` e `{userId, key}` único.

- [ ] **Passo 1: Escrever os testes** em `test/conversations.test.js`, com o servidor real de `test/helpers/server.js`:

```js
test('the list brings the last message and the unread count of each conversation')
// bia envia 2: ana vê { type:'dm', id: bia.id, unread: 2, lastMessage.text: 'dois' }; bia vê unread 0
test('reading on one device clears the count on the other')
// ana em 2 sockets; um envia conversation:read → o outro recebe { unread: 0 }; o que leu não recebe
test('reading up to a message keeps the later ones unread')        // unread 1
test('the read mark never goes back nor into the future')          // upTo antigo e upTo = agora + 1 dia
test('what existed before the change counts as read')              // createdAt menor que settings.at → 0
test('someone added to a group starts with nothing unread')        // 3 mensagens antes de entrar → 0; a próxima → 1
test('a message sent on one device reaches the other as message:own')
// o outro socket de ana recebe message:own e NÃO recebe message:receive; bia recebe message:receive
test('an edit reaches the other devices of the author as message:own')
test('sending the same clientId twice delivers one message')       // mesmo id; bia recebe 1; histórico tem 1
test('a clientId of someone else does not return their message')
test('a mention in an unread message is reported')                 // mentioned true, também com mentionAll
test('only members can mark a group as read')                      // erro 'not_member'
```

- [ ] **Passo 2: Escrever `test/compat.test.js`**, um cliente que só conhece os eventos da 1.6.1:

```js
test('a 1.6.1 client gets the same fields as before in login, history and messages')
// assert.deepEqual das chaves de user, friends[0] e message com a lista escrita no teste
test('a 1.6.1 client is not sent its own messages as received ones')
```

- [ ] **Passo 3:** `node --test test/conversations.test.js test/compat.test.js` — Expected: os de `conversations` FAIL (`operation has timed out`, evento desconhecido); os de `compat` PASS, porque descrevem o que já existe.
- [ ] **Passo 4: Implementar** `createReads` e os eventos. Os avisos aos próprios aparelhos usam `socket.to('user:<id>')`, que exclui quem pediu.
- [ ] **Passo 5:** `npm test` — Expected: tudo PASS.
- [ ] **Passo 6: Commit** `Keep unread counts on the server and sync a person's own devices`

### Task 2: Servidor: endereços de imagens e envio de arquivos por HTTP

**Files:**
- Create: `server/media.js`, `test/media.test.js`, `test/upload.test.js`
- Modify: `server/index.js`, `server/db.js`, `test/helpers/fakeMongo.js` (`GridFSBucket` em memória)

**Interfaces:**
- Produces:
  - Cliente que conecta com `auth: { media: 'url' }` recebe `{ type: 'image', url: '/media/users/<id>/avatar/<hash>' }` (ou `banner`; grupos: `/media/groups/<id>/icon/<hash>`) no lugar de `{ type: 'image', dataUrl }`, em respostas e avisos
  - `GET /media/...` responde a imagem com cache de um ano; hash que não bate com a imagem atual → 404
  - `POST /files`, corpo cru, cabeçalhos `Authorization: Bearer <token>`, `Content-Type` e `X-File-Name` (`encodeURIComponent`) → `{ file }` como em `file:upload`; erros `401 unauthorized`, `400 invalid_file`, `413 too_large`
  - `media.js`: `toLight(value)`, `parseImage(dataUrl) → { type, data }|null`, `cleanMedia(value) → value|null`

O envio pela conexão atual não serve para o celular: um arquivo grande em rede
lenta impede a resposta ao "ainda está aí?" do servidor, e a conexão cai no meio.

**Correção incluída:** hoje o servidor aceita qualquer texto como foto, e o PC o
coloca na página sem proteção; um amigo mal-intencionado poderia rodar código no
app dos outros. `cleanMedia` passa a aceitar só imagem PNG, JPEG, GIF ou WebP em
base64, ou `{ type, color }` com cores `#rrggbb`. O resto é recusado com
`invalid_image`. O mesmo filtro é aplicado ao ler, para o que já estiver gravado.

- [ ] **Passo 1: Escrever os testes**

```js
// media.test.js
test('a phone gets addresses and a desktop still gets the embedded image')
// mesmo friend:profile para dois sockets de bia: um com url sem dataUrl, outro com dataUrl sem url
test('the address answers with the exact image')          // bytes iguais, content-type image/png
test('changing the photo changes the address and the old one stops working')   // 404
test('group icons get addresses in lists and updates')
test('a photo that is not an image is refused')
// `x'"><img src=x onerror=1>`, 'https://exemplo.com/a.png', data:image/svg+xml → 'invalid_image'
test('a stored photo that is not an image is not sent to friends')
// gravada direto na coleção → amigo recebe { type: 'initials' }
// upload.test.js
test('a file sent over HTTP can be attached and downloaded back')   // nome 'relatório.pdf' preservado
test('a file without a valid session is refused')                   // 401, nada gravado
test('a file over 10 MB is refused')                                // 413
```

- [ ] **Passo 2:** `node --test test/media.test.js test/upload.test.js` — Expected: FAIL.
- [ ] **Passo 3: Implementar.** Um só ponto de envio, `notify(userId, event, payload)`, substitui os `io.to('user:...')`: manda o conteúdo normal para `user:<id>` exceto a sala `light`, e `toLight(conteúdo)` para `user:<id>:light`. As respostas passam por `toLight` em `handle`. `/files` usa `express.raw({ type: () => true, limit: MAX_FILE_BYTES })`.
- [ ] **Passo 4:** `npm test` — Expected: tudo PASS, incluindo `compat`.
- [ ] **Passo 5: Commit** `Send image addresses to phones and accept files over HTTP`

### Task 3: Conversas compartilhadas entre PC e celular

**Files:**
- Create: `shared/client/chatText.js`, `shared/client/chatStore.js`, `test/chatText.test.js`, `test/chatStore.test.js`
- Modify: `shared/client/connection.js`, `test/connection.test.js`, `renderer/js/app.js` (importa de `chatText.js` as funções que saem dele)

**Interfaces:**
- Consumes: eventos da Tarefa 1
- Produces:
  - `connection.emit(event, payload, { failOnDrop })`: com `true`, rejeita com `disconnected` se a conexão cair antes da resposta. Hoje esse pedido fica esperando para sempre
  - `chatText.js`: `extractMentions(text, people, { isGroup, myId })`, `splitRichText(text, people, { isGroup, myId }) → [{ kind: 'text'|'link'|'mention', text, me? }]`, `previewText(message)`, `dayKey(ts)`, `dayLabel(ts)`, `continues(prev, message)`, `formatBytes(n)`, `parseFriendTag(raw) → { username, tag }|null`, `mentionsMe(message, myId)`, `isInlineImage(attachment)`, `SEND_ERRORS`
  - `createChatStore({ emit, on, getMyId })` → `{ get, subscribe, load, open, setViewing, send, edit, reset }`
    - `get()` → `{ ready, conversations: { [key]: { key, type, id, messages: Message[]|null, lastMessage, unread, mentioned } } }`, objeto novo a cada mudança
    - `load()` busca a lista e refaz o histórico das conversas já abertas; serve ao login e à reconexão
    - `open(key)` carrega o histórico; `setViewing(key|null)` diz qual conversa está à vista **agora**
    - `send(key, { text, replyToId, attachmentIds, mentions, mentionAll })` e `edit(id, { text, mentions, mentionAll })` → `Message`

Toda mensagem entra por id, seja resposta, `message:receive`,
`group:message:receive`, `message:edited`, `message:own` ou histórico. `send` cria
um `clientId` e, em caso de `disconnected`, repete com o mesmo; outros erros sobem
para a tela.

- [ ] **Passo 1: Escrever os testes.** `chatStore.test.js` usa o servidor real de teste:

```js
test('an incoming message raises the count and moves the conversation')
test('a message in the conversation being viewed is marked as read on the server')
test('a message arriving with no conversation in view stays unread, even if it is open')
test('a message that arrives while the list or the history loads is neither lost nor doubled')
// emit falso segura a resposta; message:receive chega antes; messages tem 1 item com esse id
test('a message sent while the connection drops is delivered once')
// a conexão cai antes da resposta; volta; bia tem 1 mensagem e a promessa resolve
test('sending and editing on another device show up here')     // message:own; unread vira 0 ao enviar
test('after a reconnect the missed messages and counts are there')
test('a deleted group leaves the list')
test('reset forgets everything of the previous account')
// chatText.test.js
test('mentions match whole names, longest first, and @todos only in groups')   // 'Ana' x 'Ana Maria'
test('a link ends before spaces and quotes and keeps its text')
test('a preview names the file or counts the images')         // 'Imagem', '3 imagens', 'Arquivo: a.pdf'
test('a friend tag is padded and bad ones are refused')       // 'ana#7' → '0007'; 'ana' → null
// connection.test.js
test('a request that asks for it fails when the connection drops before the answer')
```

- [ ] **Passo 2:** `node --test test/chatStore.test.js test/chatText.test.js test/connection.test.js` — Expected: FAIL por módulos que não existem.
- [ ] **Passo 3: Implementar.** As funções de texto saem de `renderer/js/app.js` com o mesmo comportamento; `richTextHtml` passa a montar o HTML a partir de `splitRichText`, escapando cada parte.
- [ ] **Passo 4:** `npm test` e `npm run test:calls` — Expected: tudo PASS.
- [ ] **Passo 5: Commit** `Move conversation rules and state to the shared client`

### Task 4: PC com conversas sincronizadas

**Files:**
- Create: `test/e2e/chat.js`, `test/e2e/windows.js` (abrir janela e executar nela, extraído de `calls.js`)
- Modify: `renderer/js/app.js`, `renderer/js/services.js` (cria o `chatStore`), `test/e2e/calls.js`, `package.json` (`"test:chat"`)

**Interfaces:**
- Consumes: `createChatStore` da Tarefa 3
- Produces: `state.conversations` e `state.groupConversations` deixam de existir; as telas leem `chat.get()`

- [ ] **Passo 1: Escrever `test/e2e/chat.js`**: duas janelas da conta `ana` e um socket da `bia`, servidor local na porta 4732. Verifica, com limite de 60 s:
  1. ao abrir, a lista mostra a última mensagem e as não lidas sem clicar em nada;
  2. `ana` envia na janela 1 e a mensagem aparece na 2;
  3. ler na janela 1 zera o contador da 2;
  4. uma mensagem que chega com a janela sem foco continua não lida e é marcada ao voltar o foco;
  5. fechar e abrir a janela mantém a contagem.
- [ ] **Passo 2:** `npm run test:chat` — Expected: FAIL no item 1.
- [ ] **Passo 3: Implementar.** `setViewing` recebe a conversa aberta só quando `document.hasFocus()`, reavaliado em `focus`, `blur` e troca de aba. `account:updated` atualiza o próprio perfil. Conversas e contadores são redesenhados por `chat.subscribe`.
- [ ] **Passo 4:** `npm test`, `npm run test:chat` e `npm run test:calls` — Expected: tudo PASS. Olhar a tela uma vez: lista, crachás dos grupos, menção com `@`, resposta, edição e anexos como antes.
- [ ] **Passo 5: Commit** `Keep desktop conversations and unread counts in sync`

### Task 5: Celular: entrar na conta

**Files:**
- Create: `test/e2e/server.js` (`npm run server:test`: banco falso, porta 4732, a mesma que o PC aceita, com contas e conversas inventadas), `mobile/src/server/{hosted,local}.js`, `mobile/src/state/{session,AppContext,useStore}.js`, `mobile/src/platform/secureStore.js`, `mobile/src/components/{Button,Field,Notice}.js`, `mobile/src/screens/{LoginScreen,RegisterScreen,ResetScreen,RecoveryCodeScreen}.js`, `mobile/__tests__/{session,auth}.test.js`, `mobile/__tests__/helpers/fakeApi.js`
- Modify: `package.json`, `mobile/App.js`, `mobile/src/services.js`, `mobile/babel.config.js`, `mobile/package.json`, `mobile/__tests__/helpers/screen.js` (`type(label, text)`)

**Interfaces:**
- Produces:
  - `createSession({ connection, emit, socket, store })` → `{ get, subscribe, start, login, register, reset, createRecoveryCode, logout, getToken }`; `get().phase` é `'starting'|'signedOut'|'signedIn'`, com `notice` e `recoveryCode`. `onSignedIn(handler)` recebe a resposta de login ou reconexão
  - `secureStore`: `load() → token|null`, `save(token)`, `clear()`
  - `useApp()` → `{ api, session, chat, account }`; os testes injetam os seus
  - `createFakeApi(replies)` → `{ emit, on, push(event, payload), sent }`
  - `ORBIT_SERVER=local` no build troca `@server` por `local.js` (`http://localhost:4732`, usado com `adb reverse`); sem ela, sempre o servidor real. Compilar a versão final com ela definida é erro

O socket do celular conecta com `auth: { media: 'url' }`. Ao voltar para o app, se
estiver desconectado, reconecta na hora em vez de esperar o temporizador.

- [ ] **Passo 1: Instalar as bibliotecas** da lista e compilar: `./gradlew assembleDebug -PreactNativeArchitectures=arm64-v8a` — Expected: BUILD SUCCESSFUL. Se `react-native-keychain` não compilar nesta versão do React Native, `secureStore` vira um módulo Kotlin próprio com AES/GCM e chave no Keystore.
- [ ] **Passo 2: Escrever os testes**

```js
// session.test.js
test('opens signed in when the saved session is accepted')
test('a server error at start keeps trying and never asks for the password')   // 2 'server_error', depois ok
test('only a refused session goes to the login screen, with the notice')
// 'Sua sessão terminou. Entre novamente com sua senha.'
test('signing out erases the saved session even without internet')
test('a token that cannot be saved does not block the login')
// auth.test.js
test('wrong password shows "Usuário ou senha incorretos." and keeps the name')
test('creating an account shows the recovery code once and lets it be copied')
test('different passwords are caught before asking the server')
test('resetting the password signs in and shows the new code')
```

- [ ] **Passo 3:** `cd mobile && npm test` — Expected: os novos FAIL.
- [ ] **Passo 4: Implementar.** Telas com rolagem, teclado sem cobrir o campo, botão desativado enquanto falta algo, senha oculta com botão de mostrar e preenchimento automático do Android. A tela do código só sai em "Já guardei".
- [ ] **Passo 5:** `npm test` — Expected: PASS. **Commit** `Let people sign in on the phone`

### Task 6: Celular: lista e conversa

**Files:**
- Create: `mobile/src/state/accountStore.js`, `mobile/src/Navigation.js`, `mobile/src/components/{Avatar,Icon,Sheet,MessageRow,Composer,MentionList}.js`, `mobile/src/screens/{ConversationsScreen,ChatScreen}.js`, `mobile/__tests__/{accountStore,conversations,chat}.test.js`
- Modify: `mobile/App.js`, `mobile/src/services.js`

**Interfaces:**
- Consumes: `createChatStore`, `chatText`, `useApp`
- Produces:
  - `createAccountStore({ emit, on })` → `{ get, subscribe, apply(loginResponse), refresh, reset, ... }`; `get()` → `{ me, friends, incoming, outgoing, groups }`; `person(id)` procura em mim, nos amigos e nos membros dos grupos
  - rotas: abas `Conversas`, `Amigos`, `Você`; telas cheias `Chat { key }`, e as das tarefas 7 a 9
  - `<Avatar entity size showStatus />`, com imagem por endereço ou iniciais no degradê

- [ ] **Passo 1: Escrever os testes**

```js
test('people and groups come together, latest first, with preview and unread')   // 'Você: oi'
test('a friend without messages is listed after the conversations')
test('the search filters by name')
test('holding my message offers reply, edit and copy; someone else\'s has no edit')
test('replying shows who and what, and can be cancelled')
test('a failed send keeps the text and says why')            // SEND_ERRORS e a frase padrão do PC
test('an edit left empty is refused')                        // 'A mensagem não pode ficar vazia'
test('typing @ suggests the people of the conversation, and @todos in groups')
test('links open outside the app and only http or https')
test('the conversation is only in view while the app is in front')
// AppState 'background' → setViewing(null); 'active' → setViewing(key)
test('losing the connection shows "Reconectando..." and keeps the messages on screen')
```

- [ ] **Passo 2:** `npm test` — Expected: FAIL. **Passo 3: Implementar.** Lista invertida com separador de dia e mensagens seguidas agrupadas como no PC; quem está lendo o passado não é puxado para o fim quando chega mensagem. A mensagem em envio aparece com relógio. Rascunho guardado por conversa enquanto o app está aberto. A tela de diagnóstico continua só na versão de desenvolvimento, dentro de `Você`.
- [ ] **Passo 4:** `npm test` — Expected: PASS. **Commit** `Add conversations to the phone app`

### Task 7: Celular: imagens e arquivos

**Files:**
- Create: `mobile/src/platform/{files,downloads}.js`, `mobile/specs/NativeOrbitDownloads.js`, `mobile/android/app/src/main/java/com/orbit/chat/mobile/OrbitDownloads.kt`, `mobile/src/screens/ImageScreen.js`, `mobile/__tests__/files.test.js`
- Modify: `mobile/src/components/{Composer,MessageRow}.js`, `mobile/package.json` (`codegenConfig`), `MainApplication.kt`, `AndroidManifest.xml` (`WRITE_EXTERNAL_STORAGE` com `maxSdkVersion="28"`)

**Interfaces:**
- Consumes: `POST /files` da Tarefa 2; `session.getToken()`
- Produces: `pickImages()` e `pickDocuments()` → `[{ uri, name, type, size }]`; `uploadFile(file, { token, onProgress }) → { id }`; `download(url, name)`, que usa o `DownloadManager` do Android e a pasta Downloads

- [ ] **Passo 1: Escrever os testes**

```js
test('files over 10 MB or past the tenth are left out, and the reason is shown')
test('the message goes only after every file, in the chosen order')
test('if one file fails, nothing is sent and the files stay in the composer')
test('trying again does not upload the files that already went')
test('leaving the conversation cancels the pending files')
test('images show in the message and files show name and size')
test('refusing storage on Android 9 or older explains and does not crash')
```

- [ ] **Passo 2:** `npm test` — Expected: FAIL. **Passo 3: Implementar.** O botão `+` abre "Foto" (seletor do Android, sem permissão) e "Arquivo". O envio usa `XMLHttpRequest` com `{ uri }`, que lê do disco sem carregar tudo na memória, e mostra o progresso. Tocar na imagem abre em tela cheia, com "Baixar".
- [ ] **Passo 4:** `npm test` e build — Expected: PASS e BUILD SUCCESSFUL. **Commit** `Send, view and save files on the phone`

### Task 8: Celular: amigos e grupos

**Files:**
- Create: `mobile/src/screens/{FriendsScreen,AddFriendScreen,PersonScreen,NewGroupScreen,GroupScreen}.js`, `mobile/src/components/PeoplePicker.js`, `mobile/__tests__/{friends,groups}.test.js`
- Modify: `mobile/src/state/accountStore.js`, `mobile/src/Navigation.js`

**Interfaces:**
- Produces, no `accountStore`: `addFriend(raw)`, `respond(friendshipId, accept)`, `removeFriend(id)`, `createGroup({ name, memberIds })`, `updateGroup(id, { name, icon, memberIds })`, `deleteGroup(id)`

- [ ] **Passo 1: Escrever os testes**

```js
test('adding explains each refusal')      // not_found, self, already_friends, already_pending: frases do PC
test('requests received show a badge on the tab and can be accepted or declined')
test('an answer that fails puts the request back')
test('removing a friend asks first')
test('presence changes the list without reloading')
test('a group needs at least one friend and stops at 10 people')
test('any member can rename, change the icon and add friends')
test('only the creator can delete, after confirming')
test('a group deleted by someone else closes its open conversation')   // 'Este grupo foi excluído'
```

- [ ] **Passo 2:** `npm test` — Expected: FAIL. **Passo 3: Implementar.** Amigos em uma lista só: pedidos, online, offline. `PersonScreen` mostra capa, foto, cor, status, mensagem e data de entrada, com "Mensagem" e adicionar, aceitar ou remover.
- [ ] **Passo 4:** `npm test` — Expected: PASS. **Commit** `Manage friends and groups on the phone`

### Task 9: Celular: Você

**Files:**
- Create: `mobile/src/screens/{YouScreen,EditProfileScreen,ColorScreen}.js`, `mobile/__tests__/profile.test.js`
- Modify: `mobile/src/state/accountStore.js`, `mobile/src/platform/files.js`, `mobile/android/app/build.gradle` (`animated-gif` e `animated-webp` do Fresco 3.9.0, para fotos animadas)

**Interfaces:**
- Produces: `pickProfileImage('avatar'|'banner') → dataUrl|null` (foto até 256x256, capa até 960x360, JPEG; GIF passa inteiro até 7 MB, o que cabe em uma mensagem ao servidor); `saveProfile(patch)`, `setStatus(status)`

- [ ] **Passo 1: Escrever os testes**

```js
test('changing the status updates at once and goes back if the server refuses')
test('name, number and message are saved together, with the reason when refused')   // username_taken, invalid_tag
test('a GIF over 7 MB is refused with the reason')
test('the color is one of 12 tones, a #rrggbb code or none')
test('a new recovery code asks for the password')          // 'Senha incorreta.'
test('signing out asks first and clears conversations and friends')
```

- [ ] **Passo 2:** `npm test` — Expected: FAIL. **Passo 3: Implementar.** Status: Disponível, Ausente, Não perturbe, Invisível.
- [ ] **Passo 4:** `npm test` e build — Expected: PASS e BUILD SUCCESSFUL. **Commit** `Edit the profile on the phone`

### Task 10: Prova no celular (com o dono)

**Files:** Modify: este plano, com os resultados.

- [x] **Passo 1: Contra um servidor local**, com contas inventadas: `npm run server:test`, `adb reverse tcp:4732 tcp:4732` e app compilado com `ORBIT_SERVER=local`. Conferir no aparelho, com o PC aberto na mesma conta:
  - criar conta, sair, entrar, redefinir senha; reabrir o app continua dentro;
  - texto, resposta, edição, menção e link nos dois sentidos; o que sai no celular aparece no PC e vice-versa, e as não lidas também;
  - foto, PDF e arquivo de 10 MB: enviar, ver, baixar e abrir em Downloads;
  - derrubar a rede no meio de um envio: chega uma vez;
  - bloquear a tela com a conversa aberta: a mensagem que chega fica não lida;
  - teclado, botão voltar, letra grande do Android e nomes compridos sem cortar nada;
  - modo avião depois de ver as fotos: elas continuam aparecendo.
- [x] **Passo 2: Medir:** 200 mensagens rolando sem engasgo; dados gastos em uma reconexão com 10 amigos com foto, antes e depois.
- [x] **Passo 3: Revisão final** do ramo por um revisor independente; corrigir o que for importante, com teste.
- [ ] **Passo 4: Instalar no celular do dono** a versão ligada ao servidor real só depois da publicação abaixo. O servidor atual não conhece os eventos novos.

**Resultados (25/12/2026, Galaxy A54, Android 16, servidor local):**

| O que | Resultado |
| --- | --- |
| Conta: criar, sair, entrar, redefinir senha, reabrir | certo |
| Texto, resposta, edição, menção, não lidas entre aparelhos | certo; o outro aparelho foi simulado por um programa, as janelas do PC são cobertas por `test:chat` |
| Foto, GIF, PDF e 10 MB: enviar e baixar | cópias idênticas; 10 MB + 1 byte é recusado; o Android oferece aplicativos para abrir o PDF baixado, nenhum foi aberto |
| Quatro mensagens escritas sem conexão | chegaram uma vez, na ordem |
| Queda no meio do envio de 10 MB | avisou e devolveu o arquivo; reenviado, chegou uma vez |
| Tela apagada com a conversa aberta | a mensagem fica não lida e é lida na volta |
| Fotos já vistas, sem conexão | continuam aparecendo |
| Letra em 1,7x e nomes compridos | a barra de abas encostava na barra de gestos; corrigido |
| Amigos, perfil, grupo com GIF, status, foto e cor | certo |
| Rolar 200 mensagens | 1675 quadros, 2,45% atrasados, 99% em até 15 ms (versão de desenvolvimento) |
| Uma reconexão com 10 amigos com foto de 20 KB | de 264,9 KB para 5,1 KB |

As quedas foram feitas por um intermediário no computador, não pelo modo avião.
Não testado no aparelho: enviar um pedido de amizade, trocar a capa e gerar um
código novo pela aba Você (as telas abrem e têm testes automáticos), e o
servidor real.

## Publicação desta etapa (só com o ok do dono)

O servidor novo e o PC sincronizado saem juntos na versão **1.7.0**, pela `main`.
A publicação já espera o servidor novo responder antes de liberar o app. PCs ainda
na 1.6.1 seguem funcionando: só não mostram na hora o que foi enviado por outro
aparelho, e o que for lido neles continua não lido no celular até a pessoa
responder ou atualizar. O APK continua só no celular do dono até a etapa 4.

## Fora desta etapa

Chamadas (o botão de ligar chega na etapa 2), notificações e app fechado (4),
zoom com os dedos nas imagens e mensagens além das últimas 200, que o PC também
não tem.
