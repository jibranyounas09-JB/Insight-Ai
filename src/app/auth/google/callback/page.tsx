"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { clearGoogleAuthSessionKeys } from "@/lib/googleAuth";

export default function GoogleCallbackPage() {
    const router = useRouter();
    const { loginWithGoogleIdToken } = useAuth();
    const [error, setError] = useState("");
    const [statusText, setStatusText] = useState("Completing Google sign-in...");

    useEffect(() => {
        let active = true;

        const finishGoogleLogin = async () => {
            if (typeof window === "undefined") return;

            const hash = window.location.hash.startsWith("#")
                ? window.location.hash.slice(1)
                : window.location.hash;
            const params = new URLSearchParams(hash);

            const oauthError = params.get("error");
            if (oauthError) {
                clearGoogleAuthSessionKeys();
                if (!active) return;
                setError(`Google sign-in failed: ${oauthError.replace(/_/g, " ")}`);
                return;
            }

            const idToken = params.get("id_token") || "";
            const returnedState = params.get("state") || "";
            const storedState = sessionStorage.getItem("google_oauth_state") || "";

            if (!idToken) {
                clearGoogleAuthSessionKeys();
                if (!active) return;
                setError("Google did not return an ID token.");
                return;
            }

            if (!storedState || !returnedState || storedState !== returnedState) {
                clearGoogleAuthSessionKeys();
                if (!active) return;
                setError("Google sign-in session validation failed. Please try again.");
                return;
            }

            const result = await loginWithGoogleIdToken(idToken);
            clearGoogleAuthSessionKeys();

            if (!active) return;
            if (!result.ok) {
                setError(result.error || "Could not complete Google sign-in.");
                return;
            }

            setStatusText("Google sign-in successful. Redirecting...");
            router.replace("/dashboard");
        };

        finishGoogleLogin();

        return () => {
            active = false;
        };
    }, [loginWithGoogleIdToken, router]);

    return (
        <div style={{
            minHeight: "100vh",
            background: "var(--color-bg)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "24px",
        }}>
            <div className="glass-card" style={{ width: "100%", maxWidth: "460px", padding: "32px" }}>
                <h1 style={{ margin: 0, fontSize: "1.4rem", color: "var(--color-text-primary)", marginBottom: "10px" }}>
                    Google Authentication
                </h1>

                {!error && (
                    <p style={{ margin: 0, fontSize: "0.95rem", color: "var(--color-text-secondary)" }}>
                        {statusText}
                    </p>
                )}

                {error && (
                    <>
                        <p style={{ margin: 0, fontSize: "0.95rem", color: "#F87171", lineHeight: 1.6 }}>
                            {error}
                        </p>
                        <div style={{ marginTop: "20px", display: "flex", gap: "10px" }}>
                            <a
                                href="/login"
                                style={{
                                    textDecoration: "none",
                                    background: "#00D1FF",
                                    color: "#001018",
                                    fontWeight: 700,
                                    padding: "10px 14px",
                                    borderRadius: "8px",
                                }}
                            >
                                Back to Sign In
                            </a>
                            <a
                                href="/signup"
                                style={{
                                    textDecoration: "none",
                                    border: "1px solid var(--color-border)",
                                    color: "var(--color-text-primary)",
                                    fontWeight: 600,
                                    padding: "10px 14px",
                                    borderRadius: "8px",
                                }}
                            >
                                Go to Sign Up
                            </a>
                        </div>
                    </>
                )}
            </div>
        </div>
    );
}
