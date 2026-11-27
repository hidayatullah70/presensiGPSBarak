import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.barak.presensi',
  appName: 'Presensi PT. BARAK',
  webDir: 'dist',
  server: {
    url: 'https://script.google.com/macros/s/AKfycbyn0xs_EyPqLYj_r2qWk1BsUmEpegsnIXETRVVsE5n7WN2Mcqk4kkoY9NQof_8y_UPB/exec',
    cleartext: false,
    allowNavigation: [
      'script.google.com',
      '*.google.com',
      '*.googleusercontent.com',
      'script.googleusercontent.com',
      'cdnjs.cloudflare.com',
      '*.tile.openstreetmap.org',
    ],
  },
};

export default config;
