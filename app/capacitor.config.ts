import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "ai.nutrivibe.app",
  appName: "NutriVibe AI",
  webDir: "out",
  android: {
    allowMixedContent: false,
  },
  server: {
    androidScheme: "https",
    iosScheme: "https",
  },
  plugins: {
    LocalNotifications: {
      iconColor: "#23825a",
    },
  },
};

export default config;
