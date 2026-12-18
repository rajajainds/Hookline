import { useEffect, useRef, useState } from "react";

import { useAuthConfig, useGoogleLogin } from "../api/auth";
import { ApiError } from "../api/client";

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize(opts: {
            client_id: string;
            callback: (res: { credential?: string }) => void;
          }): void;
          renderButton(
            parent: HTMLElement,
            options: {
              theme?: "outline" | "filled_black" | "filled_blue";
              size?: "large" | "medium" | "small";
              text?: "signin_with" | "signup_with" | "continue_with";
              shape?: "rectangular" | "pill" | "circle" | "square";
              width?: number;
            },
          ): void;
        };
      };
    };
  }
}

let gisScriptPromise: Promise<void> | null = null;

function loadGoogleIdentityScript(): Promise<void> {
  if (typeof window !== "undefined" && window.google?.accounts?.id) {
    return Promise.resolve();
  }
  if (gisScriptPromise) {
    return gisScriptPromise;
  }
  gisScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]',
    );
    if (existing) {
      if (window.google?.accounts?.id) {
        resolve();
        return;
      }
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("Google script failed.")), {
        once: true,
      });
      return;
    }
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisScriptPromise = null;
      reject(new Error("Could not load Google Sign-In script."));
    };
    document.head.appendChild(script);
  });
  return gisScriptPromise;
}

interface GoogleSignInButtonProps {
  onSuccess?: () => void;
}

export function GoogleSignInButton({ onSuccess }: GoogleSignInButtonProps) {
  const authConfig = useAuthConfig();
  const googleLogin = useGoogleLogin();
  const buttonHostRef = useRef<HTMLDivElement | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [scriptError, setScriptError] = useState("");

  const clientId = authConfig.data?.google_client_id ?? null;
  const googleEnabled = Boolean(authConfig.data?.google_enabled && clientId);

  useEffect(() => {
    if (!googleEnabled || !clientId || !buttonHostRef.current) return;
    let cancelled = false;

    void loadGoogleIdentityScript()
      .then(() => {
        if (cancelled || !buttonHostRef.current || !window.google?.accounts?.id) return;
        buttonHostRef.current.innerHTML = "";
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: async (res) => {
            if (!res.credential) {
              setErrorMsg("Google Sign-In did not return a credential.");
              return;
            }
            setErrorMsg("");
            try {
              await googleLogin.mutateAsync(res.credential);
              onSuccess?.();
            } catch (err) {
              setErrorMsg(err instanceof ApiError ? err.message : "Google Sign-In failed.");
            }
          },
        });
        window.google.accounts.id.renderButton(buttonHostRef.current, {
          theme: "filled_black",
          size: "large",
          text: "signin_with",
          shape: "pill",
          width: 260,
        });
      })
      .catch(() => {
        if (!cancelled) {
          setScriptError("Could not load Google Sign-In script. Check network access.");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [googleEnabled, clientId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (authConfig.isLoading) {
    return <p className="hl-muted-text">Checking Google Sign-In...</p>;
  }

  if (!googleEnabled) {
    return (
      <div className="hl-alert" role="status">
        <span>
          Google Login is not configured yet. Add <code>GOOGLE_CLIENT_ID</code> to{" "}
          <code>backend/.env</code> and restart the backend.
        </span>
      </div>
    );
  }

  return (
    <div className="hl-auth-google-box">
      <div ref={buttonHostRef} data-testid="google-signin-host" />
      {googleLogin.isPending && <p className="hl-muted-text">Signing in with Google...</p>}
      {(errorMsg || scriptError) && (
        <p className="hl-error-text" role="alert">
          {errorMsg || scriptError}
        </p>
      )}
    </div>
  );
}
