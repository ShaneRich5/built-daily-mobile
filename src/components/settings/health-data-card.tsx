import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { FootprintsIcon, SettingsIcon } from '@/components/ui/icons';
import { Pill } from '@/components/ui/pill';
import { Radius } from '@/constants/theme';
import type { HealthSyncAction } from '@/hooks/use-health-sync';
import { useTheme } from '@/hooks/use-theme';
import {
  HEALTH_SOURCE_NAMES,
  healthPermissionLabel,
  healthUnavailableMessage,
  lastSyncLabel,
} from '@/lib/health-sync';
import { confirm } from '@/services/confirm';
import type { HealthStatus } from '@/services/health/health-sync';
import type { HealthSource } from '@/types/health';

export type HealthDataCardProps = {
  isLoaded: boolean;
  status: HealthStatus | null;
  /** This platform's health store, or null on web. */
  source: HealthSource | null;
  busy: HealthSyncAction | null;
  error: string | null;
  notice: string | null;
  onConnect: () => void;
  onSyncNow: () => void;
  onDisconnect: () => void;
  onOpenSettings: () => void;
  /** For tests; defaults to the current time. */
  now?: Date;
};

/**
 * Steps from Apple Health (iPhone) or Health Connect (Android): connect, see
 * when it last synced, sync now, or disconnect. Only daily step totals are
 * read, and only steps.
 */
export function HealthDataCard({
  isLoaded,
  status,
  source,
  busy,
  error,
  notice,
  onConnect,
  onSyncNow,
  onDisconnect,
  onOpenSettings,
  now = new Date(),
}: HealthDataCardProps) {
  const theme = useTheme();
  const name = source ? HEALTH_SOURCE_NAMES[source] : 'your health app';
  const connection = status?.connection ?? null;

  const askDisconnect = async () => {
    const ok = await confirm({
      title: `Disconnect ${name}?`,
      message:
        `Steps stop syncing, and the steps ${name} sent are removed from every day. ` +
        'Numbers you typed stay.',
      confirmLabel: 'Disconnect',
      destructive: true,
    });
    if (ok) onDisconnect();
  };

  let body: React.ReactNode;
  if (!isLoaded || !status) {
    body = <ActivityIndicator />;
  } else if (!status.availability.available) {
    body = (
      <ThemedText type="small" themeColor="textMuted">
        {healthUnavailableMessage(status.availability.reason)}
      </ThemedText>
    );
  } else if (!connection) {
    body = (
      <>
        <ThemedText type="small" themeColor="textMuted">
          {`Sync your daily step total from ${name} so step challenges fill in on their own. ` +
            'Built Daily reads steps only, one total per day, and never writes to it.'}
        </ThemedText>
        <Button
          label={`Connect ${name}`}
          size="lg"
          busy={busy === 'connect'}
          disabled={busy !== null}
          onPress={onConnect}
        />
      </>
    );
  } else {
    body = (
      <>
        <View style={styles.rows}>
          <StatusRow label="Step access">
            <Pill
              label={healthPermissionLabel(status.permission)}
              tone={status.permission === 'denied' ? 'danger' : 'success'}
            />
          </StatusRow>
          <StatusRow label="Last synced">
            <ThemedText type="small">{lastSyncLabel(connection.lastSyncAt, now)}</ThemedText>
          </StatusRow>
        </View>
        <ThemedText type="caption" themeColor="textSecondary">
          Syncs the last 7 days when you open the app. A number you type for a day still wins.
        </ThemedText>
        <Button
          label="Sync now"
          size="lg"
          busy={busy === 'sync'}
          disabled={busy !== null}
          onPress={onSyncNow}
        />
        <Button
          label={source === 'health_connect' ? 'Open Health Connect' : 'Open Settings'}
          icon={SettingsIcon}
          variant="secondary"
          disabled={busy !== null}
          onPress={onOpenSettings}
        />
        <View style={[styles.footer, { borderTopColor: theme.borderSubtle }]}>
          <ThemedText type="caption" style={styles.flex}>
            {source === 'apple_health'
              ? 'To stop sharing completely, also turn off Steps in Health › Sharing › Apps.'
              : 'Disconnecting removes the steps it synced.'}
          </ThemedText>
          <Button
            label="Disconnect"
            variant="ghost"
            size="sm"
            busy={busy === 'disconnect'}
            disabled={busy !== null}
            onPress={() => void askDisconnect()}
          />
        </View>
      </>
    );
  }

  return (
    <Card radius="xl" style={styles.card}>
      <View style={styles.titleRow}>
        <View style={[styles.icon, { backgroundColor: theme.backgroundElement }]}>
          <FootprintsIcon size={18} color={theme.textBody} strokeWidth={2} />
        </View>
        <ThemedText type="labelStrong" accessibilityRole="header">
          Health data
        </ThemedText>
      </View>

      {body}

      {error ? (
        <ThemedText type="small" themeColor="danger" accessibilityRole="alert">
          {error}
        </ThemedText>
      ) : notice ? (
        <ThemedText type="small" themeColor="textMuted" accessibilityLiveRegion="polite">
          {notice}
        </ThemedText>
      ) : null}
    </Card>
  );
}

function StatusRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={styles.row}>
      <ThemedText type="small" themeColor="textMuted">
        {label}
      </ThemedText>
      {children}
    </View>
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
  rows: {
    gap: 8,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  footer: {
    alignItems: 'center',
    borderTopWidth: 1,
    flexDirection: 'row',
    gap: 8,
    paddingTop: 12,
  },
  flex: {
    flex: 1,
  },
});
