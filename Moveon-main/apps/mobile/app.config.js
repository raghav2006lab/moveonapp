// Provide the Firebase client file through the build environment.
module.exports = ({ config }) => {
  if (process.env.EXPO_PUBLIC_APP_VARIANT === 'driver') {
    return {...config, name:'MoveOn Driver', slug:'moveon-driver', scheme:'moveon-driver',
      android:{...config.android,package:'com.moveon.driver'},
      ios:{...config.ios,bundleIdentifier:'com.moveon.driver'}};
  }
  const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
  if (iosClientId) config.plugins = [...config.plugins, ['@react-native-google-signin/google-signin',
    { iosUrlScheme: iosClientId.split('.').reverse().join('.') }]];
  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON;
  return googleServicesFile
    ? { ...config, android: { ...config.android, googleServicesFile } }
    : config;
};
