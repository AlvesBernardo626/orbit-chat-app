import { tabBarHeight } from '../src/theme';

test('the tab bar grows with large text so the names stay above the gesture bar', () => {
  expect(tabBarHeight(15, 1)).toBe(64);
  expect(tabBarHeight(15, 0.85)).toBe(64);
  expect(tabBarHeight(15, 1.7)).toBeGreaterThanOrEqual(64 + 11);
  expect(tabBarHeight(0, 2)).toBe(65);
});
