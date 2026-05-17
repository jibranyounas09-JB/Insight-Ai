"use client";
import { useState, FormEvent } from "react";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/context/ThemeContext";

type Step = "email" | "otp" | "reset" | "success";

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

export default function ForgotPasswordPage() {
    const { sendEmailOtp, verifyEmailOtp, resetPassword } = useAuth();
    const { theme, toggle } = useTheme();
    const [step, setStep] = useState<Step>("email");
    const [email, setEmail] = useState("");
    const [otpCode, setOtpCode] = useState("");
    const [newPassword, setNewPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [showNewPassword, setShowNewPassword] = useState(false);
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);
    const [otpInfo, setOtpInfo] = useState("");
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);

    const isEmailValid = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim().toLowerCase());

    const sendOtp = async () => {
        setError("");
        const val = email.trim().toLowerCase();
        if (!val) return setError("Please enter your email address.");
        if (!isEmailValid(val)) return setError("Please enter a valid email address.");

        setLoading(true);
        const res = await sendEmailOtp(val, "forgot_password");
        setLoading(false);

        if (!res.ok) {
            setError(res.error || "Could not send OTP.");
            return;
        }

        if (res.devOtp) {
            setOtpInfo(`Email service is not configured yet. Dev OTP: ${res.devOtp}`);
        } else {
            setOtpInfo("OTP sent to your Gmail inbox. Enter it to continue.");
        }

        setStep("otp");
    };

    const handleEmailSubmit = async (e: FormEvent) => {
        e.preventDefault();
        await sendOtp();
    };

    const handleOtpSubmit = async (e: FormEvent) => {
        e.preventDefault();
        setError("");

        if (!/^\d{6}$/.test(otpCode.trim())) {
            setError("Please enter the 6-digit OTP code.");
            return;
        }

        setLoading(true);
        const res = await verifyEmailOtp(email, otpCode.trim());
        setLoading(false);

        if (!res.ok) {
            setError(res.error || "OTP verification failed.");
            return;
        }

        setOtpInfo("");
        setStep("reset");
    };

    const handleResetSubmit = async (e: FormEvent) => {
        e.preventDefault();
        setError("");

        if (!newPassword) {
            setError("Please enter your new password.");
            return;
        }
        if (newPassword.length < 6) {
            setError("Password must be at least 6 characters.");
            return;
        }
        if (newPassword !== confirmPassword) {
            setError("Passwords do not match.");
            return;
        }

        setLoading(true);
        const res = await resetPassword(email, newPassword);
        setLoading(false);

        if (!res.ok) {
            setError(res.error || "Unable to reset password.");
            return;
        }

        setStep("success");
        setNewPassword("");
        setConfirmPassword("");
    };

    const inputBase: React.CSSProperties = {
        width: "100%",
        padding: "12px 14px",
        borderRadius: "10px",
        background: "var(--color-subtle)",
        border: "1px solid var(--color-border)",
        color: "var(--color-text-primary)",
        fontSize: "0.925rem",
        outline: "none",
        transition: "border-color 0.2s, box-shadow 0.2s",
    };

    const onFocus = (e: React.FocusEvent<HTMLInputElement>) => {
        e.target.style.borderColor = "#00D1FF";
        e.target.style.boxShadow = "0 0 0 3px rgba(0,209,255,0.1)";
    };

    const onBlur = (e: React.FocusEvent<HTMLInputElement>) => {
        e.target.style.borderColor = "var(--color-border)";
        e.target.style.boxShadow = "none";
    };

    return (
        <div style={{
            minHeight: "100vh", background: "var(--color-bg)",
            display: "flex", alignItems: "center", justifyContent: "center",
            padding: "24px", position: "relative", overflow: "hidden",
        }}>
            {/* Glows */}
            <div style={{ position: "absolute", top: "-15%", right: "-10%", width: "450px", height: "450px", background: "radial-gradient(circle, rgba(139,92,246,0.07) 0%, transparent 70%)", pointerEvents: "none" }} />
            <div style={{ position: "absolute", bottom: "-10%", left: "-5%", width: "400px", height: "400px", background: "radial-gradient(circle, rgba(0,209,255,0.05) 0%, transparent 70%)", pointerEvents: "none" }} />
            <div style={{ position: "absolute", inset: 0, backgroundImage: `linear-gradient(var(--color-grid) 1px, transparent 1px), linear-gradient(90deg, var(--color-grid) 1px, transparent 1px)`, backgroundSize: "50px 50px", pointerEvents: "none" }} />

            {/* Top bar */}
            <div style={{ position: "absolute", top: "20px", left: "24px" }}>
                <a href="/" style={{ display: "flex", alignItems: "center", gap: "8px", textDecoration: "none" }}>
                    <div style={{ width: "32px", height: "32px", borderRadius: "8px", background: "linear-gradient(135deg,#00D1FF,#8B5CF6)", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 0 14px rgba(0,209,255,0.4)" }}>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" stroke="#000" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                    </div>
                    <span style={{ fontWeight: 700, color: "var(--color-text-primary)", fontSize: "1rem" }}>Insight <span style={{ color: "#00D1FF" }}>AI</span></span>
                </a>
            </div>
            <button onClick={toggle} className="theme-toggle" style={{ position: "absolute", top: "20px", right: "24px" }}>
                {theme === "dark"
                    ? <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="5" /><line x1="12" y1="1" x2="12" y2="3" /><line x1="12" y1="21" x2="12" y2="23" /><line x1="4.22" y1="4.22" x2="5.64" y2="5.64" /><line x1="18.36" y1="18.36" x2="19.78" y2="19.78" /><line x1="1" y1="12" x2="3" y2="12" /><line x1="21" y1="12" x2="23" y2="12" /><line x1="4.22" y1="19.78" x2="5.64" y2="18.36" /><line x1="18.36" y1="5.64" x2="19.78" y2="4.22" /></svg>
                    : <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></svg>
                }
            </button>

            <div style={{ width: "100%", maxWidth: "420px", position: "relative", zIndex: 1 }}>
                <div className="glass-card" style={{ padding: "48px 40px", boxShadow: "var(--shadow-card)" }}>

                    {step === "email" ? (
                        <>
                            {/* Back arrow */}
                            <a href="/login" style={{ display: "inline-flex", alignItems: "center", gap: "6px", color: "var(--color-text-secondary)", textDecoration: "none", fontSize: "0.83rem", marginBottom: "28px", transition: "color 0.2s" }}
                                onMouseEnter={(e) => ((e.target as HTMLElement).closest("a")!.style.color = "#00D1FF")}
                                onMouseLeave={(e) => ((e.target as HTMLElement).closest("a")!.style.color = "var(--color-text-secondary)")}
                            >
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M19 12H5M12 5l-7 7 7 7" /></svg>
                                Back to login
                            </a>

                            {/* Icon */}
                            <div style={{ width: "56px", height: "56px", borderRadius: "16px", background: "rgba(0,209,255,0.1)", border: "1px solid rgba(0,209,255,0.2)", display: "flex", alignItems: "center", justifyContent: "center", marginBottom: "20px" }}>
                                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#00D1FF" strokeWidth="1.8">
                                    <rect x="2" y="4" width="20" height="16" rx="2" /><path d="M22 7l-10 7L2 7" />
                                </svg>
                            </div>

                            <h1 style={{ fontSize: "1.6rem", fontWeight: 800, color: "var(--color-text-primary)", letterSpacing: "-0.03em", marginBottom: "8px" }}>
                                Forgot password?
                            </h1>
                            <p style={{ fontSize: "0.875rem", color: "var(--color-text-secondary)", lineHeight: 1.6, marginBottom: "32px" }}>
                                Enter your account email and we&apos;ll send a one-time verification code.
                            </p>

                            <form onSubmit={handleEmailSubmit} noValidate>
                                <div style={{ marginBottom: "20px" }}>
                                    <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 600, color: "var(--color-text-secondary)", marginBottom: "7px" }}>Email address</label>
                                    <input
                                        type="email" value={email} onChange={(e) => setEmail(e.target.value)}
                                        placeholder="you@example.com" autoComplete="email" autoFocus
                                        style={inputBase}
                                        onFocus={onFocus}
                                        onBlur={onBlur}
                                    />
                                </div>

                                {error && (
                                    <div style={{ padding: "10px 14px", borderRadius: "8px", marginBottom: "16px", background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.2)", color: "#F87171", fontSize: "0.83rem", display: "flex", gap: "8px" }}>
                                        {error}
                                    </div>
                                )}

                                <button type="submit" disabled={loading} className="cta-btn" style={{ width: "100%", padding: "13px", borderRadius: "10px", fontSize: "0.95rem", cursor: loading ? "not-allowed" : "pointer", opacity: loading ? 0.7 : 1 }}>
                                    <span>{loading ? "Sending..." : "Send OTP"}</span>
                                </button>
                            </form>
                        </>
                    ) : null}

                    {step === "otp" ? (
                        <>
                            <h1 style={{ fontSize: "1.6rem", fontWeight: 800, color: "var(--color-text-primary)", letterSpacing: "-0.03em", marginBottom: "8px" }}>
                                Verify OTP
                            </h1>
                            <p style={{ fontSize: "0.875rem", color: "var(--color-text-secondary)", lineHeight: 1.6, marginBottom: "24px" }}>
                                Enter the 6-digit code sent to <strong style={{ color: "var(--color-text-primary)" }}>{email}</strong>.
                            </p>

                            <form onSubmit={handleOtpSubmit} noValidate>
                                <div style={{ marginBottom: "16px" }}>
                                    <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 600, color: "var(--color-text-secondary)", marginBottom: "7px" }}>
                                        OTP Code
                                    </label>
                                    <input
                                        type="text"
                                        inputMode="numeric"
                                        maxLength={6}
                                        value={otpCode}
                                        onChange={(e) => setOtpCode(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
                                        placeholder="Enter 6-digit OTP"
                                        style={inputBase}
                                        onFocus={onFocus}
                                        onBlur={onBlur}
                                        autoFocus
                                    />
                                </div>

                                {otpInfo && (
                                    <div style={{ marginBottom: "12px", fontSize: "0.8rem", color: "var(--color-text-secondary)" }}>
                                        {otpInfo}
                                    </div>
                                )}

                                {error && (
                                    <div style={{ padding: "10px 14px", borderRadius: "8px", marginBottom: "16px", background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.2)", color: "#F87171", fontSize: "0.83rem", display: "flex", gap: "8px" }}>
                                        {error}
                                    </div>
                                )}

                                <button type="submit" disabled={loading} className="cta-btn" style={{ width: "100%", padding: "13px", borderRadius: "10px", fontSize: "0.95rem", cursor: loading ? "not-allowed" : "pointer", opacity: loading ? 0.7 : 1 }}>
                                    <span>{loading ? "Verifying..." : "Verify OTP"}</span>
                                </button>
                            </form>

                            <div style={{ marginTop: "14px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setStep("email");
                                        setError("");
                                    }}
                                    style={{ background: "none", border: "none", color: "var(--color-text-secondary)", fontSize: "0.83rem", cursor: "pointer", textDecoration: "underline" }}
                                >
                                    Change email
                                </button>
                                <button
                                    type="button"
                                    onClick={sendOtp}
                                    disabled={loading}
                                    style={{ background: "none", border: "none", color: "#00D1FF", fontSize: "0.83rem", cursor: loading ? "not-allowed" : "pointer", textDecoration: "underline", opacity: loading ? 0.7 : 1 }}
                                >
                                    Resend OTP
                                </button>
                            </div>
                        </>
                    ) : null}

                    {step === "reset" ? (
                        <>
                            <h1 style={{ fontSize: "1.6rem", fontWeight: 800, color: "var(--color-text-primary)", letterSpacing: "-0.03em", marginBottom: "8px" }}>
                                Set new password
                            </h1>
                            <p style={{ fontSize: "0.875rem", color: "var(--color-text-secondary)", lineHeight: 1.6, marginBottom: "24px" }}>
                                Your email is verified. Create a new password for your account.
                            </p>

                            <form onSubmit={handleResetSubmit} noValidate>
                                <div style={{ marginBottom: "14px" }}>
                                    <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 600, color: "var(--color-text-secondary)", marginBottom: "7px" }}>
                                        New password
                                    </label>
                                    <div style={{ position: "relative" }}>
                                        <input
                                            type={showNewPassword ? "text" : "password"}
                                            value={newPassword}
                                            onChange={(e) => setNewPassword(e.target.value)}
                                            placeholder="At least 6 characters"
                                            autoComplete="new-password"
                                            style={{ ...inputBase, paddingRight: "46px" }}
                                            onFocus={onFocus}
                                            onBlur={onBlur}
                                            autoFocus
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowNewPassword(!showNewPassword)}
                                            title={showNewPassword ? "Hide password" : "Show password"}
                                            style={{ position: "absolute", right: "13px", top: "50%", transform: "translateY(-50%)", background: "none", border: "none", color: "var(--color-text-muted)", cursor: "pointer", padding: "2px" }}
                                        >
                                            <EyeIcon open={showNewPassword} />
                                        </button>
                                    </div>
                                </div>

                                <div style={{ marginBottom: "18px" }}>
                                    <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 600, color: "var(--color-text-secondary)", marginBottom: "7px" }}>
                                        Confirm password
                                    </label>
                                    <div style={{ position: "relative" }}>
                                        <input
                                            type={showConfirmPassword ? "text" : "password"}
                                            value={confirmPassword}
                                            onChange={(e) => setConfirmPassword(e.target.value)}
                                            placeholder="Re-enter password"
                                            autoComplete="new-password"
                                            style={{ ...inputBase, paddingRight: "46px" }}
                                            onFocus={onFocus}
                                            onBlur={onBlur}
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                                            title={showConfirmPassword ? "Hide password" : "Show password"}
                                            style={{ position: "absolute", right: "13px", top: "50%", transform: "translateY(-50%)", background: "none", border: "none", color: "var(--color-text-muted)", cursor: "pointer", padding: "2px" }}
                                        >
                                            <EyeIcon open={showConfirmPassword} />
                                        </button>
                                    </div>
                                </div>

                                {error && (
                                    <div style={{ padding: "10px 14px", borderRadius: "8px", marginBottom: "16px", background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.2)", color: "#F87171", fontSize: "0.83rem", display: "flex", gap: "8px" }}>
                                        {error}
                                    </div>
                                )}

                                <button type="submit" className="cta-btn" style={{ width: "100%", padding: "13px", borderRadius: "10px", fontSize: "0.95rem" }}>
                                    <span>Update Password</span>
                                </button>
                            </form>
                        </>
                    ) : null}

                    {step === "success" ? (
                        <div style={{ textAlign: "center" }}>
                            <div style={{
                                width: "72px", height: "72px", borderRadius: "50%",
                                background: "rgba(62,207,142,0.12)", border: "2px solid rgba(62,207,142,0.3)",
                                display: "flex", alignItems: "center", justifyContent: "center",
                                margin: "0 auto 24px", boxShadow: "0 0 30px rgba(62,207,142,0.2)",
                            }}>
                                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#3ECF8E" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                    <polyline points="20 6 9 17 4 12" />
                                </svg>
                            </div>

                            <h2 style={{ fontSize: "1.5rem", fontWeight: 800, color: "var(--color-text-primary)", marginBottom: "10px", letterSpacing: "-0.02em" }}>
                                Password updated
                            </h2>
                            <p style={{ fontSize: "0.875rem", color: "var(--color-text-secondary)", lineHeight: 1.7, marginBottom: "24px" }}>
                                Your password has been changed successfully. You can now sign in with your new password.
                            </p>

                            <a href="/login" className="cta-btn" style={{ display: "block", padding: "13px", borderRadius: "10px", textDecoration: "none", fontSize: "0.95rem", textAlign: "center" }}>
                                <span>Back to Sign In</span>
                            </a>
                        </div>
                    ) : null}
                </div>
            </div>
        </div>
    );
}
