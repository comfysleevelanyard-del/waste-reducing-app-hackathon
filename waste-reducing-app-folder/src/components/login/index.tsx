import { StyleSheet, View } from "react-native";
import { Button, TextInput } from "react-native-paper";
import { authClient } from "@/lib/auth-client";
import { useState } from "react";
import { Link, router } from "expo-router";
import Toast from "react-native-toast-message";
import { AppText } from "../text";

const LoginComponent = () => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { refetch: refetchSession } = authClient.useSession();

  const handleLogin = async () => {
    try {
      const response = await authClient.signIn.email({
        email,
        password,
      });
      if (response.error) {
        Toast.show({
          type: "error",
          text1: response.error.message || "Login failed",
        });
        return;
      } else {
        await refetchSession();
        Toast.show({
          type: "success",
          text1: "Login successful!",
        });
        router.replace("/(tabs)");
      }
    } catch (e) {
      console.error("Login failed:", e);
      Toast.show({
        type: "error",
        text1: e instanceof Error ? e.message : "Login failed",
      });
    }
  };

  return (
    <View style={styles.main}>
      <View style={styles.card}>
        <View style={styles.heading}>
          <AppText style={styles.eyebrow}>WELCOME BACK</AppText>
          <AppText style={styles.title}>Log in</AppText>
          <AppText style={styles.subtitle}>Pick up where you left off.</AppText>
        </View>
        <View style={styles.item}>
          <AppText style={styles.label}>Email address</AppText>
          <TextInput
            mode="outlined"
            placeholder="you@example.com"
            keyboardType="email-address"
            autoCapitalize="none"
            outlineColor="#DDE5CD"
            activeOutlineColor="#526738"
            style={styles.input}
            value={email}
            onChangeText={setEmail}
          />
        </View>
        <View style={styles.item}>
          <AppText style={styles.label}>Password</AppText>
          <TextInput
            mode="outlined"
            placeholder="Enter your password"
            secureTextEntry
            outlineColor="#DDE5CD"
            activeOutlineColor="#526738"
            style={styles.input}
            value={password}
            onChangeText={setPassword}
          />
        </View>
        <Button
          mode="contained"
          onPress={handleLogin}
          buttonColor="#526738"
          textColor="#FFFFFF"
          style={styles.submitButton}
          contentStyle={styles.submitButtonContent}
          labelStyle={styles.submitButtonLabel}
        >
          Log in
        </Button>
        <View style={styles.footer}>
          <AppText style={styles.footerText}>New here? </AppText>
          <Link href="/signup">
            <AppText style={styles.link}>Create an account</AppText>
          </Link>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  main: {
    flexGrow: 1,
    minHeight: "100%",
    justifyContent: "center",
    padding: 20,
    backgroundColor: "#F4F6EF",
  },
  card: {
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
    padding: 24,
    gap: 20,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: "#E4E9DA",
    backgroundColor: "#FFFFFF",
  },
  heading: {
    gap: 5,
    marginBottom: 4,
  },
  eyebrow: {
    color: "#718451",
    fontSize: 13,
    letterSpacing: 1,
  },
  title: {
    color: "#263312",
    fontSize: 32,
  },
  subtitle: {
    color: "#68715C",
    fontSize: 16,
  },
  item: {
    gap: 7,
  },
  label: {
    color: "#354426",
    fontSize: 16,
  },
  input: {
    backgroundColor: "#FFFFFF",
  },
  submitButton: {
    marginTop: 2,
    borderRadius: 14,
  },
  submitButtonContent: {
    minHeight: 50,
  },
  submitButtonLabel: {
    fontSize: 16,
  },
  footer: {
    flexDirection: "row",
    justifyContent: "center",
    flexWrap: "wrap",
  },
  footerText: {
    color: "#68715C",
    fontSize: 15,
  },
  link: {
    color: "#526738",
    fontSize: 15,
    textDecorationLine: "underline",
  },
});

export default LoginComponent;
