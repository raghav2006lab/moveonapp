// Provide the Firebase client file through the build environment.
module.exports = ({ config }) => {
  if (process.env.EXPO_PUBLIC_APP_VARIANT === 'driver') {
    const plugins=config.plugins.map(p=>Array.isArray(p)&&p[0]==='expo-location'?
      [p[0],{...p[1],isAndroidBackgroundLocationEnabled:true,isAndroidForegroundServiceEnabled:true,
        isIosBackgroundLocationEnabled:true,
        locationAlwaysAndWhenInUsePermission:'Optionally share your location with the rider during an active test trip while navigating.'}]:p);
    return {...config, plugins, version:'0.7.0', name:'MoveOn Driver', slug:'moveon-driver', scheme:'moveon-driver',
      android:{...config.android,versionCode:7,package:'com.moveon.driver',
        ...(process.env.DRIVER_GOOGLE_SERVICES_JSON?{googleServicesFile:process.env.DRIVER_GOOGLE_SERVICES_JSON}:{})},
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

