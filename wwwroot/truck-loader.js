// Both the initial download and Blazor's session check use the same illustration.
customElements.define("truck-loader", class extends HTMLElement {
    connectedCallback() {
        const restoring = this.hasAttribute("restoring");
        this.innerHTML = `
            <div class="loader-brand">
                <svg viewBox="0 0 36 36" aria-hidden="true">
                    <rect width="36" height="36" rx="10" fill="var(--accent)"/>
                    <path fill="var(--page)" d="M5 10h15v12H5zm17 3h4l5 6v3h-9z"/>
                    <g fill="var(--page)"><circle cx="11" cy="25" r="2.5"/><circle cx="26" cy="25" r="2.5"/></g>
                </svg>
                <span>Truck<span>Tracker</span></span>
            </div>
            <svg class="loader-scene" viewBox="0 0 520 208" aria-hidden="true">
                <defs>
                    <g id="loader-wheel">
                        <circle r="17" fill="var(--rubber)"/><circle r="13" fill="var(--rim)"/>
                        <circle r="8" fill="var(--muted)"/><circle r="4" fill="var(--wall)"/>
                    </g>
                    <g id="loader-box">
                        <rect width="21" height="19" rx="1" fill="var(--wood)"/>
                        <rect width="19" height="18" rx="1" fill="var(--gold)"/>
                        <path d="M7 0h4v7H7z" fill="var(--tape)"/>
                        <path d="M2 11h7v4H2z" fill="#fff"/>
                    </g>
                    <g id="loader-pallet">
                        <use href="#loader-box"/><use href="#loader-box" x="22"/>
                        <use href="#loader-box" y="20"/><use href="#loader-box" x="22" y="20"/>
                        <path d="M-1 39h45v4H-1zM2 43h7v3H2zM33 43h7v3h-7z" fill="var(--wood)"/>
                    </g>
                </defs>
                <path d="M22 177H498M66 187H94M110 187H221M390 187H457" stroke="var(--divider)" stroke-width="2"/>
                <g fill="var(--accent)">
                    <path d="M357 146V69Q357 60 366 60H404Q412 60 417 68L439 102Q446 106 446 116V147Z"/>
                    <path d="M357 68Q357 60 366 60H404L397 50H365Q357 50 357 68Z" fill="var(--bright)"/>
                    <path d="M368 71H404L424 103H368Z" fill="#102d43"/>
                    <path d="M378 72H392L371 102H368V88Z" fill="#365775"/>
                    <rect x="362" y="107" width="49" height="28" rx="4" fill="var(--bright)"/>
                    <path d="M368 112h11v3h-11zM431 128h16v4h-16zM421 87h7v16h-7z" fill="#102d43"/>
                    <rect x="430" y="117" width="17" height="8" rx="2" fill="var(--tape)"/>
                    <path d="M151 139h283v12H151zM435 140h17v10h-17z" fill="var(--rim)"/>
                    <rect x="148" y="134" width="209" height="6" rx="1"/>
                    <path d="M149 144h9v6h-9z" fill="#f56c6c"/>
                    <rect x="267" y="151" width="56" height="12" rx="3" fill="var(--wall)"/>
                    <path d="M281 151v12M310 151v12" stroke="var(--muted)" stroke-width="4"/>
                    <path d="M161 143h185" stroke="var(--tape)" stroke-width="3" stroke-dasharray="16 22"/>
                    <use href="#loader-wheel" x="195" y="159"/><use href="#loader-wheel" x="231" y="159"/>
                    <use href="#loader-wheel" x="403" y="159"/>
                </g>
                <g class="cargo" visibility="hidden">
                    <use href="#loader-pallet" x="298" y="88"/><use href="#loader-pallet" x="250" y="88"/>
                    <use href="#loader-pallet" x="202" y="88"/><use href="#loader-pallet" x="154" y="88"/>
                </g>
                <path class="straps" d="M173 88v46M221 88v46M269 88v46M317 88v46" stroke="var(--accent)" stroke-width="5"/>
                <g class="forklift" fill="var(--rim)">
                    <path d="M12 104h5v45h-5zM47 104h5v45h-5zM8 101h49v5H8zM52 83h6v80h-6z"/>
                    <path d="M61 90h3v70h-3zM22 121h6v14h11v5H22z" fill="var(--muted)"/>
                    <rect class="beacon" x="14" y="95" width="9" height="6" rx="2" fill="var(--gold)"/>
                    <rect x="2" y="140" width="57" height="23" rx="4" fill="var(--gold)"/>
                    <rect x="1" y="144" width="12" height="12" rx="2" fill="var(--wood)"/>
                    <g class="forks">
                        <rect x="56" y="28" width="9" height="17" rx="2"/>
                        <rect x="58" y="42" width="51" height="3" rx="1" fill="var(--muted)"/>
                        <use href="#loader-pallet" x="66"/>
                    </g>
                    <use href="#loader-wheel" transform="translate(14 166) scale(.58)"/>
                    <use href="#loader-wheel" transform="translate(47 164) scale(.72)"/>
                </g>
            </svg>
            <div class="loader-status">
                <span>${restoring ? "Restoring your session…" : "Loading pallets…"}</span>
                ${restoring ? "" : '<b class="startup-percent" aria-hidden="true"></b>'}
            </div>
            ${restoring ? '<progress aria-label="Restoring session"></progress>' :
                '<div class="startup-track" aria-hidden="true"><div></div></div>'}`;

        const cargo = this.querySelector(".cargo").children;
        const forklift = this.querySelector(".forklift");
        const forks = this.querySelector(".forks");
        const straps = this.querySelector(".straps");
        const reduced = matchMedia("(prefers-reduced-motion: reduce)");
        const ease = value => {
            const t = Math.max(0, Math.min(1, value));
            return t*t*(3-2*t);
        };
        function paint(progress) {
            // Each quarter of the actual download is one lift, delivery and return.
            const load = progress * cargo.length;
            const complete = Math.floor(load);
            const phase = reduced.matches ? 0 : load - complete;
            const carrying = complete < cargo.length && phase < .55;
            const travel = ease(phase / .4) - ease((phase - .62) / .38);
            const lift = ease(phase / .28) - ease((phase - .7) / .3);
            forklift.setAttribute("transform", `translate(${32 + (200 - complete*48)*travel} 0)`);
            forks.setAttribute("transform", `translate(0 ${131 - 43*lift})`);
            forks.lastElementChild.setAttribute("visibility", carrying ? "visible" : "hidden");
            for (let i = 0; i < cargo.length; i++) {
                const loaded = i < complete || (i === complete && !carrying);
                cargo[i].setAttribute("visibility", loaded ? "visible" : "hidden");
            }
            straps.setAttribute("visibility", progress === 1 ? "visible" : "hidden");
        }

        if (restoring) {
            paint(1);
            return;
        }
        // Smooth bursts of resource completions without delaying the app handoff.
        let current = 0, target = 0, last = performance.now();
        const animate = now => {
            this.frame = 0;
            current = reduced.matches ? target : Math.min(target, current + (now - last) / 600);
            last = now;
            paint(current);
            if (current < target) this.frame = requestAnimationFrame(animate);
        };
        const update = () => {
            const percent = parseFloat(document.documentElement.style.getPropertyValue("--blazor-load-percentage")) || 0;
            target = Math.max(0, Math.min(1, percent / 100));
            if (!this.frame && target !== current) {
                last = performance.now();
                this.frame = requestAnimationFrame(animate);
            }
        };
        paint(0);
        this.observer = new MutationObserver(update);
        this.observer.observe(document.documentElement, { attributes: true, attributeFilter: ["style"] });
        update();
    }

    disconnectedCallback() {
        this.observer?.disconnect();
        cancelAnimationFrame(this.frame);
    }
});
