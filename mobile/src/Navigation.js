import { DarkTheme, NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Icon } from './components/Icon';
import { ChatScreen } from './screens/ChatScreen';
import { ConversationsScreen } from './screens/ConversationsScreen';
import { ImageScreen } from './screens/ImageScreen';
import { useApp } from './state/AppContext';
import { useStore } from './state/useStore';
import { colors, fonts } from './theme';

const Tabs = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

const theme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    primary: colors.lilac, background: colors.surface, card: colors.panel, text: colors.text, border: colors.line,
    notification: colors.orbit,
  },
};

const tab = (icon) => ({ tabBarIcon: ({ color }) => <Icon name={icon} color={color} /> });

function Home() {
  const { chat } = useApp();
  const { conversations } = useStore(chat);
  const waiting = Object.values(conversations).filter((c) => c.unread > 0).length;
  return (
    <Tabs.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.lilac,
        tabBarInactiveTintColor: colors.textSoft,
        tabBarLabelStyle: { fontFamily: fonts.strong, fontSize: 12 },
        tabBarBadgeStyle: { backgroundColor: colors.orbit, color: '#fff' },
        tabBarHideOnKeyboard: true,
      }}
    >
      <Tabs.Screen name="Conversas" component={ConversationsScreen} options={{ ...tab('chat'), tabBarBadge: waiting || undefined }} />
    </Tabs.Navigator>
  );
}

export function Navigation() {
  return (
    <NavigationContainer theme={theme}>
      <Stack.Navigator screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.surface } }}>
        <Stack.Screen name="Inicio" component={Home} />
        <Stack.Screen name="Chat" component={ChatScreen} />
        <Stack.Screen name="Imagem" component={ImageScreen} options={{ animation: 'fade' }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
