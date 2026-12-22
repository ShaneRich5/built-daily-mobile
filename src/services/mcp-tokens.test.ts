import { tokensFromResponse } from '@/services/mcp-tokens';

jest.mock('@/services/firebase', () => ({ getFirebaseAuth: jest.fn() }));

describe('tokensFromResponse', () => {
  it('keeps well-formed rows and drops the rest', () => {
    expect(
      tokensFromResponse({
        tokens: [
          { id: 'a', label: 'Phone', createdAt: '2026-12-01T00:00:00.000Z', lastUsedAt: null },
          { id: '', label: 'No id' },
          null,
          { id: 'b' },
        ],
      }),
    ).toEqual([
      { id: 'a', label: 'Phone', createdAt: '2026-12-01T00:00:00.000Z', lastUsedAt: null },
      { id: 'b', label: null, createdAt: null, lastUsedAt: null },
    ]);
    expect(tokensFromResponse(null)).toEqual([]);
    expect(tokensFromResponse({ tokens: 'nope' })).toEqual([]);
  });
});
