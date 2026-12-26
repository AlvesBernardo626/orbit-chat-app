import { Modal } from 'react-native';
import { IncomingCall } from '../src/components/IncomingCall';
import { LockedCover } from '../src/components/LockedCover';
import { createFakeApp, ME, person } from './helpers/app';
import { show } from './helpers/screen';

const bia = person('bia');
const one = (user) => ({ id: user.id, user, muted: false, sharing: false });
const TALKING = {
  kind: 'direct', phase: 'connected', entity: bia, connectedAt: Date.now(), people: [one(ME), one(bia)],
  screens: [{ id: 'bia', user: bia, url: 'x' }],
};

let screen;
afterEach(async () => { await screen.close(); });

async function open(options) {
  const app = createFakeApp({ friends: [bia], ...options });
  screen = await show(app.wrap(<LockedCover />));
  return app;
}

test('covers nothing while the phone is unlocked', async () => {
  await open();
  expect(screen.root.findAllByType(Modal)).toHaveLength(0);
});

test('while answering it says so, and offers to unlock', async () => {
  const { alerts } = await open({ alert: { locked: true, answering: true } });
  expect(screen.text()).toContain('Conectando à chamada...');
  await screen.press('Desbloquear');
  expect(alerts.askUnlock).toHaveBeenCalled();
});

test('tells Android once it covers everything', async () => {
  const { alerts } = await open({ alert: { locked: true } });
  expect(alerts.covered).not.toHaveBeenCalled();
  await screen.act(() => screen.root.findByType(Modal).props.onShow());
  expect(alerts.covered).toHaveBeenCalled();
});

test('a locked phone shows nothing but the call', async () => {
  const { calls } = await open({ alert: { locked: true }, call: TALKING });
  expect(screen.text()).toContain('bia');
  expect(screen.has('Sair da chamada')).toBe(true);
  for (const elsewhere of ['Voltar', 'Adicionar pessoas', 'Ver a tela de bia inteira', 'Transmitir a tela']) {
    expect([elsewhere, screen.has(elsewhere)]).toEqual([elsewhere, false]);
  }
  await screen.press('Silenciar microfone');
  expect(calls.toggleMic).toHaveBeenCalled();
  expect(screen.has('Desbloquear')).toBe(true);
});

test('everything is back once unlocked', async () => {
  const { alerts } = await open({ alert: { locked: true }, call: TALKING });
  await screen.act(() => alerts.set({ ...alerts.get(), locked: false }));
  expect(screen.root.findAllByType(Modal)).toHaveLength(0);
});

test('a call already being answered does not ask again', async () => {
  const app = createFakeApp({ friends: [bia], alert: { answering: true }, call: { kind: 'direct', phase: 'ringing', entity: bia } });
  screen = await show(app.wrap(<IncomingCall />));
  expect(screen.has('Atender')).toBe(false);
  await screen.act(() => app.alerts.set({ ...app.alerts.get(), answering: false })); // it could not be
  expect(screen.has('Atender')).toBe(true);
});
