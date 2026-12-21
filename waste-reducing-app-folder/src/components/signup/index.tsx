import { StyleSheet, View } from "react-native";
import { Button, TextInput } from "react-native-paper";
import { authClient } from "@/lib/auth-client";
import { useState } from "react";
import { Link, router } from "expo-router";
import Toast from "react-native-toast-message";
import axios from "axios";
import { AppText } from "../text";
import { API_REQUEST_TIMEOUT_MS } from "@/lib/fetch-with-timeout";

const SignupComponent = () => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const { refetch: refetchSession } = authClient.useSession();

  const handleLogin = async () => {
    try {
      const response = await authClient.signUp.email(
        {
          email,
          password,
          name,
        },
        {
          onSuccess: async (context: any) => {
            const userId = context.data.user.id;
            const email = context.data.user.email;

            const response = await axios.post(
              `${process.env.EXPO_PUBLIC_API_URL}/user/create/`,
              {
                id: userId,
                email,
              },
              { timeout: API_REQUEST_TIMEOUT_MS },
            );
            console.log("User creation response:", response.data);
          },
        },
      );
      if (response.error) {
        console.error(response.error);
        Toast.show({
          type: "error",
          text1: response.error.message || "Signup failed",
        });
        return;
      } else {
        console.log(response);
        const loginRes = await authClient.signIn.email({
          email,
          password,
        });
        console.log(loginRes);
        if (loginRes.error) {
          Toast.show({
            type: "error",
            text1: loginRes.error.message || "Login failed",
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
      }
    } catch (e) {
      console.error("Login failed:", e);
      Toast.show({
        type: "error",
        text1: e instanceof Error ? e.message : "Signup failed",
      });
    }
  };

  return (
    <View style={styles.main}>
      <View style={styles.card}>
        <View style={styles.heading}>
          <AppText style={styles.eyebrow}>GET STARTED</AppText>
          <AppText style={styles.title}>Create your account</AppText>
          <AppText style={styles.subtitle}>
            Join us in making less waste.
          </AppText>
        </View>
        <View style={styles.item}>
          <AppText style={styles.label}>Full name</AppText>
          <TextInput
            mode="outlined"
            placeholder="Your name"
            outlineColor="#DDE5CD"
            activeOutlineColor="#526738"
            style={styles.input}
            value={name}
            onChangeText={setName}
          />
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
            placeholder="Create a password"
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
          Create an account
        </Button>
        <View style={styles.footer}>
          <AppText style={styles.footerText}>Already have an account? </AppText>
          <Link href="/login">
            <AppText style={styles.link}>Log in</AppText>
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
    gap: 18,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: "#E4E9DA",
    backgroundColor: "#FFFFFF",
  },
  heading: {
    gap: 5,
    marginBottom: 2,
  },
  eyebrow: {
    color: "#718451",
    fontSize: 13,
    letterSpacing: 1,
  },
  title: {
    color: "#263312",
    fontSize: 29,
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

export default SignupComponent;
