# Orbit

App para conversar, ligar e transmitir a tela entre amigos, no Windows e no Android, inspirado visualmente no Discord.

- Amigos por `nome#tag`, conversas diretas e em grupo, com respostas, menções, fotos e arquivos
- Chamadas de voz diretas e em grupo
- Transmissão de tela, com som, do PC e do celular
- No celular, chamadas e mensagens chegam com o app fechado
- Atualização automática nos dois

**Instalar:** baixe a [última versão](https://github.com/AlvesBernardo626/orbit-chat-app/releases/latest). No Windows, o arquivo `Orbit-Setup`. No Android, siga o [passo a passo](docs/instalar-no-android.md).

## Como funciona

| Pasta | O que é |
|---|---|
| `renderer/`, `main.js`, `preload.js` | o app do Windows (Electron) |
| `mobile/` | o app do Android (React Native, com partes em Kotlin) |
| `shared/client/` | conexão, conversas e chamadas, usadas pelos dois apps |
| `server/` | contas, conversas, entrega de mensagens e sinalização das chamadas (Express, Socket.IO, MongoDB) |

A voz e a tela vão direto de uma pessoa para a outra por WebRTC. Um servidor TURN só entra quando a rede não deixa. Os avisos do celular passam pelo Firebase e não levam o texto das mensagens.

## Rodar no computador

Precisa do Node.js 22.

```bash
npm install
npm run server:test    # servidor de testes, com contas inventadas e sem banco
```

Em outro terminal, abra o app ligado a esse servidor. No PowerShell:

```powershell
$env:ORBIT_SERVER_URL = 'http://localhost:4732'
npm start
npm start -- --profile=2    # uma segunda pessoa, em outro terminal
```

Sem `ORBIT_SERVER_URL`, o app usa o servidor de verdade.

## Testes

```bash
npm test                         # servidor e código compartilhado
cd mobile && npm test            # app do Android
npm run test:chat                # duas janelas de verdade conversando
npm run test:calls               # várias janelas em chamada
npm run test:phone               # um celular de verdade, ligado por adb
npm run test:phone:share         # transmissão de tela no celular
npm run test:phone:alerts        # chamadas e mensagens com o app fechado
```

Como gerar, assinar e publicar está no [BUILD.md](BUILD.md).
