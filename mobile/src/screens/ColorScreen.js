import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '../components/Button';
import { Field } from '../components/Field';
import { FormScreen } from '../components/FormScreen';
import { Header } from '../components/Header';
import { notify } from '../components/Notice';
import { PersonCard } from '../components/PersonCard';
import { useApp } from '../state/AppContext';
import { useStore } from '../state/useStore';
import { useSubmit } from '../state/useSubmit';
import { colors } from '../theme';

const TONES = [
  ['Roxo', '#5b21b6'], ['Azul', '#1e40af'], ['Azul-claro', '#0369a1'], ['Verde-água', '#0e7c86'],
  ['Verde', '#166534'], ['Oliva', '#4d5a1a'], ['Mostarda', '#a16207'], ['Laranja', '#c2410c'],
  ['Vermelho', '#991b1b'], ['Rosa', '#be185d'], ['Marrom', '#6b4226'], ['Grafite', '#3f3f46'],
];
const CODE = /^#?([0-9a-f]{6})$/i;

export function ColorScreen({ navigation }) {
  const { account } = useApp();
  const { me } = useStore(account);
  const saved = me.profileColor || null;
  const [written, setWritten] = useState(saved || '');
  const match = written.trim().match(CODE);
  const color = match ? `#${match[1].toLowerCase()}` : null;
  const wrong = written.trim().length > 0 && !color;

  const { busy, error, submit } = useSubmit(async () => {
    await account.saveProfile({ profileColor: color });
    notify('Cor atualizada');
  }, { other: 'Não foi possível salvar a cor do perfil' });

  return (
    <SafeAreaView style={styles.screen}>
      <Header title="Cor do perfil" onBack={() => navigation.goBack()} />
      <FormScreen error={wrong ? 'Use um código como #7c3aed' : error}>
        <PersonCard person={{ ...me, profileColor: color }} />
        <View style={styles.tones}>
          {TONES.map(([name, tone]) => (
            <Pressable
              key={tone}
              accessibilityRole="radio"
              accessibilityLabel={name}
              accessibilityState={{ selected: color === tone }}
              onPress={() => setWritten(tone)}
              style={[styles.tone, { backgroundColor: tone }, color === tone && styles.chosen]}
            />
          ))}
        </View>
        <Field label="Código da cor" value={written} onChange={setWritten} maxLength={7} placeholder="#7c3aed" autoComplete="off" />
        <Button kind="quiet" label="Sem cor" onPress={() => setWritten('')} />
        <Button label="Salvar" onPress={submit} busy={busy} disabled={wrong || color === saved} />
      </FormScreen>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  tones: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10 },
  tone: { width: 48, height: 48, borderRadius: 24, borderWidth: 3, borderColor: 'transparent' },
  chosen: { borderColor: colors.text },
});
