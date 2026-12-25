export type EmailMessage =
    | { kind: "verify-email"; to: string; url: string }
    | { kind: "reset-password"; to: string; url: string }
    | { kind: "already-registered"; to: string; url: string };

interface Copy {
    subject: string;
    intro: string;
    button: string;
    outro: string;
}

const COPY: Record<EmailMessage["kind"], Copy> = {
    "verify-email": {
        subject: "Confirm your email for Zephyre",
        intro: "Confirm this address to finish creating your Zephyre account.",
        button: "Confirm email",
        outro: "The link works for 1 hour. If you didn't sign up, you can ignore this email.",
    },
    "reset-password": {
        subject: "Set a new Zephyre password",
        intro: "Use this link to choose a new password for your Zephyre account.",
        button: "Choose a new password",
        outro: "The link works once, for 1 hour. If you didn't ask for it, your password stays the same.",
    },
    "already-registered": {
        subject: "You already have a Zephyre account",
        intro: "Someone tried to sign up with this address, but it already has an account. If it was you, sign in instead.",
        button: "Sign in",
        outro: "Forgot your password? Choose \"Forgot password\" on the sign-in page.",
    },
};

const escapeHtml = (value: string) =>
    value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function renderEmail(message: EmailMessage): { subject: string; text: string; html: string } {
    const { subject, intro, button, outro } = COPY[message.kind];
    const url = escapeHtml(message.url);
    return {
        subject,
        text: `${intro}\n\n${button}: ${message.url}\n\n${outro}\n`,
        html: `<!doctype html><html lang="en"><body style="margin:0;padding:32px 16px;background:#f4f7fb;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;color:#0d1b2e">
<table role="presentation" width="100%" style="max-width:480px;margin:0 auto;background:#ffffff;border:1px solid #dbe4ee;border-radius:16px"><tr><td style="padding:32px">
<p style="margin:0 0 24px;font-size:20px;font-weight:600">Zephyre</p>
<p style="margin:0 0 24px;font-size:16px;line-height:1.6">${escapeHtml(intro)}</p>
<p style="margin:0 0 24px"><a href="${url}" style="display:inline-block;padding:12px 20px;background:#0d1b2e;color:#ffffff;text-decoration:none;border-radius:8px;font-size:16px">${escapeHtml(button)}</a></p>
<p style="margin:0;font-size:14px;line-height:1.6;color:#53657c">${escapeHtml(outro)}</p>
</td></tr></table></body></html>`,
    };
}
