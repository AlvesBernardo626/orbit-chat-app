import { useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { formatBytes, isInlineImage } from '@shared/chatText';
import { download } from '../platform/downloads';
import { fileUrl } from '../platform/files';
import { colors, fonts } from '../theme';
import { Icon } from './Icon';
import { IconButton } from './IconButton';
import { notify } from './Notice';

const ALONE = 240;
const TOGETHER = 116;
const shapes = new Map(); // image id -> width / height, so it opens at the right size next time

const addressOf = (file) => file.uri || fileUrl(file.id);

/** What came with a message. While it is being sent, files are still on the
 * phone (`uri`) and cannot be opened. */
export function Attachments({ files, onOpenImage, onLongPress }) {
  const images = files.filter(isInlineImage);
  const others = files.filter((f) => !isInlineImage(f));
  return (
    <View style={styles.all}>
      {images.length > 0 && (
        <View style={styles.images}>
          {images.map((f) => (
            <Pressable
              key={f.id}
              accessibilityRole="imagebutton"
              accessibilityLabel={`Abrir imagem ${f.name}`}
              disabled={!!f.uri}
              onPress={() => onOpenImage(f)}
              onLongPress={onLongPress}
            >
              <Picture file={f} alone={images.length === 1} />
            </Pressable>
          ))}
        </View>
      )}
      {others.map((f) => (
        <View key={f.id} style={styles.file}>
          <Icon name="file" color={colors.lilac} />
          <View style={styles.info}>
            <Text numberOfLines={1} style={styles.name}>{f.name}</Text>
            <Text style={styles.size}>{formatBytes(f.size)}</Text>
          </View>
          {!f.uri && (
            <IconButton
              icon="download"
              label={`Baixar ${f.name}`}
              color={colors.textSoft}
              onPress={async () => notify(await download(fileUrl(f.id), f.name, f.type))}
            />
          )}
        </View>
      ))}
    </View>
  );
}

function Picture({ file, alone }) {
  const [shape, setShape] = useState(shapes.get(file.id) || 4 / 3);
  const learn = ({ nativeEvent: { source } }) => {
    if (!source || !source.width || !source.height) return;
    const real = Math.min(2.4, Math.max(0.6, source.width / source.height));
    shapes.set(file.id, real);
    setShape(real);
  };
  const size = alone ? { width: ALONE, height: Math.round(ALONE / shape) } : { width: TOGETHER, height: TOGETHER };
  return <Image source={{ uri: addressOf(file) }} onLoad={learn} style={[styles.image, size]} />;
}

/** Files chosen for the message being written. */
export function ChosenFiles({ files, onRemove }) {
  return (
    <ScrollView horizontal keyboardShouldPersistTaps="always" style={styles.tray} contentContainerStyle={styles.trayContent}>
      {files.map((f) => (
        <View key={f.id} style={styles.chosen}>
          {isInlineImage(f)
            ? <Image source={{ uri: f.uri }} style={styles.thumb} />
            : <View style={[styles.thumb, styles.thumbFile]}><Icon name="file" color={colors.lilac} /></View>}
          <Text numberOfLines={1} style={styles.chosenName}>{f.name}</Text>
          <Text style={styles.size}>{formatBytes(f.size)}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remover ${f.name}`}
            hitSlop={12}
            onPress={() => onRemove(f.id)}
            style={styles.remove}
          >
            <Icon name="close" size={16} />
          </Pressable>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  all: { gap: 8, marginTop: 6 },
  images: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  image: { borderRadius: 12, backgroundColor: colors.raised },
  file: {
    flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, maxWidth: 340, paddingLeft: 14, paddingRight: 4,
    backgroundColor: colors.raised, borderRadius: 14, borderWidth: 1, borderColor: colors.line,
  },
  info: { flex: 1 },
  name: { color: colors.text, fontFamily: fonts.strong, fontSize: 15 },
  size: { color: colors.textSoft, fontFamily: fonts.text, fontSize: 13 },
  tray: { flexGrow: 0, backgroundColor: colors.raised, borderTopWidth: 1, borderTopColor: colors.line },
  trayContent: { gap: 12, padding: 12 },
  chosen: { width: 92 },
  thumb: { width: 92, height: 76, borderRadius: 10, backgroundColor: colors.pressed, marginBottom: 4 },
  thumbFile: { alignItems: 'center', justifyContent: 'center' },
  chosenName: { color: colors.text, fontFamily: fonts.text, fontSize: 13 },
  remove: {
    position: 'absolute', top: 4, right: 4, width: 26, height: 26, borderRadius: 13,
    alignItems: 'center', justifyContent: 'center', backgroundColor: colors.void,
  },
});
