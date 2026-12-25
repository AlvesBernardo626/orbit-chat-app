import Svg, { Path } from 'react-native-svg';
import { colors } from '../theme';

// Drawn on a 24 x 24 grid, lines only.
const PATHS = {
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  close: 'M6 6l12 12M18 6L6 18',
  send: 'M12 19V5M6 11l6-6 6 6',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7.5V12l3 2',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l4.5 4.5',
  plus: 'M12 5v14M5 12h14',
  groupAdd: 'M8 11a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.400zM2 19.500a6 6 0 0 1 12 0M14.5 4.900a3.2 3.2 0 0 1 0 5.800M19 12.500v7M15.5 16h7',
  key: 'M8.5 19a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM11.7 11.3L19.5 3.5M16 7l3 3',
  color: 'M12 3.5s6.5 6.5 6.5 11a6.5 6.5 0 0 1-13 0c0-4.5 6.5-11 6.5-11z',
  exit: 'M10 4H5v16h5M15 8l4 4-4 4M19 12H9',
  chat: 'M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l1.6-2.8A7.5 7.5 0 1 1 20 11.5z',
  people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.3a3.5 3.5 0 0 1 0 6.4M18.5 14.6a6.5 6.5 0 0 1 3 5.4',
  person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5a7.5 7.5 0 0 1 15 0',
  reply: 'M9 7L4 12l5 5M4.5 12H14a6 6 0 0 1 6 6v1',
  edit: 'M4 20l1-4.5L16 4.5l3.5 3.5L8.5 19z',
  file: 'M14 3H6v18h12V7zM14 3v4h4',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 2.5-2.5L20 17M15 9.5h.01',
  download: 'M12 4v11M7 10.5l5 5 5-5M5 20h14',
  copy: 'M9 9h11v11H9zM15 9V4H4v11h5',
  phone: 'M6.500 3.500h3l1.500 4-2 1.500a11 11 0 0 0 5.500 5.500l1.500-2 4 1.500v3a2.200 2.200 0 0 1-2.400 2.200A16.500 16.500 0 0 1 4.300 5.900a2.200 2.200 0 0 1 2.200-2.400z',
  hangUp: 'M2.500 14.200c5-5.600 14-5.600 19 0l-2 3-4-1.400v-2.700a12 12 0 0 0-7 0v2.700l-4 1.400z',
  mic: 'M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zM5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3',
  micOff: 'M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zM5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3M4 3.500l16 17',
  sound: 'M4 15.500V12a8 8 0 0 1 16 0v3.500M4 14h3.500v6.500H6a2 2 0 0 1-2-2zM20 14h-3.500v6.500H18a2 2 0 0 0 2-2z',
  soundOff: 'M4 15.500V12a8 8 0 0 1 16 0v3.500M4 14h3.500v6.500H6a2 2 0 0 1-2-2zM20 14h-3.500v6.500H18a2 2 0 0 0 2-2zM3.500 3.500l17 17',
  speaker: 'M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4.200 4.200 0 0 1 0 6M18 6.500a7.800 7.800 0 0 1 0 11',
  headset: 'M4 14v-2a8 8 0 0 1 16 0v2M4 12.500h3v6H6a2 2 0 0 1-2-2zM20 12.500h-3v6h1a2 2 0 0 0 2-2zM18.500 18.500a4 4 0 0 1-4 3H12',
  bluetooth: 'M7 7.500l10 9L12 21V3l5 4.500-10 9',
  minus: 'M5 12h14',
};

export function Icon({ name, size = 24, color = colors.text }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d={PATHS[name]} stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}
