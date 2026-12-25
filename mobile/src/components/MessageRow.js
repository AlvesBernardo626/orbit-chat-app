import { memo } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { dayLabel, mentionsMe, previewText, splitRichText } from '@shared/chatText';
import { formatTime } from '@shared/labels';
import { colors, fonts } from '../theme';
import { Attachments } from './Attachments';
import { Avatar } from './Avatar';
import { Icon } from './Icon';
import { notify } from './Notice';

const PHOTO = 40;

const openLink = (url) => Linking.openURL(url).catch(() => notify('Não foi possível abrir o link'));

const sendingText = (progress) => {
  if (!progress) return 'Enviando...';
  const which = progress.of > 1 ? ` ${progress.number} de ${progress.of}` : '';
  return `Enviando${which}... ${progress.percent}%`;
};

/** One message; `first` shows who wrote it, `newDay` the date above it. */
export const MessageRow = memo(function MessageRow({ message, author, first, newDay, people, isGroup, myId, sending, onHold, onOpenImage }) {
  const name = author ? author.username : 'Alguém';
  const mine = message.from === myId;
  return (
    <View>
      {newDay && <Text style={styles.day}>{dayLabel(message.createdAt)}</Text>}
      <Pressable
        accessibilityLabel={`${name}: ${previewText(message)}`}
        accessibilityHint={onHold ? 'Segure para ver as opções' : undefined}
        onLongPress={onHold && (() => onHold(message))}
        style={({ pressed }) => [
          styles.row, first && styles.first, mentionsMe(message, myId) && styles.mentionsMe, pressed && onHold && styles.pressed,
        ]}
      >
        <View style={styles.side}>{first && <Avatar entity={author} size={PHOTO} />}</View>
        <View style={styles.body}>
          {first && (
            <View style={styles.meta}>
              <Text numberOfLines={1} style={[styles.author, mine && styles.authorMe]}>{name}</Text>
              <Text style={styles.time}>{formatTime(message.createdAt)}</Text>
            </View>
          )}
          {message.replyTo && <Quote replyTo={message.replyTo} people={people} />}
          {!!message.text && (
            <Text style={[styles.text, sending && styles.sending]}>
              {splitRichText(message.text, people, { isGroup, myId }).map((part, i) => <Part key={i} part={part} />)}
              {message.editedAt && <Text style={styles.edited}> (editada)</Text>}
            </Text>
          )}
          {message.attachments && message.attachments.length > 0 && (
            <Attachments files={message.attachments} onOpenImage={onOpenImage} onLongPress={onHold && (() => onHold(message))} />
          )}
          {!message.text && message.editedAt && <Text style={[styles.time, styles.edited]}>(editada)</Text>}
          {sending && (
            <View style={styles.status}>
              <Icon name="clock" size={14} color={colors.textSoft} />
              <Text style={styles.time}>{sendingText(message.progress)}</Text>
            </View>
          )}
        </View>
      </Pressable>
    </View>
  );
});

function Part({ part }) {
  if (part.kind === 'mention') return <Text style={[styles.mention, part.me && styles.mentionMe]}>{part.text}</Text>;
  if (part.kind === 'link') {
    return (
      <Text
        accessibilityRole="link"
        accessibilityLabel={`Abrir ${part.text}`}
        onPress={() => openLink(part.text)}
        style={styles.link}
      >
        {part.text}
      </Text>
    );
  }
  return part.text;
}

function Quote({ replyTo, people }) {
  const author = people.find((p) => p.id === replyTo.from);
  return (
    <View style={styles.quote}>
      <Text numberOfLines={1} style={styles.quoteText}>
        <Text style={styles.quoteAuthor}>{author ? author.username : 'Alguém'}</Text>
        {`  ${replyTo.text || (replyTo.attachmentCount ? 'Anexo' : 'Mensagem')}`}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  day: { color: colors.textSoft, fontFamily: fonts.strong, fontSize: 13, textAlign: 'center', paddingTop: 20, paddingBottom: 8 },
  row: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingVertical: 2 },
  first: { paddingTop: 10 },
  pressed: { backgroundColor: colors.raised },
  mentionsMe: { backgroundColor: colors.orbitSoft },
  side: { width: PHOTO },
  body: { flex: 1 },
  meta: { flexDirection: 'row', alignItems: 'baseline', gap: 10, marginBottom: 2 },
  author: { flexShrink: 1, color: colors.text, fontFamily: fonts.strong, fontSize: 16 },
  authorMe: { color: colors.lilac },
  time: { color: colors.textSoft, fontFamily: fonts.text, fontSize: 13 },
  text: { color: '#dcd9e8', fontFamily: fonts.text, fontSize: 16, lineHeight: 23 },
  sending: { opacity: 0.6 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  edited: { color: colors.textSoft, fontSize: 13 },
  link: { color: colors.lilac, textDecorationLine: 'underline' },
  mention: { color: colors.lilac, backgroundColor: colors.orbitSoft, fontFamily: fonts.strong },
  mentionMe: { color: colors.text, backgroundColor: 'rgba(167, 139, 250, 0.28)' },
  quote: { borderLeftWidth: 2, borderLeftColor: colors.lilac, paddingLeft: 10, paddingVertical: 2, marginVertical: 4 },
  quoteText: { color: colors.textSoft, fontFamily: fonts.text, fontSize: 14 },
  quoteAuthor: { color: colors.lilac, fontFamily: fonts.strong },
});
