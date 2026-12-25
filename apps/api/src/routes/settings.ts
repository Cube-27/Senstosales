// Settings and the BHEL login. The login routes answer the username and only whether a password is saved, never its
// value (INV-81).
import type { RouteOutput } from "@senstosales/schemas";

import type { Handlers } from "../app.ts";
import type { Services } from "../services/index.ts";

type SettingsRoute =
  | "settings.get"
  | "settings.update"
  | "settings.bhelLogin"
  | "settings.setBhelLogin"
  | "settings.clearBhelLogin";

export function settingsRoutes({
  settings,
  secrets,
}: Pick<Services, "settings" | "secrets">): Required<Pick<Handlers, SettingsRoute>> {
  const login = async (): Promise<RouteOutput<"settings.bhelLogin">> => ({
    username: await secrets.get("bhel-username"),
    passwordSaved: (await secrets.get("bhel-password")) !== null,
  });
  return {
    "settings.get": () => settings.get(),
    "settings.update": ({ body }) => settings.update(body),
    "settings.bhelLogin": login,
    "settings.setBhelLogin": async ({ body: { username, password } }) => {
      await secrets.set({ "bhel-username": username, ...(password !== undefined && { "bhel-password": password }) });
      return login();
    },
    "settings.clearBhelLogin": async () => {
      await secrets.clear(["bhel-username", "bhel-password"]);
      return login();
    },
  };
}
