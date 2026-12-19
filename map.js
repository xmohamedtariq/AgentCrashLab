// Orthographic layers share the same projection and lighting.
const prism = (
  y,
  fill,
  side,
  stroke,
  h = 16,
) => `<g transform="translate(0 ${y})">
<path d="M-84 0V${h}q0 5 9 10l64 33q11 6 22 0l64-33q9-5 9-10V0Z" fill="url(#${side})" stroke="${stroke}" stroke-width=".8"/>
<path d="M-76 -9l64 -33q12-6 24 0l64 33q16 9 0 18l-64 33q-12 6-24 0l-64-33q-16-9 0-18Z" fill="url(#${fill})" stroke="${stroke}" stroke-width="1.2"/>
<path d="M0 46v${h - 1}" stroke="white" opacity=".3"/>
</g>`;
const disk = (y) => `<g transform="translate(0 ${y})">
<path d="M-71 0v24a71 30 0 0 0 142 0V0" fill="url(#metal)" stroke="#ab9cf6"/>
<ellipse rx="71" ry="30" fill="url(#lid)" stroke="#f3edff" stroke-width="1.5"/>
<ellipse rx="63" ry="25" stroke="#8e82de" fill="none" opacity=".6"/>
<path d="M-69 25a69 27 0 0 0 138 0" stroke="#ccbdff" fill="none" opacity=".45"/>
<path d="M-20 40q20 4 43 0" stroke="#dfd5ff" stroke-width="3" stroke-linecap="round"/>
<circle cx="50" cy="30" r="3.6" fill="#2c2060"/><circle class="led" cx="50" cy="30" r="2" fill="#5dffd9"/>
</g>`;
const rails = [-1, 1]
  .map(
    (dir) => `<g transform="translate(400 148) scale(${dir} 1)">
<path d="M0 0H203" stroke="#718bff" stroke-width="13" filter="url(#glow)" opacity=".6"/>
<path d="M0 0H200" stroke="#6581fe" stroke-width="2" stroke-dasharray="4 5"/>
<path d="M0 0H200" class="packet" stroke="#dceaff" stroke-width="3" stroke-linecap="round" stroke-dasharray="14 186"/>
</g>`,
  )
  .join("");
export function map() {
  return `<svg class="map" viewBox="0 0 800 294" fill="none" aria-label="Simulated tool call from the agent to the provider" role="img">
<defs>
<pattern id="mesh" width="68" height="34" patternUnits="userSpaceOnUse"><path d="M0 17L34 0 68 17 34 34Z" stroke="#6b8dff" stroke-width=".7" opacity=".19"/><circle cx="34" r="1.25" fill="#98b1ff" opacity=".4"/></pattern>
<radialGradient id="halo"><stop stop-color="#356bff" stop-opacity=".52"/><stop offset="1" stop-color="#356bff" stop-opacity="0"/></radialGradient>
<linearGradient id="slate"><stop stop-color="#243b7a"/><stop offset=".48" stop-color="#172552"/><stop offset=".5" stop-color="#304685"/><stop offset="1" stop-color="#16244d"/></linearGradient>
<linearGradient id="glass" x1="0" y1="0" x2=".9" y2=".8"><stop stop-color="#2c4a92"/><stop offset="1" stop-color="#112145"/></linearGradient>
<linearGradient id="blue"><stop stop-color="#6596ff"/><stop offset=".06" stop-color="#395dff"/><stop offset=".46" stop-color="#173cd5"/><stop offset=".51" stop-color="#5479ff"/><stop offset=".57" stop-color="#385dff"/><stop offset="1" stop-color="#0e33c0"/></linearGradient>
<linearGradient id="sky" x1="0" y1="0" x2=".7" y2=".9"><stop stop-color="#a9ceff"/><stop offset=".53" stop-color="#6697ff"/><stop offset="1" stop-color="#3660fc"/></linearGradient>
<linearGradient id="metal"><stop stop-color="#8b7be8"/><stop offset=".09" stop-color="#c8bcff"/><stop offset=".25" stop-color="#a99af5"/><stop offset=".56" stop-color="#7061c8"/><stop offset=".84" stop-color="#42348c"/><stop offset="1" stop-color="#9e8afa"/></linearGradient>
<linearGradient id="lid" x1=".2" x2=".9" y2="1"><stop stop-color="#fbf8ff"/><stop offset=".55" stop-color="#c9bcff"/><stop offset="1" stop-color="#8d7bec"/></linearGradient>
<linearGradient id="hot" x2=".4" y2="1"><stop stop-color="#ffc291"/><stop offset=".6" stop-color="#ff804c"/><stop offset="1" stop-color="#fa4a20"/></linearGradient>
<filter id="glow" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="5"/></filter>
</defs>
<rect x="-350" y="-130" width="1500" height="620" fill="url(#mesh)"/>
<g opacity=".52" stroke="#627bd3" stroke-linejoin="round">
<path d="M-80 72l106 53 41-20 116 58M-40 243l114-57 31 16 73-36M-12 260l86-43 18 9 102-51M197 168l104 52 34-17 134 67 89-44 85 43 164-82M800 123l-77 38-46-23-57 29M820 86l-98 49-32-16-75 42M198 157l-96-48 55-28-118-59M619 157l105-52-62-31 130-65M218 142l81-41-97-49 78-39M611 140l-76-38 100-50-90-45"/>
<g fill="#96adff"><circle cx="26" cy="125" r="2.3"/><circle cx="74" cy="186" r="2.3"/><circle cx="157" cy="81" r="2.3"/><circle cx="662" cy="74" r="2.3"/><circle cx="723" cy="161" r="2.3"/><circle cx="301" cy="220" r="2.3"/><circle cx="558" cy="226" r="2.3"/></g></g>
<ellipse cx="175" cy="147" rx="191" ry="148" fill="url(#halo)"/>
<ellipse cx="625" cy="147" rx="191" ry="148" fill="url(#halo)" opacity=".72"/>
${rails}
<g transform="translate(175 169)">
${prism(8, "glass", "slate", "#536dcc", 10)}
<g class="machine">
${prism(-6, "sky", "blue", "#93baff", 10)}
${prism(-27, "glass", "blue", "#8abeff", 16)}
${prism(-50, "sky", "blue", "#c0ddff", 15)}
<path d="M-71 -34l48 25m50-1 42-22" stroke="#ceefff" stroke-width="2.5" opacity=".92" filter="url(#glow)"/>
<g stroke="#daefff" stroke-width="2" opacity=".7">${Array.from({ length: 10 }, (_, i) => `<path d="M${-67 + i * 4} ${-35 + i * 2}v7"/>`).join("")}</g>
<g transform="matrix(1 .51 -1 .51 0 -50)" stroke="white" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">
<rect x="-23" y="-16" width="46" height="34" rx="8" fill="#fff" stroke="none"/>
<path d="M0-16v-8h-8m-20 19v9M28-5v9"/>
<path d="M-9-3v7M9-3v7" stroke="#4268ef" stroke-width="5"/>
</g></g></g>
<g transform="translate(625 169)">
${prism(8, "glass", "slate", "#715dce", 10)}
<g class="machine">${disk(-8)}${disk(-37)}${disk(-66)}
<g transform="matrix(1 .48 -1 .48 0 -66)" stroke="#6756c1" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round">
<rect x="-21" y="-16" width="42" height="32" rx="5"/>
<path d="M-20-5h40m-33 12h9"/>
</g></g></g>
<g class="fault" transform="translate(400 148)">
<circle r="42" stroke="var(--signal)" opacity=".26" stroke-dasharray="3 5" class="orbit"/>
<circle r="31" stroke="var(--signal)" opacity=".38" fill="var(--signal)" fill-opacity=".14"/>
<circle r="21" fill="var(--signal)" filter="url(#glow)" opacity=".58"/>
<rect x="-17" y="-17" width="34" height="34" rx="9" transform="rotate(45)" fill="var(--signal)" stroke="#ffffff99"/>
<path d="M3-12L-9 2h8l-2 10L9-2H1Z" fill="white" stroke="white" stroke-linejoin="round" class="bolt"/>
<path d="M-8 0l6 6 10-12" stroke="#fff" stroke-width="3" class="success"/>
<path d="M0-43v-22" stroke="var(--signal)" stroke-dasharray="3 3"/>
</g>
<g font-family="Geist, sans-serif" font-size="16" font-weight="550" fill="#eff4ff" text-anchor="middle">
<text x="175" y="269">AI agent</text><text x="625" y="269">Provider</text>
<text id="wireText" x="400" y="228" fill="#acbce7" font-size="14" font-family="Mono, monospace">Tool call</text></g>
<g transform="translate(400 67)">
<rect x="-80" y="-15" width="160" height="30" rx="7" fill="#10172b" stroke="var(--signal)" stroke-opacity=".68"/>
<text id="cutLabel" text-anchor="middle" y="5" font-family="Mono, monospace" font-size="12" fill="var(--lightSignal)" letter-spacing="1.1">AFTER COMMIT</text>
</g>
</svg>`;
}
