import { act, renderHook } from '@testing-library/react-native';

import { useSession } from '@/contexts/session';
import { useFavorites } from '@/hooks/use-favorites';
import { setFavorite, subscribeToFavorites } from '@/services/firestore/favorites-repository';

jest.mock('@/contexts/session');
jest.mock('@/services/firestore/favorites-repository');

beforeEach(() => {
  jest.mocked(useSession).mockReturnValue({ user: { uid: 'user-1' } as never, isLoading: false });
  jest.mocked(subscribeToFavorites).mockImplementation((_uid, { onData }) => {
    onData(['bench']);
    return jest.fn();
  });
  jest.mocked(setFavorite).mockResolvedValue(undefined);
});

describe('useFavorites', () => {
  it('adds a star, and takes one away', async () => {
    const { result } = await renderHook(() => useFavorites());

    await act(async () => result.current?.toggle('squat'));
    await act(async () => result.current?.toggle('bench'));

    expect(setFavorite).toHaveBeenCalledWith('user-1', 'squat', true);
    expect(setFavorite).toHaveBeenCalledWith('user-1', 'bench', false);
  });

  it('says so when a star does not save', async () => {
    jest.mocked(setFavorite).mockRejectedValue(new Error('denied'));
    const { result } = await renderHook(() => useFavorites());

    await act(async () => result.current?.toggle('squat'));

    expect(result.current?.error).toMatch(/Couldn’t save/);
  });

  it('has nothing to show when signed out', async () => {
    jest.mocked(useSession).mockReturnValue({ user: null, isLoading: false });
    const { result } = await renderHook(() => useFavorites());

    expect(result.current).toBeNull();
  });
});
