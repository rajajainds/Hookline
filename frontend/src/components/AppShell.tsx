import type { ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";

import { useAuthMe, useGoogleLogout } from "../api/auth";
import { Stage } from "./Stage";

interface AppShellProps {
  children: ReactNode;
  narrow?: boolean;
}

export function AppShell({ children, narrow = false }: AppShellProps) {
  const authMe = useAuthMe();
  const googleLogout = useGoogleLogout();
  const user = authMe.data?.user ?? null;

  return (
    <Stage>
      <div className={narrow ? "hl-shell hl-shell--narrow" : "hl-shell"}>
        <header className="hl-header">
          <Link to="/" className="hl-brand">
            Hookline
          </Link>
          <div className="hl-header-right">
            <nav className="hl-nav" aria-label="Main navigation">
              <NavLink
                to="/"
                end
                className={({ isActive }) =>
                  isActive ? "hl-nav-link hl-nav-link--active" : "hl-nav-link"
                }
              >
                Set Wizard
              </NavLink>
              <NavLink
                to="/library"
                className={({ isActive }) =>
                  isActive ? "hl-nav-link hl-nav-link--active" : "hl-nav-link"
                }
              >
                Library
              </NavLink>
              <NavLink
                to="/sets"
                className={({ isActive }) =>
                  isActive ? "hl-nav-link hl-nav-link--active" : "hl-nav-link"
                }
              >
                My sets
              </NavLink>
            </nav>
            {user && (
              <div className="hl-inline-row hl-header-user">
                <span className="hl-user-pill">{user.name}</span>
                <button
                  type="button"
                  className="hl-ghost-btn"
                  onClick={() => googleLogout.mutate()}
                  disabled={googleLogout.isPending}
                >
                  Sign out
                </button>
              </div>
            )}
          </div>
        </header>
        <main>{children}</main>
      </div>
    </Stage>
  );
}
