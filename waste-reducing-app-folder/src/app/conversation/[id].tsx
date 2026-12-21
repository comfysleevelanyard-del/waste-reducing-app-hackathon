import ConversationComponent from "@/components/conversation";
import { useLocalSearchParams } from "expo-router";
import { ScrollView, StyleSheet, View } from "react-native";

const ConversationPage = () => {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <ScrollView
      style={styles.scrollView}
      contentContainerStyle={styles.scrollContent}
    >
      <View style={styles.content}>
        <ConversationComponent id={id} />
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    width: "100%",
  },
  content: {
    flexGrow: 1,
    minWidth: 0,
    width: "100%",
  },
});

export default ConversationPage;
