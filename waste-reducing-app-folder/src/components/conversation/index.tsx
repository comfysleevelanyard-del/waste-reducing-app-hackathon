import {
  getConversations,
  type Conversation,
} from "@/lib/functions";
import { continueConversationStream } from "@/lib/conversation-stream";
import {
  Alert,
  ActivityIndicator,
  Image,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import Markdown from "react-native-markdown-display";
import { authClient } from "@/lib/auth-client";
import { useEffect, useState } from "react";
import { AppText } from "../text";

const ConversationComponent = ({ id }: { id: string }) => {
  const [conversations, setConversations] = useState<Conversation | null>(null);
  const [content, setContent] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let isActive = true;

    async function run() {
      setLoadError(null);
      try {
        const cookie = await authClient.getCookie();
        const result = await getConversations(cookie, id);
        if (isActive) setConversations(result);
      } catch (error) {
        if (isActive) {
          setLoadError(
            error instanceof Error ? error.message : "Please try again.",
          );
        }
      }
    }

    void run();
    return () => {
      isActive = false;
    };
  }, [id, retryCount]);

  const onSubmitNewMessage = async () => {
    const message = content.trim();
    if (!conversations?.conversationId || !message || isSending) return;

    const localMessageId = `local-${Date.now()}`;
    const assistantMessageId = `${localMessageId}-assistant`;
    setIsSending(true);
    try {
      const cookie = await authClient.getCookie();
      setConversations((current) =>
        current
          ? {
              ...current,
              messages: [
                ...current.messages,
                { id: localMessageId, message, role: "user" },
                { id: assistantMessageId, message: "", role: "system" },
              ],
            }
          : current,
      );
      setContent("");

      try {
        await continueConversationStream(
          cookie,
          conversations.conversationId,
          message,
          (chunk) => {
            setConversations((current) =>
              current
                ? {
                    ...current,
                    messages: current.messages.map((item) =>
                      item.id === assistantMessageId
                        ? { ...item, message: item.message + chunk }
                        : item,
                    ),
                  }
                : current,
            );
          },
        );
      } catch (error) {
        setConversations((current) =>
          current
            ? {
                ...current,
                messages: current.messages.filter(
                  (item) =>
                    item.id !== assistantMessageId &&
                    item.id !== localMessageId,
                ),
              }
            : current,
        );
        setContent(message);
        throw error;
      }
      setConversations(await getConversations(cookie, id));
    } catch (error) {
      Alert.alert(
        "Could not send message",
        error instanceof Error ? error.message : "Please try again.",
      );
    } finally {
      setIsSending(false);
    }
  };

  if (!conversations) {
    return (
      <View style={styles.loading}>
        {loadError ? (
          <>
            <AppText style={styles.loadingText}>
              Could not load conversation: {loadError}
            </AppText>
            <Pressable
              accessibilityRole="button"
              onPress={() => setRetryCount((count) => count + 1)}
              style={styles.sendButton}
            >
              <AppText style={styles.sendText}>Try again</AppText>
            </Pressable>
          </>
        ) : (
          <>
            <ActivityIndicator color="#526738" />
            <AppText style={styles.loadingText}>
              Loading conversation...
            </AppText>
          </>
        )}
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Image
        source={{ uri: conversations.image }}
        accessibilityLabel={conversations.prediction}
        style={styles.image}
      />
      <AppText style={styles.title}>
        {conversations.prediction.split("_").join(" ")}
      </AppText>
      <View style={styles.messages}>
        {conversations.messages.map((item) => {
          const isUser = item.role === "user";
          return (
            <View
              key={item.id}
              style={[
                styles.message,
                isUser ? styles.userMessage : styles.aiMessage,
              ]}
            >
              {isUser ? (
                <AppText style={styles.userText}>{item.message}</AppText>
              ) : (
                <Markdown style={markdownStyles}>{item.message}</Markdown>
              )}
            </View>
          );
        })}
      </View>
      <View style={styles.composer}>
        <TextInput
          placeholder="Write a message..."
          placeholderTextColor="#7A826D"
          style={styles.input}
          value={content}
          onChangeText={setContent}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Send message"
          disabled={isSending || !content.trim()}
          onPress={onSubmitNewMessage}
          style={({ pressed }) => [
            styles.sendButton,
            pressed && styles.sendButtonPressed,
            isSending && styles.sendButtonSending,
          ]}
        >
          {isSending ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <AppText style={styles.sendText}>Send</AppText>
          )}
        </Pressable>
      </View>
    </View>
  );
};

const markdownStyles = StyleSheet.create({
  body: {
    color: "#263312",
    fontSize: 16,
    lineHeight: 23,
  },
  text: {
    color: "#263312",
  },
  paragraph: {
    marginTop: 0,
    marginBottom: 8,
  },
  heading1: {
    color: "#263312",
    fontSize: 23,
    fontWeight: "bold",
  },
  heading2: {
    color: "#263312",
    fontSize: 20,
    fontWeight: "bold",
  },
  heading3: {
    color: "#263312",
    fontSize: 18,
    fontWeight: "bold",
  },
  strong: {
    fontWeight: "bold",
  },
  em: {
    fontStyle: "italic",
  },
  bullet_list: {
    marginVertical: 4,
  },
  ordered_list: {
    marginVertical: 4,
  },
  list_item: {
    marginVertical: 2,
  },
  code_inline: {
    color: "#263312",
    backgroundColor: "#E2E9D5",
  },
  fence: {
    color: "#263312",
    backgroundColor: "#E2E9D5",
    borderColor: "#D2DCC0",
  },
  blockquote: {
    backgroundColor: "#E2E9D5",
    borderColor: "#8AA174",
  },
});

const styles = StyleSheet.create({
  container: {
    padding: 16,
    gap: 16,
  },
  image: {
    width: "100%",
    height: 240,
    borderRadius: 20,
    backgroundColor: "#E8EDDF",
  },
  title: {
    color: "#263312",
    fontSize: 24,
  },
  messages: {
    gap: 12,
    paddingBottom: 24,
  },
  composer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  input: {
    flex: 1,
    minHeight: 52,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: "#DDE5CD",
    borderRadius: 18,
    backgroundColor: "#FFFFFF",
    color: "#263312",
    fontSize: 16,
  },
  sendButton: {
    minWidth: 72,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 18,
    borderRadius: 16,
    backgroundColor: "#526738",
  },
  sendButtonPressed: {
    backgroundColor: "#3F512C",
  },
  sendButtonSending: {
    backgroundColor: "#354723",
  },
  sendText: {
    color: "#FFFFFF",
    fontSize: 16,
  },
  message: {
    maxWidth: "85%",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 18,
  },
  aiMessage: {
    alignSelf: "flex-start",
    backgroundColor: "#F0F3E9",
    borderBottomLeftRadius: 5,
  },
  userMessage: {
    alignSelf: "flex-end",
    backgroundColor: "#526738",
    borderBottomRightRadius: 5,
  },
  aiText: {
    color: "#263312",
    fontSize: 16,
    lineHeight: 23,
  },
  userText: {
    color: "#FFFFFF",
    fontSize: 16,
    lineHeight: 23,
  },
  loading: {
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    padding: 40,
  },
  loadingText: {
    color: "#68715C",
    fontSize: 16,
  },
});

export default ConversationComponent;
