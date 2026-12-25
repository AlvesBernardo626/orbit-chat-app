// The same identity as the desktop app: see renderer/styles.css.
export const colors = {
  void: '#0b0a10',
  panel: '#121118',
  surface: '#17161f',
  raised: '#1f1d2a',
  pressed: '#252333',
  line: '#2a2837',
  text: '#edebf5',
  textSoft: '#9490a8',
  orbit: '#7c3aed',
  orbitSoft: 'rgba(124, 58, 237, 0.16)',
  lilac: '#a78bfa',
  danger: '#d13438',
  dangerText: '#ff8a8d',
  ok: '#3ddc97',
  away: '#f5b543',
};

export const fonts = {
  title: 'BricolageGrotesque-Bold',
  text: 'DMSans-Regular',
  strong: 'DMSans-SemiBold',
};

/** The tab bar's usual height, plus what the names gain with Android's larger text. */
export const tabBarHeight = (bottomInset, fontScale) => 49 + bottomInset + Math.ceil(16 * Math.max(0, fontScale - 1));
