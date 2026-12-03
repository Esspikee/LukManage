import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.esspikee.lukmanage",
  appName: "PACO Money",
  webDir: "dist",
  android: {
    backgroundColor: "#171721",
  },
  plugins: {
    // Android 15+ draws apps behind the system bars. Capacitor provides the
    // real inset as a CSS variable, including on older Android WebViews.
    SystemBars: {
      insetsHandling: "css",
      initialViewportFitValueHint: "cover",
      style: "DARK",
      hidden: false,
    },
  },
};

export default config;
