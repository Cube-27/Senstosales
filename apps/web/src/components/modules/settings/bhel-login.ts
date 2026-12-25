// The stored BHEL portal login (A-17, A-28): the username and password typed in Settings or on the sync screen. Both
// places read and save it here. The password is write-only (INV-81): the API answers only whether one is saved.
import type { RouteInput, RouteOutput } from "@senstosales/schemas";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api, apiQuery } from "../../../lib/api.ts";

export const bhelLoginQuery = apiQuery("settings.bhelLogin");

export type BhelLogin = RouteOutput<"settings.bhelLogin">;
type BhelLoginBody = RouteInput<"settings.setBhelLogin">["body"];

/** What to save for the typed login, or what is missing. A blank password keeps the saved one. */
export function bhelLoginBody(
  typed: { readonly username: string; readonly password: string },
  passwordSaved: boolean,
): { readonly body: BhelLoginBody } | { readonly error: string } {
  const username = typed.username.trim();
  if (username === "") return { error: "Enter the BHEL username." };
  if (typed.password !== "") return { body: { username, password: typed.password } };
  return passwordSaved ? { body: { username } } : { error: "Enter the BHEL password." };
}

/** Whether a password is saved; blank until the answer arrives. */
export function passwordStatus(login: BhelLogin | undefined): string {
  if (login === undefined) return "";
  return login.passwordSaved ? "Saved" : "Not saved";
}

/** The help under the password field: whether one is saved, and what leaving it empty does. */
export function passwordHelp(login: BhelLogin | undefined): string {
  if (login === undefined) return "";
  return login.passwordSaved
    ? "Password saved. Leave this empty to keep it."
    : "No password saved yet. You type it only once.";
}

/** Shown, with Try again, when the stored login could not be read. */
export const LOGIN_NOT_READ = "Your saved BHEL login could not be read. Try again.";

/** Save or clear the stored login. */
export function useStoredBhelLogin() {
  const queryClient = useQueryClient();
  const store = (login: BhelLogin) => queryClient.setQueryData(bhelLoginQuery.queryKey, login);
  return {
    save: useMutation({
      mutationFn: (body: BhelLoginBody) => api.request("settings.setBhelLogin", { body }),
      onSuccess: store,
    }),
    clear: useMutation({ mutationFn: () => api.request("settings.clearBhelLogin"), onSuccess: store }),
  };
}
