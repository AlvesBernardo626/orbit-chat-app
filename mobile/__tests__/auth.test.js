import Clipboard from '@react-native-clipboard/clipboard';
import { AuthScreens } from '../src/screens/AuthScreens';
import { RecoveryCodeScreen } from '../src/screens/RecoveryCodeScreen';
import { AppContext } from '../src/state/AppContext';
import { show } from './helpers/screen';

let screen;
let session;
const refuse = (code) => jest.fn(async () => { throw new Error(code); });

async function openWith(actions, notice = null, connected = true) {
  const state = { phase: 'signedOut', notice, recoveryCode: 'AAAA-BBBB-CCCC-DDDD' };
  const socket = { connected, on: jest.fn(), off: jest.fn() };
  session = { get: () => state, subscribe: () => () => {}, dismissRecoveryCode: jest.fn(), ...actions };
  screen = await show(<AppContext.Provider value={{ session, api: { socket } }}><AuthScreens /></AppContext.Provider>);
}
afterEach(() => screen.close());

test('wrong password shows the reason and keeps the name', async () => {
  await openWith({ login: refuse('invalid_credentials') });
  expect(screen.get('Entrar').disabled).toBe(true);
  await screen.type('Nome de usuário', 'ana');
  await screen.type('Senha', 'errada');
  await screen.press('Entrar');
  expect(session.login).toHaveBeenCalledWith({ username: 'ana', password: 'errada' });
  expect(screen.text()).toContain('Usuário ou senha incorretos.');
  expect(screen.get('Nome de usuário').value).toBe('ana');
  expect(screen.get('Entrar').disabled).toBe(false);
});

test('without a connection it says it could not sign in', async () => {
  await openWith({ login: refuse('disconnected') });
  await screen.type('Nome de usuário', 'ana');
  await screen.type('Senha', 'segredo');
  await screen.press('Entrar');
  expect(screen.text()).toContain('Não foi possível entrar. Tente novamente.');
});

test('without a connection the screen says so', async () => {
  await openWith({}, null, false);
  expect(screen.text()).toContain('Reconectando...');
});

test('an ended session explains itself', async () => {
  await openWith({}, 'Sua sessão terminou. Entre novamente com sua senha.');
  expect(screen.text()).toContain('Sua sessão terminou.');
});

test('the password is hidden until asked to show', async () => {
  await openWith({});
  expect(screen.get('Senha').secureTextEntry).toBe(true);
  await screen.press('Mostrar senha');
  expect(screen.get('Senha').secureTextEntry).toBe(false);
});

async function fillRegister(password, confirm) {
  await screen.press('Criar conta');
  await screen.type('Nome de usuário', ' ana ');
  await screen.type('Senha', password);
  await screen.type('Confirmar senha', confirm);
}

test('different passwords are caught before asking the server', async () => {
  await openWith({ register: jest.fn() });
  await fillRegister('segredo', 'segred0');
  await screen.press('Criar conta');
  expect(screen.text()).toContain('As senhas digitadas não são iguais.');
  expect(session.register).not.toHaveBeenCalled();
});

test('a name already taken is explained', async () => {
  await openWith({ register: refuse('username_taken') });
  await fillRegister('segredo', 'segredo');
  await screen.press('Criar conta');
  expect(session.register).toHaveBeenCalledWith({ username: 'ana', password: 'segredo', confirmPassword: 'segredo' });
  expect(screen.text()).toContain('Esse nome de usuário já está em uso. Escolha outro.');
});

test('resetting the password sends the code and explains a refusal', async () => {
  await openWith({ reset: refuse('invalid_code') });
  await screen.type('Nome de usuário', 'ana');
  await screen.press('Esqueci minha senha');
  expect(screen.get('Nome de usuário').value).toBe('ana');
  await screen.type('Código de recuperação', 'aaaa-bbbb');
  await screen.type('Nova senha', 'segredo');
  await screen.type('Confirmar nova senha', 'segredo');
  await screen.press('Redefinir e entrar');
  expect(session.reset).toHaveBeenCalledWith({ username: 'ana', code: 'aaaa-bbbb', password: 'segredo', confirmPassword: 'segredo' });
  expect(screen.text()).toContain('Usuário ou código inválido.');
});

test('the recovery code can be copied and only leaves when the person says so', async () => {
  await openWith({});
  await screen.close();
  screen = await show(<AppContext.Provider value={{ session }}><RecoveryCodeScreen /></AppContext.Provider>);
  expect(screen.text()).toContain('AAAA-BBBB-CCCC-DDDD');
  expect(screen.text()).toContain('Ele não será mostrado de novo');
  await screen.press('Copiar');
  expect(Clipboard.setString).toHaveBeenCalledWith('AAAA-BBBB-CCCC-DDDD');
  expect(session.dismissRecoveryCode).not.toHaveBeenCalled();
  await screen.press('Já guardei');
  expect(session.dismissRecoveryCode).toHaveBeenCalled();
});
