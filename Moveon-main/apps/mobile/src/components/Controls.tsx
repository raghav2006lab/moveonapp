import React from 'react';
import { Pressable, Text, View } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import { useTheme, palette } from '../theme';
type Icon = React.ComponentProps<typeof Feather>['name'];
export function Choice({ text, on, press }: { text: string; on: boolean; press: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={press}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        borderRadius: 24,
        borderWidth: 1,
        borderColor: on ? palette.deepIndigo : t.border,
        backgroundColor: on ? palette.deepIndigo : t.surface,
        minHeight: 44,
        paddingHorizontal: 14,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      {on && <Feather name="check" size={15} color="white" />}
      <Text style={{ color: on ? 'white' : t.text, fontWeight: '600' }}>{text}</Text>
    </Pressable>
  );
}
export function Shortcut({
  icon,
  title,
  press,
  expanded,
}: {
  icon: Icon;
  title: string;
  press: () => void;
  expanded?: boolean;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      onPress={press}
      style={({ pressed }) => ({
        backgroundColor: pressed ? t.soft : t.surface,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        padding: 12,
        borderRadius: 16,
        borderColor: t.border,
        borderWidth: 1,
      })}
    >
      <View style={{ backgroundColor: t.soft, borderRadius: 12, padding: 9 }}>
        <Feather name={icon} size={19} color={t.primary} />
      </View>
      <Text style={{ flex: 1, fontWeight: '600', fontSize: 16, color: t.text }}>{title}</Text>
      <Feather
        name={expanded === undefined ? 'chevron-right' : expanded ? 'chevron-up' : 'chevron-down'}
        size={20}
        color={t.sub}
      />
    </Pressable>
  );
}
export function Button({
  title,
  onPress,
  disabled,
  color,
}: {
  title: string;
  onPress: () => unknown;
  disabled?: boolean;
  color?: string;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 44,
        justifyContent: 'center',
        alignItems: 'center',
        paddingVertical: 10,
        paddingHorizontal: 12,
        borderRadius: 13,
        backgroundColor: pressed ? t.border : t.soft,
        flexShrink: 1,
        opacity: disabled ? 0.65 : 1,
      })}
    >
      <Text style={{ fontWeight: '700', textAlign: 'center', color: color ? t.danger : t.primary }}>
        {title}
      </Text>
    </Pressable>
  );
}
