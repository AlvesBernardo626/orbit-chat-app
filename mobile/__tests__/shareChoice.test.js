import { createShareChoice, usagePerMinute } from '../src/platform/shareChoice';
import { createFakePrefs } from './helpers/fakeCalls';

const network = (type) => ({ fetch: async () => ({ type }) });

test('the quality chosen last is offered again', async () => {
  const choice = createShareChoice(createFakePrefs(), network('wifi'));
  expect(await choice.initial()).toEqual({ quality: 'smooth', mobileData: false });
  choice.save('sharp');
  expect(await choice.initial()).toEqual({ quality: 'sharp', mobileData: false });
});

test('on mobile data the lightest comes first, without forgetting the choice', async () => {
  const prefs = createFakePrefs();
  createShareChoice(prefs, network('wifi')).save('sharp');
  expect(await createShareChoice(prefs, network('cellular')).initial()).toEqual({ quality: 'light', mobileData: true });
  expect(await createShareChoice(prefs, network('wifi')).initial()).toEqual({ quality: 'sharp', mobileData: false });
});

test('a quality that no longer exists, or an unreadable network, does not get in the way', async () => {
  const unreadable = { fetch: async () => { throw new Error('x'); } };
  expect(await createShareChoice(createFakePrefs({ 'share:quality': 'antiga' }), unreadable).initial()).toEqual({ quality: 'smooth', mobileData: false });
});

test('each quality says how much data a viewer costs', () => {
  expect(['smooth', 'sharp', 'light'].map(usagePerMinute)).toEqual([19, 15, 6]);
});
