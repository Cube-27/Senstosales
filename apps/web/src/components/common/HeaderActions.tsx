import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";

import { api } from "../../lib/api.ts";
import { LogOut, Monitor } from "../../lib/icons.ts";
import { LOGIN } from "../../lib/session.ts";
import { useToast } from "./Toast.tsx";

const ACTION =
  "flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-sm px-3 role-body-text-sm transition-colors hover:bg-surface-sunken [&_svg]:size-4";

/** The header's BHEL shortcut and Log out, each with its words. */
export function HeaderActions() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const logout = async (): Promise<void> => {
    try {
      await api.request("auth.logout");
    } catch {
      // A stale session must not keep the user from the login screen.
    }
    // The next user starts from the login with nothing of this session's data cached.
    queryClient.clear();
    toast("Logged out", "", "success");
    await navigate({ to: LOGIN });
  };

  return (
    <div className="flex items-center gap-2">
      <Link to="/po/ingest-bhel" className={ACTION}>
        <Monitor aria-hidden />
        Get from BHEL
      </Link>
      <button type="button" onClick={() => void logout()} className={ACTION}>
        <LogOut aria-hidden />
        Log out
      </button>
    </div>
  );
}
