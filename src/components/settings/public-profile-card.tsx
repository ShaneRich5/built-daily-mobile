import * as Linking from 'expo-linking';
import { useState } from 'react';
import { ActivityIndicator, Share, StyleSheet, Switch, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ExternalLinkIcon, ShareIcon, UsersIcon } from '@/components/ui/icons';
import { Radius } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type PublicProfileCardProps = {
  isLoaded: boolean;
  isPublic: boolean;
  busy: boolean;
  error: string | null;
  /** The web page others see, e.g. https://…/u/<uid>. */
  shareUrl: string | null;
  onToggle: (next: boolean) => void;
};

/**
 * Sharing: one switch, and once it's on, the link to share and a way to see
 * what others see. Same setting and page as the web's Settings › Sharing.
 */
export function PublicProfileCard({ isLoaded, isPublic, busy, error, shareUrl, onToggle }: PublicProfileCardProps) {
  const theme = useTheme();
  const [note, setNote] = useState<string | null>(null);

  const share = async () => {
    if (!shareUrl) return;
    setNote(null);
    try {
      await Share.share({ message: shareUrl });
    } catch {
      setNote('Couldn’t open sharing. Try again.');
    }
  };

  const view = async () => {
    if (!shareUrl) return;
    setNote(null);
    try {
      await Linking.openURL(shareUrl);
    } catch {
      setNote('Couldn’t open the page here. Share the link instead.');
    }
  };

  return (
    <Card radius="xl" style={styles.card}>
      <View style={styles.titleRow}>
        <View style={[styles.icon, { backgroundColor: theme.backgroundElement }]}>
          <UsersIcon size={18} color={theme.textBody} strokeWidth={2} />
        </View>
        <ThemedText type="labelStrong" accessibilityRole="header" style={styles.title}>
          Public profile
        </ThemedText>
        {isLoaded ? (
          <Switch
            value={isPublic}
            disabled={busy}
            onValueChange={onToggle}
            accessibilityLabel="Public profile"
          />
        ) : (
          <ActivityIndicator />
        )}
      </View>
      <ThemedText type="small" themeColor="textMuted">
        Your name, streak, this week and consistency chart. Never workout details or body weight.
      </ThemedText>

      {isLoaded && isPublic && shareUrl ? (
        <>
          <ThemedText type="small" selectable numberOfLines={1}>
            {shareUrl}
          </ThemedText>
          <Button label="Share your link" icon={ShareIcon} size="lg" onPress={() => void share()} />
          <Button
            label="View as others see it"
            icon={ExternalLinkIcon}
            variant="secondary"
            size="lg"
            onPress={() => void view()}
          />
        </>
      ) : null}

      {error || note ? (
        <ThemedText type="small" themeColor="danger" accessibilityRole="alert">
          {error ?? note}
        </ThemedText>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 12,
    padding: 16,
  },
  titleRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
  },
  title: {
    flex: 1,
  },
  icon: {
    alignItems: 'center',
    borderRadius: Radius.full,
    height: 32,
    justifyContent: 'center',
    width: 32,
  },
});
