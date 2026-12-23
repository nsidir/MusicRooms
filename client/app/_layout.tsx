import "../global.css";
import { Stack, ErrorBoundaryProps } from 'expo-router';
import Head from 'expo-router/head';
import { Platform, Text, TouchableOpacity, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Ionicons } from '@expo/vector-icons';
import { isOffline, useConnection } from '../services/connection';
import LaunchScreen from '../components/LaunchScreen';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <Head>
        <title>MusicRooms</title>
        {/* The card shown when a link is shared (Messenger, WhatsApp, Discord…); the image URL must be absolute */}
        <meta name="description" content="Listen to music and watch films together, live. Create a room and invite your friends." />
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content="MusicRooms" />
        <meta property="og:title" content="MusicRooms: listen together, live" />
        <meta property="og:description" content="Create a room, queue songs and chat with friends in perfect sync." />
        <meta property="og:image" content="https://musicrooms.socialpulse.live/og-image.png" />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta name="twitter:card" content="summary_large_image" />
      </Head>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#121212' } }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="room/[id]" />
      </Stack>
      {Platform.OS !== 'web' && <LaunchScreen />}
      <StatusBar style="light" />
    </SafeAreaProvider>
  );
}

/**
 * Last-resort screen for a crash anywhere in the app: a plain message and a
 * retry button instead of a blank page or the raw exception (shown in dev
 * builds only). Player crashes are contained earlier, by components/PlayerBoundary.
 */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const offline = isOffline(useConnection());
  return (
    <View style={{ flex: 1, backgroundColor: '#121212', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <Ionicons name={offline ? 'cloud-offline-outline' : 'alert-circle-outline'} size={44} color="#9CA3AF" />
      <Text style={{ color: 'white', fontSize: 18, fontWeight: 'bold', marginTop: 12 }}>
        {offline ? 'You\u2019re offline' : 'Something went wrong'}
      </Text>
      <Text style={{ color: '#9CA3AF', marginTop: 8, textAlign: 'center' }}>
        {offline
          ? 'This screen needs a connection. Try again when you\u2019re back online.'
          : 'This screen hit a problem. Trying again usually fixes it.'}
      </Text>
      {__DEV__ && <Text style={{ color: '#6B7280', marginTop: 8, fontSize: 12, textAlign: 'center' }} numberOfLines={4}>{error.message}</Text>}
      <TouchableOpacity onPress={retry} style={{ marginTop: 20, backgroundColor: '#E11D48', paddingHorizontal: 24, paddingVertical: 12, borderRadius: 999 }}>
        <Text style={{ color: 'white', fontWeight: 'bold' }}>Try again</Text>
      </TouchableOpacity>
    </View>
  );
}
