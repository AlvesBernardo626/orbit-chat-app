import { StackActions } from '@react-navigation/native';

/** Goes to the call screen, or back to it if it is under others. */
export const openCall = (navigation) => navigation.navigate('Chamada', undefined, { pop: true });

/** Takes a screen of the call away, wherever it is: goBack() would close whatever
 * is in front instead. */
export const closeCall = (navigation, route) => navigation.dispatch((state) => (
  { ...StackActions.pop(), source: route.key, target: state.key }));
