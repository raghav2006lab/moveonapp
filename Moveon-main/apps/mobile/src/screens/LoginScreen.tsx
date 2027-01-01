import { Header, Portraits, CTA, styles as ui, ink, sub } from "../DriverStyle";
import { Alert } from "react-native";
import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  TextInput,
  Pressable,
  ActivityIndicator,
  StyleSheet,
  KeyboardAvoidingView,
  ScrollView,
  Platform,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme, palette } from "../theme";
import { useAuth } from "../auth/AuthContext";
import { api, ApiError } from "../api/client";

const RESEND_SECONDS = 30; // matches the server's wait between codes

export function LoginScreen() {
  const driver = process.env.EXPO_PUBLIC_APP_VARIANT === "driver";
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { requestOtp, signIn, google, promptLogin } = useAuth();
  const [googleToken, link] = useState<string>();
  const [account, setAccount] = useState("");
  async function startGoogle() {
    setBusy(true);
    setError(null);
    try {
      const { webClientId } = await api<{ webClientId: string }>(
        "/auth/google/config",
      );
      const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
      if (!webClientId || (Platform.OS === "ios" && !iosClientId))
        return setError(
          "Google sign-in is not configured yet. Use your mobile number.",
        );
      const { GoogleSignin } =
        require("@react-native-google-signin/google-signin") as typeof import("@react-native-google-signin/google-signin");
      GoogleSignin.configure({ webClientId, iosClientId });
      if (Platform.OS === "android") await GoogleSignin.hasPlayServices();
      await GoogleSignin.signOut().catch(()=>{});
      const r = await GoogleSignin.signIn();
      if (r.type === "cancelled") return;
      const token = r.data.idToken;
      if (!token) throw Error();
      if (!(await google(token))) {
        setAccount(
          [r.data.user.name, r.data.user.email].filter(Boolean).join(" · "),
        );
        link(token);
      }
    } catch (e) {
      setError(
        e instanceof ApiError
          ? e.message
          : "Google unavailable in this build. Continue by phone.",
      );
    } finally {
      setBusy(false);
    }
  }
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  const fail = (e: unknown) =>
    setError(
      e instanceof ApiError
        ? e.message
        : "Something went wrong. Please try again.",
    );

  const sendCode = async () => {
    setBusy(true);
    setError(null);
    try {
      await requestOtp(phone);
      setStep("code");
      setCode("");
      setWait(RESEND_SECONDS);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const verify = async () => {
    setBusy(true);
    setError(null);
    try {
      await signIn(phone, code, googleToken);
    } catch (e) {
      fail(e);
      setBusy(false);
    }
  };

  const phoneOk = /^(?:0|(?:\+|00)?91)?[6-9]\d{9}$/.test(
    phone.replace(/[\s().-]/g, ""),
  );
  const codeOk = /^\d{6}$/.test(code);

  if (driver)
    return (
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1, backgroundColor: "white" }}
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            paddingHorizontal: 21,
            paddingTop: insets.top + 10,
            paddingBottom: insets.bottom + 24,
            gap: 14,
          }}
        >
          <Header
            back={
              step === "code" && !busy
                ? () => {
                    setStep("phone");
                    setError(null);
                    setCode("");
                  }
                : undefined
            }
          />
          {step === "phone" ? (
            <>
              <Portraits />
              <Text style={ui.title}>Your drive, your hours.</Text>
              <Text style={ui.desc}>
                {googleToken
                  ? account + " · Verify your mobile to finish linking."
                  : "Enter your mobile number to get started or return to your account."}
              </Text>
              <View style={[ui.row, ui.field]}>
                <Text style={ui.label}>🇮🇳 +91</Text>
                <View
                  style={{ height: 24, width: 1, backgroundColor: "#BDCFCA" }}
                />
                <TextInput
                  accessibilityLabel="Mobile number"
                  editable={!busy}
                  autoComplete="tel"
                  value={phone}
                  onChangeText={(v) =>
                    setPhone(
                      v
                        .replace(/[^0-9]/g, "")
                        .replace(/^91(?=\d{10}$)/, "")
                        .replace(/^0(?=\d{10}$)/, ""),
                    )
                  }
                  keyboardType="phone-pad"
                  style={{ flex: 1, fontSize: 18, color: ink }}
                  placeholder="Mobile number"
                  placeholderTextColor={sub}
                />
              </View>
              <CTA
                label={busy ? "Please wait…" : "Continue"}
                disabled={!/^[6-9]\d{9}$/.test(phone) || busy || wait > 0}
                onPress={sendCode}
              />
              {wait > 0 && (
                <Text style={ui.desc}>Another code available in {wait}s</Text>
              )}
              <View style={ui.row}>
                <View
                  style={{ flex: 1, height: 1, backgroundColor: "#DEE7E4" }}
                />
                <Text style={ui.desc}>or</Text>
                <View
                  style={{ flex: 1, height: 1, backgroundColor: "#DEE7E4" }}
                />
              </View>
              <CTA
                secondary
                disabled={busy}
                label={
                  googleToken ? "Change Google account" : "Continue with Google"
                }
                onPress={startGoogle}
              />
              <Pressable
                style={{ padding: 10, alignItems: "center" }}
                onPress={() =>
                  Alert.alert(
                    "Find my account",
                    "Sign in with the same phone number or linked Google account you used previously. Your saved driver profile opens automatically.",
                  )
                }
              >
                <Text style={ui.label}>Find my account</Text>
              </Pressable>
              <Text style={[ui.desc, { fontSize: 13 }]}>
                Continue to receive a verification code by SMS. Message and data
                rates may apply.
              </Text>
            </>
          ) : (
            <>
              <Text style={ui.eyebrow}>PHONE VERIFICATION</Text>
              <Text style={ui.title}>Check your messages</Text>
              <Text style={ui.desc}>
                Enter the six digits we sent to +91 {phone}.
              </Text>
              <TextInput
                style={[
                  ui.field,
                  { letterSpacing: 8, fontSize: 23, textAlign: "center" },
                ]}
                autoFocus
                keyboardType="number-pad"
                autoComplete="sms-otp"
                textContentType="oneTimeCode"
                accessibilityLabel="Verification code"
                maxLength={6}
                value={code}
                onChangeText={setCode}
              />
              <CTA
                label={busy ? "Checking…" : "Verify number"}
                onPress={verify}
                disabled={busy || !codeOk}
              />
              <CTA
                secondary
                label={wait ? "Resend in " + wait + "s" : "Resend code"}
                onPress={sendCode}
                disabled={busy || wait > 0}
              />
            </>
          )}
          {!!error && (
            <Text accessibilityRole="alert" style={{ color: "#AB3428" }}>
              {error}
            </Text>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    );
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={{ flex: 1, backgroundColor: t.bg }}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingBottom: 32,
          paddingTop: insets.top + 14,
          paddingHorizontal: 24,
          gap: 16,
        }}
      >
        {!driver && (
          <Pressable
            disabled={busy}
            onPress={() => promptLogin(false)}
            style={{ paddingVertical: 12 }}
          >
            <Text style={{ color: t.primary }}>← Keep browsing</Text>
          </Pressable>
        )}
        {!driver &&
          step === "phone" &&
          (!googleToken ? (
            <Pressable
              disabled={busy}
              onPress={startGoogle}
              style={[
                s.input,
                {
                  justifyContent: "center",
                  alignItems: "center",
                  borderColor: t.border,
                  backgroundColor: t.surface,
                },
              ]}
            >
              <Text style={{ fontWeight: "700", color: t.text }}>
                Continue with Google
              </Text>
            </Pressable>
          ) : (
            <Pressable disabled={busy} onPress={() => link(undefined)}>
              <Text style={{ color: t.text, fontSize: 16, marginBottom: 6 }}>
                {account}
              </Text>
              <Text style={{ color: t.primary }}>
                Google verified · Change account
              </Text>
            </Pressable>
          ))}
        <Text style={{ color: t.text, fontSize: 32, fontWeight: "800" }}>
          {driver ? "MoveOn Driver" : "MoveOn"}
        </Text>
        <Text style={{ color: t.sub, fontSize: 16 }}>
          {step === "phone"
            ? googleToken
              ? "One last step. Verify your phone once for rides. Google fills missing profile details."
              : driver
                ? "Verify your mobile number. Your driver profile will be here when you return."
                : "Sign up or sign in with your mobile number."
            : `Enter the 6-digit code sent to ${phone}.`}
        </Text>

        {step === "phone" ? (
          <TextInput
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            autoComplete="tel"
            textContentType="telephoneNumber"
            placeholder="10-digit mobile number"
            placeholderTextColor={t.sub}
            accessibilityLabel="Mobile number"
            editable={!busy}
            style={[
              s.input,
              {
                color: t.text,
                borderColor: t.border,
                backgroundColor: t.surface,
              },
            ]}
          />
        ) : (
          <TextInput
            value={code}
            onChangeText={(v) => setCode(v.replace(/\D/g, "").slice(0, 6))}
            keyboardType="number-pad"
            maxLength={6}
            autoComplete="sms-otp"
            textContentType="oneTimeCode"
            placeholder="6-digit code"
            placeholderTextColor={t.sub}
            accessibilityLabel="Verification code"
            editable={!busy}
            style={[
              s.input,
              {
                color: t.text,
                borderColor: t.border,
                backgroundColor: t.surface,
                letterSpacing: 6,
              },
            ]}
          />
        )}

        {error ? (
          <Text accessibilityLiveRegion="polite" style={{ color: t.danger }}>
            {error}
          </Text>
        ) : null}

        <Pressable
          onPress={step === "phone" ? sendCode : verify}
          disabled={busy || (step === "phone" ? !phoneOk : !codeOk)}
          accessibilityRole="button"
          style={({ pressed }) => [
            s.btn,
            {
              opacity:
                busy || (step === "phone" ? !phoneOk : !codeOk)
                  ? 0.5
                  : pressed
                    ? 0.9
                    : 1,
            },
          ]}
        >
          {busy ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={s.btnText}>
              {step === "phone" ? "Send code" : "Verify and continue"}
            </Text>
          )}
        </Pressable>

        {step === "code" ? (
          <View
            style={{ flexDirection: "row", justifyContent: "space-between" }}
          >
            <Pressable
              onPress={() => {
                setStep("phone");
                setCode("");
                setError(null);
              }}
              accessibilityRole="button"
              style={{ minHeight: 44, justifyContent: "center" }}
            >
              <Text style={{ color: t.primary, fontWeight: "600" }}>
                Change number
              </Text>
            </Pressable>
            <Pressable
              onPress={sendCode}
              disabled={busy || wait > 0}
              accessibilityRole="button"
              style={{
                minHeight: 44,
                justifyContent: "center",
                opacity: wait > 0 ? 0.5 : 1,
              }}
            >
              <Text style={{ color: t.primary, fontWeight: "600" }}>
                {wait > 0 ? `Resend in ${wait}s` : "Resend code"}
              </Text>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  input: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    height: 56,
    fontSize: 20,
  },
  btn: {
    backgroundColor: palette.deepIndigo,
    borderRadius: 16,
    height: 52,
    alignItems: "center",
    justifyContent: "center",
  },
  btnText: { color: "#fff", fontSize: 16, fontWeight: "700" },
});
