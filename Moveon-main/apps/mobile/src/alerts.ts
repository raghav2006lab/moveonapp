import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { api } from './api/client';

const key = 'moveon.alerts';
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowAlert: true, shouldPlaySound: true, shouldSetBadge: false }),
});
export const alertsOn = () => SecureStore.getItemAsync(key).then(Boolean);
export async function disableAlerts() {
  const token = await SecureStore.getItemAsync(key);
  if (token) await api('/community/device', { method: 'POST', body: { token, remove: true } });
  await SecureStore.deleteItemAsync(key);
}
export async function enableAlerts() {
  const projectId = process.env.EXPO_PUBLIC_APP_VARIANT==='driver'
    ? process.env.EXPO_PUBLIC_DRIVER_EAS_PROJECT_ID : process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
  if (!projectId) throw Error('Push notifications are not configured for this build.');
  if (Platform.OS === 'android')
    await Notifications.setNotificationChannelAsync('rides', {
      name: 'Ride updates',
      importance: Notifications.AndroidImportance.HIGH,
    });
  if (!(await Notifications.requestPermissionsAsync()).granted)
    throw Error('Allow notifications in your phone settings.');
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
  await api('/community/device', { method: 'POST', body: { token } });
  await SecureStore.setItemAsync(key, token);
}
