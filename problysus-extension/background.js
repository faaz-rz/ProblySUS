/* ═══════════════════════════════════════════════════════
   ProblySUS Chrome Extension — Background Service Worker
   Auto-scans websites and updates the badge indicator.
   ═══════════════════════════════════════════════════════ */

const API_BASE = "http://localhost:5000";

// Cache to avoid re-scanning the same URL repeatedly
const scanCache = new Map();
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

// ─── Install Handler ───
chrome.runtime.onInstalled.addListener(() => {
    console.log("[ProblySUS] Extension installed");
    // Clear badge on install
    chrome.action.setBadgeText({ text: "" });
});

// ─── Auto-scan when tab is activated or updated ───
chrome.tabs.onActivated.addListener(async (activeInfo) => {
    try {
        const tab = await chrome.tabs.get(activeInfo.tabId);
        if (tab.url) autoScan(tab.url, activeInfo.tabId);
    } catch (e) {
        // Tab might not be accessible (e.g. chrome:// pages)
    }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status === "complete" && tab.url) {
        autoScan(tab.url, tabId);
    }
});

// ─── Auto-Scan Logic ───
async function autoScan(url, tabId) {
    // Only scan http(s) URLs
    if (!url.startsWith("http://") && !url.startsWith("https://")) {
        chrome.action.setBadgeText({ text: "" });
        return;
    }

    // Skip common safe origins to reduce API calls
    const skipDomains = [
        "localhost", "127.0.0.1", "chrome.google.com",
        "chromewebstore.google.com", "extensions",
    ];
    try {
        const hostname = new URL(url).hostname;
        if (skipDomains.some(d => hostname.includes(d))) {
            chrome.action.setBadgeText({ text: "" });
            return;
        }
    } catch {
        return;
    }

    // Check cache
    const cached = scanCache.get(url);
    if (cached && (Date.now() - cached.time) < CACHE_TTL) {
        setBadge(cached.label);
        return;
    }

    // Show scanning indicator
    chrome.action.setBadgeText({ text: "..." });
    chrome.action.setBadgeBackgroundColor({ color: "#6366f1" });

    try {
        const res = await fetch(API_BASE + "/analyze", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ url }),
        });

        if (!res.ok) {
            chrome.action.setBadgeText({ text: "?" });
            chrome.action.setBadgeBackgroundColor({ color: "#64748b" });
            return;
        }

        const data = await res.json();

        // Cache the result
        scanCache.set(url, { label: data.label, score: data.riskScore, time: Date.now() });

        // Clean old cache entries
        if (scanCache.size > 100) {
            const now = Date.now();
            for (const [key, val] of scanCache) {
                if (now - val.time > CACHE_TTL) scanCache.delete(key);
            }
        }

        setBadge(data.label);

    } catch {
        // Backend probably offline — show nothing
        chrome.action.setBadgeText({ text: "" });
    }
}

// ─── Set Badge ───
function setBadge(label) {
    const badgeMap = {
        Safe: { text: "✓", color: "#16a34a" },
        Caution: { text: "!", color: "#ca8a04" },
        Suspicious: { text: "!!", color: "#ea580c" },
        Fraudulent: { text: "✕", color: "#dc2626" },
    };

    const badge = badgeMap[label] || { text: "", color: "#64748b" };

    chrome.action.setBadgeText({ text: badge.text });
    chrome.action.setBadgeBackgroundColor({ color: badge.color });
}
