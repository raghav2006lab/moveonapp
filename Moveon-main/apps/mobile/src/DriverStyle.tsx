import React from "react";
import {
  View,
  Text,
  Pressable,
  Alert,
  StyleSheet,
  Image,
  useWindowDimensions,
} from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { faces, vehicles } from "./DriverArt";

export const ink = "#102A32",
  green = "#006956",
  mint = "#D7F6E9",
  sub = "#50666C";
export const styles = StyleSheet.create({
  title: {
    color: ink,
    fontSize: 30,
    fontWeight: "800",
    letterSpacing: -1.15,
    lineHeight: 36,
  },
  desc: { color: sub, fontSize: 15, lineHeight: 22 },
  label: { color: ink, fontWeight: "700", fontSize: 15 },
  field: {
    minHeight: 55,
    backgroundColor: "#F3F7F6",
    color: ink,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: "#D5E2DF",
    paddingHorizontal: 16,
    fontSize: 17,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  eyebrow: {
    color: green,
    fontSize: 12,
    letterSpacing: 1.2,
    fontWeight: "800",
  },
  tile: {
    borderWidth: 1,
    borderColor: "#DFE8E6",
    borderRadius: 18,
    padding: 15,
    backgroundColor: "white",
  },
});
const s = styles;
export function Header({ back }: { back?: () => void }) {
  return (
    <View style={[s.row, { justifyContent: "space-between" }]}>
      <View style={s.row}>
        {back ? (
          <Pressable accessibilityLabel="Back" hitSlop={10} onPress={back}>
            <Feather name="arrow-left" size={23} color={ink} />
          </Pressable>
        ) : (
          <View
            style={{ padding: 8, backgroundColor: green, borderRadius: 13 }}
          >
            <Feather name="navigation" color={mint} size={20} />
          </View>
        )}
        <Text
          style={{
            color: ink,
            fontSize: 21,
            fontWeight: "900",
            letterSpacing: -0.8,
          }}
        >
          MoveOn <Text style={{ color: green, fontWeight: "500" }}>Driver</Text>
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        onPress={() =>
          Alert.alert(
            "Driver help",
            "Use your registered Indian mobile number. If a code is delayed, wait 30 seconds before requesting another. Your setup resumes on this device. Never share a sign-in code or upload real documents in the test app.",
          )
        }
        style={{ padding: 11, backgroundColor: "#F1F6F5", borderRadius: 24 }}
      >
        <Text style={s.label}>Help</Text>
      </Pressable>
    </View>
  );
}
export function CTA({
  label,
  onPress,
  disabled = false,
  secondary = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.row,
        {
          justifyContent: "center",
          minHeight: 55,
          borderRadius: 16,
          padding: 10,
          backgroundColor: disabled ? "#E2EAE8" : secondary ? "#EFF5F3" : ink,
          opacity: pressed ? 0.78 : 1,
        },
      ]}
    >
      <Text
        style={{
          color: disabled ? sub : secondary ? ink : "white",
          fontWeight: "700",
          fontSize: 17,
        }}
      >
        {label}
      </Text>
      {!secondary && (
        <Feather name="arrow-right" color={disabled ? sub : mint} size={19} />
      )}
    </Pressable>
  );
}
export function Portraits() {
  const { height, width } = useWindowDimensions();
  const h = Math.min(264, height * 0.29, width * 0.64);
  return (
    <View style={{ flexDirection: "row", gap: 7, height: h }}>
      {[0, 1, 2].map((i) => (
        <View
          key={i}
          style={{
            flex: 1,
            overflow: "hidden",
            borderRadius: 22,
            marginTop: i === 1 ? 0 : 15,
            marginBottom: i === 1 ? 15 : 0,
            backgroundColor: mint,
          }}
        >
          <Image
            source={{ uri: faces }}
            resizeMode="cover"
            style={{
              width: "300%",
              height: "100%",
              position: "absolute",
              left: i === 0 ? "0%" : i === 1 ? "-100%" : "-200%",
            }}
          />
        </View>
      ))}
    </View>
  );
}
export function Motor({ index }: { index: number }) {
  return (
    <View
      style={{
        width: 86,
        height: 76,
        overflow: "hidden",
        backgroundColor: "white",
        borderRadius: 15,
      }}
    >
      <Image
        source={{ uri: vehicles }}
        resizeMode="contain"
        style={{ width: 258, height: 76, left: -86 * index }}
      />
    </View>
  );
}
