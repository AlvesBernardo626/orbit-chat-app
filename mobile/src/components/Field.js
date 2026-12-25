import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { colors, fonts } from '../theme';

/** A labelled text field; `secret` hides what is typed until asked to show. */
export function Field({ label, value, onChange, secret = false, style, inputRef, ...input }) {
  const [shown, setShown] = useState(false);
  return (
    <View style={style}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.box}>
        <TextInput
          ref={inputRef}
          accessibilityLabel={label}
          value={value}
          onChangeText={onChange}
          secureTextEntry={secret && !shown}
          placeholderTextColor={colors.textSoft}
          selectionColor={colors.lilac}
          cursorColor={colors.lilac}
          autoCapitalize="none"
          autoCorrect={false}
          style={styles.input}
          {...input}
        />
        {secret && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${shown ? 'Ocultar' : 'Mostrar'} ${label.toLowerCase()}`}
            hitSlop={8}
            onPress={() => setShown(!shown)}
            style={styles.toggle}
          >
            <Text style={styles.toggleText}>{shown ? 'Ocultar' : 'Mostrar'}</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  label: { color: colors.textSoft, fontFamily: fonts.strong, fontSize: 14, marginBottom: 6 },
  box: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.line, borderRadius: 12 },
  input: { flex: 1, minHeight: 48, paddingHorizontal: 16, paddingVertical: 10, color: colors.text, fontFamily: fonts.text, fontSize: 16 },
  toggle: { paddingHorizontal: 14, minHeight: 48, justifyContent: 'center' },
  toggleText: { color: colors.lilac, fontFamily: fonts.strong, fontSize: 14 },
});
