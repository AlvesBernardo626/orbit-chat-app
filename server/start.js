const { startServer } = require('./index');
const { MONGODB_URI } = require('./paths');
const { PORT } = require('../shared/constants');
const { turnMode } = require('./turn');
const { createPush } = require('./push');

const push = createPush({ serviceAccount: process.env.FIREBASE_SERVICE_ACCOUNT });
const port = process.env.PORT ? Number(process.env.PORT) : PORT;
const host = process.env.HOST || '0.0.0.0';

if (!MONGODB_URI) {
  console.error('MONGODB_URI não configurada. Defina essa variável de ambiente antes de iniciar o servidor.');
  process.exit(1);
}

startServer(MONGODB_URI, { port, host, push })
  .then(() => {
    console.log(`Servidor Orbit rodando em http://${host}:${port}`);
    console.log('Banco de dados: MongoDB Atlas');
    console.log(`TURN: ${turnMode()}`);
    console.log(`Avisos no celular: ${push.enabled ? 'ligados' : 'desligados'}`);
  })
  .catch((err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Já existe um servidor rodando na porta ${port}.`);
    } else {
      console.error('Falha ao iniciar o servidor:', err);
      if (err.name === 'MongoServerSelectionError') {
        console.error(
          '[orbit] Dica: isso costuma acontecer quando o IP deste servidor não está liberado no '
          + 'Atlas. Em MongoDB Atlas > Network Access, adicione 0.0.0.0/0 ("Allow access from '
          + 'anywhere") — o Render não tem IP de saída fixo no plano gratuito.'
        );
      }
    }
    process.exit(1);
  });
