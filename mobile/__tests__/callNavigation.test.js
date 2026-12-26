// The call screen among real routes: what jest.setup.js replaces is real here.
jest.unmock('@react-navigation/native');
import { Text } from 'react-native';
import { createNavigationContainerRef, createNavigatorFactory, NavigationContainer, StackRouter, useNavigationBuilder } from '@react-navigation/native';
import { CallScreen } from '../src/screens/CallScreen';
import { openCall } from '../src/state/openCall';
import { createFakeApp, ME, person } from './helpers/app';
import { show } from './helpers/screen';

// Every route stays mounted, as in the native stack.
function Stack({ children, screenOptions }) {
  const { state, descriptors, NavigationContent } = useNavigationBuilder(StackRouter, { children, screenOptions });
  return <NavigationContent>{state.routes.map((route) => <Text key={route.key}>{descriptors[route.key].render()}</Text>)}</NavigationContent>;
}
const { Navigator, Screen } = createNavigatorFactory(Stack)();
const Blank = () => null;
const bia = person('bia');
const one = (user) => ({ id: user.id, user, muted: false, sharing: false });

let screen;
afterEach(async () => { await screen.close(); });

async function open() {
  const app = createFakeApp({
    friends: [bia],
    call: { kind: 'direct', phase: 'connected', entity: bia, connectedAt: Date.now(), people: [one(ME), one(bia)] },
  });
  const container = createNavigationContainerRef();
  screen = await show(app.wrap(
    <NavigationContainer ref={container}>
      <Navigator>
        <Screen name="Inicio" component={Blank} />
        <Screen name="Chat" component={Blank} />
        <Screen name="Chamada" component={CallScreen} />
        <Screen name="NovoGrupo" component={Blank} />
      </Navigator>
    </NavigationContainer>,
  ));
  const go = (name) => screen.act(() => container.navigate(name));
  await go('Chat');
  await screen.act(() => openCall(container));
  return { app, container, go, routes: () => container.getRootState().routes.map((r) => r.name) };
}
const hangUp = (app) => screen.act(() => app.callIs({ phase: 'idle', kind: null, entity: null, people: [] }));

test('a call that ends closes its own screen, not the one over it', async () => {
  const { app, go, routes } = await open();
  await go('NovoGrupo');
  await hangUp(app);
  expect(routes()).toEqual(['Inicio', 'Chat', 'NovoGrupo']);
});

test('a call that ends in front goes back to where it was', async () => {
  const { app, routes } = await open();
  await hangUp(app);
  expect(routes()).toEqual(['Inicio', 'Chat']);
});

test('the call bar goes back to the call screen that is already there', async () => {
  const { container, go, routes } = await open();
  await go('NovoGrupo');
  await screen.act(() => openCall(container));
  expect(routes()).toEqual(['Inicio', 'Chat', 'Chamada']);
});
