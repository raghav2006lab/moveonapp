import React, { createContext, useContext } from 'react';

export const palette = {
  midnightNavy: '#10172B', deepIndigo: '#5146E5', electricViolet: '#796BFF', motionTeal: '#13C9B7',
  freshMint: '#A6F4D5', cloudWhite: '#F7F9FC', pureWhite: '#FFFFFF', slateText: '#667085',
  successGreen: '#16A875', warningAmber: '#F5A623', errorCoral: '#EF5B64', emerald: '#10B981',
};

export const categoryMeta = {
  CAR_POOL: { label: 'Car Pool', color: palette.deepIndigo, icon: '🚙', blurb: 'Share rides, split costs' },
  TAXI: { label: 'Taxi', color: palette.motionTeal, icon: '🚕', blurb: 'Verified commercial rides' },
  BUS: { label: 'Bus', color: palette.errorCoral, icon: '🚌', blurb: 'Compare operators, pick seats' },
  BIKE_POOL: { label: 'Bike Pool', color: palette.warningAmber, icon: '🏍️', blurb: 'Quick shared rides' },
  OFFICE_COMMUTE: { label: 'Office Commute', color: palette.emerald, icon: '🏢', blurb: 'Daily commute groups' },
} as const;
export type CategoryKey = keyof typeof categoryMeta;

const light = { bg: palette.cloudWhite, surface: palette.pureWhite, text: palette.midnightNavy, sub: palette.slateText, primary: palette.deepIndigo, border: '#E4E7EC' };
const dark = { bg: palette.midnightNavy, surface: '#1A2240', text: '#F7F9FC', sub: '#A3ADC2', primary: palette.electricViolet, border: '#2A3358' };
export type Theme = typeof light;

const Ctx = createContext<Theme>(light);
export const useTheme = () => useContext(Ctx);
export function ThemeProvider({ scheme, children }: { scheme: 'light' | 'dark'; children: React.ReactNode }) {
  return <Ctx.Provider value={scheme === 'dark' ? dark : light}>{children}</Ctx.Provider>;
}
