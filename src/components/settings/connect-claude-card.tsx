import { useState } from 'react';
import { ActivityIndicator, Share, StyleSheet, View } from 'react-native';

import { FormField } from '@/components/form-field';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { IconButton } from '@/components/ui/icon-button';
import { KeyRoundIcon, ShareIcon, Trash2Icon } from '@/components/ui/icons';
import { Radius } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { confirm } from '@/services/confirm';
import type { McpTokenSummary } from '@/services/mcp-tokens';

export type ConnectClaudeCardProps = {
  isLoaded: boolean;
  tokens: McpTokenSummary[];
  busy: boolean;
  error: string | null;
  /** The address Claude's custom connector points at. */
  serverUrl: string;
  /** A token that was just made: shown once, then gone. */
  newToken: string | null;
  onGenerate: (label: string) => void;
  onRevoke: (id: string) => void;
  onDismissNewToken: () => void;
};

const DATE = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/** "Created Dec 1, 2026 · Last used Dec 19, 2026", or "… · Never used". */
export function tokenMeta(token: McpTokenSummary): string {
  const day = (iso: string | null) => {
    const date = iso ? new Date(iso) : null;
    return date && !Number.isNaN(date.getTime()) ? DATE.format(date) : null;
  };
  const created = day(token.createdAt);
  const used = day(token.lastUsedAt);
  return [created ? `Created ${created}` : null, used ? `Last used ${used}` : 'Never used']
    .filter(Boolean)
    .join(' · ');
}

/**
 * Use Built Daily from Claude: make a token, add the connector, paste the
 * token — then the tokens made so far, each revocable. Same tokens and
 * endpoint as the web's Settings › Connect to Claude.
 */
export function ConnectClaudeCard(props: ConnectClaudeCardProps) {
  const theme = useTheme();
  const [label, setLabel] = useState('');
  const [note, setNote] = useState<string | null>(null);

  const share = async (message: string) => {
    setNote(null);
    try {
      await Share.share({ message });
    } catch {
      setNote('Couldn’t open sharing. Try again.');
    }
  };

  const revoke = async (token: McpTokenSummary) => {
    const ok = await confirm({
      title: 'Revoke this token?',
      message: 'Claude stops being able to use it straight away.',
      confirmLabel: 'Revoke',
      destructive: true,
    });
    if (ok) props.onRevoke(token.id);
  };

  return (
    <Card radius="xl" style={styles.card}>
      <View style={styles.titleRow}>
        <View style={[styles.icon, { backgroundColor: theme.backgroundElement }]}>
          <KeyRoundIcon size={18} color={theme.textBody} strokeWidth={2} />
        </View>
        <ThemedText type="labelStrong" accessibilityRole="header">
          Connect to Claude
        </ThemedText>
      </View>
      <ThemedText type="small" themeColor="textMuted">
        Ask Claude about your training. It can look up your workouts and exercise history, and log
        or edit workouts when you ask. It can’t delete anything.
      </ThemedText>

      {!props.isLoaded ? (
        <ActivityIndicator />
      ) : (
        <>
          <ThemedText type="smallBold">1. Make a token</ThemedText>
          {props.newToken ? (
            <View style={[styles.newToken, { borderColor: theme.warningBorder, backgroundColor: theme.warningSubtle }]}>
              <ThemedText type="smallBold">Copy it now. You won’t see this token again.</ThemedText>
              <ThemedText type="small" selectable>
                {props.newToken}
              </ThemedText>
              <Button label="Share or copy token" icon={ShareIcon} onPress={() => void share(props.newToken!)} />
              <Button label="I’ve copied it" variant="secondary" onPress={props.onDismissNewToken} />
            </View>
          ) : (
            <>
              <FormField
                label="Token name"
                value={label}
                onChangeText={setLabel}
                placeholder="Name it, e.g. Claude on my phone"
                maxLength={80}
                editable={!props.busy}
              />
              <Button
                label="Generate token"
                icon={KeyRoundIcon}
                busy={props.busy}
                onPress={() => {
                  props.onGenerate(label);
                  setLabel('');
                }}
              />
            </>
          )}

          <ThemedText type="smallBold">2. Add Built Daily as a custom connector in Claude</ThemedText>
          <ThemedText type="small" selectable>
            {props.serverUrl}
          </ThemedText>
          <Button
            label="Share connector URL"
            icon={ShareIcon}
            variant="secondary"
            onPress={() => void share(props.serverUrl)}
          />
          <ThemedText type="smallBold">3. Paste the token as the connector’s API key</ThemedText>

          {props.tokens.length > 0 ? (
            <View style={styles.tokens}>
              <ThemedText type="smallBold">Your tokens</ThemedText>
              {props.tokens.map((token) => (
                <View key={token.id} style={styles.tokenRow}>
                  <View style={styles.tokenText}>
                    <ThemedText type="small">{token.label ?? 'Claude'}</ThemedText>
                    <ThemedText type="small" themeColor="textMuted">
                      {tokenMeta(token)}
                    </ThemedText>
                  </View>
                  <IconButton
                    icon={Trash2Icon}
                    accessibilityLabel={`Revoke ${token.label ?? 'Claude'}`}
                    variant="plain"
                    disabled={props.busy}
                    onPress={() => void revoke(token)}
                  />
                </View>
              ))}
            </View>
          ) : null}
        </>
      )}

      {props.error || note ? (
        <ThemedText type="small" themeColor="danger" accessibilityRole="alert">
          {props.error ?? note}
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
  icon: {
    alignItems: 'center',
    borderRadius: Radius.full,
    height: 32,
    justifyContent: 'center',
    width: 32,
  },
  newToken: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    gap: 10,
    padding: 12,
  },
  tokens: {
    gap: 8,
  },
  tokenRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  tokenText: {
    flex: 1,
    gap: 2,
  },
});
