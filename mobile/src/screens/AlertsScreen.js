import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '../components/Button';
import { Header } from '../components/Header';
import { Icon } from '../components/Icon';
import { useApp } from '../state/AppContext';
import { useMissing } from '../state/useMissing';
import { colors, fonts } from '../theme';

const ITEMS = {
  notifications: {
    title: 'As notificações estão desligadas',
    text: 'Sem elas, o Orbit não avisa de chamadas nem de mensagens quando está fechado.',
    action: 'Permitir notificações',
  },
  calls: {
    title: 'O aviso de chamadas está desligado',
    text: 'Deixe "Chamadas recebidas" ligado e com som, senão o celular não toca.',
    action: 'Ligar o aviso de chamadas',
  },
  messages: {
    title: 'O aviso de mensagens está desligado',
    text: 'As chamadas tocam, mas ninguém avisa quando você recebe uma mensagem.',
    action: 'Ligar o aviso de mensagens',
  },
  fullScreen: {
    title: 'A chamada não acende a tela',
    text: 'Com esta permissão, ela aparece na tela inteira mesmo com o celular bloqueado.',
    action: 'Permitir tela cheia',
  },
  battery: {
    title: 'A economia de bateria pode atrasar as chamadas',
    text: 'Permita que o Orbit funcione em segundo plano para elas tocarem na hora.',
    action: 'Permitir em segundo plano',
  },
};

// These close apps by themselves, beyond what Android does.
const MAKERS = {
  samsung: 'Neste Samsung, abra também Configurações > Bateria > Limites de uso em segundo plano e ponha o Orbit em "Apps que nunca são suspensos".',
  xiaomi: 'Neste celular, ligue também "Início automático" na página do Orbit, em Configurações > Apps.',
  motorola: 'Neste Motorola, confira também em Configurações > Apps > Orbit > Bateria se está marcado "Sem restrições".',
};
MAKERS.redmi = MAKERS.xiaomi;
MAKERS.poco = MAKERS.xiaomi;

const makerText = () => MAKERS[(Platform.constants.Manufacturer || '').toLowerCase()];

/** What still has to be allowed for calls to ring with the app closed. */
export function AlertsScreen({ navigation }) {
  const missing = useMissing();
  return (
    <SafeAreaView style={styles.screen}>
      <Header title="Receber chamadas" onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={styles.content}>
        {missing && <Findings missing={missing} />}
      </ScrollView>
    </SafeAreaView>
  );
}

function Findings({ missing }) {
  const { alerts } = useApp();
  if (missing.includes('google')) {
    return (
      <Card title="Este celular não recebe avisos com o Orbit fechado">
        Eles chegam pelo Google Play, que não funciona aqui. Este celular só recebe chamadas com o Orbit aberto.
      </Card>
    );
  }
  if (!missing.length) {
    return (
      <View style={styles.fine}>
        <Icon name="check" size={40} color={colors.ok} />
        <Text style={styles.title}>Tudo certo para receber chamadas</Text>
        <Text style={[styles.text, styles.middle]}>O celular toca e mostra suas mensagens mesmo com o Orbit fechado.</Text>
      </View>
    );
  }
  return missing.filter((name) => ITEMS[name]).map((name) => {
    const { title, text, action } = ITEMS[name];
    const more = name === 'battery' && makerText();
    return (
      <Card key={name} title={title} action={action} onPress={() => alerts.openSetting(name)}>
        {more ? `${text} ${more}` : text}
      </Card>
    );
  });
}

function Card({ title, children, action, onPress }) {
  return (
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.title}>{title}</Text>
      <Text style={styles.text}>{children}</Text>
      {action && <Button label={action} onPress={onPress} />}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  content: { padding: 16, gap: 16, flexGrow: 1 },
  card: { gap: 12, padding: 16, borderRadius: 16, backgroundColor: colors.raised },
  fine: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  title: { color: colors.text, fontFamily: fonts.strong, fontSize: 17 },
  text: { color: colors.textSoft, fontFamily: fonts.text, fontSize: 16 },
  middle: { textAlign: 'center' },
});
