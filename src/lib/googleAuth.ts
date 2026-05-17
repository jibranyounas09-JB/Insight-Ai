export type GoogleAuthFlow = "login" | "signup";

const GOOGLE_OAUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";

function generateId(prefix: string): string {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return `${prefix}_${crypto.randomUUID()}`;
    }
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function beginGoogleAuthRedirect(flow: GoogleAuthFlow): { ok: boolean; error?: string } {
    if (typeof window === "undefined") {
        return { ok: false, error: "Google sign-in is only available in the browser." };
    }

    const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
    if (!clientId) {
        return {
            ok: false,
            error: "Google sign-in is not configured. Set NEXT_PUBLIC_GOOGLE_CLIENT_ID.",
        };
    }

    const state = generateId("state");
    const nonce = generateId("nonce");
    const configuredRedirect = (process.env.NEXT_PUBLIC_GOOGLE_REDIRECT_URI || "").trim();
    const redirectUri = configuredRedirect
        ? (configuredRedirect.startsWith("http://") || configuredRedirect.startsWith("https://")
            ? configuredRedirect
            : `${window.location.origin}${configuredRedirect.startsWith("/") ? "" : "/"}${configuredRedirect}`)
        : `${window.location.origin}/auth/google/callback`;

    sessionStorage.setItem("google_oauth_state", state);
    sessionStorage.setItem("google_oauth_nonce", nonce);
    sessionStorage.setItem("google_oauth_flow", flow);

    const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: "id_token",
        scope: "openid email profile",
        nonce,
        state,
        prompt: "select_account",
    });

    window.location.assign(`${GOOGLE_OAUTH_URL}?${params.toString()}`);
    return { ok: true };
}

export function clearGoogleAuthSessionKeys() {
    if (typeof window === "undefined") return;
    sessionStorage.removeItem("google_oauth_state");
    sessionStorage.removeItem("google_oauth_nonce");
    sessionStorage.removeItem("google_oauth_flow");
}
