import { Link, router } from 'expo-router';
import { useEffect, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { ActionButton, Brand, Card, Page } from '@/components/lumora-ui';
import { Fonts, LumoraColors } from '@/constants/theme';
import { useThemedStyles } from '@/contexts/appearance-context';
import { useAuth } from '@/contexts/auth-context';
import { useOnboarding } from '@/contexts/onboarding-context';

const tagline = 'Through every moment, keep the light.';

export default function WelcomeScreen() {
  const styles = useThemedStyles(baseStyles);
  const { isLoaded: profileLoaded, loadError, refreshProfile } = useOnboarding();
  const { session, isLoading: authLoading, error: authError } = useAuth();

  const routingForSession = useRef<string | null>(null);

  useEffect(() => {
    if (authLoading || !profileLoaded || !session) return;
    if (routingForSession.current === session.user.id) return;

    routingForSession.current = session.user.id;
    let cancelled = false;

    async function restoreAndRoute() {
      try {
        // The server is the source of truth after a restart. Do not use the
        // transient React/local-cache "completed" flag as a routing fallback.
        let nextProfile = await refreshProfile();

        // A native app can briefly wake before Supabase finishes refreshing
        // its access token. Give the persisted session a couple of chances
        // before considering onboarding incomplete.
        for (let attempt = 0; attempt < 2 && !nextProfile.completed; attempt += 1) {
          await new Promise((resolve) => setTimeout(resolve, 300));
          nextProfile = await refreshProfile();
        }

        if (!cancelled) {
          router.replace(nextProfile.completed ? '/home' : '/personal-details');
        }
      } catch (error) {
        if (!cancelled) {
          routingForSession.current = null;
          console.error('Lumora session restore failed:', error);
        }
      }
    }

    void restoreAndRoute();
    return () => {
      cancelled = true;
    };
  }, [authLoading, profileLoaded, refreshProfile, session]);

  return (
    <Page>
      <View style={styles.top}>
        <Brand />
      </View>

      <View style={styles.hero}>
        <View style={styles.lightMark}>
          <View style={styles.lightCore} />
        </View>
        <Text style={styles.title}>{tagline}</Text>
        <Text style={styles.description}>
          A private space for you and your family to hold close the moments that matter.
        </Text>
      </View>

      <Card style={styles.welcomeCard}>
        <Text style={styles.welcomeTitle}>A little more light, together.</Text>
        <Text style={styles.welcomeCopy}>
          However today feels, you belong here. Make room for memories, feelings, and the people
          beside you.
        </Text>
        <Link href="./create-account" asChild>
          <ActionButton>Create your profile</ActionButton>
        </Link>
        <Link href="./login" asChild>
          <ActionButton secondary>I already have an account</ActionButton>
        </Link>
        {authError ? <Text style={styles.signInMessage}>{authError}</Text> : null}
        {loadError ? <Text style={styles.signInMessage}>{loadError}</Text> : null}
        <Text style={styles.localNote}>
          Account, profile, and Lumora Space data are persisted through Supabase.
        </Text>
      </Card>
    </Page>
  );
}

const baseStyles = StyleSheet.create({
  top: {
    paddingTop: 8,
  },
  hero: {
    alignItems: 'center',
    paddingTop: 12,
    gap: 16,
  },
  lightMark: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: '#EBDDEB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lightCore: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: LumoraColors.primary,
    opacity: 0.88,
  },
  title: {
    maxWidth: 430,
    color: LumoraColors.primaryText,
    fontFamily: Fonts.serif,
    fontSize: 38,
    fontWeight: '600',
    lineHeight: 46,
    textAlign: 'center',
  },
  description: {
    maxWidth: 420,
    color: LumoraColors.secondaryText,
    fontFamily: Fonts.sans,
    fontSize: 16,
    lineHeight: 24,
    textAlign: 'center',
  },
  welcomeCard: {
    backgroundColor: '#FFFFFF',
    padding: 24,
  },
  welcomeTitle: {
    color: LumoraColors.primaryText,
    fontFamily: Fonts.serif,
    fontSize: 23,
    fontWeight: '600',
    lineHeight: 30,
  },
  welcomeCopy: {
    color: LumoraColors.secondaryText,
    fontFamily: Fonts.sans,
    fontSize: 15,
    lineHeight: 23,
  },
  localNote: {
    color: LumoraColors.secondaryText,
    fontFamily: Fonts.sans,
    fontSize: 12,
    textAlign: 'center',
    paddingTop: 2,
  },
  signInMessage: {
    color: LumoraColors.secondaryText,
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
});
