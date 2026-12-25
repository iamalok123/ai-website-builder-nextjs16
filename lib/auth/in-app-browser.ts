/**
 * Social apps open links in a browser of their own. Google refuses to sign people in there,
 * so the sign-in form tells them to open the page in their normal browser.
 */
const APPS: [RegExp, string][] = [
    [/LinkedInApp/i, "LinkedIn"],
    [/Instagram/i, "Instagram"],
    [/FBAN|FBAV|FB_IAB/, "Facebook"],
    [/Twitter/i, "X"],
    [/musical_ly|BytedanceWebview|TikTok/i, "TikTok"],
    [/Snapchat/i, "Snapchat"],
    [/Pinterest\//i, "Pinterest"],
    [/\bLine\//, "LINE"],
    [/MicroMessenger/i, "WeChat"],
];

/** The name of the app this page was opened in, "another" when it can't be named, or null in a normal browser. */
export function inAppBrowser(userAgent: string): string | null {
    const app = APPS.find(([pattern]) => pattern.test(userAgent));
    if (app) return app[1];
    // Android marks every page shown inside an app this way.
    return /Android.*; wv\)/.test(userAgent) ? "another" : null;
}
