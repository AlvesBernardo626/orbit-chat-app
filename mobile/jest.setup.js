// Native parts that do not exist outside a phone.
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('@react-native-clipboard/clipboard', () => ({ __esModule: true, default: { setString: jest.fn() } }));
jest.mock('react-native-image-picker', () => ({ launchImageLibrary: jest.fn() }));
jest.mock('@react-native-documents/picker', () => ({
  pick: jest.fn(), keepLocalCopy: jest.fn(), isErrorWithCode: (err) => !!err.code, errorCodes: { OPERATION_CANCELED: 'OPERATION_CANCELED' },
}));
jest.mock('./specs/NativeOrbitImages', () => ({ __esModule: true, default: { toDataUrl: jest.fn(async () => 'data:image/jpeg;base64,QUJD') } }));
jest.mock('./specs/NativeOrbitDownloads', () => ({ __esModule: true, default: { download: jest.fn(async () => {}) } }));
