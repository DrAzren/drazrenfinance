"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Category, Notification } from "@/db/schema";
import type { Dataset } from "@/lib/finance/summary";
import type { IntegrationStatus } from "@/lib/server/integrations";

export class RequestError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
  }
}

/** JSON fetch with uniform errors. A 401 sends the browser to the sign-in page. */
export async function request<T = unknown>(url: string, init: { method?: string; body?: unknown; raw?: BodyInit } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: init.method ?? (init.body !== undefined || init.raw ? "POST" : "GET"),
      headers: init.body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: init.raw ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
      credentials: "same-origin",
    });
  } catch {
    throw new RequestError("Could not reach the server. Check your connection and try again.", 0);
  }
  if (res.status === 401 && typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
    window.location.href = "/login";
  }
  const isJson = res.headers.get("content-type")?.includes("application/json");
  const payload = isJson ? await res.json().catch(() => null) : null;
  if (!res.ok) {
    throw new RequestError(payload?.error ?? `Request failed (${res.status})`, res.status, payload?.code);
  }
  return payload as T;
}

export type AppData = {
  user: { id: string; email: string; name: string; currency: string };
  today: string;
  data: Dataset;
  notifications: Notification[];
  categories: Category[];
  integrations: IntegrationStatus;
  hasDemoData: boolean;
};

export const APP_DATA_KEY = ["app-data"] as const;

/** The single synchronised snapshot of the user's finances that every screen reads from. */
export function useAppData() {
  return useQuery({
    queryKey: APP_DATA_KEY,
    queryFn: () => request<AppData>("/api/bootstrap"),
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    refetchInterval: 5 * 60_000,
  });
}

/** Reloads the snapshot after any change so every screen, total and alert stays in step. */
export function useRefresh() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: APP_DATA_KEY });
}

export type ResourceName =
  | "incomes"
  | "expenses"
  | "commitments"
  | "subscriptions"
  | "payments"
  | "budgets"
  | "goals"
  | "goal-contributions"
  | "tax-categories"
  | "tax-records"
  | "categories";

/** Create (no id) or update (with id) a record. */
export function useSave<T = Record<string, unknown>>(resource: ResourceName) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ id, values }: { id?: string | null; values: Record<string, unknown> }) =>
      id
        ? request<T>(`/api/data/${resource}/${id}`, { method: "PATCH", body: values })
        : request<T>(`/api/data/${resource}`, { method: "POST", body: values }),
    onSuccess: () => refresh(),
  });
}

export function useRemove(resource: ResourceName) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (id: string) => request(`/api/data/${resource}/${id}`, { method: "DELETE" }),
    onSuccess: () => refresh(),
  });
}

/** Generic mutation against any endpoint that should refresh the snapshot when it succeeds. */
export function useAction<TInput = void, TOutput = unknown>(fn: (input: TInput) => Promise<TOutput>) {
  const refresh = useRefresh();
  return useMutation({ mutationFn: fn, onSuccess: () => refresh() });
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Something went wrong";
}
