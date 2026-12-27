// Provide the Firebase client file through the build environment.
module.exports = ({ config }) => {
  const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
  if (iosClientId) config.plugins = [...config.plugins, ['@react-native-google-signin/google-signin',
    { iosUrlScheme: iosClientId.split('.').reverse().join('.') }]];
  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON;
  return googleServicesFile
    ? { ...config, android: { ...config.android, googleServicesFile } }
    : config;
};
