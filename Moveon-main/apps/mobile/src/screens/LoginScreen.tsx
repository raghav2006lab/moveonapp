import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, Pressable, ActivityIndicator, StyleSheet, KeyboardAvoidingView, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme, palette } from '../theme';
import { useAuth } from '../auth/AuthContext';
import { ApiError } from '../api/client';

const RESEND_SECONDS = 30; // matches the server's wait between codes

export function LoginScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { requestOtp, signIn } = useAuth();
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  const fail = (e: unknown) => setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

  const sendCode = async () => {
    setBusy(true); setError(null);
    try { await requestOtp(phone); setStep('code'); setCode(''); setWait(RESEND_SECONDS); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const verify = async () => {
    setBusy(true); setError(null);
    try { await signIn(phone, code); } catch (e) { fail(e); setBusy(false); }
  };

  const phoneOk = /^(?:0|(?:\+|00)?91)?[6-9]\d{9}$/.test(phone.replace(/[\s().-]/g, ''));
  const codeOk = /^\d{6}$/.test(code);

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: t.bg }}>
      <View style={{ flex: 1, paddingTop: insets.top + 48, paddingHorizontal: 24, gap: 16 }}>
        <Text style={{ color: t.text, fontSize: 32, fontWeight: '800' }}>MoveOn</Text>
        <Text style={{ color: t.sub, fontSize: 16 }}>
          {step === 'phone' ? 'Enter your Indian mobile number to get a sign-in code.' : `Enter the 6-digit code sent to ${phone}.`}
        </Text>

        {step === 'phone' ? (
          <TextInput
            value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber"
            placeholder="10-digit mobile number" placeholderTextColor={t.sub} accessibilityLabel="Mobile number" editable={!busy}
            style={[s.input, { color: t.text, borderColor: t.border, backgroundColor: t.surface }]}
          />
        ) : (
          <TextInput
            value={code} onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" maxLength={6}
            autoComplete="sms-otp" textContentType="oneTimeCode" placeholder="6-digit code" placeholderTextColor={t.sub}
            accessibilityLabel="Verification code" editable={!busy}
            style={[s.input, { color: t.text, borderColor: t.border, backgroundColor: t.surface, letterSpacing: 6 }]}
          />
        )}

        {error ? <Text accessibilityLiveRegion="polite" style={{ color: t.danger }}>{error}</Text> : null}

        <Pressable
          onPress={step === 'phone' ? sendCode : verify} disabled={busy || (step === 'phone' ? !phoneOk : !codeOk)}
          accessibilityRole="button"
          style={({ pressed }) => [s.btn, { opacity: busy || (step === 'phone' ? !phoneOk : !codeOk) ? 0.5 : pressed ? 0.9 : 1 }]}
        >
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.btnText}>{step === 'phone' ? 'Send code' : 'Verify and continue'}</Text>}
        </Pressable>

        {step === 'code' ? (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Pressable onPress={() => { setStep('phone'); setCode(''); setError(null); }} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }}>
              <Text style={{ color: t.primary, fontWeight: '600' }}>Change number</Text>
            </Pressable>
            <Pressable onPress={sendCode} disabled={busy || wait > 0} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center', opacity: wait > 0 ? 0.5 : 1 }}>
              <Text style={{ color: t.primary, fontWeight: '600' }}>{wait > 0 ? `Resend in ${wait}s` : 'Resend code'}</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  input: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, height: 56, fontSize: 20 },
  btn: { backgroundColor: palette.deepIndigo, borderRadius: 16, height: 52, alignItems: 'center', justifyContent: 'center' },
  btnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
