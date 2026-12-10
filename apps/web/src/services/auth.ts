import type { AuthUser } from "@file-manage/shared";
import { trpcClient } from "@/services/trpc";
import { getClientToken, saveClientToken, clearClientToken } from "@/services/trpc/token";

export type ClientUser = AuthUser;

export { getClientToken, saveClientToken, clearClientToken };

export async function loginRequest(account: string, password: string) {
  const result = await trpcClient.auth.login.mutate({ account, password });
  saveClientToken(result.token);
  return result;
}

export async function logoutRequest() {
  try {
    await trpcClient.auth.logout.mutate();
  } finally {
    clearClientToken();
  }
}

export async function fetchCurrentUser(): Promise<ClientUser | null> {
  if (!getClientToken()) return null;
  try {
    return await trpcClient.auth.me.query();
  } catch {
    return null;
  }
}
