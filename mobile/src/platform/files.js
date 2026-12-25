// Choosing files on this phone and sending them to the server.
import { launchImageLibrary } from 'react-native-image-picker';
import { errorCodes, isErrorWithCode, keepLocalCopy, pick } from '@react-native-documents/picker';
import { SERVER_URL } from '@server';
import NativeOrbitImages from '../../specs/NativeOrbitImages';

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_ANIMATED_BYTES = 7 * 1024 * 1024; // embedded, it still fits in one message to the server
const FRAMES = { avatar: [256, 256], banner: [960, 360] };
const UNKNOWN_TYPE = 'application/octet-stream';
const STALLED_MS = 60000;

export const fileUrl = (id) => `${SERVER_URL}/files/${id}`;

/** Android's own photo picker: the app sees only what the person chooses. */
export async function pickImages(limit) {
  const { assets, errorCode } = await launchImageLibrary({ mediaType: 'photo', selectionLimit: limit });
  if (errorCode) throw new Error(errorCode);
  return (assets || []).map((a) => ({
    uri: a.uri, name: a.fileName || 'imagem.jpg', type: a.type || UNKNOWN_TYPE, size: a.fileSize || 0,
  }));
}

/** A photo for a profile or a group, ready to save: { type, dataUrl }, or
 * null when the person gives up. Refuses with 'too_large' or 'invalid_image'. */
export async function pickProfileImage(kind) {
  const [image] = await pickImages(1);
  if (!image) return null;
  try {
    return { type: 'image', dataUrl: await NativeOrbitImages.toDataUrl(image.uri, ...FRAMES[kind], MAX_ANIMATED_BYTES) };
  } catch (err) {
    throw new Error(err.code === 'too_large' ? 'too_large' : 'invalid_image');
  }
}

export async function pickDocuments() {
  let picked;
  try {
    picked = await pick({ allowMultiSelection: true });
  } catch (err) {
    if (isErrorWithCode(err) && err.code === errorCodes.OPERATION_CANCELED) return [];
    throw err;
  }
  const files = picked.map((f) => ({ uri: f.uri, name: f.name || 'arquivo', type: f.type || UNKNOWN_TYPE, size: f.size || 0 }));
  // The permission to read them is short, and files from the cloud only have
  // a known length once they are here. Too big ones won't be sent anyway.
  const wanted = files.filter((f) => f.size <= MAX_FILE_BYTES);
  if (wanted.length === 0) return files;
  const copies = await keepLocalCopy({
    files: wanted.map((f) => ({ uri: f.uri, fileName: f.name })), destination: 'cachesDirectory',
  });
  const localOf = new Map(copies.filter((c) => c.status === 'success').map((c) => [c.sourceUri, c.localUri]));
  return files.map((f) => ({ ...f, uri: localOf.get(f.uri) || f.uri }));
}

/** Sends one file straight from disk. Resolves to { id }; refuses with the
 * server's reason, or 'network'. onProgress gets a number from 0 to 1. */
export function uploadFile(file, { token, onProgress = () => {} }) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let timer;
    const finish = (settle, value) => { clearTimeout(timer); settle(value); };
    const fail = (reason) => finish(reject, new Error(reason));
    // A connection that dies quietly would leave the message on its way forever.
    const watch = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { fail('network'); xhr.abort(); }, STALLED_MS);
    };

    xhr.open('POST', `${SERVER_URL}/files`);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Content-Type', file.type);
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
    xhr.upload.onprogress = ({ loaded }) => {
      watch();
      if (file.size) onProgress(Math.min(1, loaded / file.size));
    };
    xhr.onerror = () => fail('network');
    xhr.onload = () => {
      let answer = {};
      try { answer = JSON.parse(xhr.responseText); } catch { /* not from our server */ }
      if (xhr.status === 200 && answer.file) finish(resolve, { id: answer.file.id });
      else fail(answer.error || 'server_error');
    };
    watch();
    xhr.send({ uri: file.uri });
  });
}
