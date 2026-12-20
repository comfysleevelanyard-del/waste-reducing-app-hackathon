import { authClient } from "@/lib/auth-client";
import { router } from "expo-router";
import { ScrollView, View, StyleSheet } from "react-native";
import { Button } from "react-native-paper";
import { AppText } from "../text";

const AccountComponent = () => {
  const { data: session } = authClient.useSession();

  return (
    <ScrollView>
      <View style={styles.mainContainer}>
        <View style={styles.nameContainer}>
          <AppText style={styles.nameText}>
            Welcome Back, {session?.user.name.split(" ")[0]}!
          </AppText>
          <Button
            mode="contained"
            onPress={async () => {
              await authClient.signOut();
              router.replace("/(tabs)");
            }}
          >
            Sign Out
          </Button>
        </View>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  mainContainer: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
  },

  nameContainer: {
    display: "flex",
    flexDirection: "column",
    borderWidth: 1,
    borderRadius: 5,
    padding: 10,
    gap: 15,
    marginBottom: 10,
    width: "90%",
  },

  nameText: {
    fontSize: 18,
    fontWeight: "bold",
  },
});

export default AccountComponent;
