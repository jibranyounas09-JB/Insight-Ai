"use client";
import { createContext, useContext, useEffect, useState, ReactNode } from "react";

export interface User {
    id: string;
    name: string;
    email: string;
    role: string;
    avatar: string;
}

export interface GoogleIdentityProfile {
    sub: string;
    email: string;
    name: string;
    picture?: string;
}

interface AuthResult {
    ok: boolean;
    error?: string;
}

interface OtpSendResult extends AuthResult {
    delivery?: string;
    devOtp?: string;
}

interface AuthContextType {
    user: User | null;
    login: (email: string, password: string) => AuthResult;
    loginAsync: (email: string, password: string) => Promise<AuthResult>;
    signup: (name: string, email: string, password: string) => AuthResult;
    signupAsync: (name: string, email: string, password: string) => Promise<AuthResult>;
    sendEmailOtp: (email: string, purpose: "login" | "signup" | "forgot_password") => Promise<OtpSendResult>;
    verifyEmailOtp: (email: string, code: string) => Promise<AuthResult>;
    resetPassword: (email: string, newPassword: string) => Promise<AuthResult>;
    loginWithGoogleIdToken: (idToken: string) => Promise<AuthResult>;
    logout: () => void;
    updateName: (name: string) => void;
}

const AuthContext = createContext<AuthContextType>({
    user: null,
    login: () => ({ ok: false }),
    loginAsync: async () => ({ ok: false }),
    signup: () => ({ ok: false }),
    signupAsync: async () => ({ ok: false }),
    sendEmailOtp: async () => ({ ok: false }),
    verifyEmailOtp: async () => ({ ok: false }),
    resetPassword: async () => ({ ok: false }),
    loginWithGoogleIdToken: async () => ({ ok: false }),
    logout: () => { },
    updateName: () => { },
});

type StoredUser = {
    id: string;
    name: string;
    email: string;
    password?: string;
    role: string;
    avatar: string;
    provider?: "local" | "google";
};

const STORAGE_KEY_SESSION = "insight_session";
const AUTH_API_BASE = process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:8000";

function normalizeEmail(email: string): string {
    return (email || "").trim().toLowerCase();
}

function isEmailValid(email: string): boolean {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(email));
}

function toAvatar(name: string): string {
    return name
        .split(" ")
        .map((part) => part[0])
        .filter(Boolean)
        .join("")
        .slice(0, 2)
        .toUpperCase() || "AI";
}

function toSessionUser(storedUser: StoredUser): User {
    return {
        id: storedUser.id,
        name: storedUser.name,
        email: storedUser.email,
        role: storedUser.role,
        avatar: storedUser.avatar,
    };
}

async function postJson(url: string, body: unknown): Promise<{ ok: boolean; data: any; status: number }> {
    const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });

    let data: any = null;
    try {
        data = await res.json();
    } catch {
        data = null;
    }

    return { ok: res.ok, data, status: res.status };
}



export function AuthProvider({ children }: { children: ReactNode }) {
    const [user, setUser] = useState<User | null>(null);

    /* Restore session */
    useEffect(() => {
        try {
            const raw = localStorage.getItem(STORAGE_KEY_SESSION);
            if (raw) setUser(JSON.parse(raw));
        } catch { }
    }, []);

    const login = (email: string, password: string) => {
        // This is now synchronous wrapper - actual login happens via async call
        // For backward compatibility, we return sync result
        return { ok: false, error: "Please use async login. Call loginAsync instead." };
    };

    const loginAsync = async (email: string, password: string): Promise<AuthResult> => {
        const normalizedEmail = normalizeEmail(email);
        if (!isEmailValid(normalizedEmail)) {
            return { ok: false, error: "Please enter a valid email address." };
        }
        if (!password) {
            return { ok: false, error: "Please enter your password." };
        }

        try {
            const { ok, data } = await postJson(`${AUTH_API_BASE}/auth/login`, {
                email: normalizedEmail,
                password,
            });

            if (!ok) {
                return { ok: false, error: data?.detail || data?.error || "Invalid email or password." };
            }

            const userData = data?.user;
            if (!userData) {
                return { ok: false, error: "Login failed. Please try again." };
            }

            const sessionUser: User = {
                id: userData.id,
                name: userData.name,
                email: userData.email,
                role: userData.role,
                avatar: userData.avatar,
            };

            localStorage.setItem(STORAGE_KEY_SESSION, JSON.stringify(sessionUser));
            setUser(sessionUser);
            return { ok: true };
        } catch {
            return { ok: false, error: "Unable to connect to server. Please ensure backend is running." };
        }
    };

    const signup = (name: string, email: string, password: string) => {
        // This is now synchronous wrapper - actual signup happens via async call
        return { ok: false, error: "Please use async signup. Call signupAsync instead." };
    };

    const signupAsync = async (name: string, email: string, password: string): Promise<AuthResult> => {
        const normalizedEmail = normalizeEmail(email);
        if (!isEmailValid(normalizedEmail)) {
            return { ok: false, error: "Please enter a valid email address." };
        }
        if (!name.trim()) {
            return { ok: false, error: "Please enter your name." };
        }
        if (password.length < 6) {
            return { ok: false, error: "Password must be at least 6 characters." };
        }

        try {
            const { ok, data } = await postJson(`${AUTH_API_BASE}/auth/register`, {
                name: name.trim(),
                email: normalizedEmail,
                password,
            });

            if (!ok) {
                return { ok: false, error: data?.detail || data?.error || "Registration failed." };
            }

            const userData = data?.user;
            if (!userData) {
                return { ok: false, error: "Registration failed. Please try again." };
            }

            const sessionUser: User = {
                id: userData.id,
                name: userData.name,
                email: userData.email,
                role: userData.role,
                avatar: userData.avatar,
            };

            localStorage.setItem(STORAGE_KEY_SESSION, JSON.stringify(sessionUser));
            setUser(sessionUser);
            return { ok: true };
        } catch {
            return { ok: false, error: "Unable to connect to server. Please ensure backend is running." };
        }
    };

    const sendEmailOtp = async (email: string, purpose: "login" | "signup" | "forgot_password"): Promise<OtpSendResult> => {
        const normalizedEmail = normalizeEmail(email);
        if (!isEmailValid(normalizedEmail)) {
            return { ok: false, error: "Please enter a valid email address." };
        }

        try {
            const { ok, data } = await postJson(`${AUTH_API_BASE}/auth/send-otp`, {
                email: normalizedEmail,
                purpose,
            });

            if (!ok) {
                return { ok: false, error: data?.detail || data?.error || "Could not send OTP." };
            }

            return {
                ok: true,
                delivery: data?.delivery,
                devOtp: data?.dev_otp,
            };
        } catch {
            return { ok: false, error: "Unable to reach OTP service. Please ensure backend is running." };
        }
    };

    const verifyEmailOtp = async (email: string, code: string): Promise<AuthResult> => {
        const normalizedEmail = normalizeEmail(email);
        if (!isEmailValid(normalizedEmail)) {
            return { ok: false, error: "Please enter a valid email address." };
        }

        try {
            const { ok, data } = await postJson(`${AUTH_API_BASE}/auth/verify-otp`, {
                email: normalizedEmail,
                code: code.trim(),
            });

            if (!ok) {
                return { ok: false, error: data?.detail || data?.error || "OTP verification failed." };
            }

            return { ok: true };
        } catch {
            return { ok: false, error: "Unable to verify OTP. Please ensure backend is running." };
        }
    };

    const resetPassword = async (email: string, newPassword: string): Promise<AuthResult> => {
        const normalizedEmail = normalizeEmail(email);
        if (!isEmailValid(normalizedEmail)) {
            return { ok: false, error: "Please enter a valid email address." };
        }
        if (newPassword.length < 6) {
            return { ok: false, error: "Password must be at least 6 characters." };
        }

        try {
            const { ok, data } = await postJson(`${AUTH_API_BASE}/auth/reset-password`, {
                email: normalizedEmail,
                new_password: newPassword,
            });

            if (!ok) {
                return { ok: false, error: data?.detail || data?.error || "Password reset failed." };
            }

            return { ok: true };
        } catch {
            return { ok: false, error: "Unable to connect to server. Please ensure backend is running." };
        }
    };

    const loginWithGoogleIdToken = async (idToken: string): Promise<AuthResult> => {
        if (!idToken?.trim()) {
            return { ok: false, error: "Google sign-in token is missing." };
        }

        let profile: GoogleIdentityProfile | null = null;
        try {
            const { ok, data } = await postJson(`${AUTH_API_BASE}/auth/google/verify`, {
                id_token: idToken,
            });
            if (!ok) {
                return { ok: false, error: data?.detail || data?.error || "Google token verification failed." };
            }
            profile = data?.profile as GoogleIdentityProfile;
        } catch {
            return { ok: false, error: "Unable to verify Google token. Please ensure backend is running." };
        }

        if (!profile?.email) {
            return { ok: false, error: "Google profile is missing an email address." };
        }

        const users: StoredUser[] = [];
        const normalizedEmail = normalizeEmail(profile.email);
        let account = users.find((u) => normalizeEmail(u.email) === normalizedEmail);

        if (!account) {
            // Account will be created by backend db_upsert_google_identity
            // We just need to create session user from profile
            account = {
                id: `u${Date.now()}`,
                name: profile.name || normalizedEmail.split("@")[0],
                email: normalizedEmail,
                role: "Analyst",
                avatar: toAvatar(profile.name || normalizedEmail),
                provider: "google",
            };
        }

        const sessionUser = toSessionUser(account);
        localStorage.setItem(STORAGE_KEY_SESSION, JSON.stringify(sessionUser));
        setUser(sessionUser);
        return { ok: true };
    };

    const updateName = (name: string) => {
        const trimmed = name.trim();
        if (!trimmed) return;
        setUser((prev) => {
            if (!prev) return prev;
            const updated = { ...prev, name: trimmed, avatar: toAvatar(trimmed) };
            localStorage.setItem(STORAGE_KEY_SESSION, JSON.stringify(updated));
            return updated;
        });
    };

    const logout = () => {
        localStorage.removeItem(STORAGE_KEY_SESSION);
        setUser(null);
    };

    return (
        <AuthContext.Provider value={{
            user,
            login,
            loginAsync,
            signup,
            signupAsync,
            sendEmailOtp,
            verifyEmailOtp,
            resetPassword,
            loginWithGoogleIdToken,
            logout,
            updateName,
        }}>
            {children}
        </AuthContext.Provider>
    );
}

export const useAuth = () => useContext(AuthContext);
