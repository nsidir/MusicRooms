import React from "react";
import { Stack, useRouter } from "expo-router";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import MyMusic from "../components/offline/MyMusic";

/** The phone's own music as a screen (home page → My music). */
export default function MyMusicScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const exit = () => (router.canGoBack() ? router.back() : router.replace("/"));

  return (
    <View className="flex-1 bg-dark" style={{ paddingTop: insets.top + 12, paddingBottom: insets.bottom }}>
      <Stack.Screen options={{ title: "My music" }} />
      <MyMusic onExit={exit} />
    </View>
  );
}
