// Issues a 24-hour code for someone who lost both password and recovery code:
//   npm run recovery-code -- <nome de usuário>
const { createDb } = require('./db');
const { MONGODB_URI } = require('./paths');

async function main() {
  const username = process.argv.slice(2).join(' ');
  if (!username) throw new Error('Informe o nome de usuário: npm run recovery-code -- <nome>');
  const db = await createDb(MONGODB_URI);
  try {
    const result = await db.issueRecoveryCode(username);
    if (result.error) throw new Error(`Usuário "${username}" não encontrado.`);
    console.log(`Código de ${result.user.username}#${result.user.tag}: ${result.code}`);
    console.log('Vale por 24 horas e só pode ser usado uma vez.');
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
