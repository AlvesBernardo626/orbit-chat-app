import { AppRegistry } from 'react-native';
import App from './App';
import { name as appName } from './app.json';

// Lasts as long as the call: OrbitCalls.kt starts and ends it.
AppRegistry.registerHeadlessTask('OrbitCall', () => () => new Promise(() => {}));
AppRegistry.registerComponent(appName, () => App);
