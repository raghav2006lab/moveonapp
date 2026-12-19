export const palette = {
  midnightNavy: '#10172B',
  deepIndigo: '#5146E5',
  electricViolet: '#796BFF',
  motionTeal: '#13C9B7',
  freshMint: '#A6F4D5',
  cloudWhite: '#F7F9FC',
  pureWhite: '#FFFFFF',
  slateText: '#667085',
  successGreen: '#16A875',
  warningAmber: '#F5A623',
  errorCoral: '#EF5B64',
  emerald: '#10B981',
} as const;

export const categoryAccent = {
  CAR_POOL: palette.deepIndigo,
  TAXI: palette.motionTeal,
  BUS: palette.errorCoral,
  BIKE_POOL: palette.warningAmber,
  OFFICE_COMMUTE: palette.emerald,
} as const;

export const lightTheme = {
  background: palette.cloudWhite,
  surface: palette.pureWhite,
  textPrimary: palette.midnightNavy,
  textSecondary: palette.slateText,
  primary: palette.deepIndigo,
  live: palette.motionTeal,
  success: palette.successGreen,
  warning: palette.warningAmber,
  error: palette.errorCoral,
} as const;

export const darkTheme = {
  background: palette.midnightNavy,
  surface: '#1A2240',
  textPrimary: '#F7F9FC',
  textSecondary: '#A3ADC2',
  primary: palette.electricViolet,
  live: palette.motionTeal,
  success: palette.freshMint,
  warning: palette.warningAmber,
  error: palette.errorCoral,
} as const;

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 } as const;
export const radius = { sm: 8, md: 12, lg: 16, xl: 24, pill: 999 } as const;
export const fontSize = { xs: 12, sm: 14, md: 16, lg: 18, xl: 22, xxl: 28, display: 36 } as const;

export const motion = {
  routine: 180,
  milestone: 500,
  easing: 'ease-in-out',
} as const;

export type CategoryKey = keyof typeof categoryAccent;
