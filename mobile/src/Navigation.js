import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DarkTheme, NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Icon } from './components/Icon';
import { AddFriendScreen } from './screens/AddFriendScreen';
import { ChatScreen } from './screens/ChatScreen';
import { ColorScreen } from './screens/ColorScreen';
import { ConversationsScreen } from './screens/ConversationsScreen';
import { DiagnosticsScreen } from './screens/DiagnosticsScreen';
import { EditProfileScreen } from './screens/EditProfileScreen';
import { FriendsScreen } from './screens/FriendsScreen';
import { GroupScreen } from './screens/GroupScreen';
import { ImageScreen } from './screens/ImageScreen';
import { NewCodeScreen } from './screens/NewCodeScreen';
import { NewGroupScreen } from './screens/NewGroupScreen';
import { PersonScreen } from './screens/PersonScreen';
import { YouScreen } from './screens/YouScreen';
import { useApp } from './state/AppContext';
import { tabBadges } from './state/conversations';
import { useStore } from './state/useStore';
import { colors, fonts, tabBarHeight } from './theme';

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
  const { chat, account } = useApp();
  const { fontScale } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  const badges = tabBadges(useStore(account), useStore(chat).conversations);
  return (
    <Tabs.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.lilac,
        tabBarInactiveTintColor: colors.textSoft,
        tabBarLabelStyle: { fontFamily: fonts.strong, fontSize: 12 },
        tabBarBadgeStyle: { backgroundColor: colors.orbit, color: '#fff' },
        tabBarHideOnKeyboard: true,
        tabBarStyle: { height: tabBarHeight(bottom, fontScale) },
      }}
    >
      <Tabs.Screen name="Conversas" component={ConversationsScreen} options={{ ...tab('chat'), tabBarBadge: badges.conversations }} />
      <Tabs.Screen name="Amigos" component={FriendsScreen} options={{ ...tab('people'), tabBarBadge: badges.friends }} />
      <Tabs.Screen name="Você" component={YouScreen} options={tab('person')} />
    </Tabs.Navigator>
  );
}

export function Navigation() {
  return (
    <NavigationContainer theme={theme}>
      <Stack.Navigator screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.surface } }}>
        <Stack.Screen name="Inicio" component={Home} />
        <Stack.Screen name="Chat" component={ChatScreen} />
        <Stack.Screen name="AdicionarAmigo" component={AddFriendScreen} />
        <Stack.Screen name="Pessoa" component={PersonScreen} />
        <Stack.Screen name="NovoGrupo" component={NewGroupScreen} />
        <Stack.Screen name="Grupo" component={GroupScreen} />
        <Stack.Screen name="EditarPerfil" component={EditProfileScreen} />
        <Stack.Screen name="Cor" component={ColorScreen} />
        <Stack.Screen name="NovoCodigo" component={NewCodeScreen} />
        {__DEV__ && <Stack.Screen name="Diagnostico" component={DiagnosticsScreen} options={{ headerShown: true, title: 'Diagnóstico' }} />}
        <Stack.Screen name="Imagem" component={ImageScreen} options={{ animation: 'fade' }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
