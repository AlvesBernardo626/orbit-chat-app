import { PermissionsAndroid, Platform } from 'react-native';
import NativeOrbitDownloads from '../../specs/NativeOrbitDownloads';

const { WRITE_EXTERNAL_STORAGE } = PermissionsAndroid.PERMISSIONS;

async function mayWrite() {
  if (Platform.Version >= 29) return true; // Downloads needs no permission since Android 10
  return await PermissionsAndroid.request(WRITE_EXTERNAL_STORAGE) === PermissionsAndroid.RESULTS.GRANTED;
}

/** Saves a file to the phone's Downloads. Resolves to what to tell the person. */
export async function download(url, name, type) {
  if (!await mayWrite()) return 'Sem a permissão de armazenamento não dá para salvar o arquivo';
  try {
    await NativeOrbitDownloads.download(`${url}?download`, name, type);
    return `Baixando ${name} para a pasta Downloads`;
  } catch {
    return 'Não foi possível baixar o arquivo';
  }
}
