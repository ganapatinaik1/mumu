import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.example.app',
  appName: 'mumu',
  webDir: 'dist',
  plugins: {
    SystemBars: { style: "DARK", initialViewportFitValueHint: "cover" },
    CapacitorHttp: {
      enabled: true,
    },
  },
};

export default config;
