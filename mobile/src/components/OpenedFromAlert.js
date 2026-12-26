import { useEffect } from 'react';
import { StackActions } from '@react-navigation/native';
import { useApp } from '../state/AppContext';
import { conversationWith } from '../state/conversations';
import { openCall } from '../state/openCall';
import { useStore } from '../state/useStore';

/** Goes to what was tapped in a notification. Comes after the container of
 * the routes, which has to be there first. */
export function OpenedFromAlert({ container }) {
  const { alerts, account, calls } = useApp();
  const { show, locked } = useStore(alerts);
  useEffect(() => {
    if (!show || locked) return;
    if (show === 'call') {
      if (['calling', 'connected'].includes(calls.get().phase)) openCall(container);
    } else if (conversationWith(show, account.get()).entity) {
      if (container.canGoBack()) container.dispatch(StackActions.popToTop());
      container.navigate('Chat', { key: show });
    }
    alerts.shown();
  }, [show, locked, alerts, account, calls, container]);
  return null;
}
