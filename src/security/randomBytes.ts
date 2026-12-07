import { getRandomBytes } from 'expo-crypto';
import type { RandomBytes } from './types';

export const secureRandomBytes: RandomBytes = (n) => getRandomBytes(n);
