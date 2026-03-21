/* ═══════════════════════════════════════════════════════
   ProblySUS Chrome Extension — Popup Logic
   ═══════════════════════════════════════════════════════ */

const API_BASE = "http://localhost:5000";
const WEB_BASE = "http://localhost:5173";

// DOM elements
const urlDiv = document.getElementById("currentUrl");
const scanBtn = document.getElementById("scanBtn");
const loadingDiv = document.getElementById("loading");
const resultsDiv = document.getElementById("results");
const errorDiv = document.getElementById("error");
const errorText = document.getElementById("errorText");
const serverStatus = document.getElementById("serverStatus");
const scoreValue = document.getElementById("scoreValue");
const scoreFill = document.getElementById("scoreFill");
const scoreLabel = document.getElementById("scoreLabel");
const scoreRing = document.getElementById("scoreRing");
const scoreRecommendation = document.getElementById("scoreRecommendation");
const statsGrid = document.getElementById("statsGrid");
const reasonsList = document.getElementById("reasonsList");
const openWebLink = document.getElementById("openWebLink");

let currentUrl = "";

// ─── Tab Switching ───
document.querySelectorAll(".tab").forEach(tab => {
    tab.addEventListener("click", () => {
        document.querySelectorAll(".tab").forEach(t => t.classList.remove("active"));
        document.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
        tab.classList.add("active");
        document.getElementById("panel-" + tab.dataset.tab).classList.add("active");
    });
});

// ─── Initialize ───
async function init() {
    checkServer();

    try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab && tab.url) {
            currentUrl = tab.url;
            urlDiv.textContent = currentUrl;

            if (!currentUrl.startsWith("http")) {
                urlDiv.textContent = "Not a scannable page";
                scanBtn.disabled = true;
            }
        }
    } catch (e) {
        urlDiv.textContent = "Could not detect URL";
        scanBtn.disabled = true;
    }

    scanBtn.addEventListener("click", () => scanUrl(currentUrl));
}

// ─── Check if backend is reachable ───
async function checkServer() {
    try {
        const res = await fetch(API_BASE + "/", { method: "GET" });
        if (res.ok) {
            serverStatus.classList.add("online");
            serverStatus.title = "Backend connected";
        }
    } catch {
        serverStatus.classList.remove("online");
        serverStatus.title = "Backend offline";
    }
}

// ─── Scan URL ───
async function scanUrl(url) {
    if (!url || !url.startsWith("http")) return;

    scanBtn.disabled = true;
    scanBtn.querySelector(".scan-label").textContent = "Scanning...";
    loadingDiv.classList.remove("hidden");
    resultsDiv.classList.add("hidden");
    errorDiv.classList.add("hidden");

    try {
        const res = await fetch(API_BASE + "/analyze", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ url }),
        });

        if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(errData.error || `Server error: ${res.status}`);
        }

        const data = await res.json();
        displayResults(data);
        updateBadge(data.riskScore, data.label);

    } catch (err) {
        loadingDiv.classList.add("hidden");
        errorDiv.classList.remove("hidden");
        errorText.textContent = err.message || "Could not reach ProblySUS server";
    } finally {
        scanBtn.disabled = false;
        scanBtn.querySelector(".scan-label").textContent = "Scan This Site";
    }
}

// ─── Display Results ───
function displayResults(data) {
    loadingDiv.classList.add("hidden");
    resultsDiv.classList.remove("hidden");

    const { riskScore, label, recommendation, reasons, checks, analysis } = data;

    // Score ring
    const circumference = 2 * Math.PI * 42;
    const offset = circumference - (riskScore / 100) * circumference;
    scoreFill.style.strokeDasharray = circumference;
    scoreFill.style.strokeDashoffset = offset;

    const colorClass =
        label === "Safe" ? "score-safe" :
            label === "Caution" ? "score-caution" :
                label === "Suspicious" ? "score-suspicious" :
                    "score-fraudulent";

    scoreRing.parentElement.className = "score-section " + colorClass;
    scoreValue.textContent = riskScore;
    scoreLabel.textContent = label.toUpperCase();
    scoreRecommendation.textContent = recommendation || "";

    // Stats grid
    const stats = [
        { icon: checks.https ? "🔒" : "🔓", value: checks.https ? "HTTPS" : "No SSL", label: "SSL", status: checks.https ? "ok" : "bad" },
        { icon: "📅", value: checks.domainAgeDays >= 0 ? `${checks.domainAgeDays}d` : "?", label: "Age", status: checks.domainAgeDays > 30 ? "ok" : checks.domainAgeDays >= 0 ? "warn" : "" },
        { icon: checks.blacklisted ? "🚫" : "✅", value: checks.blacklisted ? "Yes" : "Clean", label: "Blocklist", status: checks.blacklisted ? "bad" : "ok" },
        { icon: checks.mxRecords ? "📧" : "❌", value: checks.mxRecords ? "MX" : "None", label: "Email", status: checks.mxRecords ? "ok" : "warn" },
    ];

    statsGrid.innerHTML = stats.map(s => `
    <div class="stat-card ${s.status}">
      <span class="stat-icon">${s.icon}</span>
      <span class="stat-value">${s.value}</span>
      <span class="stat-label">${s.label}</span>
    </div>
  `).join("");

    // Findings tab
    if (reasons && reasons.length > 0) {
        reasonsList.innerHTML = reasons.map(r => `<li>${r}</li>`).join("");
    } else {
        reasonsList.innerHTML = '<li class="empty-state">No findings</li>';
    }

    // Analysis panels
    if (analysis) {
        renderBehaviorPanel(analysis.behavior);
        renderNetworkPanel(analysis.network, analysis.trackers);
        renderPrivacyPanel(analysis.privacy);
    }

    // Deep link — pass URL as query param so web app auto-analyzes
    openWebLink.href = `${WEB_BASE}?url=${encodeURIComponent(currentUrl)}`;
}

// ═══════════════════════════════════════════════════════
// Panel Renderers
// ═══════════════════════════════════════════════════════

function renderBehaviorPanel(beh) {
    const el = document.getElementById("behaviorContent");
    if (!beh) { el.innerHTML = '<div class="empty-state">No behavior data</div>'; return; }

    if (beh.error) {
        el.innerHTML = `
      <div class="info-box">
        <div class="info-title">Runtime analysis unavailable</div>
        <div style="font-size:10px;color:#64748b;margin-top:2px">${beh.error}</div>
      </div>`;
        return;
    }

    const redirColor = beh.redirect_count > 3 ? 'red' : beh.redirect_count > 1 ? 'yellow' : 'green';
    const extColor = beh.external_request_count > 20 ? 'yellow' : 'green';
    const suspColor = (beh.suspicious_domains?.length || 0) > 0 ? 'red' : 'green';

    let html = `
    <div class="panel-stats">
      <div class="panel-stat">
        <div class="value ${redirColor}">${beh.redirect_count}</div>
        <div class="label">Redirects</div>
      </div>
      <div class="panel-stat">
        <div class="value ${extColor}">${beh.external_request_count}</div>
        <div class="label">Ext Requests</div>
      </div>
      <div class="panel-stat">
        <div class="value ${suspColor}">${beh.suspicious_domains?.length || 0}</div>
        <div class="label">Suspicious</div>
      </div>
    </div>`;

    if (beh.suspicious_domains?.length > 0) {
        html += `<div class="alert-box">
      <div class="alert-title">⚠️ Suspicious domains</div>
      ${beh.suspicious_domains.map(d => `<span class="domain-tag">${d}</span>`).join("")}
    </div>`;
    }

    if (beh.redirect_chain?.length > 1) {
        html += `<div class="info-box">
      <div class="info-title">Redirect chain</div>
      ${beh.redirect_chain.slice(0, 4).map((u, i) => `<div class="chain-item">${i + 1}. ${u}</div>`).join("")}
      ${beh.redirect_chain.length > 4 ? `<div class="chain-item" style="color:#475569">...+${beh.redirect_chain.length - 4} more</div>` : ""}
    </div>`;
    }

    el.innerHTML = html;
}

function renderNetworkPanel(net, trk) {
    const netEl = document.getElementById("networkContent");
    const trkEl = document.getElementById("trackerContent");

    // Network
    if (!net) {
        netEl.innerHTML = '<div class="empty-state">No network data</div>';
    } else {
        const riskBadge = { low: "green", medium: "yellow", high: "red" };
        const badgeClass = riskBadge[net.risk_level] || "green";

        let html = `
      <div class="panel-header">
        <span class="panel-title">Network Overview</span>
        <span class="badge ${badgeClass}">${net.risk_level?.toUpperCase() || "N/A"}</span>
      </div>
      <div class="panel-stats">
        <div class="panel-stat">
          <div class="value default">${net.external_domain_count || 0}</div>
          <div class="label">External</div>
        </div>
        <div class="panel-stat">
          <div class="value green">${net.safe_infra_domains?.length || 0}</div>
          <div class="label">CDN/Infra</div>
        </div>
        <div class="panel-stat">
          <div class="value ${(net.suspicious_external_count || 0) > 0 ? 'red' : 'green'}">${net.suspicious_external_count || 0}</div>
          <div class="label">Suspicious</div>
        </div>
      </div>`;

        if (net.suspicious_domains?.length > 0) {
            html += `<div class="alert-box">
        <div class="alert-title">⚠️ Suspicious external domains</div>
        ${net.suspicious_domains.map(d => `<span class="domain-tag">${d}</span>`).join("")}
      </div>`;
        }

        netEl.innerHTML = html;
    }

    // Trackers
    if (!trk || trk.tracker_count === undefined) {
        trkEl.innerHTML = '';
    } else {
        const trkBadge = trk.tracker_count > 8 ? "red" : trk.tracker_count > 4 ? "yellow" : "green";
        const icons = { script: "📜", iframe: "🪟", img: "🖼️", link: "🔗", inline_script: "💻" };

        let html = `
      <div class="panel-header">
        <span class="panel-title">Trackers</span>
        <span class="badge ${trkBadge}">${trk.tracker_count} found</span>
      </div>`;

        if (trk.tracker_count === 0) {
            html += '<div style="font-size:10px;color:#64748b">No known trackers detected</div>';
        } else {
            html += (trk.tracker_details || []).map(t => `
        <div class="tracker-item">
          <div class="tracker-left">
            <span>${icons[t.element] || "📦"}</span>
            <div>
              <div class="tracker-name">${t.name}</div>
              <div class="tracker-domain">${t.domain}</div>
            </div>
          </div>
          <span class="tracker-type">${t.element}</span>
        </div>
      `).join("");
        }

        trkEl.innerHTML = html;
    }
}

function renderPrivacyPanel(priv) {
    const el = document.getElementById("privacyContent");
    if (!priv) { el.innerHTML = '<div class="empty-state">No privacy data</div>'; return; }

    const gradeMap = {
        good: { badge: "green", emoji: "🟢" },
        moderate: { badge: "yellow", emoji: "🟡" },
        poor: { badge: "orange", emoji: "🟠" },
        invasive: { badge: "red", emoji: "🔴" },
    };
    const g = gradeMap[priv.privacy_grade] || gradeMap.good;
    const fpIcons = { canvas: "🎨", webgl: "🖥️", audio: "🔊", plugins: "🔌", language: "🌍", screen: "📺", hardware: "💻", battery: "🔋", webrtc: "📡" };

    const exposure = Math.min(10, Math.floor(
        (priv.tracking_cookie_count || 0) * 1.5 +
        (priv.third_party_script_count || 0) * 0.5 +
        (priv.fingerprinting_score || 0) * 1.5
    ));

    const barColor = exposure > 6 ? "#ef4444" : exposure > 3 ? "#facc15" : "#22c55e";

    let html = `
    <div class="panel-header">
      <span class="panel-title">Privacy Grade</span>
      <span class="badge ${g.badge}">${g.emoji} ${(priv.privacy_grade || "").toUpperCase()}</span>
    </div>
    <div style="display:flex;justify-content:space-between;font-size:9px;color:#64748b">
      <span>Privacy Exposure</span>
      <span style="font-weight:700">${exposure}/10</span>
    </div>
    <div class="progress-bar-bg">
      <div class="progress-bar-fill" style="width:${exposure * 10}%;background:${barColor}"></div>
    </div>
    <div class="panel-stats-4">
      <div class="panel-stat">
        <div class="value default">🍪 ${priv.cookie_count || 0}</div>
        <div class="label">Cookies</div>
      </div>
      <div class="panel-stat">
        <div class="value ${(priv.tracking_cookie_count || 0) > 3 ? 'red' : 'default'}">🎯 ${priv.tracking_cookie_count || 0}</div>
        <div class="label">Tracking</div>
      </div>
      <div class="panel-stat">
        <div class="value ${(priv.third_party_script_count || 0) > 5 ? 'yellow' : 'default'}">📜 ${priv.third_party_script_count || 0}</div>
        <div class="label">3P Scripts</div>
      </div>
      <div class="panel-stat">
        <div class="value ${(priv.fingerprinting_score || 0) > 2 ? 'orange' : 'default'}">🔬 ${priv.fingerprinting_score || 0}</div>
        <div class="label">Fingerprint</div>
      </div>
    </div>`;

    if (priv.fingerprinting_signals?.length > 0) {
        html += `<div class="info-box">
      <div class="info-title">Fingerprinting techniques</div>
      <div style="margin-top:4px">${priv.fingerprinting_signals.map(s => `<span class="fp-tag">${fpIcons[s] || "❓"} ${s}</span>`).join("")}</div>
    </div>`;
    }

    el.innerHTML = html;
}

// ─── Update Extension Badge ───
function updateBadge(score, label) {
    const badgeMap = {
        Safe: { text: "OK", color: "#16a34a" },
        Caution: { text: "!", color: "#ca8a04" },
        Suspicious: { text: "!!", color: "#ea580c" },
        Fraudulent: { text: "X", color: "#dc2626" },
    };

    const badge = badgeMap[label] || badgeMap.Safe;
    chrome.action.setBadgeText({ text: badge.text });
    chrome.action.setBadgeBackgroundColor({ color: badge.color });
}

// ─── Start ───
init();
