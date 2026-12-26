// What a tap on a notification opens, among real routes.
jest.unmock('@react-navigation/native');
import { Text } from 'react-native';
import { createNavigationContainerRef, createNavigatorFactory, NavigationContainer, StackRouter, useNavigationBuilder } from '@react-navigation/native';
import { OpenedFromAlert } from '../src/components/OpenedFromAlert';
import { createFakeApp, person } from './helpers/app';
import { show } from './helpers/screen';

function Stack({ children, screenOptions }) {
  const { state, descriptors, NavigationContent } = useNavigationBuilder(StackRouter, { children, screenOptions });
  return <NavigationContent>{state.routes.map((route) => <Text key={route.key}>{descriptors[route.key].render()}</Text>)}</NavigationContent>;
}
const { Navigator, Screen } = createNavigatorFactory(Stack)();
const Blank = () => null;
const bia = person('bia');

let screen;
afterEach(async () => { await screen.close(); });

async function open({ alert, call } = {}) {
  const app = createFakeApp({ friends: [bia], alert, call });
  const container = createNavigationContainerRef();
  screen = await show(app.wrap(
    <>
      <NavigationContainer ref={container}>
        <Navigator>
          {['Inicio', 'Chat', 'Chamada', 'Pessoa'].map((name) => <Screen key={name} name={name} component={Blank} />)}
        </Navigator>
      </NavigationContainer>
      <OpenedFromAlert container={container} />
    </>,
  ));
  return {
    app, container,
    alertIs: (patch) => screen.act(() => app.alerts.set({ ...app.alerts.get(), ...patch })),
    routes: () => container.getRootState().routes.map((r) => (r.params?.key ? `${r.name} ${r.params.key}` : r.name)),
  };
}

test('opening the app opens the conversation', async () => {
  const { routes, app } = await open({ alert: { show: 'dm:bia' } });
  expect(routes()).toEqual(['Inicio', 'Chat dm:bia']);
  expect(app.alerts.get().show).toBe(null);
});

test('the conversation takes the place of what was open', async () => {
  const { routes, container, alertIs } = await open();
  await screen.act(() => { container.navigate('Chat', { key: 'group:g1' }); });
  await screen.act(() => { container.navigate('Pessoa'); });
  await alertIs({ show: 'dm:bia' });
  expect(routes()).toEqual(['Inicio', 'Chat dm:bia']);
});

test('a conversation that no longer exists leaves the list open', async () => {
  const { routes, app } = await open({ alert: { show: 'group:gone' } });
  expect(routes()).toEqual(['Inicio']);
  expect(app.alerts.get().show).toBe(null);
});

test('an answered call shows its screen, once unlocked', async () => {
  const { routes, alertIs } = await open({ alert: { show: 'call', locked: true }, call: { phase: 'connected' } });
  expect(routes()).toEqual(['Inicio']);
  await alertIs({ locked: false });
  expect(routes()).toEqual(['Inicio', 'Chamada']);
});

test('a call that ended before being shown opens nothing', async () => {
  const { routes, app } = await open({ alert: { show: 'call' } });
  expect(routes()).toEqual(['Inicio']);
  expect(app.alerts.get().show).toBe(null);
});
