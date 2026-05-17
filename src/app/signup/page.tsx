"use client";
import { Suspense, useState, FormEvent, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/context/ThemeContext";
import { beginGoogleAuthRedirect } from "@/lib/googleAuth";

function EyeIcon({ open }: { open: boolean }) {
    return open ? (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" />
        </svg>
    ) : (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
            <line x1="1" y1="1" x2="23" y2="23" />
        </svg>
    );
}

function CheckIcon() {
    return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#3ECF8E" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>;
}

function passwordStrength(pw: string) {
    let score = 0;
    if (pw.length >= 8) score++;
    if (/[A-Z]/.test(pw)) score++;
    if (/[0-9]/.test(pw)) score++;
    if (/[^A-Za-z0-9]/.test(pw)) score++;
    return score; // 0-4
}

const STRENGTH_LABEL = ["", "Weak", "Fair", "Good", "Strong"];
const STRENGTH_COLOR = ["", "#EF4444", "#F97316", "#FACC15", "#3ECF8E"];

function SignupPageContent() {
    const { signupAsync, sendEmailOtp, verifyEmailOtp } = useAuth();
    const { theme, toggle } = useTheme();
    const router = useRouter();
    const searchParams = useSearchParams();

    const [name, setName] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPw] = useState("");
    const [confirm, setConfirm] = useState("");
    const [showPw, setShowPw] = useState(false);
    const [agreed, setAgreed] = useState(false);
    const [otpCode, setOtpCode] = useState("");
    const [otpSent, setOtpSent] = useState(false);
    const [otpVerifiedForEmail, setOtpVerifiedForEmail] = useState("");
    const [otpInfo, setOtpInfo] = useState("");
    const [otpLoading, setOtpLoading] = useState(false);
    const [googleLoading, setGoogleLoading] = useState(false);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        const googleError = searchParams.get("google_error");
        if (googleError) {
            setError(googleError);
        }
    }, [searchParams]);

    const strength = passwordStrength(password);
    const normalizedEmail = email.trim().toLowerCase();
    const isOtpVerified = Boolean(normalizedEmail && otpVerifiedForEmail === normalizedEmail);

    const isEmailValid = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim().toLowerCase());

    const resetOtpFlow = () => {
        setOtpCode("");
        setOtpSent(false);
        setOtpVerifiedForEmail("");
        setOtpInfo("");
    };

    const handleSendOtp = async () => {
        setError("");
        if (!isEmailValid(email)) {
            setError("Please enter a valid email before requesting OTP.");
            return;
        }

        setOtpLoading(true);
        setOtpInfo("");
        const res = await sendEmailOtp(email, "signup");
        setOtpLoading(false);

        if (!res.ok) {
            setError(res.error || "Failed to send OTP.");
            return;
        }

        setOtpSent(true);
        setOtpVerifiedForEmail("");
        if (res.devOtp) {
            setOtpInfo(`Email service is not configured yet. Dev OTP: ${res.devOtp}`);
        } else {
            setOtpInfo("OTP sent to your Gmail inbox. Enter it in the verification area below.");
        }
    };

    const handleVerifyOtp = async () => {
        setError("");
        if (!otpSent) {
            setError("Please request OTP first.");
            return;
        }
        if (!/^\d{6}$/.test(otpCode.trim())) {
            setError("Please enter the 6-digit OTP code.");
            return;
        }

        setOtpLoading(true);
        const res = await verifyEmailOtp(email, otpCode.trim());
        setOtpLoading(false);

        if (!res.ok) {
            setError(res.error || "OTP verification failed.");
            return;
        }

        setOtpVerifiedForEmail(normalizedEmail);
        setOtpInfo("Email verified successfully.");
    };

    const handleGoogleSignup = () => {
        setError("");
        setGoogleLoading(true);
        const result = beginGoogleAuthRedirect("signup");
        if (!result.ok) {
            setGoogleLoading(false);
            setError(result.error || "Google sign-up is not available right now.");
        }
    };

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        setError("");
        if (!name.trim()) return setError("Please enter your full name.");
        if (!email) return setError("Please enter your email.");
        if (!isEmailValid(email)) return setError("Please enter a valid email address.");
        if (!isOtpVerified) return setError("Verify your email with OTP before creating an account.");
        if (password.length < 6) return setError("Password must be at least 6 characters.");
        if (password !== confirm) return setError("Passwords do not match.");
        if (!agreed) return setError("Please agree to the Terms & Privacy Policy.");
        setLoading(true);
        const { ok, error: err } = await signupAsync(name.trim(), email, password);
        if (ok) router.push("/dashboard");
        else { setError(err || "Signup failed"); setLoading(false); }
    };

    const inputStyle = {
        width: "100%", padding: "11px 14px", borderRadius: "8px",
        background: "var(--color-subtle)", border: "1px solid var(--color-border)",
        color: "var(--color-text-primary)", fontSize: "0.9rem", outline: "none",
        transition: "border-color 0.2s, box-shadow 0.2s",
    };

    const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
        e.target.style.borderColor = "#00D1FF";
        e.target.style.boxShadow = "0 0 0 3px rgba(0,209,255,0.1)";
    };
    const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
        e.target.style.borderColor = "var(--color-border)";
        e.target.style.boxShadow = "none";
    };

    return (
        <div style={{
            minHeight: "100vh", background: "var(--color-bg)",
            display: "flex", alignItems: "center", justifyContent: "center",
            padding: "80px 24px 40px", position: "relative", overflow: "hidden",
        }}>
            {/* Glows */}
            <div style={{ position: "absolute", top: "-20%", right: "-10%", width: "500px", height: "500px", background: "radial-gradient(circle, rgba(139,92,246,0.07) 0%, transparent 70%)", pointerEvents: "none" }} />
            <div style={{ position: "absolute", bottom: "-10%", left: "-5%", width: "400px", height: "400px", background: "radial-gradient(circle, rgba(0,209,255,0.05) 0%, transparent 70%)", pointerEvents: "none" }} />
            <div style={{ position: "absolute", inset: 0, backgroundImage: `linear-gradient(var(--color-grid) 1px, transparent 1px), linear-gradient(90deg, var(--color-grid) 1px, transparent 1px)`, backgroundSize: "50px 50px", pointerEvents: "none" }} />

            {/* Top bar */}
            <div style={{ position: "absolute", top: "20px", left: "24px" }}>
                <a href="/" style={{ display: "flex", alignItems: "center", gap: "8px", textDecoration: "none" }}>
                    <img src="/logo.jpg" alt="Insight AI" style={{ width: "32px", height: "32px", borderRadius: "8px", objectFit: "cover", display: "block" }} />
                    <span style={{ fontWeight: 700, color: "var(--color-text-primary)", fontSize: "1rem" }}>Insight <span style={{ color: "#00D1FF" }}>AI</span></span>
                </a>
            </div>
            <button onClick={toggle} className="theme-toggle" style={{ position: "absolute", top: "20px", right: "24px" }} title="Toggle theme">
                {theme === "dark"
                    ? <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="5" /><line x1="12" y1="1" x2="12" y2="3" /><line x1="12" y1="21" x2="12" y2="23" /><line x1="4.22" y1="4.22" x2="5.64" y2="5.64" /><line x1="18.36" y1="18.36" x2="19.78" y2="19.78" /><line x1="1" y1="12" x2="3" y2="12" /><line x1="21" y1="12" x2="23" y2="12" /><line x1="4.22" y1="19.78" x2="5.64" y2="18.36" /><line x1="18.36" y1="5.64" x2="19.78" y2="4.22" /></svg>
                    : <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></svg>
                }
            </button>

            <div style={{ width: "100%", maxWidth: "460px", position: "relative", zIndex: 1 }}>
                <div className="glass-card" style={{ padding: "44px 40px", boxShadow: "var(--shadow-card)" }}>
                    <div style={{ textAlign: "center", marginBottom: "32px" }}>
                        <h1 style={{ fontSize: "1.75rem", fontWeight: 800, color: "var(--color-text-primary)", letterSpacing: "-0.03em", marginBottom: "8px" }}>
                            Create your account
                        </h1>
                        <p style={{ fontSize: "0.9rem", color: "var(--color-text-secondary)" }}>
                            Start for free — no credit card required
                        </p>
                    </div>

                    <form onSubmit={handleSubmit} noValidate>
                        {/* Name */}
                        <div style={{ marginBottom: "14px" }}>
                            <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 600, color: "var(--color-text-secondary)", marginBottom: "6px" }}>Full Name</label>
                            <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Alex Johnson" autoComplete="name" style={inputStyle} onFocus={handleFocus} onBlur={handleBlur} />
                        </div>

                        {/* Email */}
                        <div style={{ marginBottom: "14px" }}>
                            <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 600, color: "var(--color-text-secondary)", marginBottom: "6px" }}>Email</label>
                            <input
                                type="email"
                                value={email}
                                onChange={(e) => {
                                    setEmail(e.target.value);
                                    resetOtpFlow();
                                }}
                                placeholder="you@example.com"
                                autoComplete="email"
                                style={inputStyle}
                                onFocus={handleFocus}
                                onBlur={handleBlur}
                            />
                            <div style={{ marginTop: "10px", display: "flex", gap: "8px", alignItems: "center" }}>
                                <button
                                    type="button"
                                    onClick={handleSendOtp}
                                    disabled={otpLoading || loading || googleLoading}
                                    style={{
                                        border: "1px solid var(--color-border)",
                                        background: "var(--color-subtle)",
                                        color: "var(--color-text-primary)",
                                        borderRadius: "8px",
                                        padding: "8px 12px",
                                        fontSize: "0.8rem",
                                        fontWeight: 600,
                                        cursor: otpLoading ? "not-allowed" : "pointer",
                                        opacity: otpLoading ? 0.7 : 1,
                                    }}
                                >
                                    {otpLoading ? "Sending..." : (otpSent ? "Resend OTP" : "Send OTP")}
                                </button>
                                {isOtpVerified && (
                                    <span style={{ fontSize: "0.76rem", color: "#3ECF8E", fontWeight: 600 }}>
                                        Email verified
                                    </span>
                                )}
                            </div>

                            {otpSent && (
                                <div style={{ marginTop: "10px", display: "flex", gap: "8px" }}>
                                    <input
                                        type="text"
                                        inputMode="numeric"
                                        maxLength={6}
                                        value={otpCode}
                                        onChange={(e) => setOtpCode(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
                                        placeholder="Enter 6-digit OTP from Gmail"
                                        style={{ ...inputStyle, flex: 1, padding: "10px 12px", fontSize: "0.84rem" }}
                                    />
                                    <button
                                        type="button"
                                        onClick={handleVerifyOtp}
                                        disabled={otpLoading || loading || googleLoading}
                                        style={{
                                            border: "1px solid #00D1FF55",
                                            background: "rgba(0,209,255,0.1)",
                                            color: "#00D1FF",
                                            borderRadius: "8px",
                                            padding: "8px 12px",
                                            fontSize: "0.8rem",
                                            fontWeight: 700,
                                            cursor: otpLoading ? "not-allowed" : "pointer",
                                            opacity: otpLoading ? 0.7 : 1,
                                        }}
                                    >
                                        {otpLoading ? "Verifying..." : "Verify Email"}
                                    </button>
                                </div>
                            )}

                            {otpInfo && (
                                <div style={{ marginTop: "8px", fontSize: "0.76rem", color: "var(--color-text-secondary)" }}>
                                    {otpInfo}
                                </div>
                            )}
                        </div>

                        {/* Password + strength */}
                        <div style={{ marginBottom: "14px" }}>
                            <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 600, color: "var(--color-text-secondary)", marginBottom: "6px" }}>Password</label>
                            <div style={{ position: "relative" }}>
                                <input type={showPw ? "text" : "password"} value={password} onChange={(e) => setPw(e.target.value)} placeholder="••••••••" autoComplete="new-password" style={{ ...inputStyle, paddingRight: "44px" }} onFocus={handleFocus} onBlur={handleBlur} />
                                <button type="button" onClick={() => setShowPw(!showPw)} style={{ position: "absolute", right: "12px", top: "50%", transform: "translateY(-50%)", background: "none", border: "none", color: "var(--color-text-muted)", cursor: "pointer" }}>
                                    <EyeIcon open={showPw} />
                                </button>
                            </div>
                            {/* Strength bar */}
                            {password && (
                                <div style={{ marginTop: "8px" }}>
                                    <div style={{ display: "flex", gap: "4px", marginBottom: "4px" }}>
                                        {[1, 2, 3, 4].map((i) => (
                                            <div key={i} style={{ flex: 1, height: "3px", borderRadius: "2px", background: i <= strength ? STRENGTH_COLOR[strength] : "var(--color-border)", transition: "background 0.3s" }} />
                                        ))}
                                    </div>
                                    <div style={{ fontSize: "0.72rem", color: STRENGTH_COLOR[strength] }}>{STRENGTH_LABEL[strength]} password</div>
                                </div>
                            )}
                        </div>

                        {/* Confirm */}
                        <div style={{ marginBottom: "20px" }}>
                            <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 600, color: "var(--color-text-secondary)", marginBottom: "6px" }}>Confirm Password</label>
                            <div style={{ position: "relative" }}>
                                <input type={showPw ? "text" : "password"} value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="••••••••" autoComplete="new-password" style={{ ...inputStyle, paddingRight: "40px", borderColor: confirm && password !== confirm ? "#EF4444" : "var(--color-border)" }} onFocus={handleFocus} onBlur={handleBlur} />
                                {confirm && password === confirm && (
                                    <span style={{ position: "absolute", right: "12px", top: "50%", transform: "translateY(-50%)" }}><CheckIcon /></span>
                                )}
                            </div>
                        </div>

                        {/* Terms */}
                        <label style={{ display: "flex", alignItems: "flex-start", gap: "10px", marginBottom: "20px", cursor: "pointer" }}>
                            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)}
                                style={{ width: "16px", height: "16px", marginTop: "2px", accentColor: "#00D1FF", flexShrink: 0 }} />
                            <span style={{ fontSize: "0.82rem", color: "var(--color-text-secondary)", lineHeight: 1.5 }}>
                                I agree to the{" "}
                                <a href="#" style={{ color: "#00D1FF", textDecoration: "none" }}>Terms of Service</a>{" "}and{" "}
                                <a href="#" style={{ color: "#00D1FF", textDecoration: "none" }}>Privacy Policy</a>
                            </span>
                        </label>

                        {/* Error */}
                        {error && (
                            <div style={{ padding: "10px 14px", borderRadius: "8px", marginBottom: "16px", background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.25)", color: "#F87171", fontSize: "0.82rem" }}>
                                {error}
                            </div>
                        )}

                        <button type="submit" disabled={loading} className="cta-btn" style={{ width: "100%", padding: "13px", borderRadius: "10px", fontSize: "0.95rem", cursor: loading ? "not-allowed" : "pointer", opacity: loading ? 0.7 : 1 }}>
                            <span>{loading ? "Creating account..." : "Create Free Account"}</span>
                        </button>
                    </form>

                    <div style={{ display: "flex", alignItems: "center", gap: "12px", margin: "20px 0" }}>
                        <div style={{ flex: 1, height: "1px", background: "var(--color-border)" }} />
                        <span style={{ fontSize: "0.75rem", color: "var(--color-text-muted)", fontWeight: 500, letterSpacing: "0.04em" }}>OR</span>
                        <div style={{ flex: 1, height: "1px", background: "var(--color-border)" }} />
                    </div>

                    <button
                        type="button"
                        onClick={handleGoogleSignup}
                        disabled={googleLoading || loading || otpLoading}
                        style={{
                            width: "100%", padding: "12px", borderRadius: "10px",
                            border: "1px solid var(--color-border)",
                            background: "var(--color-subtle)",
                            color: "var(--color-text-primary)",
                            fontSize: "0.925rem", fontWeight: 500,
                            cursor: googleLoading ? "not-allowed" : "pointer", display: "flex", alignItems: "center",
                            justifyContent: "center", gap: "10px",
                            transition: "all 0.2s",
                            opacity: googleLoading ? 0.7 : 1,
                        }}
                        onMouseEnter={(e) => { e.currentTarget.style.borderColor = "#4285F4"; e.currentTarget.style.boxShadow = "0 0 0 3px rgba(66,133,244,0.1)"; }}
                        onMouseLeave={(e) => { e.currentTarget.style.borderColor = "var(--color-border)"; e.currentTarget.style.boxShadow = "none"; }}
                    >
                        <svg width="18" height="18" viewBox="0 0 48 48">
                            <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                            <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                            <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                            <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                        </svg>
                        {googleLoading ? "Redirecting to Google..." : "Continue with Google"}
                    </button>

                    <p style={{ textAlign: "center", marginTop: "24px", fontSize: "0.875rem", color: "var(--color-text-secondary)" }}>
                        Already have an account?{" "}
                        <a href="/login" style={{ color: "#00D1FF", textDecoration: "none", fontWeight: 600 }}>Sign in</a>
                    </p>
                </div>
            </div>
        </div>
    );
}

export default function SignupPage() {
    return (
        <Suspense fallback={null}>
            <SignupPageContent />
        </Suspense>
    );
}
