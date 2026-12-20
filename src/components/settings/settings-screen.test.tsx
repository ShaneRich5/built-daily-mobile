import { act, fireEvent, render, screen, userEvent } from '@testing-library/react-native';
import * as Linking from 'expo-linking';

import { SettingsScreen } from '@/components/settings/settings-screen';
import { useSession } from '@/contexts/session';
import { createCalendarFeedUrl, getCalendarFeedUrl } from '@/services/calendar-feed';
import { confirm } from '@/services/confirm';
import {
  getOwnPublicProfile,
  setProfilePublic,
} from '@/services/firestore/public-profile-repository';
import { createMcpToken, listMcpTokens, revokeMcpToken } from '@/services/mcp-tokens';
import {
  connectHealth,
  disconnectHealth,
  getHealthProvider,
  getHealthStatus,
  syncHealth,
  type HealthStatus,
} from '@/services/health/health-sync';

jest.mock('@/contexts/session');
jest.mock('@/services/auth');
jest.mock('@/services/confirm');
jest.mock('@/services/calendar-feed');
jest.mock('@/services/health/health-sync');
jest.mock('@/services/firestore/public-profile-repository');
jest.mock('@/services/mcp-tokens', () => ({
  MCP_SERVER_URL: 'https://builtdaily.devcorestudios.com/api/mcp',
  listMcpTokens: jest.fn(),
  createMcpToken: jest.fn(),
  revokeMcpToken: jest.fn(),
}));
jest.mock('expo-linking', () => ({ openURL: jest.fn(() => Promise.resolve(true)) }));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) },
}));

const FEED = 'https://built-daily.example/api/calendar/bd_cal_abc123.ics';

const appleHealth = {
  source: 'apple_health' as const,
  isAvailable: jest.fn(),
  requestPermission: jest.fn(),
  getPermissionStatus: jest.fn(),
  readDailyStepTotals: jest.fn(),
  openSettings: jest.fn(async () => {}),
};

const notConnected: HealthStatus = {
  availability: { available: true },
  permission: 'not-requested',
  connection: null,
};

const connectedStatus: HealthStatus = {
  availability: { available: true },
  permission: 'requested',
  connection: {
    source: 'apple_health',
    connectedAt: '2026-11-20T10:00:00.000Z',
    lastSyncAt: new Date(Date.now() - 5 * 60_000).toISOString(),
    lastSent: {},
  },
};

beforeEach(() => {
  jest.mocked(useSession).mockReturnValue({
    user: { uid: 'user-1', email: 'sam@example.com' } as never,
    isLoading: false,
  });
  jest.mocked(confirm).mockResolvedValue(true);
  jest.mocked(getOwnPublicProfile).mockResolvedValue(null);
  jest.mocked(setProfilePublic).mockResolvedValue();
  jest.mocked(listMcpTokens).mockResolvedValue([]);
  jest.mocked(createMcpToken).mockResolvedValue('bd_mcp_secret');
  jest.mocked(revokeMcpToken).mockResolvedValue();
  jest.mocked(getCalendarFeedUrl).mockResolvedValue(null);
  jest.mocked(getHealthProvider).mockReturnValue(appleHealth);
  jest.mocked(getHealthStatus).mockResolvedValue(notConnected);
});

afterEach(() => jest.clearAllMocks());

describe('Settings › Calendar', () => {
  it('makes a calendar link when there is none', async () => {
    jest.mocked(getCalendarFeedUrl).mockResolvedValue(null);
    jest.mocked(createCalendarFeedUrl).mockResolvedValue(FEED);
    await render(<SettingsScreen />);

    await userEvent.press(await screen.findByRole('button', { name: 'Make a calendar link' }));

    expect(createCalendarFeedUrl).toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: 'Add to Apple Calendar' })).toBeTruthy();
  });

  it('subscribes in Apple Calendar with webcal, and in Google with its add-by-URL page', async () => {
    jest.mocked(getCalendarFeedUrl).mockResolvedValue(FEED);
    await render(<SettingsScreen />);

    await userEvent.press(await screen.findByRole('button', { name: 'Add to Apple Calendar' }));
    expect(Linking.openURL).toHaveBeenCalledWith(
      'webcal://built-daily.example/api/calendar/bd_cal_abc123.ics',
    );

    await userEvent.press(screen.getByRole('button', { name: 'Add to Google Calendar' }));
    expect(Linking.openURL).toHaveBeenLastCalledWith(
      expect.stringMatching(/^https:\/\/calendar\.google\.com\/calendar\/render\?cid=webcal%3A/),
    );
  });

  it('asks before swapping the link for a new one', async () => {
    jest.mocked(getCalendarFeedUrl).mockResolvedValue(FEED);
    jest.mocked(createCalendarFeedUrl).mockResolvedValue(`${FEED}2`);
    await render(<SettingsScreen />);

    await userEvent.press(await screen.findByRole('button', { name: 'Get a new link' }));

    expect(confirm).toHaveBeenCalled();
    expect(createCalendarFeedUrl).toHaveBeenCalled();
  });

  it('says so when the link can’t be loaded', async () => {
    jest.mocked(getCalendarFeedUrl).mockRejectedValue(new Error('503'));
    await render(<SettingsScreen />);

    expect(
      await screen.findByText(
        'Couldn’t load your calendar link. Check your connection and try again.',
      ),
    ).toBeTruthy();
  });
});

describe('Settings › Health data', () => {
  it('connects Apple Health and says what synced', async () => {
    jest.mocked(connectHealth).mockImplementation(async () => {
      jest.mocked(getHealthStatus).mockResolvedValue(connectedStatus);
      return {
        ok: true,
        permission: 'requested',
        sync: { status: 'synced', sent: 12, lastSyncAt: new Date().toISOString() },
      };
    });
    await render(<SettingsScreen />);

    await userEvent.press(await screen.findByRole('button', { name: 'Connect Apple Health' }));

    expect(connectHealth).toHaveBeenCalledWith('user-1');
    expect(await screen.findByText('Connected. Synced 12 days of steps.')).toBeTruthy();
    expect(await screen.findByText('5 min ago')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sync now' })).toBeTruthy();
  });

  it('syncs now, ignoring the throttle', async () => {
    jest.mocked(getHealthStatus).mockResolvedValue(connectedStatus);
    jest.mocked(syncHealth).mockResolvedValue({
      status: 'synced',
      sent: 1,
      lastSyncAt: new Date().toISOString(),
    });
    await render(<SettingsScreen />);

    await userEvent.press(await screen.findByRole('button', { name: 'Sync now' }));

    expect(syncHealth).toHaveBeenCalledWith('user-1', { force: true });
    expect(await screen.findByText('Synced 1 day.')).toBeTruthy();
  });

  it('asks before disconnecting, then removes the synced steps', async () => {
    jest.mocked(getHealthStatus).mockResolvedValue(connectedStatus);
    jest.mocked(disconnectHealth).mockResolvedValue({ daysCleared: 3 });
    await render(<SettingsScreen />);

    await userEvent.press(await screen.findByRole('button', { name: 'Disconnect' }));

    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Disconnect Apple Health?', destructive: true }),
    );
    expect(disconnectHealth).toHaveBeenCalledWith('user-1');
    expect(await screen.findByText('Disconnected. Removed synced steps from 3 days.')).toBeTruthy();
  });

  it('keeps the connection when disconnect is cancelled', async () => {
    jest.mocked(getHealthStatus).mockResolvedValue(connectedStatus);
    jest.mocked(confirm).mockResolvedValue(false);
    await render(<SettingsScreen />);

    await userEvent.press(await screen.findByRole('button', { name: 'Disconnect' }));

    expect(disconnectHealth).not.toHaveBeenCalled();
  });

  it('explains that Expo Go can’t sync, with no connect button', async () => {
    jest.mocked(getHealthStatus).mockResolvedValue({
      availability: { available: false, reason: 'needs-dev-build' },
      permission: 'not-requested',
      connection: null,
    });
    await render(<SettingsScreen />);

    expect(await screen.findByText(/doesn’t work in Expo Go/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Connect Apple Health' })).toBeNull();
  });

  it('offers Health Connect on Android and shows a turned-off permission', async () => {
    jest.mocked(getHealthProvider).mockReturnValue({ ...appleHealth, source: 'health_connect' });
    jest.mocked(getHealthStatus).mockResolvedValue({
      ...connectedStatus,
      permission: 'denied',
      connection: { ...connectedStatus.connection!, source: 'health_connect' },
    });
    await render(<SettingsScreen />);

    expect(await screen.findByText('Turned off')).toBeTruthy();
    await userEvent.press(screen.getByRole('button', { name: 'Open Health Connect' }));
    expect(appleHealth.openSettings).toHaveBeenCalled();
  });

  it('says so when a sync fails', async () => {
    jest.mocked(getHealthStatus).mockResolvedValue(connectedStatus);
    jest.mocked(syncHealth).mockRejectedValue(new Error('offline'));
    await render(<SettingsScreen />);

    await userEvent.press(await screen.findByRole('button', { name: 'Sync now' }));

    expect(
      await screen.findByText('Couldn’t sync your steps. Check your connection and try again.'),
    ).toBeTruthy();
  });
});

describe('public profile', () => {
  const LINK = 'https://builtdaily.devcorestudios.com/u/user-1';

  it('starts off, and turning it on shows the link to share', async () => {
    const user = userEvent.setup();
    await render(<SettingsScreen />);

    const toggle = await screen.findByLabelText('Public profile');
    expect(toggle.props.value).toBe(false);
    expect(screen.queryByText(LINK)).toBeNull();

    await act(async () => {
      fireEvent(toggle, 'valueChange', true);
    });

    expect(setProfilePublic).toHaveBeenCalledWith(expect.objectContaining({ uid: 'user-1' }), true);
    expect(await screen.findByText(LINK)).toBeOnTheScreen();
    await user.press(screen.getByText('View as others see it'));
    expect(Linking.openURL).toHaveBeenCalledWith(LINK);
  });

  it('shows the saved setting and switches back when a save fails', async () => {
    jest.mocked(getOwnPublicProfile).mockResolvedValue({
      displayName: 'Sam',
      profilePublic: true,
      currentStreak: 2,
      workoutsThisWeek: 3,
      lastWorkoutDateKey: '2026-12-19',
      activityByDay: {},
      updatedAt: new Date(),
    });
    jest.mocked(setProfilePublic).mockRejectedValue(new Error('offline'));
    await render(<SettingsScreen />);

    expect(await screen.findByText(LINK)).toBeOnTheScreen();
    await act(async () => {
      fireEvent(screen.getByLabelText('Public profile'), 'valueChange', false);
    });

    expect(await screen.findByText('Couldn’t update profile visibility. Try again.')).toBeOnTheScreen();
    expect(screen.getByLabelText('Public profile').props.value).toBe(true);
  });
});

describe('connect to Claude', () => {
  const token = { id: 'hash-1', label: 'Claude on my phone', createdAt: '2026-12-01T10:00:00.000Z', lastUsedAt: null };

  it('generates a token, shows it once, and lists it', async () => {
    jest.mocked(listMcpTokens).mockResolvedValueOnce([]).mockResolvedValueOnce([token]);
    const user = userEvent.setup();
    await render(<SettingsScreen />);

    await user.type(await screen.findByLabelText('Token name'), 'Claude on my phone');
    await user.press(screen.getByText('Generate token'));

    expect(createMcpToken).toHaveBeenCalledWith('Claude on my phone');
    expect(await screen.findByText('bd_mcp_secret')).toBeOnTheScreen();
    expect(screen.getByText('Created Dec 1, 2026 · Never used')).toBeOnTheScreen();

    await user.press(screen.getByText('I’ve copied it'));
    expect(screen.queryByText('bd_mcp_secret')).toBeNull();
  });

  it('revokes a token after asking', async () => {
    jest.mocked(listMcpTokens).mockResolvedValue([token]);
    const user = userEvent.setup();
    await render(<SettingsScreen />);

    await user.press(await screen.findByLabelText('Revoke Claude on my phone'));

    expect(confirm).toHaveBeenCalled();
    expect(revokeMcpToken).toHaveBeenCalledWith('hash-1');
    expect(screen.queryByText('Claude on my phone')).toBeNull();
  });
});
