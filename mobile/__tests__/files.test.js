import { Keyboard, PermissionsAndroid, Platform } from 'react-native';
import { launchImageLibrary } from 'react-native-image-picker';
import { keepLocalCopy, pick } from '@react-native-documents/picker';
import NativeOrbitDownloads from '../specs/NativeOrbitDownloads';
import { download } from '../src/platform/downloads';
import { pickDocuments, pickImages, uploadFile } from '../src/platform/files';
import { ChatScreen } from '../src/screens/ChatScreen';
import { ImageScreen } from '../src/screens/ImageScreen';
import { createFakeApp, message, person } from './helpers/app';
import { show } from './helpers/screen';

const MB = 1024 * 1024;
const bia = person('bia');
const photo = (n, extra) => ({ uri: `file:///cache/${n}.png`, fileName: `${n}.png`, type: 'image/png', fileSize: 1000, ...extra });
const named = (id, name) => person(id, { username: name });

let screen;
let app;
let upload;

beforeEach(() => { jest.spyOn(Platform, 'Version', 'get').mockReturnValue(36); });

async function openChat(messages = []) {
  upload = jest.fn(async (file) => ({ id: `id-${file.name}` }));
  app = createFakeApp({
    friends: [bia, named('leo', 'leo')], upload: (...args) => upload(...args),
    conversations: [{ key: 'dm:bia', type: 'dm', id: 'bia', messages }],
  });
  screen = await show(app.screen(ChatScreen, { key: 'dm:bia' }));
}
async function choosePhotos(...assets) {
  launchImageLibrary.mockResolvedValue({ assets });
  await screen.press('Anexar');
  await screen.press('Foto');
}
afterEach(async () => {
  if (screen) await screen.close();
  screen = null;
  jest.restoreAllMocks();
  NativeOrbitDownloads.download.mockClear();
});

test('files over 10 MB or past the tenth are left out, and the reason is shown', async () => {
  await openChat();
  await choosePhotos(photo('grande', { fileSize: 10 * MB + 1 }), photo('boa', { fileSize: 10 * MB }));
  expect(screen.text()).toContain('"grande.png" não foi adicionado (máx. 10 arquivos de até 10 MB)');
  expect(screen.has('Remover grande.png')).toBe(false);
  expect(screen.has('Remover boa.png')).toBe(true);
  await choosePhotos(...Array.from({ length: 11 }, (_, i) => photo(`p${i}`)));
  expect(screen.has('Remover p8.png')).toBe(true);
  expect(screen.has('Remover p9.png')).toBe(false);
  expect(screen.text()).toContain('2 arquivos não foram adicionados');
});

test('the message goes only after every file, in the chosen order', async () => {
  const arrived = [];
  await openChat();
  upload = jest.fn((file) => new Promise((resolve) => { arrived.push(() => resolve({ id: `id-${file.name}` })); }));
  await choosePhotos(photo('a'), photo('b'));
  await screen.type('Mensagem', 'olha');
  await screen.press('Enviar');
  expect(screen.get('Mensagem').value).toBe('');
  expect(screen.text()).toContain('Enviando 1 de 2...');
  await screen.act(() => arrived[0]());
  expect(screen.text()).toContain('Enviando 2 de 2...');
  expect(app.chat.send).not.toHaveBeenCalled();
  await screen.act(() => arrived[1]());
  expect(app.chat.send.mock.calls[0][1]).toMatchObject({ text: 'olha', attachmentIds: ['id-a.png', 'id-b.png'] });
  expect(screen.has('Remover a.png')).toBe(false);
});

test('if one file fails, nothing is sent and the files stay in the composer', async () => {
  await openChat();
  upload = jest.fn(async (file) => { if (file.name === 'b.png') throw new Error('network'); return { id: 'x' }; });
  await choosePhotos(photo('a'), photo('b'));
  await screen.press('Enviar');
  expect(app.chat.send).not.toHaveBeenCalled();
  expect(screen.text()).toContain('Não foi possível enviar a mensagem');
  expect(screen.has('Remover a.png')).toBe(true);
  expect(screen.has('Remover b.png')).toBe(true);
});

test('trying again does not upload the files that already went', async () => {
  await openChat();
  let failing = true;
  upload = jest.fn(async (file) => { if (file.name === 'b.png' && failing) throw new Error('network'); return { id: `id-${file.name}` }; });
  await choosePhotos(photo('a'), photo('b'));
  await screen.press('Enviar');
  failing = false;
  await screen.press('Enviar');
  expect(upload.mock.calls.map(([file]) => file.name)).toEqual(['a.png', 'b.png', 'b.png']);
  expect(app.chat.send.mock.calls[0][1].attachmentIds).toEqual(['id-a.png', 'id-b.png']);
});

test('leaving the conversation drops the files not sent yet and keeps the text', async () => {
  await openChat();
  await choosePhotos(photo('a'));
  await screen.type('Mensagem', 'rascunho');
  await screen.close();
  screen = await show(app.screen(ChatScreen, { key: 'dm:bia' }));
  expect(screen.has('Remover a.png')).toBe(false);
  expect(screen.get('Mensagem').value).toBe('rascunho');
});

test('a chosen file can be removed', async () => {
  await openChat();
  await choosePhotos(photo('a'));
  expect(screen.get('Enviar').disabled).toBe(false);
  await screen.press('Remover a.png');
  expect(screen.get('Enviar').disabled).toBe(true);
});

test('images show in the message and files show name and size', async () => {
  await openChat([message('bia', '', {
    attachments: [
      { id: 'f1', name: 'praia.jpg', type: 'image/jpeg', size: 5000 },
      { id: 'f2', name: 'lista.pdf', type: 'application/pdf', size: 2048 },
    ],
  })]);
  await screen.press('Abrir imagem praia.jpg');
  expect(app.navigation.navigate).toHaveBeenCalledWith('Imagem', {
    url: expect.stringMatching(/\/files\/f1$/), name: 'praia.jpg', type: 'image/jpeg',
  });
  expect(screen.text()).toContain('lista.pdf');
  expect(screen.text()).toContain('2 KB');
  await screen.press('Baixar lista.pdf');
  expect(NativeOrbitDownloads.download).toHaveBeenCalledWith(expect.stringMatching(/\/files\/f2\?download$/), 'lista.pdf');
});

test('an open image can be saved', async () => {
  const navigation = { goBack: jest.fn() };
  screen = await show(<ImageScreen navigation={navigation} route={{ params: { url: 'https://x/files/f1', name: 'praia.jpg', type: 'image/jpeg' } }} />);
  await screen.press('Baixar');
  expect(NativeOrbitDownloads.download).toHaveBeenCalledWith('https://x/files/f1?download', 'praia.jpg');
  await screen.press('Voltar');
  expect(navigation.goBack).toHaveBeenCalled();
});

test('refusing storage on Android 9 or older explains and does not crash', async () => {
  const version = jest.spyOn(Platform, 'Version', 'get').mockReturnValue(28);
  const ask = jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(PermissionsAndroid.RESULTS.DENIED);
  expect(await download('https://x/files/f1', 'a.pdf')).toBe('Sem a permissão de armazenamento não dá para salvar o arquivo');
  expect(NativeOrbitDownloads.download).not.toHaveBeenCalled();
  version.mockReturnValue(29);
  expect(await download('https://x/files/f1', 'a.pdf')).toContain('Downloads');
  expect(ask).toHaveBeenCalledTimes(1);
});

test('giving up on choosing, or a picker that fails, brings no files', async () => {
  launchImageLibrary.mockResolvedValue({ didCancel: true });
  expect(await pickImages(10)).toEqual([]);
  pick.mockRejectedValue(Object.assign(new Error('x'), { code: 'OPERATION_CANCELED' }));
  expect(await pickDocuments()).toEqual([]);
  launchImageLibrary.mockResolvedValue({ errorCode: 'others' });
  await expect(pickImages(10)).rejects.toThrow();
});

test('documents are copied first, because the permission to read them is short', async () => {
  pick.mockResolvedValue([
    { uri: 'content://a', name: 'a.pdf', type: 'application/pdf', size: 10 },
    { uri: 'content://b', name: null, type: null, size: 11 * MB },
  ]);
  keepLocalCopy.mockResolvedValue([{ status: 'success', localUri: 'file:///cache/a.pdf', sourceUri: 'content://a' }]);
  expect(await pickDocuments()).toEqual([
    { uri: 'file:///cache/a.pdf', name: 'a.pdf', type: 'application/pdf', size: 10 },
    { uri: 'content://b', name: 'arquivo', type: 'application/octet-stream', size: 11 * MB },
  ]);
  expect(keepLocalCopy.mock.calls[0][0].files).toEqual([{ uri: 'content://a', fileName: 'a.pdf' }]);
});

describe('uploadFile', () => {
  let xhr;
  const RealXhr = global.XMLHttpRequest;
  const FILE = { uri: 'file:///cache/a.png', name: 'férias.png', type: 'image/png', size: 100 };
  beforeEach(() => {
    global.XMLHttpRequest = jest.fn(() => {
      xhr = { upload: {}, open: jest.fn(), setRequestHeader: jest.fn(), send: jest.fn(), abort: jest.fn() };
      return xhr;
    });
  });
  afterEach(() => { global.XMLHttpRequest = RealXhr; jest.useRealTimers(); });
  const answer = (status, body) => { xhr.status = status; xhr.responseText = body; xhr.onload(); };

  test('sends the file from disk with the session and reports progress', async () => {
    const seen = [];
    const going = uploadFile(FILE, { token: 'abc', onProgress: (p) => seen.push(p) });
    expect(xhr.open).toHaveBeenCalledWith('POST', expect.stringMatching(/\/files$/));
    expect(xhr.setRequestHeader.mock.calls).toEqual(expect.arrayContaining([
      ['Authorization', 'Bearer abc'], ['Content-Type', 'image/png'], ['X-File-Name', 'f%C3%A9rias.png'],
    ]));
    expect(xhr.send).toHaveBeenCalledWith({ uri: FILE.uri });
    xhr.upload.onprogress({ loaded: 50 });
    answer(200, '{"file":{"id":"f1"}}');
    expect(await going).toEqual({ id: 'f1' });
    expect(seen).toEqual([0.5]);
  });

  test('refusals say why, whatever comes back', async () => {
    const refused = uploadFile(FILE, { token: 'abc' });
    answer(413, '{"error":"too_large"}');
    await expect(refused).rejects.toThrow('too_large');
    const odd = uploadFile(FILE, { token: 'abc' });
    answer(502, '<html>');
    await expect(odd).rejects.toThrow('server_error');
    const dropped = uploadFile(FILE, { token: 'abc' });
    xhr.onerror();
    await expect(dropped).rejects.toThrow('network');
  });

  test('an upload that stops moving gives up instead of hanging', async () => {
    jest.useFakeTimers();
    const stuck = uploadFile(FILE, { token: 'abc' });
    const result = expect(stuck).rejects.toThrow('network');
    jest.advanceTimersByTime(59000);
    xhr.upload.onprogress({ loaded: 10 });
    jest.advanceTimersByTime(59000);
    expect(xhr.abort).not.toHaveBeenCalled();
    jest.advanceTimersByTime(2000);
    expect(xhr.abort).toHaveBeenCalled();
    await result;
  });
});

test('the keyboard leaves before the choices come up, or it would cover them', async () => {
  const dismiss = jest.spyOn(Keyboard, 'dismiss');
  await openChat();
  expect(dismiss).not.toHaveBeenCalled();
  await screen.press('Anexar');
  expect(dismiss).toHaveBeenCalled();
});
