import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { availabilityLabel } from '@shared/labels';
import { ConnectionBar } from '../components/ConnectionBar';
import { Icon } from '../components/Icon';
import { notify } from '../components/Notice';
import { PersonCard } from '../components/PersonCard';
import { ScreenTitle } from '../components/ScreenTitle';
import { choosePhoto } from '../components/choosePhoto';
import { confirm } from '../components/confirm';
import { useApp } from '../state/AppContext';
import { useMissing } from '../state/useMissing';
import { useStore } from '../state/useStore';
import { colors, fonts } from '../theme';

const STATUSES = [
  { status: 'online', color: colors.ok, about: 'Pronto pra conversar' },
  { status: 'away', color: colors.away, about: 'Longe do celular' },
  { status: 'dnd', color: colors.danger, about: 'Sem avisos de mensagem. Chamadas ainda tocam' },
  { status: 'invisible', color: colors.textSoft, about: 'Aparece offline para todos' },
];

export function YouScreen({ navigation }) {
  const { account, session, calls, updates } = useApp();
  const { me } = useStore(account);
  const missing = useMissing();
  const update = useStore(updates);
  if (!me) return null;

  const setStatus = (status) => account.setStatus(status).catch(() => notify('Não foi possível atualizar o status'));

  async function changePhoto(slot, done, failed) {
    const photo = await choosePhoto(slot);
    if (!photo) return;
    try {
      await account.saveProfile({ [slot]: photo });
      notify(done);
    } catch {
      notify(failed);
    }
  }

  const signOut = () => confirm({
    title: 'Sair da conta',
    text: 'Para entrar de novo neste celular você vai precisar da sua senha.',
    action: 'Sair',
    onConfirm: session.logout,
  });

  function showUpdate() {
    updates.show();
    if (calls.get().phase !== 'idle') notify('A atualização aparece quando a chamada acabar');
  }

  const rows = [
    update.phase !== 'none' && { icon: 'download', label: `Atualizar para ${update.version}`, onPress: showUpdate },
    {
      icon: 'phone', label: 'Receber chamadas', attention: missing?.length ? 'falta permitir algo' : null,
      onPress: () => navigation.navigate('ReceberChamadas'),
    },
    { icon: 'edit', label: 'Nome, número e mensagem', onPress: () => navigation.navigate('EditarPerfil') },
    { icon: 'image', label: 'Trocar foto', onPress: () => changePhoto('avatar', 'Foto atualizada', 'Não foi possível atualizar a foto') },
    { icon: 'image', label: 'Trocar capa', onPress: () => changePhoto('banner', 'Capa atualizada', 'Não foi possível atualizar a capa') },
    { icon: 'color', label: 'Cor do perfil', onPress: () => navigation.navigate('Cor') },
    { icon: 'key', label: 'Código de recuperação', onPress: () => navigation.navigate('NovoCodigo') },
    __DEV__ && { icon: 'check', label: 'Diagnóstico', onPress: () => navigation.navigate('Diagnostico') },
    { icon: 'exit', label: 'Sair da conta', onPress: signOut, danger: true },
  ].filter(Boolean);

  return (
    <SafeAreaView edges={['top']} style={styles.screen}>
      <ScreenTitle title="Você" />
      <ConnectionBar />
      <ScrollView contentContainerStyle={styles.content}>
        <PersonCard person={me} />

        <Text accessibilityRole="header" style={styles.section}>Status</Text>
        <View style={styles.group}>
          {STATUSES.map(({ status, color, about }) => {
            const selected = me.status === status;
            return (
              <Pressable
                key={status}
                accessibilityRole="radio"
                accessibilityLabel={availabilityLabel(status)}
                accessibilityHint={about}
                accessibilityState={{ selected }}
                onPress={() => setStatus(status)}
                style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              >
                <View style={[styles.dot, { backgroundColor: color }]} />
                <View style={styles.info}>
                  <Text style={styles.label}>{availabilityLabel(status)}</Text>
                  <Text style={styles.about}>{about}</Text>
                </View>
                {selected && <Icon name="check" color={colors.lilac} />}
              </Pressable>
            );
          })}
        </View>

        <Text accessibilityRole="header" style={styles.section}>Perfil e conta</Text>
        <View style={styles.group}>
          {rows.map(({ icon, label, onPress, danger, attention }) => (
            <Pressable
              key={label}
              accessibilityRole="button"
              accessibilityLabel={attention ? `${label}, ${attention}` : label}
              onPress={onPress}
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}
            >
              <Icon name={icon} size={22} color={danger ? colors.dangerText : colors.textSoft} />
              <Text style={[styles.label, styles.info, danger && styles.danger]}>{label}</Text>
              {attention && <View style={[styles.dot, styles.attention]} />}
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  content: { paddingHorizontal: 16, paddingBottom: 24 },
  section: { color: colors.textSoft, fontFamily: fonts.strong, fontSize: 14, paddingHorizontal: 4, paddingTop: 24, paddingBottom: 8 },
  group: { backgroundColor: colors.raised, borderRadius: 16, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 56, paddingHorizontal: 16, paddingVertical: 8 },
  pressed: { backgroundColor: colors.pressed },
  dot: { width: 14, height: 14, borderRadius: 7, marginHorizontal: 4 },
  attention: { backgroundColor: colors.away },
  info: { flex: 1 },
  label: { color: colors.text, fontFamily: fonts.text, fontSize: 16 },
  about: { color: colors.textSoft, fontFamily: fonts.text, fontSize: 14 },
  danger: { color: colors.dangerText },
});
