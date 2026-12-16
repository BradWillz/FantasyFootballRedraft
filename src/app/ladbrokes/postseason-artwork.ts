export const championshipArtwork = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 520 230">
<defs>
  <linearGradient id="metal" x1="0" y1="0" x2="0.8" y2="1"><stop stop-color="#f8eab0"/><stop offset=".18" stop-color="#b88737"/><stop offset=".35" stop-color="#ffe4a0"/><stop offset=".58" stop-color="#9f702d"/><stop offset=".78" stop-color="#e6c875"/><stop offset="1" stop-color="#7c5522"/></linearGradient>
  <linearGradient id="leather" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#242729"/><stop offset=".5" stop-color="#080c0f"/><stop offset="1" stop-color="#1b1b19"/></linearGradient>
  <radialGradient id="plate"><stop stop-color="#d8b962"/><stop offset=".65" stop-color="#aa7d33"/><stop offset="1" stop-color="#5a411f"/></radialGradient>
  <pattern id="engrave" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0v8" stroke="#fff1b1" stroke-opacity=".15" stroke-width="2"/></pattern>
</defs>
<path d="M8 62 Q49 42 100 48 L138 55 171 23 Q260 -4 349 23 L382 55 420 48 Q471 42 512 62 L512 168 Q471 188 420 182 L382 175 349 207 Q260 234 171 207 L138 175 100 182 Q49 188 8 168Z" fill="url(#leather)" stroke="#5d4628" stroke-width="7"/>
<path d="M16 70 Q52 56 105 60 L135 67 135 163 105 170 Q52 174 16 160Z M504 70 Q468 56 415 60 L385 67 385 163 415 170 Q468 174 504 160Z" fill="url(#engrave)" stroke="#9e824e" stroke-width="2"/>
<g fill="url(#metal)" stroke="#f4dc98" stroke-width="3">
 <path d="M144 61 L177 29 Q260 8 343 29 L376 61 376 169 343 201 Q260 222 177 201 L144 169Z"/>
 <circle cx="75" cy="115" r="42"/><circle cx="445" cy="115" r="42"/>
</g>
<g fill="#191a17" stroke="#745326" stroke-width="3"><circle cx="75" cy="115" r="32"/><circle cx="445" cy="115" r="32"/><path d="M154 68 L183 40 Q260 20 337 40 L366 68 366 162 337 190 Q260 210 183 190 L154 162Z"/></g>
<path d="M163 73 L188 48 Q260 31 332 48 L357 73 357 157 332 182 Q260 199 188 182 L163 157Z" fill="url(#plate)" stroke="#ebcc80" stroke-width="2"/>
<path d="M170 78 L193 56 Q260 41 327 56 L350 78 350 152 327 174 Q260 189 193 174 L170 152Z" fill="#12171a" stroke="#ead082" stroke-width="2"/>
<path d="M180 80 L195 64 Q260 50 325 64 L340 80 340 150 325 166 Q260 180 195 166 L180 150Z" fill="url(#engrave)" stroke="#91703c"/>
<g fill="#e1c47b"><circle cx="75" cy="115" r="23"/><circle cx="445" cy="115" r="23"/></g><g fill="#1e201a" text-anchor="middle" font-family="Arial,sans-serif" font-weight="900"><text x="75" y="121" font-size="16">ML</text><text x="445" y="121" font-size="16">ML</text></g>
<g text-anchor="middle" font-family="Arial,sans-serif" font-weight="900"><text x="260" y="91" fill="#d7bb79" font-size="13" letter-spacing="4">THE MAIN</text><text x="260" y="125" fill="#fff1bc" font-size="29" letter-spacing="1">LEAGUES</text><text x="260" y="148" fill="#d7bb79" font-size="9" letter-spacing="4">CHAMPIONSHIP</text></g>
<g fill="#f3dc9d">${[30, 43, 107, 120, 400, 413, 477, 490].map((x) => `<circle cx="${x}" cy="75" r="2"/><circle cx="${x}" cy="155" r="2"/>`).join("")}</g>
</svg>`;

export const poopArtwork = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 340 250">
<defs><linearGradient id="ceramic" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#f5f0d7"/><stop offset=".4" stop-color="#c5c6ae"/><stop offset=".8" stop-color="#858c70"/><stop offset="1" stop-color="#5d634d"/></linearGradient><radialGradient id="water"><stop stop-color="#b0cc69"/><stop offset="1" stop-color="#3b5130"/></radialGradient></defs>
<path d="M94 15 Q94 8 105 8 H234 Q245 8 245 18 L241 105 H98Z" fill="url(#ceramic)" stroke="#5e614d" stroke-width="5"/><path d="M96 35 H244 M110 21 H230" fill="none" stroke="#f8f6df" stroke-opacity=".6" stroke-width="4"/>
<path d="M78 105 Q170 78 262 105 L249 137 Q239 170 204 181 L210 223 H130 L136 181 Q101 170 91 137Z" fill="url(#ceramic)" stroke="#5e614d" stroke-width="5"/>
<ellipse cx="170" cy="105" rx="92" ry="25" fill="#e0e0c8" stroke="#686b54" stroke-width="5"/><ellipse cx="170" cy="107" rx="68" ry="14" fill="url(#water)" stroke="#879273" stroke-width="3"/>
<path d="M118 79 l12 8 -6 9 10 5 M202 148 l-6 10 7 9 -5 8" fill="none" stroke="#6d7560" stroke-width="2"/><path d="M245 42 h16 v42" fill="none" stroke="#8a7651" stroke-width="4"/><circle cx="261" cy="88" r="5" fill="#a28150"/>
<rect x="118" y="220" width="104" height="20" rx="3" fill="#5b5037" stroke="#b09b69" stroke-width="2"/><text x="170" y="234" text-anchor="middle" font-family="Arial,sans-serif" font-weight="bold" font-size="10" letter-spacing="1" fill="#e8ddb3">THE POOP BOWL</text>
</svg>`;

export const svgDataUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
