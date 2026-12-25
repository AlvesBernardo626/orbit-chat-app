import { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { SERVER_URL } from '@server';
import { initials } from '@shared/labels';
import { colors, fonts } from '../theme';

const DEFAULT_COLORS = ['#7b6ef6', '#4c3fc9'];
const STATUS_COLORS = { online: colors.ok, away: colors.away, dnd: colors.danger };

/** Where to load a photo from: the server, or one just picked on this phone. */
export const photoUri = (photo) => (
  photo && photo.type === 'image' ? photo.dataUrl || (photo.url && SERVER_URL + photo.url) || null : null
);

/** A person's or group's photo, or their initials while there is none. */
export function Avatar({ entity, size = 44, showStatus = false, behind = colors.surface }) {
  const name = entity ? entity.name || entity.username : '';
  const photo = entity && (entity.avatar || entity.icon);
  const uri = photoUri(photo);
  const [failed, setFailed] = useState(null);
  const round = { width: size, height: size, borderRadius: size / 2 };
  const [from, to] = (photo && photo.color) || DEFAULT_COLORS;
  const dot = Math.max(12, Math.round(size * 0.3));

  return (
    <View style={round}>
      {uri && failed !== uri ? (
        <Image source={{ uri }} onError={() => setFailed(uri)} style={[round, styles.photo]} />
      ) : (
        <View style={[round, styles.initials, { backgroundColor: to, experimental_backgroundImage: `linear-gradient(135deg, ${from}, ${to})` }]}>
          <Text allowFontScaling={false} style={[styles.letters, { fontSize: size * 0.36 }]}>{initials(name)}</Text>
        </View>
      )}
      {showStatus && (
        <View
          style={[styles.dot, {
            width: dot, height: dot, borderRadius: dot / 2, borderColor: behind,
            backgroundColor: STATUS_COLORS[entity && entity.status] || colors.textSoft,
          }]}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  photo: { backgroundColor: colors.raised },
  initials: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  letters: { color: '#fff', fontFamily: fonts.strong },
  dot: { position: 'absolute', right: -2, bottom: -2, borderWidth: 2 },
});
