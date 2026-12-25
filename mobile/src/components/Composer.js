import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { SEND_ERRORS, previewText, suggestMentions } from '@shared/chatText';
import { useApp } from '../state/AppContext';
import { useStore } from '../state/useStore';
import { colors, fonts } from '../theme';
import { IconButton } from './IconButton';
import { MentionList } from './MentionList';
import { notify } from './Notice';

const MAX_TEXT = 4000;
const ERRORS = {
  ...SEND_ERRORS,
  empty_edit: 'A mensagem não pode ficar vazia',
  edit_failed: 'Não foi possível editar a mensagem',
};

/** Where the cursor went when `before` became `after`, by what stayed the
 * same at the end. Right up until the phone reports the exact place. */
function cursorAfter(before, after) {
  const most = Math.min(before.length, after.length);
  let same = 0;
  while (same < most && before[before.length - 1 - same] === after[after.length - 1 - same]) same += 1;
  return after.length - same;
}

export function Composer({ conversationKey: key, people, isGroup, onSent }) {
  const { composer, account } = useApp();
  useStore(composer);
  const { text, replyTo, editing } = composer.of(key);
  const { me } = useStore(account);
  const scope = { isGroup, myId: me.id };
  const input = useRef(null);
  const moveTo = useRef(null);
  const [cursor, setCursor] = useState(text.length);
  const [ignored, setIgnored] = useState(false); // someone was just picked
  const suggestions = ignored ? null : suggestMentions(text.slice(0, cursor), people, scope);
  const about = editing || replyTo;

  // Choosing what to answer or edit is choosing to write.
  useEffect(() => {
    if (about) input.current?.focus?.();
  }, [about]);

  useEffect(() => {
    if (moveTo.current === null) return;
    input.current?.setSelection?.(moveTo.current, moveTo.current);
    moveTo.current = null;
  }, [text]);

  function write(next) {
    setIgnored(false);
    setCursor(cursorAfter(text, next));
    composer.write(key, next);
  }

  function pick({ label }) {
    const start = `${text.slice(0, suggestions.start)}@${label} `;
    moveTo.current = start.length;
    setCursor(start.length);
    setIgnored(true);
    composer.write(key, start + text.slice(cursor));
  }

  async function submit() {
    if (!editing) onSent();
    try {
      await composer.submit(key, people, scope);
    } catch (err) {
      notify(ERRORS[err.message] || 'Não foi possível enviar a mensagem');
    }
  }

  const author = replyTo && people.find((p) => p.id === replyTo.from);
  const nameOf = () => (replyTo.from === me.id ? 'você mesmo' : (author ? author.username : 'Alguém'));

  return (
    <View>
      {suggestions && <MentionList items={suggestions.items} onPick={pick} />}
      {about && (
        <View style={styles.about}>
          <View style={styles.aboutText}>
            <Text numberOfLines={1} style={styles.aboutTitle}>{editing ? 'Editando mensagem' : `Respondendo a ${nameOf()}`}</Text>
            <Text numberOfLines={1} style={styles.aboutLine}>{previewText(editing ? editing.message : replyTo)}</Text>
          </View>
          <IconButton
            icon="close"
            label={editing ? 'Cancelar edição' : 'Cancelar resposta'}
            color={colors.textSoft}
            onPress={() => (editing ? composer.stopEditing(key) : composer.cancelReply(key))}
          />
        </View>
      )}
      <View style={styles.row}>
        <TextInput
          ref={input}
          accessibilityLabel="Mensagem"
          placeholder="Mensagem"
          placeholderTextColor={colors.textSoft}
          cursorColor={colors.lilac}
          selectionColor={colors.lilac}
          value={text}
          onChangeText={write}
          onSelectionChange={({ nativeEvent }) => setCursor(nativeEvent.selection.end)}
          maxLength={MAX_TEXT}
          multiline
          style={styles.input}
        />
        <IconButton
          icon={editing ? 'check' : 'send'}
          label={editing ? 'Salvar' : 'Enviar'}
          color="#fff"
          disabled={!editing && !text.trim()}
          onPress={submit}
          style={styles.send}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  about: {
    flexDirection: 'row', alignItems: 'center', paddingLeft: 16, paddingRight: 8,
    backgroundColor: colors.raised, borderTopWidth: 1, borderTopColor: colors.line,
  },
  aboutText: { flex: 1, borderLeftWidth: 2, borderLeftColor: colors.lilac, paddingLeft: 10 },
  aboutTitle: { color: colors.lilac, fontFamily: fonts.strong, fontSize: 14 },
  aboutLine: { color: colors.textSoft, fontFamily: fonts.text, fontSize: 14 },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
  input: {
    flex: 1, minHeight: 48, maxHeight: 140, paddingHorizontal: 18, paddingTop: 12, paddingBottom: 12,
    color: colors.text, backgroundColor: colors.raised, borderRadius: 24, fontFamily: fonts.text, fontSize: 16,
  },
  send: { backgroundColor: colors.orbit },
});
