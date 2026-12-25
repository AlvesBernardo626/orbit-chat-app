import { Image, StyleSheet, Text, View } from 'react-native';
import { availabilityLabel, formatJoinDate } from '@shared/labels';
import { colors, fonts } from '../theme';
import { Avatar, photoUri } from './Avatar';

/** Whether dark letters read better than light ones over a color. */
function isLight(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return (r * 299 + g * 587 + b * 114) / 1000 > 150;
}

/** How someone presents themselves: cover, photo, color, status, message. */
export function PersonCard({ person }) {
  const color = person.profileColor || colors.raised;
  const text = { color: isLight(color) ? colors.void : colors.text };
  const cover = photoUri(person.banner);
  return (
    <View style={[styles.card, { backgroundColor: color }]}>
      {cover ? <Image source={{ uri: cover }} style={styles.cover} /> : <View style={[styles.cover, styles.plain]} />}
      <View style={[styles.photo, { backgroundColor: color }]}>
        <Avatar entity={person} size={88} showStatus behind={color} />
      </View>
      <View style={styles.body}>
        <Text style={[styles.name, text]}>{person.username}<Text style={styles.tag}>#{person.tag}</Text></Text>
        <Text style={[styles.line, text]}>{availabilityLabel(person.status)}</Text>
        {!!person.statusMessage && <Text style={[styles.message, text]}>{person.statusMessage}</Text>}
        <Text style={[styles.since, text]}>No Orbit desde {formatJoinDate(person.createdAt)}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 20, overflow: 'hidden' },
  cover: { width: '100%', height: 130 },
  plain: { backgroundColor: colors.orbit, experimental_backgroundImage: 'linear-gradient(135deg, #3b1d8f, #7c3aed 60%, #a78bfa)' },
  photo: { alignSelf: 'flex-start', marginTop: -48, marginLeft: 16, padding: 4, borderRadius: 48 },
  body: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 20, gap: 4 },
  name: { fontFamily: fonts.title, fontSize: 24 },
  tag: { fontFamily: fonts.text, fontSize: 18 },
  line: { fontFamily: fonts.strong, fontSize: 15 },
  message: { fontFamily: fonts.text, fontSize: 16, lineHeight: 23, marginTop: 6 },
  since: { fontFamily: fonts.text, fontSize: 14, marginTop: 6 },
});
