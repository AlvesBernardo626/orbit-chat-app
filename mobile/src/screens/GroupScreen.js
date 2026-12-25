import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Avatar } from '../components/Avatar';
import { Button } from '../components/Button';
import { Field } from '../components/Field';
import { FormScreen } from '../components/FormScreen';
import { Header } from '../components/Header';
import { notify } from '../components/Notice';
import { PeoplePicker } from '../components/PeoplePicker';
import { choosePhoto } from '../components/choosePhoto';
import { confirm } from '../components/confirm';
import { useApp } from '../state/AppContext';
import { MAX_GROUP_MEMBERS, useChoice } from '../state/useChoice';
import { useStore } from '../state/useStore';
import { useSubmit } from '../state/useSubmit';
import { colors, fonts } from '../theme';

export function GroupScreen({ navigation, route }) {
  const { account } = useApp();
  const group = useStore(account).groups.find((g) => g.id === route.params.id);
  // Its conversation, right below this screen, says it is gone and closes both.
  return group ? <Group group={group} navigation={navigation} /> : null;
}

function Group({ group, navigation }) {
  const { account } = useApp();
  const { me, friends } = useStore(account);
  const [name, setName] = useState(group.name);
  const [icon, setIcon] = useState(null);
  const room = MAX_GROUP_MEMBERS - group.members.length;
  const { chosen, toggle, clear } = useChoice(room);
  const addable = friends.filter((f) => !group.members.some((m) => m.id === f.id));
  const changed = name.trim() !== group.name || !!icon || chosen.length > 0;

  const { busy, error, submit } = useSubmit(async () => {
    await account.updateGroup(group.id, { name: name.trim(), icon: icon || undefined, memberIds: chosen });
    setName(name.trim());
    setIcon(null);
    clear();
    notify('Grupo atualizado');
  }, { other: 'Não foi possível atualizar o grupo' });

  async function changeIcon() {
    const picked = await choosePhoto('avatar');
    if (picked) setIcon(picked);
  }

  const remove = () => confirm({
    title: 'Excluir grupo',
    text: `Excluir "${group.name}" para sempre? Isso apaga o grupo e todas as mensagens dele para todo mundo.`,
    action: 'Excluir',
    onConfirm: () => account.deleteGroup(group.id).catch((err) => notify(
      err.message === 'forbidden' ? 'Só quem criou o grupo pode excluí-lo' : 'Não foi possível excluir o grupo',
    )),
  });

  return (
    <SafeAreaView style={styles.screen}>
      <Header title={group.name} onBack={() => navigation.goBack()} />
      <FormScreen error={error}>
        <View style={styles.photo}>
          <Avatar entity={{ name: group.name, icon: icon || group.icon }} size={96} />
          <Button kind="link" label="Trocar foto do grupo" onPress={changeIcon} />
        </View>
        <Field label="Nome do grupo" value={name} onChange={setName} maxLength={40} autoCapitalize="sentences" />

        <Text style={styles.label}>Participantes</Text>
        <View>
          {group.members.map((m) => (
            <Pressable
              key={m.id}
              accessibilityRole="button"
              accessibilityLabel={`Ver ${m.username}`}
              disabled={m.id === me.id}
              onPress={() => navigation.navigate('Pessoa', { id: m.id })}
              style={({ pressed }) => [styles.member, pressed && styles.pressed]}
            >
              <Avatar entity={m} size={40} showStatus />
              <Text numberOfLines={1} style={styles.name}>
                {m.username}{m.id === me.id ? ' (você)' : ''}
              </Text>
              {m.id === group.createdBy && <Text style={styles.creator}>criou o grupo</Text>}
            </Pressable>
          ))}
        </View>

        {room > 0 && addable.length > 0 && <Text style={styles.label}>Adicionar amigos</Text>}
        {room > 0 && <PeoplePicker people={addable} chosen={chosen} onToggle={toggle} />}
        {room <= 0 && <Text style={styles.creator}>Este grupo já está no limite de {MAX_GROUP_MEMBERS} pessoas.</Text>}

        <Button label="Salvar" onPress={submit} busy={busy} disabled={!changed || !name.trim()} />
        {group.createdBy === me.id && <Button kind="danger" label="Excluir grupo" onPress={remove} />}
      </FormScreen>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  photo: { alignItems: 'center', gap: 4 },
  label: { color: colors.textSoft, fontFamily: fonts.strong, fontSize: 14, marginBottom: -8 },
  member: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 56, paddingHorizontal: 8, borderRadius: 12 },
  pressed: { backgroundColor: colors.raised },
  name: { flex: 1, color: colors.text, fontFamily: fonts.text, fontSize: 16 },
  creator: { color: colors.textSoft, fontFamily: fonts.text, fontSize: 14 },
});
