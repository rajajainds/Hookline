import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiFetch } from "./client";
import type { AuthConfig, AuthMeResponse, AuthUser } from "./types";

const DEFAULT_AUTH_CONFIG: AuthConfig = {
  google_enabled: false,
  google_client_id: null,
  admin_configured: false,
};

const DEFAULT_AUTH_ME: AuthMeResponse = {
  user: null,
  is_admin: false,
};

export function useAuthConfig() {
  return useQuery({
    queryKey: ["auth", "config"],
    retry: false,
    queryFn: async () => {
      try {
        return await apiFetch<AuthConfig>("/api/auth/config");
      } catch {
        return DEFAULT_AUTH_CONFIG;
      }
    },
  });
}

export function useAuthMe() {
  return useQuery({
    queryKey: ["auth", "me"],
    retry: false,
    queryFn: async () => {
      try {
        return await apiFetch<AuthMeResponse>("/api/auth/me");
      } catch {
        return DEFAULT_AUTH_ME;
      }
    },
  });
}

export function useGoogleLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (idToken: string) =>
      apiFetch<{ user: AuthUser }>("/api/auth/google", {
        method: "POST",
        body: JSON.stringify({ id_token: idToken }),
      }),
    onSuccess: (res) => {
      const current = qc.getQueryData<AuthMeResponse>(["auth", "me"]);
      qc.setQueryData<AuthMeResponse>(["auth", "me"], {
        user: res.user,
        is_admin: current?.is_admin ?? false,
      });
      void qc.invalidateQueries({ queryKey: ["auth", "me"] });
      void qc.invalidateQueries({ queryKey: ["sets"] });
    },
  });
}

export function useGoogleLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch<void>("/api/auth/logout", {
        method: "POST",
      }),
    onSuccess: () => {
      const current = qc.getQueryData<AuthMeResponse>(["auth", "me"]);
      qc.setQueryData<AuthMeResponse>(["auth", "me"], {
        user: null,
        is_admin: current?.is_admin ?? false,
      });
      void qc.invalidateQueries({ queryKey: ["auth", "me"] });
      void qc.invalidateQueries({ queryKey: ["sets"] });
    },
  });
}

export function useAdminLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (password: string) =>
      apiFetch<{ is_admin: boolean }>("/api/admin/login", {
        method: "POST",
        body: JSON.stringify({ password }),
      }),
    onSuccess: () => {
      const current = qc.getQueryData<AuthMeResponse>(["auth", "me"]);
      qc.setQueryData<AuthMeResponse>(["auth", "me"], {
        user: current?.user ?? null,
        is_admin: true,
      });
      void qc.invalidateQueries({ queryKey: ["auth", "me"] });
    },
  });
}

export function useAdminLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch<void>("/api/admin/logout", {
        method: "POST",
      }),
    onSuccess: () => {
      const current = qc.getQueryData<AuthMeResponse>(["auth", "me"]);
      qc.setQueryData<AuthMeResponse>(["auth", "me"], {
        user: current?.user ?? null,
        is_admin: false,
      });
      void qc.invalidateQueries({ queryKey: ["auth", "me"] });
    },
  });
}
