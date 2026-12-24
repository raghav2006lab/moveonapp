import React, { createContext, useContext, useState, useEffect } from 'react';
import * as SecureStore from 'expo-secure-store';
import { StatusBar } from 'expo-status-bar';
export const palette = {
  midnightNavy: '#102842',
  deepIndigo: '#155FBC',
  electricViolet: '#90CCFF',
  motionTeal: '#00736D',
  freshMint: '#A6F4D5',
  cloudWhite: '#EFF6FF',
  pureWhite: '#FFFFFF',
  slateText: '#50647C',
  successGreen: '#087354',
  warningAmber: '#925400',
  errorCoral: '#BB3549',
  emerald: '#14664E',
};
export const categoryMeta = {
  CAR_POOL: { label: 'Car pool', color: palette.deepIndigo, icon: '🚙', blurb: 'Share rides, split costs' },
  TAXI: { label: 'Taxi', color: palette.motionTeal, icon: '🚕', blurb: 'Commercial rides' },
  BUS: { label: 'Bus', color: '#7146AB', icon: '🚌', blurb: 'Compare operators, pick seats' },
  BIKE_POOL: { label: 'Bike pool', color: palette.warningAmber, icon: '🏍️', blurb: 'Quick shared rides' },
  OFFICE_COMMUTE: {
    label: 'Office commute',
    color: palette.emerald,
    icon: '🏢',
    blurb: 'Daily commute groups',
  },
} as const;
export type CategoryKey = keyof typeof categoryMeta;
export const light = {
  bg: palette.cloudWhite,
  surface: '#FFFFFF',
  text: palette.midnightNavy,
  sub: palette.slateText,
  primary: palette.deepIndigo,
  border: '#C6D9EF',
  soft: '#E2F0FF',
  danger: '#AD2844',
  success: '#087354',
  dark: false,
};
export const dark = {
  bg: '#09192E',
  surface: '#122B46',
  text: '#F3F9FF',
  sub: '#B2C7DD',
  primary: '#93CEFF',
  border: '#365573',
  soft: '#1F436A',
  danger: '#FFACB9',
  success: '#71E7BE',
  dark: true,
};
export type Theme = typeof light;
export const modes = ['System', 'Light', 'Dark'] as const;
type Mode = (typeof modes)[number];
const Ctx = createContext<Theme>(light);
const Appearance = createContext<{ mode: Mode; change: (v: Mode) => void }>({
  mode: 'System',
  change: () => {},
});
export const useAppearance = () => useContext(Appearance);
export const useTheme = () => useContext(Ctx);
export const Preview = createContext(false);
export function ThemeProvider({ scheme, children }: { scheme: 'light' | 'dark'; children: React.ReactNode }) {
  const [mode, set] = useState<Mode>('System');
  const touched = React.useRef(false);
  useEffect(() => {
    let live = true;
    SecureStore.getItemAsync('moveon.theme')
      .then((v) => {
        if (live && !touched.current && modes.includes(v as Mode)) set(v as Mode);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  function change(v: Mode) {
    touched.current = true;
    set(v);
    void SecureStore.setItemAsync('moveon.theme', v).catch(() => {});
  }
  const t = (mode === 'System' ? scheme === 'dark' : mode === 'Dark') ? dark : light;
  return (
    <Appearance.Provider value={{ mode, change }}>
      <Ctx.Provider value={t}>
        <StatusBar style={t.dark ? 'light' : 'dark'} />
        {children}
      </Ctx.Provider>
    </Appearance.Provider>
  );
}
