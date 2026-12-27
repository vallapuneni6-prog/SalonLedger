import { ApiError } from './apiError.ts';
import { handleFirestoreApiRequest } from './firestoreBackend.ts';

export { ApiError };

let memoryToken: string | null = null;

export function setMemoryToken(token: string | null): void {
  memoryToken = token;
}

export function getMemoryToken(): string | null {
  return memoryToken;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  return handleFirestoreApiRequest<T>(path, options);
}
