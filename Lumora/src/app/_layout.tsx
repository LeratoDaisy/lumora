import { DefaultTheme, Stack, ThemeProvider, router, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { View } from 'react-native';
import { useEffect, useRef } from 'react';

import { AppearanceProvider, useAppearance } from '@/contexts/appearance-context';
import { OnboardingProvider, useOnboarding } from '@/contexts/onboarding-context';
import { MemoryProvider } from '@/contexts/memory-context';
import { CheckInProvider } from '@/contexts/check-in-context';
import { EngagementProvider } from '@/contexts/engagement-context';
import { AuthProvider, useAuth } from '@/contexts/auth-context';

export default function RootLayout() {
  return (
    <AppearanceProvider>
      <AuthProvider>
        <AppNavigation />
      </AuthProvider>
    </AppearanceProvider>
  );
}

function AppNavigation() {
  const { colors, resolvedAppearance, isLoaded } = useAppearance();
  if (!isLoaded) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.softSurface }}>
        <StatusBar style={resolvedAppearance === 'dark' ? 'light' : 'dark'} />
      </View>
    );
  }
  const navigationTheme = {
    ...DefaultTheme,
    dark: resolvedAppearance === 'dark',
    colors: {
      ...DefaultTheme.colors,
      primary: colors.primary,
      background: colors.softSurface,
      card: colors.warmSurface,
      text: colors.primaryText,
      border: colors.border,
      notification: colors.primary,
    },
  };

  return (
    <ThemeProvider value={navigationTheme}>
      <OnboardingProvider>
        <NavigationGuard />
        <MemoryProvider>
          <CheckInProvider>
            <EngagementProvider>
              <StatusBar style={resolvedAppearance === 'dark' ? 'light' : 'dark'} />
              <Stack
                screenOptions={{
                  headerShown: false,
                  contentStyle: { backgroundColor: colors.softSurface },
                }}>
                <Stack.Screen name="index" />
                <Stack.Screen name="(tabs)" />
                <Stack.Screen name="login" />
                <Stack.Screen name="memory/create" options={{ presentation: 'modal' }} />
                <Stack.Screen name="memory/[id]" />
                <Stack.Screen name="check-in" options={{ presentation: 'modal' }} />
                <Stack.Screen name="comments/[type]/[id]" />
              </Stack>
            </EngagementProvider>
          </CheckInProvider>
        </MemoryProvider>
      </OnboardingProvider>
    </ThemeProvider>
  );
}

function NavigationGuard() {
  const { session } = useAuth();
  const { profile, isLoaded: profileLoaded, refreshProfile } = useOnboarding();
  const segments = useSegments();
  const refreshedUserId = useRef<string | null>(null);

  useEffect(() => {
    if (!session?.user.id || !profileLoaded) return;
    if (refreshedUserId.current === session.user.id) return;

    refreshedUserId.current = session.user.id;
    void refreshProfile().catch(() => {
      // Keep the cached profile if Supabase is temporarily unavailable.
    });
  }, [profileLoaded, refreshProfile, session?.user.id]);

  useEffect(() => {
    if (!session || !profileLoaded || !profile.completed) return;

    const route = segments[segments.length - 1];
    const onboardingRoutes = new Set([
      'create-account',
      'verification',
      'personal-details',
      'age-confirmation',
      'role-selection',
      'illness-category',
      'visual-theme',
      'space',
    ]);

    // Native navigation can restore the exact screen that was open before a
    // refresh. If that screen is an onboarding step for an already-completed
    // account, force the session into Home instead of replaying Step 3.
    if (typeof route === 'string' && onboardingRoutes.has(route)) {
      router.replace('/home');
    }
  }, [profile.completed, profileLoaded, segments, session]);
}
