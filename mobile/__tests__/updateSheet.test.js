import { UpdateSheet } from '../src/components/UpdateSheet';
import { YouScreen } from '../src/screens/YouScreen';
import { createFakeApp } from './helpers/app';
import { show } from './helpers/screen';

let screen;
afterEach(() => screen.close());

async function open(update, { Screen, ...options } = {}) {
  const app = createFakeApp({ update: { version: '1.10.0', size: 62_300_000, asking: true, ...update }, ...options });
  screen = await show(Screen ? app.screen(Screen) : app.wrap(<UpdateSheet />));
  return app;
}

test('offers the new version with its size, to take or leave for later', async () => {
  const { updates } = await open({ phase: 'offered' });
  expect(screen.text()).toContain('Orbit 1.10.0');
  await screen.press('Baixar e instalar (62 MB)');
  expect(updates.accept).toHaveBeenCalled();
  await screen.press('Depois');
  expect(updates.later).toHaveBeenCalled();
});

test('shows how the download is going, and what went wrong', async () => {
  await open({ phase: 'downloading', progress: 0.42 });
  expect(screen.text()).toContain('42%');
  await screen.close();
  const { updates } = await open({ phase: 'failed', problem: 'Deu errado.' });
  expect(screen.text()).toContain('Deu errado.');
  await screen.press('Tentar de novo');
  expect(updates.accept).toHaveBeenCalled();
  await screen.close();
  await open({ phase: 'ready' });
  expect(screen.has('Instalar')).toBe(true);
});

test('stays away when there is nothing to ask', async () => {
  await open({ phase: 'offered', asking: false });
  expect(screen.has('Depois')).toBe(false);
});

test('waits while a call is being answered from its notification', async () => {
  await open({ phase: 'offered' }, { alert: { answering: true } });
  expect(screen.has('Depois')).toBe(false);
  await screen.close();
  await open({ phase: 'offered' }, { alert: { locked: true } });
  expect(screen.has('Depois')).toBe(false);
});

test('"Você" keeps the update at hand', async () => {
  const { updates } = await open({ phase: 'offered', asking: false }, { Screen: YouScreen });
  await screen.press('Atualizar para 1.10.0');
  expect(updates.show).toHaveBeenCalled();
  await screen.close();
  await open({ phase: 'none', version: null }, { Screen: YouScreen });
  expect(screen.text()).not.toContain('Atualizar para');
  await screen.close();
  await open({ phase: 'offered', asking: false }, { Screen: YouScreen, call: { phase: 'connected' } });
  await screen.press('Atualizar para 1.10.0');
  expect(screen.text()).toContain('quando a chamada acabar');
});
