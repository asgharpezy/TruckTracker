// Keep token rotation serialized across tabs. Never persist the password, email,
// full Auth response, or register data.
window.truckSession = (() => {
    let storageKey, endpoint, apiKey;
    const invalid = new Set(["refresh_token_not_found", "refresh_token_already_used",
        "session_expired", "session_not_found", "user_not_found", "user_banned", "invalid_grant"]);
    const locked = action => navigator.locks ? navigator.locks.request(storageKey, action) : action();
    function read() {
        const raw = localStorage.getItem(storageKey);
        if (!raw) return null;
        try {
            const session = JSON.parse(raw);
            if (session?.access && session.refresh && session.userId && Number.isFinite(session.expires))
                return session;
        } catch { /* Discard an unreadable local record. */ }
        localStorage.removeItem(storageKey);
        return null;
    }
    function save(access, refresh, userId, seconds) {
        if (!access || !refresh || !userId || !(seconds > 0)) throw new Error("Incomplete session");
        const expires = Date.now() + seconds * 1000;
        localStorage.setItem(storageKey, JSON.stringify({ access, refresh, userId, expires }));
    }
    function configure(url, key) {
        endpoint = url.replace(/\/$/, "") + "/auth/v1";
        apiKey = key;
        storageKey = "trucktracker.session." + new URL(endpoint).host;
    }
    window.addEventListener("storage", event => {
        if (!storageKey || (event.key !== storageKey && event.key !== null)) return;
        // Do not leave an old user's data visible after another tab signs out.
        if (!event.newValue || JSON.parse(event.oldValue || "null")?.userId !== read()?.userId)
            location.reload();
    });
    async function acquire(expectedUser, rejectedToken) {
        return locked(async () => {
            const session = read();
            if (!session || (expectedUser && session.userId !== expectedUser)) return null;
            if (session.expires <= Date.now() + 60000 || session.access === rejectedToken) {
                const controller = new AbortController();
                const timeout = setTimeout(() => controller.abort(), 15000);
                try {
                    const response = await fetch(endpoint + "/token?grant_type=refresh_token", {
                        method: "POST", headers: { apikey: apiKey, "Content-Type": "application/json" },
                        body: JSON.stringify({ refresh_token: session.refresh }), signal: controller.signal,
                        cache: "no-store"
                    });
                    const data = await response.json();
                    // Sign-out or a refresh in a browser without Web Locks may have won.
                    const current = read();
                    if (!current || current.userId !== session.userId) return null;
                    if (current.refresh !== session.refresh) return { access: current.access, userId: current.userId };
                    if (!response.ok) {
                        if ([400, 401, 403].includes(response.status) &&
                            invalid.has(data.error_code ?? data.error ?? data.code)) {
                            localStorage.removeItem(storageKey);
                            return null;
                        }
                        return { retry: true };
                    }
                    if (data.user?.id !== session.userId) return { retry: true };
                    save(data.access_token, data.refresh_token, session.userId, data.expires_in);
                    session.access = data.access_token;
                } catch {
                    return { retry: true };
                } finally {
                    clearTimeout(timeout);
                }
            }
            return { access: session.access, userId: session.userId };
        });
    }
    // Background tabs and suspended PWAs may miss timers. Requests also
    // check expiry, and visible tabs resume renewal when they regain focus.
    async function renewIfDue() {
        if (!storageKey || document.hidden) return;
        try {
            const current = read();
            if (!current || current.expires > Date.now() + 60000) return;
            const next = await acquire(current.userId);
            if (!next) location.reload();
        } catch { /* A subsequent request can retry temporary storage errors. */ }
    }
    setInterval(renewIfDue, 30000);
    document.addEventListener("visibilitychange", renewIfDue);

    function clear(userId) {
        const session = read();
        if (!session || (userId && session.userId !== userId)) return;
        localStorage.removeItem(storageKey);
        // Local logout must work even when the network is unavailable.
        fetch(endpoint + "/logout?scope=local", { method: "POST", keepalive: true,
            headers: { apikey: apiKey, Authorization: "Bearer " + session.access }
        }).catch(() => {});
    }
    return { configure, acquire, clear, save };
})();
