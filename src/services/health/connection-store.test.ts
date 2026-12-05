import { parseConnection } from '@/services/health/connection-store';

jest.mock('expo-secure-store', () => ({}));

describe('parseConnection', () => {
  it('reads a stored connection', () => {
    expect(
      parseConnection(
        JSON.stringify({
          source: 'health_connect',
          connectedAt: '2026-11-24T10:00:00.000Z',
          lastSyncAt: null,
          lastSent: { '2026-11-24': 5000, bad: 'x' },
        }),
      ),
    ).toEqual({
      source: 'health_connect',
      connectedAt: '2026-11-24T10:00:00.000Z',
      lastSyncAt: null,
      lastSent: { '2026-11-24': 5000 },
    });
  });

  it('ignores anything else', () => {
    expect(parseConnection(null)).toBeNull();
    expect(parseConnection('{')).toBeNull();
    expect(parseConnection(JSON.stringify({ source: 'manual', connectedAt: 'x' }))).toBeNull();
    expect(parseConnection(JSON.stringify(null))).toBeNull();
  });
});
