import { loadNativeModule } from '@/services/health/native-module';

let mockEnvironment = 'bare';
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    get executionEnvironment() {
      return mockEnvironment;
    },
  },
  ExecutionEnvironment: { StoreClient: 'storeClient' },
}));

describe('loadNativeModule', () => {
  beforeEach(() => {
    mockEnvironment = 'bare';
  });

  it('loads the module in a development build', () => {
    expect(loadNativeModule(() => ({ ok: true }))).toEqual({ ok: true });
  });

  it('is null when the native module is missing and the import throws', () => {
    expect(
      loadNativeModule(() => {
        throw new Error("TurboModuleRegistry.getEnforcing(...): 'HealthConnect' not found");
      }),
    ).toBeNull();
  });

  it('never tries in Expo Go', () => {
    mockEnvironment = 'storeClient';
    const load = jest.fn(() => ({}));
    expect(loadNativeModule(load)).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });
});
