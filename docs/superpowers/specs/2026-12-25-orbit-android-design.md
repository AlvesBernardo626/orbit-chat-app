# Orbit para Android — desenho

Status: aprovado em 25/12/2026. Decisões marcadas com **[minha escolha]** são
propostas de quem escreveu; as marcadas com **[decidido]** vieram do dono do
projeto.

## Para que serve

Alguns amigos não têm computador e hoje ficam de fora. O app de Android os
coloca nas mesmas contas, conversas e chamadas de quem usa o Orbit no PC,
inclusive transmitindo a tela do próprio celular.

Deu certo quando: um amigo instala por um link, entra com a conta dele, recebe
uma chamada com o celular bloqueado, conversa com alguém no PC, vê a tela dessa
pessoa e transmite a própria.

## Escopo

### Entra na primeira versão

- **Conta:** criar, entrar, sair, redefinir a senha com o código de
  recuperação, gerar um código novo.
- **Amigos:** adicionar por nome e número, aceitar, recusar, remover, ver quem
  está online.
- **Conversas** 1:1 e em grupo: texto, resposta, edição, menções, links,
  imagens e arquivos de até 10 MB (enviar, ver e baixar), histórico.
- **Grupos:** criar, adicionar pessoas, mudar nome e ícone, apagar. As mesmas
  regras do PC, até 10 pessoas.
- **Perfil:** foto, capa, cor, status e mensagem; ver o perfil dos outros.
- **Chamadas** 1:1 e em grupo: silenciar, ensurdecer, viva-voz, fone com fio e
  Bluetooth, volume por pessoa, indicação de quem está falando, transformar uma
  chamada 1:1 em grupo, reconexão automática como no PC.
- **Assistir** à tela dos outros com som, em tela cheia na horizontal, com
  zoom por pinça e troca entre quem está transmitindo.
- **Transmitir** a tela do celular (só a imagem), com os três níveis de
  qualidade do PC em valores menores.
- **Com o app fechado:** tocar chamadas 1:1 e em grupo e avisar de mensagens.
- **Atualizações** dentro do app.

### Fica para depois

- Som do celular na transmissão: a biblioteca captura só a imagem.
- Janela flutuante (picture-in-picture), câmera, layout próprio para tablet,
  ler conversas sem internet, ver o texto da mensagem na notificação.

### Fora

- iPhone e Play Store.

### O que não pode acontecer

- O app de PC piorar ou parar de funcionar com o servidor novo, inclusive nas
  versões que ainda não se atualizaram.
- O microfone ligar, ou continuar ligado, sem a pessoa saber.
- Chave de assinatura ou credencial parar no repositório, que é **público**.

## Restrições

- Desde 30/09/2026, no Brasil, apps de fora da loja só instalam normalmente em
  Androids certificados se o pacote estiver registrado no Google. A conta de
  **distribuição limitada** é gratuita, dispensa documento e vale para até 50
  aparelhos; cada pessoa autoriza o próprio celular por QR code ou link.
  Conferido de novo em 26/12/2026: as páginas do Google se contradizem sobre o
  Brasil (uma diz que já vale, outra que só em 2027 para quem instala direto por
  um arquivo), e só aceitam nomes de pacote nunca vistos num Android.
  Fonte: https://developer.android.com/developer-verification/guides/limited-distribution
- Atualizações só instalam se assinadas com a mesma chave. Perder a chave
  obriga todos a desinstalar e instalar de novo.
- O servidor roda no Render (`orbit-signaling`, plano gratuito), que publica a cada push na
  `main`. Ele guarda presença e chamadas só na memória.
- O build nativo no Windows falha com caminhos muito longos. O projeto precisa
  ficar numa pasta curta, como `C:\Orbit`.

## Caminhos considerados

1. **React Native + react-native-webrtc [decidido].** Telas novas para celular;
   a biblioteca já captura a tela do Android e é mantida (versão 155.0.2, de
   dezembro de 2026). A lógica de chamada do PC pode ser compartilhada.
   Custo: novidades visuais são feitas duas vezes.
2. **App atual dentro do Capacitor.** Mais rápido para conversas, mas o WebView
   não captura a tela; exigiria um segundo motor de chamadas só para isso.
3. **Flutter ou Kotlin.** Descartados: reescrever tudo em outra linguagem.

## Como fica

### Organização

- `mobile/`: o app, com `package.json` próprio, para o servidor e o app de PC
  não instalarem nada do celular.
- `shared/client/`: o que PC e celular usam juntos: conexão e sessão,
  servidores ICE, vigia de conexão, chamadas 1:1 e em grupo e o cálculo de
  qualidade. Os módulos saem de `renderer/js/` e deixam de tocar na página;
  cada app fornece o que é específico (tocar o áudio, capturar a tela, guardar
  preferências, mostrar avisos).
- O app de PC passa a usar esses módulos **antes** de o celular depender deles,
  com os testes atuais passando.

### Telas

Mesma identidade do PC: fundo escuro, roxo só no que importa, Bricolage
Grotesque nos títulos e DM Sans no resto. Tudo em português.

    Conversas            Conversa             Chamada em grupo
    +----------------+   +----------------+   +----------------+
    | Orbit        + |   | < Ana    [tel] |   | turma    03:12 |
    | [ buscar     ] |   |                |   |  (AN)   (BI)   |
    | (AN) Ana     2 |   |      oi, bora? |   |  (CA)   (VC)   |
    | (TU) turma     |   | bora!          |   |                |
    | (BI) Bia       |   |                |   | mic som tela   |
    |                |   | [+] [mensagem] |   | viva-voz  SAIR |
    | Conv Amig Voce |   +----------------+   +----------------+
    +----------------+

- Três abas: Conversas (1:1 e grupos juntos, mais recente primeiro), Amigos e
  Você. A conversa e a chamada abrem em tela cheia.
- Tocar e segurar uma mensagem abre responder, editar e copiar.
- Durante a chamada, voltar não desliga: fica uma barra no topo para retornar.
- Ao assistir, a tela gira para a horizontal e os controles somem até um toque.

### Chamadas no celular

- Durante a chamada há uma notificação fixa com "Sair" e "Silenciar". Ela
  mantém a chamada viva com a tela apagada ou em outro app.
- No ouvido, a tela apaga pelo sensor de proximidade; no viva-voz, não.
- Ao começar, o som sai no fone conectado, se houver; senão, no viva-voz.
- Uma ligação comum silencia o microfone e o som do Orbit; ao terminar, voltam
  como estavam.
- Trocar entre Wi-Fi e dados não derruba a chamada. O app percebe a troca, refaz
  na hora a conexão com o servidor e pede a reconexão da chamada, seja quem
  ligou ou quem atendeu. O limite continua em 30 segundos.

### Transmissão do celular

- O Android sempre pede confirmação. Uma notificação fixa mostra que a tela
  está sendo transmitida e tem "Parar".
- Qualidade **[minha escolha]**: "Jogos e vídeos" 720p a 30 quadros, até
  2,5 Mbps; "Texto nítido" 1080p a 15, até 2 Mbps; "Internet lenta" 480p a 20,
  até 800 kbps. Total de envio em grupo: 5 Mbps, dividido entre quem assiste.
- Cada pessoa que assiste exige um envio separado do celular. O alvo garantido é
  transmitir para **até 4 pessoas**; com mais, até 9, funciona no que o aparelho
  aguentar, e o app reduz quadros e resolução antes de travar **[minha escolha]**.
- Em Androids recentes, bloquear a tela encerra a transmissão. A chamada segue e
  o app avisa que a transmissão parou.
- Em dados móveis a opção inicial é "Internet lenta", com aviso de consumo.
- Notificações do próprio Orbit não mostram texto de mensagens, então não
  vazam conversas na transmissão.

### Mesma conta no PC e no celular

Hoje os sinais de chamada vão para todos os aparelhos da conta, que tentariam
atender juntos. O servidor passa a saber em qual aparelho a chamada está:

- Uma chamada recebida toca em todos. Quando um atende ou recusa, os outros
  param de tocar. Exceção: recusar uma chamada **em grupo** num PC ainda não
  atualizado não avisa o servidor, e o celular segue tocando até o limite.
- Os sinais seguintes vão só para o aparelho que está na chamada, identificado
  pela sessão de login, para sobreviver a uma reconexão.
- Cada conta fica em uma chamada por vez. Se tentar ligar ou entrar por outro
  aparelho, recebe o aviso "Você já está em uma chamada em outro aparelho".
- Ligar para quem já está em chamada não toca em nenhum aparelho; quem liga lê
  "Ana está em outra chamada". Uma chamada em grupo que começa nessa hora só
  aparece como ativa no grupo **[minha escolha]**.
- As versões atuais do PC continuam funcionando sem atualização: param de
  tocar pelos avisos que já entendem: chamada cancelada (1:1) e lista de
  participantes vazia, seguida da lista correta (grupo).

### Conversas nos dois aparelhos

- Mensagens enviadas ou editadas em um aparelho aparecem na hora no outro. É um
  aviso novo, separado de mensagem recebida, que as versões antigas do PC
  confundiriam **[minha escolha]**.
- As não lidas passam a ficar no servidor: ler em um aparelho limpa no outro, e
  o PC deixa de perder a contagem ao fechar **[minha escolha]**. O que já existe
  no dia da mudança conta como lido.
- O servidor fornece a lista de conversas com a última mensagem e as não lidas,
  para o celular não baixar todos os históricos.

### Consumo de dados e servidor dormindo

- Hoje as fotos e capas vão embutidas em cada login e reconexão, e um GIF pode
  ter até 8 MB. O celular recebe endereços e guarda as imagens; o formato antigo
  continua para o PC.
- O Render está no plano gratuito, que dorme após 15 minutos sem uso e leva
  cerca de um minuto para acordar. O app mostra "Acordando o servidor..." e
  tenta sozinho. Receber chamadas é pouco afetado, porque quem liga já o acordou.
  Continuar no plano gratuito é **[minha escolha]**; o pago elimina a espera.

### Com o app fechado

- O app registra o aparelho no Firebase Cloud Messaging e entrega o
  identificador ao servidor, preso à sessão. Sair da conta, expirar a sessão ou
  redefinir a senha apaga o registro.
- Em segundo plano e fora de chamada, o app se desconecta depois de 30
  segundos. A pessoa aparece offline, mas continua podendo ser chamada.
- **Chamada:** toca nos aparelhos conectados e, por notificação, nos outros.
  O servidor guarda o convite por 45 segundos; ao abrir, o app pergunta se ele
  ainda vale. Cancelada ou atendida em outro lugar, a notificação some.
  Só há "está offline" se nenhum aparelho puder receber.
- **Mensagem:** notificação só quando a conta não tem nenhum aparelho
  conectado **[minha escolha]**, para não apitar no bolso de quem está no PC.
  Mostra "Ana enviou uma mensagem" ou "Ana em turma", sem o texto, porque o
  aviso passa pelo Google. Tocar abre a conversa.
- **Não perturbe:** sem aviso de mensagens; chamadas ainda tocam, como hoje no
  PC **[minha escolha]**.
- A chamada ocupa a tela bloqueada quando o Android permite; senão, vira uma
  notificação com Atender e Recusar.
- Sem as credenciais do Firebase, o servidor funciona como hoje, só sem avisos.
- Alguns fabricantes encerram apps em segundo plano. Uma página em "Você"
  mostra o que falta permitir e leva às configurações.

### Permissões

Cada uma é pedida quando faz falta, com uma frase explicando: microfone na
primeira chamada, notificações após o login, Bluetooth ao usar um fone,
instalar atualizações na primeira atualização. Recusar não trava o resto.

### Segurança

- O token de login fica no armazenamento protegido pelo Keystore e fora do
  backup do Android.
- O app só fala com o servidor por HTTPS.
- A chave de assinatura fica nos segredos do GitHub e numa cópia guardada pelo
  dono. A credencial do Firebase fica só nas variáveis do Render. O dono cria
  e cola esses valores; quem desenvolve não os vê.
- Builds de branches e de pull requests não têm acesso à chave de assinatura.

### Publicação e atualização

- PC e Android saem juntos, com a mesma versão do `package.json`. Se um dos
  dois falhar, nada é publicado, para o app de PC nunca encontrar uma release
  incompleta.
- A release ganha `Orbit-<versão>.apk` e um `orbit-android.json` com versão,
  tamanho e hash.
- O app procura versão nova ao abrir, baixa se a pessoa aceitar, confere o hash
  e abre o instalador do Android. Nunca interrompe uma chamada.
- O pacote é `com.orbit.chat.mobile`; Android 8 ou mais novo.

## Etapas

Cada etapa termina com algo para testar num celular real e só então a seguinte
começa.

0. **Base:** pasta curta, ferramentas do Android, módulos compartilhados com o
   PC ainda funcionando, app vazio abrindo no celular.
1. **Conta e conversas.**
2. **Chamadas** 1:1 e em grupo, tela apagada, conta em dois aparelhos.
3. **Tela:** assistir e transmitir.
4. **App fechado, atualização e publicação** para os amigos.

O PC também ganha partes disso (conversas sincronizadas, não lidas, recusa em
grupo) e sai em versões normais, cada uma com o seu ok. O servidor muda aos poucos, sempre aceitando as versões do PC em uso. Nada do
Android é publicado para os amigos antes da etapa 4.

## Como saber que funciona

- Testes automáticos para o que é compartilhado e para o servidor: roteamento
  por aparelho, convites guardados, não lidas, registro e remoção de avisos, e a
  convivência com clientes antigos.
- Chamadas automáticas entre um emulador e o app de PC.
- Num celular real, com o dono: chamada de 15 minutos com a tela apagada, em
  Wi-Fi e em dados; troca de rede no meio; fone Bluetooth; transmitir por 10
  minutos para 4 pessoas sem travar; tocar com o app fechado há uma hora.

## O que depende do dono

1. Conta de distribuição limitada no Android Developer Console e registro do
   pacote. Pede uma conta Google com verificação em duas etapas e um perfil de
   pagamentos do Google com nome e endereço legais, embora seja gratuita.
2. Projeto no Firebase.
3. Gerar a chave de assinatura com um comando pronto, guardar a cópia e
   cadastrar os segredos no GitHub e no Render.
4. Um celular Android para os testes e autorização para instalar as
   ferramentas do Android no PC (alguns GB).

## Fica a critério de quem constrói

Bibliotecas de navegação, notificação, áudio e armazenamento; formato interno
dos eventos novos; estrutura dos componentes; React Native puro ou com Expo.
