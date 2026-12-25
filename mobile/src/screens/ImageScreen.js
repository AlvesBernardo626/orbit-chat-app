import { useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { IconButton } from '../components/IconButton';
import { notify } from '../components/Notice';
import { download } from '../platform/downloads';
import { colors, fonts } from '../theme';

/** An image from a conversation, as large as the screen allows. */
export function ImageScreen({ navigation, route }) {
  const { url, name, type } = route.params;
  const [state, setState] = useState('loading');
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.bar}>
        <IconButton icon="back" label="Voltar" onPress={() => navigation.goBack()} />
        <Text numberOfLines={1} style={styles.name}>{name}</Text>
        <IconButton icon="download" label="Baixar" onPress={async () => notify(await download(url, name, type))} />
      </View>
      <View style={styles.middle}>
        <Image
          accessibilityLabel={name}
          source={{ uri: url }}
          resizeMode="contain"
          onLoad={() => setState('shown')}
          onError={() => setState('failed')}
          style={StyleSheet.absoluteFill}
        />
        {state === 'loading' && <ActivityIndicator color={colors.lilac} size="large" />}
        {state === 'failed' && <Text style={styles.name}>Não foi possível abrir a imagem.</Text>}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.void },
  bar: { flexDirection: 'row', alignItems: 'center', minHeight: 60, paddingHorizontal: 4 },
  name: { flex: 1, color: colors.text, fontFamily: fonts.text, fontSize: 16, textAlign: 'center' },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
