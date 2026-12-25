import { IncomingCall } from '../src/components/IncomingCall';
import { notify } from '../src/components/Notice';
import { createFakeApp, person } from './helpers/app';
import { show } from './helpers/screen';

let screen;
let app;
let onAnswered;
const bia = person('bia');
const RINGING = { kind: 'direct', phase: 'ringing', entity: bia, people: [] };

async function open(call) {
  app = createFakeApp({ friends: [bia], call });
  onAnswered = jest.fn();
  screen = await show(app.wrap(<IncomingCall onAnswered={onAnswered} />));
}
afterEach(() => screen.close());

test('an incoming call covers the screen and can be answered or declined', async () => {
  await open();
  expect(screen.has('Atender')).toBe(false);
  await screen.act(() => app.callIs(RINGING));
  expect(screen.text()).toContain('bia');
  expect(screen.text()).toContain('Chamada de voz');
  await screen.press('Atender');
  expect(app.calls.accept).toHaveBeenCalled();
  expect(onAnswered).toHaveBeenCalledTimes(1);
  await screen.press('Recusar');
  expect(app.calls.decline).toHaveBeenCalled();
  await screen.act(() => app.callIs({ phase: 'idle', entity: null }));
  expect(screen.has('Atender')).toBe(false);
});

test('not being able to answer stays there and says why', async () => {
  await open(RINGING);
  app.calls.accept.mockImplementation(async () => { notify('O Orbit precisa do microfone para a chamada'); return false; });
  await screen.press('Atender');
  expect(onAnswered).not.toHaveBeenCalled();
  expect(screen.text()).toContain('O Orbit precisa do microfone para a chamada');
  expect(screen.has('Atender')).toBe(true);
});

test('a group says who started the call', async () => {
  await open({ kind: 'group', phase: 'ringing', entity: { id: 'g1', name: 'turma', members: [] }, from: bia, people: [] });
  expect(screen.text()).toContain('turma');
  expect(screen.text()).toContain('bia iniciou uma chamada em grupo');
});
