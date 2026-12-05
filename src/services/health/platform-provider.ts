import { unavailableHealthProvider } from '@/services/health/provider';

// Web and any other platform: there's no health store to read.
export const platformHealthProvider = unavailableHealthProvider('unsupported-platform');
