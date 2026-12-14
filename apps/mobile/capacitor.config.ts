import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.aiteamhub.app',
  appName: 'AI Team Hub',
  webDir: 'src',
  // Self-hosted hubs commonly run on plain http inside a LAN — allow it.
  server: { cleartext: true },
  android: {
    allowMixedContent: true
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: false,
      backgroundColor: '#09090b'
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#09090b'
    }
  }
};

export default config;
