import { createUserIdJWT } from "@/lib/functions";
import { authClient } from "@/lib/auth-client";
import axios from "axios";
import { Suspense, useEffect, useState } from "react";
import {
  Alert,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { AppText } from "../../components/text";
import { router } from "expo-router";
import { API_REQUEST_TIMEOUT_MS } from "@/lib/fetch-with-timeout";

async function fetchProjects() {
  const cookie = await authClient.getCookie();
  const response = await axios.post(
    `${process.env.EXPO_PUBLIC_API_URL}/cnn/get/`,
    null,
    {
      headers: {
        UserJWT: (await createUserIdJWT(cookie))!,
      },
      timeout: API_REQUEST_TIMEOUT_MS,
    },
  );
  return response.data;
}

export default function Index() {
  const { data: session, isPending } = authClient.useSession();
  const [data, setData] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const userId = session?.user.id;

  useEffect(() => {
    if (!userId) return;

    async function run() {
      setData(await fetchProjects());
    }
    run();
  }, [userId]);

  const onRefresh = async () => {
    if (!userId) return;

    setRefreshing(true);
    try {
      setData(await fetchProjects());
    } catch (error) {
      Alert.alert(
        "Could not refresh conversations",
        error instanceof Error ? error.message : "Please try again.",
      );
    } finally {
      setRefreshing(false);
    }
  };

  if (isPending) {
    return (
      <View style={styles.loginRequired}>
        <AppText style={styles.stateText}>Loading...</AppText>
      </View>
    );
  }

  if (!session) {
    return (
      <View style={styles.loginRequired}>
        <AppText style={styles.loginTitle}>Please log in</AppText>
        <AppText style={styles.stateText}>
          Log in to view your conversations.
        </AppText>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push("/login")}
          style={styles.loginButton}
        >
          <AppText style={styles.loginButtonText}>Log in</AppText>
        </Pressable>
      </View>
    );
  }

  return (
    <ScrollView
      contentContainerStyle={styles.mainContainer}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
      }
    >
      <View style={styles.content}>
        <AppText style={styles.pageTitle}>Your conversations</AppText>
        <View style={styles.conversations}>
          <Suspense
            fallback={
              <View style={styles.loadingCard}>
                <AppText style={styles.stateText}>
                  Loading your projects...
                </AppText>
              </View>
            }
          >
            {data && (data as any).projects ? (
              (data as any).projects.length > 0 ? (
                (data as any).projects.map((item: any, index: number) => (
                  <Pressable
                    key={item.id ?? index}
                    style={styles.projectCard}
                    onPress={() =>
                      router.push({
                        pathname: `/conversation/[id]`,
                        params: { id: item.id },
                      })
                    }
                  >
                    {typeof item.image === "string" &&
                      item.image.startsWith("http") && (
                        <Image
                          source={{ uri: item.image }}
                          accessibilityLabel={item.prediction}
                          style={styles.projectImage}
                        />
                      )}
                    <View style={styles.projectDetails}>
                      <AppText style={styles.projectTitle}>
                        {item.prediction.split("_").join(" ")}
                      </AppText>
                      <AppText style={styles.projectSubtitle}>
                        Waste classification
                      </AppText>
                    </View>
                  </Pressable>
                ))
              ) : (
                <View style={styles.emptyCard}>
                  <AppText style={styles.stateText}>
                    No conversations yet. Your projects will appear here.
                  </AppText>
                </View>
              )
            ) : (
              <View style={styles.loadingCard}>
                <AppText style={styles.stateText}>
                  Loading your projects...
                </AppText>
              </View>
            )}
          </Suspense>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  mainContainer: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingTop: 24,
    paddingBottom: 40,
  },
  content: {
    width: "100%",
    maxWidth: 560,
    gap: 16,
  },
  pageTitle: {
    color: "#263312",
    fontSize: 26,
  },
  conversations: {
    gap: 12,
  },
  loadingCard: {
    padding: 22,
    borderRadius: 20,
    backgroundColor: "#FFFFFF",
  },
  emptyCard: {
    padding: 22,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#E4E9DA",
    backgroundColor: "#FFFFFF",
  },
  stateText: {
    color: "#68715C",
    fontSize: 16,
  },
  loginRequired: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    padding: 24,
  },
  loginTitle: {
    color: "#263312",
    fontSize: 26,
  },
  loginButton: {
    marginTop: 8,
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 16,
    backgroundColor: "#526738",
  },
  loginButtonText: {
    color: "#FFFFFF",
    fontSize: 16,
  },
  projectCard: {
    marginBottom: 4,
    overflow: "hidden",
    borderRadius: 22,
    borderWidth: 1,
    borderColor: "#E4E9DA",
    backgroundColor: "#FFFFFF",
  },
  projectImage: {
    width: "100%",
    height: 190,
    backgroundColor: "#E8EDDF",
  },
  projectDetails: {
    padding: 18,
    gap: 5,
  },
  projectTitle: {
    color: "#263312",
    fontSize: 21,
  },
  projectSubtitle: {
    color: "#7A826D",
    fontSize: 14,
  },
});
