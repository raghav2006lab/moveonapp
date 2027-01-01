import React, { useEffect, useState } from "react";
import {
  ScrollView,
  Text,
  View,
  TextInput,
  Pressable,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  BackHandler,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Feather from "@expo/vector-icons/Feather";
import * as SecureStore from "expo-secure-store";
import { api } from "./api/client";
type Mode="Bike"|"Cab"|"Auto"|"Mini-truck";
import { useTheme } from "./theme";
import { useAuth } from "./auth/AuthContext";
import {
  Header,
  CTA,
  Motor,
  styles as s,
  green,
  mint,
  sub,
  ink,
} from "./DriverStyle";
import { Vehicles } from "./components/RideSetup";

export type Profile = {
  name: string;
  city: string;
  vehicle: Mode;
  model: string;
  colour: string;
  plate: string;
};
type RecordData = {
  profile: Profile | null;
  last4: string;
  simulated: boolean;
};
type User = { id: string; email?: string; full_name?: string; phone: string };
type Draft = Profile & {
  email: string;
  referral: string;
  language: string;
  checks: string[];
  step: number;
};
const path = "/dispatch/profile";
const initial: Draft = {
  name: "",
  city: "",
  vehicle: "Cab",
  model: "",
  colour: "",
  plate: "DEMO-01",
  email: "",
  referral: "",
  language: "",
  checks: [],
  step: 0,
};
const options: [Mode, string, string][] = [
  ["Bike", "Bike", "Motorcycle or scooter"],
  ["Cab", "Commercial car", "Drive a licensed cab"],
  ["Mini-truck","Mini-truck","Local and intercity parcels"],
  ["Auto", "Auto rickshaw", "Three-wheeler trips"],
];
const tasks = [
  "Driving licence",
  "Profile picture",
  "Aadhaar or identity card",
  "Registration certificate (RC)",
  "Preferred language",
];
const icons = [
  "credit-card",
  "camera",
  "shield",
  "file-text",
  "globe",
] as const;
const valid = (v: string) => v.trim().length >= 2;
const plateOK = (v: string) => /^DEMO-[A-Z0-9]{1,8}$/.test(v.trim());
export function DriverHome({
  children,
  full = false,
}: {
  full?: boolean;
  children?: (
    profile: Profile,
    edit: () => void,
    simulated: boolean,
  ) => React.ReactNode;
}) {
  const t = useTheme(),
    { signOut } = useAuth();
  const [data, load] = useState<RecordData>(),
    [form, set] = useState(initial);
  const [key, identify] = useState(""),
    [retry, again] = useState(0);
  const [error, report] = useState(""),
    [busy, wait] = useState(false),
    [detail, open] = useState(-1);
  const { step, checks, language, vehicle } = form;
  function patch(change: Partial<Draft>) {
    report("");
    set((old) => ({ ...old, ...change }));
  }
  useEffect(() => {
    let alive = true;
    (async () => {
      const u = await api<User>("/profile");
      const r: RecordData = full
        ? { profile: null, simulated: false, last4: u.phone.slice(-4) }
        : await api<RecordData>(path);
      const k = (full ? "driver_application_" : "driver_preview_") + u.id;
      await SecureStore.setItemAsync("active_driver_draft",k);
      const raw = await SecureStore.getItemAsync(k);
      const draft: Partial<Draft> = raw ? JSON.parse(raw) : {};
      if (!alive) return;
      set({
        ...initial,
        name: (u.full_name || "").slice(0, 48),
        email: u.email || "",
        ...draft,
        ...r.profile,
        step: r.profile ? -1 : Math.max(0, draft.step ?? 0),
      });
      load(r);
      identify(k);
    })().catch((e) => {
      if (alive) report(e.message);
    });
    return () => {
      alive = false;
    };
  }, [retry, full]);
  const writes = React.useRef(Promise.resolve());
  useEffect(() => {
    if (!key || !data || step < 0) return;
    writes.current = writes.current
      .then(() => SecureStore.setItemAsync(key, JSON.stringify(form)))
      .catch(() => report("Could not save progress on this phone."));
  }, [key, form, data]);
  function back() {
    if (busy) return;
    if (detail >= 0) {
      open(-1);
      report("");
      return;
    }
    if (step === 0 && data?.profile) {
      set({ ...form, ...data.profile, step: -1 });
      return;
    }
    patch({ step: Math.max(0, step - 1) });
  }
  const canBack = step > 0 || !!data?.profile;
  useEffect(() => {
    if (!canBack || step < 0) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      back();
      return true;
    });
    return () => sub.remove();
  });
  function field(
    k: "email" | "name" | "city" | "referral" | "model" | "colour" | "plate",
    title: string,
    hint: string,
  ) {
    return (
      <View style={{ gap: 8 }}>
        <Text style={s.label}>{title}</Text>
        <TextInput
          accessibilityLabel={title}
          editable={!busy}
          style={s.field}
          placeholderTextColor={sub}
          placeholder={hint}
          value={form[k]}
          maxLength={
            k === "email"
              ? 150
              : k === "plate"
                ? 13
                : k === "referral"
                  ? 24
                  : 48
          }
          autoCapitalize={
            k === "email"
              ? "none"
              : k === "plate" || k === "referral"
                ? "characters"
                : "words"
          }
          autoCorrect={false}
          keyboardType={k === "email" ? "email-address" : "default"}
          onChangeText={(v) =>
            patch({ [k]: k === "plate" ? v.toUpperCase() : v })
          }
        />
      </View>
    );
  }
  const complete = (i: number) =>
    i === 4
      ? !!language
      : checks.includes(tasks[i]) &&
        (i !== 3 ||
          (valid(form.model) && valid(form.colour) && plateOK(form.plate)));
  const count = tasks.filter((_, i) => complete(i)).length;
  async function next() {
    report("");
    wait(true);
    try {
      if (step === 0) {
        await api("/profile", {
          method: "PATCH",
          body: {
            fullName: form.name.trim(),
            email: form.email.trim().toLowerCase(),
          },
        });
        patch({ step: 1 });
      } else if (step < 3) patch({ step: step + 1 });
      else if (detail >= 0) {
        patch({ checks: Array.from(new Set([...checks, tasks[detail]])) });
        open(-1);
      } else if (!full && count === tasks.length) {
        const { name, city, model, colour, plate } = form;
        const r = await api<RecordData>(path, {
          method: "POST",
          body: {
            name,
            city,
            vehicle,
            model,
            colour,
            plate,
            simulateDocuments: true,
          },
        });
        load(r);
        patch({ step: -1 });
      }
    } catch (e) {
      report((e as Error).message);
    } finally {
      wait(false);
    }
  }
  if (data?.profile && step < 0 && children)
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }}>
          {children(
            data.profile,
            () => {
              open(-1);
              patch({ ...data.profile!, step: 0 });
            },
            data.simulated,
          )}

      </SafeAreaView>
    );
  const enabled =
    step === 0
      ? valid(form.name) &&
        /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.trim())
      : step === 1
        ? valid(form.city)
        : step === 2
          ? true
          : detail === 4
            ? !!language
            : detail === 3
              ? valid(form.model) && valid(form.colour) && plateOK(form.plate)
              : detail >= 0 || count === 5;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: "white" }}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View
          style={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12 }}
        >
          <Header back={canBack ? back : undefined} />
        </View>
        <ScrollView
          key={step + "-" + detail}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 21, gap: 18, flexGrow: 1 }}
        >
          {!data ? (
            !error ? (
              <ActivityIndicator color={green} />
            ) : (
              <CTA
                label="Retry"
                onPress={() => {
                  report("");
                  again(retry + 1);
                }}
              />
            )
          ) : (
            <>
              <View style={s.row}>
                {["Account", "City", "Vehicle", "Setup"].map((a, i) => (
                  <View key={a} style={{ flex: 1, gap: 7 }}>
                    <View
                      style={{
                        height: 4,
                        borderRadius: 4,
                        backgroundColor: i <= step ? green : "#E4ECEA",
                      }}
                    />
                    <Text
                      style={{
                        color: i <= step ? green : sub,
                        fontSize: 12,
                        fontWeight: step === i ? "800" : "500",
                      }}
                    >
                      {a}
                    </Text>
                  </View>
                ))}
              </View>
              {step === 0 ? (
                <>
                  <Text style={s.title}>Your driver account</Text>
                  <View style={s.row}>
                    <Feather name="check-circle" size={18} color={green} />
                    <Text style={{ color: green, fontWeight: "600" }}>
                      Verified mobile · •••• {data.last4}
                    </Text>
                  </View>
                  {field("email", "Email address", "you@example.com")}
                  {field("name", "Full name", "As shown on your licence")}
                  <Text style={s.desc}>
                    These details are shared with your MoveOn account.
                  </Text>
                </>
              ) : step === 1 ? (
                <>
                  <View
                    style={{
                      alignSelf: "flex-start",
                      backgroundColor: mint,
                      padding: 15,
                      borderRadius: 20,
                    }}
                  >
                    <Feather name="map-pin" color={green} size={32} />
                  </View>
                  <Text style={s.title}>Where will you drive?</Text>
                  {field("city", "Your city", "Enter your city")}
                  <View style={[s.row, { flexWrap: "wrap" }]}>
                    {["Chandigarh", "Mohali", "Panchkula", "Karnal"].map(
                      (c) => (
                        <Pressable
                          key={c}
                          onPress={() => patch({ city: c })}
                          style={{
                            borderRadius: 22,
                            padding: 12,
                            backgroundColor: c === form.city ? mint : "#F1F5F4",
                          }}
                        >
                          <Text style={{ color: green, fontWeight: "600" }}>
                            {c}
                          </Text>
                        </Pressable>
                      ),
                    )}
                  </View>
                  {field(
                    "referral",
                    "Referral code (optional)",
                    "Enter a code",
                  )}
                  <Text style={s.desc}>
                    Referral codes are saved on this device. Rewards are
                    unavailable in this build.
                  </Text>
                </>
              ) : step === 2 ? (
                <>
                  <Text style={s.title}>What will you drive?</Text>
                  {options.map(([id, title, caption], i) => {
                    const selected = vehicle === id,
                      locked = full && id !== "Cab";
                    return (
                      <Pressable
                        key={id}
                        disabled={locked || busy}
                        accessibilityRole="radio"
                        accessibilityState={{
                          checked: selected,
                          disabled: locked,
                        }}
                        onPress={() => {
                          if (!selected)
                            patch({
                              vehicle: id,
                              model: "",
                              colour: "",
                              checks: checks.filter((x) => x !== tasks[3]),
                            });
                        }}
                        style={[
                          s.tile,
                          s.row,
                          {
                            borderWidth: 2,
                            borderColor: selected ? green : "#E3EAE8",
                            backgroundColor: selected ? "#F0FBF6" : "white",
                          },
                        ]}
                      >
                        <View style={{ flex: 1, gap: 6 }}>
                          <Feather
                            name={selected ? "check-circle" : "circle"}
                            color={selected ? green : sub}
                            size={20}
                          />
                          <Text style={[s.label, { fontSize: 18 }]}>
                            {title}
                          </Text>
                          <Text style={s.desc}>
                            {locked ? "Preview only" : caption}
                          </Text>
                        </View>
                        {id==="Mini-truck"?<Feather name="truck" color={green} size={44}/>:<Motor index={i===3?2:i} />}
                      </Pressable>
                    );
                  })}
                </>
              ) : (
                <>
                  <Pressable
                    onPress={() => {
                      open(-1);
                      patch({ step: 1 });
                    }}
                    style={s.row}
                  >
                    <Text
                      numberOfLines={1}
                      style={[s.label, { flex: 1, color: green }]}
                    >
                      {form.city} · {options.find((o) => o[0] === vehicle)?.[1]}
                    </Text>
                    <Feather name="edit-2" color={green} size={17} />
                  </Pressable>
                  {full ? (
                    <>
                      <Text style={s.title}>
                        Welcome, {form.name.split(" ")[0]}
                      </Text>
                      <Text style={s.desc}>
                        Register your commercial car and submit documents for
                        staff review. Approval does not enable instant trips
                        yet.
                      </Text>
                      <Vehicles cat="TAXI" />
                    </>
                  ) : detail < 0 ? (
                    <>
                      <Text style={s.title}>
                        Welcome, {form.name.trim().split(" ")[0]}
                      </Text>
                      <View style={[s.tile, { backgroundColor: ink, gap: 12 }]}>
                        <Text
                          style={{
                            color: "white",
                            fontSize: 17,
                            fontWeight: "700",
                          }}
                        >
                          {count === 5
                            ? "Ready for a test drive"
                            : 5 - count + " steps left"}{" "}
                          · {count}/5
                        </Text>
                        <View style={s.row}>
                          {tasks.map((task, i) => (
                            <View
                              key={task}
                              style={{
                                height: 6,
                                flex: 1,
                                borderRadius: 5,
                                backgroundColor: complete(i)
                                  ? "#62E8B8"
                                  : "#416069",
                              }}
                            />
                          ))}
                        </View>
                        <Text style={{ color: "#D7E7E6" }}>
                          Test setup only. No real documents or commercial
                          approval.
                        </Text>
                      </View>
                      <View>
                        {tasks.map((task, i) => (
                          <Pressable
                            accessibilityRole="button"
                            key={task}
                            onPress={() => open(i)}
                            style={[
                              s.row,
                              {
                                paddingVertical: 16,
                                borderBottomWidth: 1,
                                borderBottomColor: "#E8EEEC",
                              },
                            ]}
                          >
                            <View
                              style={{
                                borderRadius: 13,
                                padding: 11,
                                backgroundColor: complete(i) ? mint : "#F0F5F4",
                              }}
                            >
                              <Feather
                                name={complete(i) ? "check" : icons[i]}
                                size={20}
                                color={green}
                              />
                            </View>
                            <View style={{ flex: 1, gap: 4 }}>
                              <Text style={s.label}>{task}</Text>
                              <Text
                                style={{ color: complete(i) ? green : sub }}
                              >
                                {complete(i)
                                  ? i === 4
                                    ? language
                                    : i === 3
                                      ? form.model + " · " + form.plate
                                      : "Simulated"
                                  : i ===
                                      tasks.findIndex((_, j) => !complete(j))
                                    ? "Recommended next"
                                    : "To do"}
                              </Text>
                            </View>
                            <Feather
                              name="chevron-right"
                              size={19}
                              color={sub}
                            />
                          </Pressable>
                        ))}
                      </View>
                    </>
                  ) : (
                    <>
                      <Text style={s.title}>{tasks[detail]}</Text>
                      {detail === 4 ? (
                        ["English", "हिन्दी", "ਪੰਜਾਬੀ"].map((l) => (
                          <CTA
                            key={l}
                            label={l + (language === l ? " ✓" : "")}
                            secondary={language !== l}
                            onPress={() => patch({ language: l })}
                          />
                        ))
                      ) : (
                        <>
                          <Text style={s.desc}>
                            This preview uses simulated documents. Do not enter
                            real identity numbers or registration details.
                          </Text>
                          {detail === 3 ? (
                            <>
                              {field(
                                "model",
                                "Make and model",
                                vehicle === "Cab"
                                  ? "Maruti Dzire"
                                  : vehicle === "Bike"
                                    ? "Honda Activa"
                                    : "Bajaj RE",
                              )}
                              {field("colour", "Colour", "White")}
                              {field("plate", "Test registration", "DEMO-01")}
                              <Text style={s.desc}>
                                Use DEMO- followed by 1–8 letters or digits.
                                Insurance is simulated with the RC.
                              </Text>
                            </>
                          ) : (
                            <View
                              style={[
                                s.tile,
                                { backgroundColor: mint, gap: 14 },
                              ]}
                            >
                              <Feather
                                name={icons[detail]}
                                size={36}
                                color={green}
                              />
                              <Text style={s.label}>
                                {
                                  [
                                    "Sample driving licence",
                                    "Sample driver portrait",
                                    "Sample proof of identity",
                                  ][detail]
                                }
                              </Text>
                              <Text style={s.desc}>
                                Mark this step complete for testing. No file
                                will be uploaded.
                              </Text>
                            </View>
                          )}
                        </>
                      )}
                    </>
                  )}
                </>
              )}
            </>
          )}
          {!!error && (
            <Text accessibilityRole="alert" style={{ color: "#A42E28" }}>
              {error}
            </Text>
          )}
          <Pressable
            disabled={busy}
            onPress={signOut}
            style={{ alignSelf: "center", padding: 12 }}
          >
            <Text style={s.desc}>Sign out</Text>
          </Pressable>
        </ScrollView>
        {!!data && !(full && step === 3) && (
          <View
            style={{ padding: 16, borderTopWidth: 1, borderColor: "#E6ECEB" }}
          >
            <CTA
              disabled={busy || !enabled}
              label={
                busy
                  ? "Saving…"
                  : step < 3
                    ? "Continue"
                    : detail === 4
                      ? "Save preference"
                      : detail >= 0
                        ? "Use test details"
                        : "Save & open driver home"
              }
              onPress={next}
            />
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
