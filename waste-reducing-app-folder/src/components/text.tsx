import { Text, TextProps, StyleSheet } from "react-native";

export function AppText({ style, ...props }: TextProps) {
  return <Text style={[styles.defaultText, style]} {...props} />;
}

const styles = StyleSheet.create({
  defaultText: {
    fontFamily: "Itim_400Regular",
  },
});
