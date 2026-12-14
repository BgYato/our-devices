import { router } from "expo-router";
import { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { getApiBaseUrl } from "../api";
import { useSession } from "../session";

export default function AuthScreen() {
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const { restoreError, signIn } = useSession();
  const apiConfigured = Boolean(getApiBaseUrl());

  const handleSubmit = async () => {
    setErrorMessage("");
    if (!apiConfigured) {
      setErrorMessage(
        "No hay URL de la API: revisa APP_ENV y environments.json, o EXPO_PUBLIC_API_URL en our-devices-mobile/.env.",
      );
      return;
    }

    setBusy(true);
    try {
      await signIn();
      router.replace("/dashboard");
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "No se pudo completar la autenticación.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={styles.screen}
    >
      <View style={styles.authContent}>
        <View style={styles.brandMark}>
          <Text style={styles.brandMarkText}>OD</Text>
        </View>
        <Text style={styles.brandTitle}>OurDevices</Text>
        <Text style={styles.brandSubtitle}>
          Tus dispositivos, conectados y visibles desde cualquier lugar.
        </Text>

        <View style={styles.authCard}>
          <Text style={styles.formTitle}>Qué bueno verte</Text>
          <Text style={styles.formDescription}>
            Accede de forma segura con tu Cuenta bgyato para consultar tus equipos.
          </Text>

          {!apiConfigured ? (
            <Text style={styles.warning}>
              Falta configurar la dirección de la API. Revisa las instrucciones del README.
            </Text>
          ) : null}
          {restoreError ? <Text style={styles.error}>{restoreError}</Text> : null}
          {errorMessage ? <Text style={styles.error}>{errorMessage}</Text> : null}
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void handleSubmit()}
            style={({ pressed }) => [styles.button, pressed && styles.pressed, busy && styles.disabled]}
          >
            {busy ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <Text style={styles.buttonText}>Continuar con Cuenta bgyato</Text>
            )}
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const colors = {
  background: "#080e1a",
  surface: "#111b2b",
  surfaceRaised: "#172438",
  border: "#26364d",
  text: "#f1f5f9",
  secondary: "#a7b5c8",
  blue: "#60a5fa",
  white: "#ffffff",
  red: "#fca5a5",
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  authContent: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: 22,
  },
  brandMark: {
    width: 54,
    height: 54,
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 18,
    backgroundColor: "#2563eb",
  },
  brandMarkText: { color: colors.white, fontSize: 18, fontWeight: "900" },
  brandTitle: {
    marginTop: 16,
    color: colors.text,
    fontSize: 30,
    fontWeight: "800",
    textAlign: "center",
  },
  brandSubtitle: {
    maxWidth: 310,
    alignSelf: "center",
    marginTop: 7,
    marginBottom: 26,
    color: colors.secondary,
    fontSize: 14,
    lineHeight: 21,
    textAlign: "center",
  },
  authCard: {
    width: "100%",
    maxWidth: 460,
    alignSelf: "center",
    padding: 20,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 22,
    backgroundColor: colors.surface,
  },
  formTitle: { marginTop: 2, color: colors.text, fontSize: 22, fontWeight: "700" },
  formDescription: {
    marginTop: 5,
    marginBottom: 14,
    color: colors.secondary,
    fontSize: 13,
    lineHeight: 19,
  },
  button: {
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 20,
    paddingHorizontal: 18,
    borderRadius: 11,
    backgroundColor: "#2563eb",
  },
  buttonText: { color: colors.white, fontSize: 14, fontWeight: "700" },
  pressed: { opacity: 0.82 },
  disabled: { opacity: 0.65 },
  error: {
    marginTop: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: "#7f1d1d",
    borderRadius: 10,
    backgroundColor: "#3b1018",
    color: colors.red,
    fontSize: 13,
    lineHeight: 19,
  },
  warning: { marginTop: 14, color: "#fbbf24", fontSize: 12, lineHeight: 18 },
});
