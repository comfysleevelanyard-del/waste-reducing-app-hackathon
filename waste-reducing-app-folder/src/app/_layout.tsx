import { DefaultTheme, router, Stack, ThemeProvider } from "expo-router";
import { PaperProvider } from "react-native-paper";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Toast from "react-native-toast-message";
import { authClient } from "@/lib/auth-client";
import { AppText } from "../components/text";
import * as SplashScreen from "expo-splash-screen";

const CustomTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    background: "#f2f2f2",
  },
};

SplashScreen.setOptions({
  duration: 1000,
  fade: true,
});

export default function RootLayout() {
  const insets = useSafeAreaInsets();
  const { data: session } = authClient.useSession();
  console.log(session);

  return (
    <>
      <ThemeProvider value={CustomTheme}>
        <PaperProvider>
          <Stack>
            <Stack.Screen
              name="(tabs)"
              options={{
                title: "Home",
                headerShown: true,
                headerTransparent: false,
                header: () => (
                  <View style={[stylesheet.header, { paddingTop: insets.top }]}>
                    <View style={stylesheet.headerContent}>
                      <View style={stylesheet.brand}>
                        <View style={stylesheet.brandMark}>
                          <AppText style={stylesheet.brandMarkText}>T</AppText>
                        </View>
                        <View>
                          <AppText style={stylesheet.brandText}>TACL</AppText>
                          <AppText style={stylesheet.brandTagline}>
                            Take a Closer Look
                          </AppText>
                        </View>
                      </View>
                      {session ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Open account"
                          style={({ pressed }) => [
                            stylesheet.accountButton,
                            pressed && stylesheet.accountButtonPressed,
                          ]}
                          onPress={() => authClient.signOut()}
                        >
                          <View style={stylesheet.avatar}>
                            <AppText style={stylesheet.avatarText}>
                              {session.user.name.charAt(0).toUpperCase()}
                            </AppText>
                          </View>
                          <AppText style={stylesheet.accountText}>
                            {session.user.name.split(" ")[0]}
                          </AppText>
                        </Pressable>
                      ) : (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Sign in"
                          style={({ pressed }) => [
                            stylesheet.signInButton,
                            pressed && stylesheet.signInButtonPressed,
                          ]}
                          onPress={() => router.replace("/login")}
                        >
                          <AppText style={stylesheet.signInText}>
                            Sign in
                          </AppText>
                        </Pressable>
                      )}
                    </View>
                  </View>
                ),
              }}
            />
            <Stack.Screen
              name="login"
              options={{
                title: "Login",
                headerShown: true,
                headerTransparent: false,
              }}
            />
            <Stack.Screen
              name="signup"
              options={{
                title: "Sign Up",
                headerShown: true,
                headerTransparent: false,
              }}
            />
            <Stack.Screen
              name="conversation/[id]"
              options={{
                title: "Conversation",
                headerShown: true,
                headerTransparent: false,
              }}
            />
          </Stack>
        </PaperProvider>
        <Toast />
      </ThemeProvider>
    </>
  );
}

const stylesheet = StyleSheet.create({
  header: {
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#E5E9DC",
    shadowColor: "#1F2A12",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 3,
  },
  headerContent: {
    minHeight: 68,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 20,
  },
  brand: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  brandMark: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#B8CA8C",
  },
  brandMarkText: {
    color: "#263312",
    fontSize: 25,
  },
  brandText: {
    color: "#263312",
    fontSize: 24,
    lineHeight: 25,
  },
  brandTagline: {
    color: "#7A826D",
    fontSize: 11,
    lineHeight: 14,
  },
  accountButton: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingLeft: 5,
    paddingRight: 12,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: "#DDE5CD",
    backgroundColor: "#F5F8EE",
  },
  accountButtonPressed: {
    backgroundColor: "#E7EDDA",
  },
  avatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#263312",
  },
  avatarText: {
    color: "#FFFFFF",
    fontSize: 16,
  },
  accountText: {
    color: "#263312",
    fontSize: 15,
  },
  signInButton: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 18,
    borderRadius: 22,
    backgroundColor: "#263312",
  },
  signInButtonPressed: {
    backgroundColor: "#3C4D25",
  },
  signInText: {
    color: "#FFFFFF",
    fontSize: 15,
  },
});
