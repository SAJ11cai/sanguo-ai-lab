/* 群雄争霸 · 三国题材地产策略原型 — 图标与古风天际线（全部内联 SVG，无外部资源） */
(function (root) {
  'use strict';

  const stroke = (body, extra = '') =>
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${body}</svg>`;
  const solid = (body) =>
    `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${body}</svg>`;

  const ICONS = {
    logo: `<svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <circle cx="24" cy="24" r="21" stroke="currentColor" stroke-width="1.6"/>
      <circle cx="24" cy="24" r="17.4" stroke="currentColor" stroke-width="0.8" opacity=".5"/>
      <path d="M10 35h28M12 35v-8h6v-2h4v2h4v-2h4v2h6v8" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
      <path d="M17 27v-6l7-5 7 5v6" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
      <path d="M24 21V9M24 9l7 2.2L24 13.5" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
      <path d="M20.5 35v-5.2a3.5 3.5 0 0 1 7 0V35" stroke="currentColor" stroke-width="1.5"/>
      <path d="M6 24h2.5M39.5 24H42M24 2v2.5M24 43.5V46" stroke="currentColor" stroke-width="1.2" opacity=".55"/>
    </svg>`,
    crown: solid('<path d="M3 18.2 4.6 7.6l4.7 4.2L12 5l2.7 6.8 4.7-4.2L21 18.2H3Zm1 2.3h16v1.7H4v-1.7Z"/>'),
    trophy: stroke('<path d="M5 8h14v4a5 5 0 0 1-5 5h-4a5 5 0 0 1-5-5V8Z"/><path d="M8 4h8v4H8zM5 10H3a2 2 0 0 0 2 2M19 10h2a2 2 0 0 1-2 2M9 17v3M15 17v3M8 21h8"/>'),
    start: stroke('<path d="M6 21V3"/><path d="M6 4h12l-3.2 4L18 12H6"/><path d="M4 21h8"/>'),
    chance: stroke('<path d="M8.5 8C6 10 5 14 6.2 17.2 7.3 20 9.5 21 12 21s4.7-1 5.8-3.8C19 14 18 10 15.5 8"/><path d="M8.5 8c2.2 1.2 4.8 1.2 7 0M9.2 8 8 5.2h8L14.8 8M12 5.2V3.2M12 12v4"/>'),
    fortune: stroke('<path d="M7 4h10v16H7z"/><path d="M5 4h14M5 20h14"/><path d="M12 8l1 2.2 2.3 1-2.3 1-1 2.3-1-2.3-2.3-1 2.3-1L12 8Z"/>'),
    wheel: stroke('<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18 4.5 4.5 0 0 1 0-9 4.5 4.5 0 0 0 0-9Z"/><circle cx="12" cy="7.5" r="1" fill="currentColor" stroke="none"/><circle cx="12" cy="16.5" r="1" fill="currentColor" stroke="none"/><path d="M12 1.3v1.9M12 20.8v1.9M1.3 12h1.9M20.8 12h1.9"/>'),
    tax: stroke('<path d="M6 3h12v18l-2-1.3L14 21l-2-1.3L10 21l-2-1.3L6 21V3Z"/><path d="M9 8h6M9 12h3"/><circle cx="15.3" cy="14.8" r="2.2"/><path d="M15.3 13.6v2.4"/>'),
    luxury: stroke('<path d="M4 9.5c1.4 0 2.4-.7 3-1.9h10c.6 1.2 1.6 1.9 3 1.9 2 0 2.8 2 2.2 4.2C21.5 16.7 18.2 18.6 12 18.6S2.5 16.7 1.8 13.7C1.2 11.5 2 9.5 4 9.5Z"/><path d="M7.2 10.8c1 2 2.6 3 4.8 3s3.8-1 4.8-3"/>'),
    train: stroke('<path d="M3 10 6 6h12l3 4"/><path d="M5 10v11h14V10"/><path d="M9 21v-6a3 3 0 0 1 6 0v6"/><path d="M4 15h3M17 15h3"/><path d="M12 3v3"/>'),
    bolt: stroke('<path d="M3 10 12 4l9 6"/><path d="M5 10v11h14V10"/><path d="M9 21v-6h6v6M9 11h6M12 11v4M12 4v6"/>'),
    water: stroke('<path d="M3 8c2-2 4-2 6 0s4 2 6 0 4-2 6 0M3 13c2-2 4-2 6 0s4 2 6 0 4-2 6 0M3 18c2-2 4-2 6 0s4 2 6 0 4-2 6 0"/>'),
    grain: stroke('<path d="M8 5c1.2 1.6 2.8 2 4 2s2.8-.4 4-2"/><path d="M8 5c-2 1.2-2.2 3-1 4.4C5 13.5 5.2 17.5 7 20h10c1.8-2.5 2-6.5.2-10.6C18.2 8 18 6.2 16 5"/><path d="M8.4 10c2.2 1 5 1 7.2 0M10 15h4"/>'),
    salt: stroke('<path d="M3.5 18.5 5 13h14l1.5 5.5-2 2.5h-13l-2-2.5Z"/><path d="M7.5 13 8.5 8h7l1 5M8.5 8V4.5h7V8"/>'),
    parking: stroke('<path d="M6 21V3M18 21V3"/><path d="M6 4h7l-2 3 2 3H6"/><path d="M18 4h-5l2 3-2 3h5"/>'),
    jail: stroke('<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M9 4v16M15 4v16M4 9h16M4 15h16"/>'),
    goToJail: stroke('<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15" r="1" fill="currentColor" stroke="none"/><path d="M12 15v2"/>'),
    horse: stroke('<path d="M5 21c0-3.5 1.2-6.5 3.2-8.2l2.8-2 .8-4.8 3.2 2 1 3.2 2.2 1.2 2 3c.5 1 .1 2.4-1 2.8-1.1.4-2.3-.1-2.8-1.2l-1.2-2-2.4 1.2L11 21"/><circle cx="15.6" cy="11.8" r=".7" fill="currentColor" stroke="none"/><path d="M13.2 8.2 11.8 10"/>'),
    scroll: stroke('<path d="M5 5h12a2 2 0 0 1 2 2v1H8a2 2 0 0 0-2 2v8a2 2 0 0 1-2-2V6a1 1 0 0 1 1-1Z"/><path d="M8 10h12v9H8z"/><path d="M11 13h6M11 16h4"/>'),
    edict: stroke('<path d="M6 4h12v16H6z"/><path d="M4 4h16M4 20h16"/><circle cx="12" cy="10.5" r="2.6"/><path d="M12 13.1V17M9.2 17h5.6"/>'),
    heart: stroke('<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z"/>'),
    gift: stroke('<rect x="3" y="9" width="18" height="12" rx="2"/><path d="M3 13h18M12 9v12"/><path d="M12 9c-3 0-4-1.5-4-3s1.5-2.5 3-1.5S12 7 12 9Zm0 0c3 0 4-1.5 4-3s-1.5-2.5-3-1.5S12 7 12 9Z"/>'),
    chart: stroke('<path d="M4 20V5M4 20h16"/><path d="M8 16l4-5 3 3 5-7"/>'),
    compass: stroke('<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z"/>'),
    key: stroke('<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M14 9l2 2"/>'),
    camera: stroke('<path d="M4 8h3l2-3h6l2 3h3v11H4V8Z"/><circle cx="12" cy="13" r="3.5"/>'),
    building: stroke('<path d="M3 21h18M5 21V10l7-5 7 5v11"/><path d="M9 21v-6h6v6M9 11h6M12 5V2"/>'),
    people: stroke('<circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0"/><circle cx="17" cy="9" r="2.3"/><path d="M15 15.5a4.5 4.5 0 0 1 6 4.5"/>'),
    receipt: stroke('<path d="M6 3h12v18l-2-1.3L14 21l-2-1.3L10 21l-2-1.3L6 21V3Z"/><path d="M9 8h6M9 12h6M9 16h3"/>'),
    hammer: stroke('<path d="m14 5 5 5M12 7l5 5M4 20l8-8M9 4l5 5-2 2-5-5 2-2Z"/>'),
    ticket: stroke('<path d="M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4V8Z"/><path d="M14 6v12" stroke-dasharray="2 3"/>'),
    build: stroke('<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M12 12v5M9.5 14.5h5"/>'),
    house: stroke('<path d="M3 20 12 5l9 15M3 20h18M7 20l5-8 5 8M12 5V2"/>'),
    hotel: stroke('<path d="M4 21h16M6 21V12h12v9M9 21v-5h6v5"/><path d="M3 12 5 9h14l2 3M6 9V6h12v3M9 6V3h6v3"/>'),
    close: stroke('<path d="M6 6l12 12M18 6 6 18"/>'),
    rules: stroke('<rect x="5" y="3" width="14" height="18" rx="1"/><path d="M9 3v18M15 3v18M5 8h14M5 13h14M5 18h14"/>'),
    soundOn: stroke('<path d="M4 9v6h4l5 4V5L8 9H4Z"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12"/>'),
    soundOff: stroke('<path d="M4 9v6h4l5 4V5L8 9H4Z"/><path d="m16 9 5 6M21 9l-5 6"/>'),
    exit: stroke('<path d="M10 4H5v16h5"/><path d="M14 8l4 4-4 4M18 12H9"/>'),
    arrowRight: stroke('<path d="M5 12h14M13 6l6 6-6 6"/>'),
    arrowLeft: stroke('<path d="M19 12H5M11 6l-6 6 6 6"/>'),
    swap: stroke('<path d="M4 8h14l-3-3M20 16H6l3 3"/>'),
    lock: stroke('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
    check: stroke('<path d="m5 12 4 4L19 6"/>'),
    chevron: stroke('<path d="m9 5 7 7-7 7"/>'),
    card: stroke('<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M8 9h8M8 13h5"/>'),
    coin: stroke('<circle cx="12" cy="12" r="9"/><path d="M8.5 8l3.5 4 3.5-4M12 12v5M9 13h6M9 16h6"/>'),
    money: stroke('<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M7 12h.01M17 12h.01"/>'),
    info: stroke('<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>'),
    warning: stroke('<path d="M12 3 2.5 20h19L12 3Z"/><path d="M12 9v5M12 17h.01"/>'),
    sparkle: solid('<path d="M12 2.5 14 9l6.5 2-6.5 2-2 6.5-2-6.5L3.5 11 10 9l2-6.5Zm7.2 12.2.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9.9-2.6Z"/>')
  };

  /* ---------- 古风天际线：远山、城墙、阙楼、宫殿、宝塔、烽燧 ---------- */
  function crenels(x, y, width, step, cw, ch) {
    let s = '';
    for (let cx = x; cx <= x + width - cw; cx += step) {
      s += `<rect x="${cx}" y="${y - ch}" width="${cw}" height="${ch}"/>`;
    }
    return s;
  }

  function roof(cx, y, width, height) {
    const half = width / 2;
    const lip = Math.max(9, width * 0.14);
    const r = (n) => Number(n.toFixed(1));
    return `<path d="M${r(cx - half - lip)} ${r(y + height * 0.35)} Q${r(cx - half * 0.82)} ${r(y + height * 0.48)} ${r(cx - half * 0.45)} ${r(y)} H${r(cx + half * 0.45)} Q${r(cx + half * 0.82)} ${r(y + height * 0.48)} ${r(cx + half + lip)} ${r(y + height * 0.35)} L${r(cx + half)} ${r(y + height)} H${r(cx - half)} Z"/>`;
  }

  const SKYLINE = (() => {
    let pagoda = '';
    let py = 332;
    let pw = 74;
    for (let i = 0; i < 4; i += 1) {
      pagoda += `<rect x="${r(940 - pw / 2)}" y="${py - 26}" width="${pw}" height="26"/>`;
      pagoda += roof(940, py - 48, pw + 22, 22);
      py -= 48;
      pw -= 10;
    }
    pagoda += `<rect x="938" y="${py - 30}" width="4" height="30"/><circle cx="940" cy="${py - 36}" r="4"/>`;

    const back = `
      <g opacity=".27">
        <path d="M0 360V270c70-10 108-48 170-52 62-4 104 36 166 30 62-6 88-62 150-66 66-4 96 50 158 56 58 5 96-34 154-32 70 2 104 58 174 58 68 0 112-36 180-38 62-2 116 48 188 50v84H0Z"/>
        <path d="M0 360V232c52-8 86-42 140-44 58-2 96 46 156 44 60-2 94-50 162-52 66-2 108 46 168 48 58 2 104-40 166-38 64 2 100 48 164 52 60 4 120-32 190-28 62 4 106 44 170 46 56 2 100-22 144-18v116H0Z" opacity=".55"/>
        <rect x="0" y="286" width="1440" height="74"/>
        ${crenels(0, 286, 1440, 26, 12, 10)}
        <rect x="420" y="292" width="22" height="68"/><rect x="276" y="298" width="26" height="62"/>
        <rect x="760" y="282" width="24" height="78"/><rect x="1090" y="292" width="22" height="68"/>
        <rect x="1322" y="296" width="24" height="64"/><rect x="168" y="300" width="24" height="60"/>
        ${roof(431, 274, 48, 18)}${roof(289, 282, 52, 17)}${roof(772, 264, 48, 18)}${roof(1101, 274, 48, 18)}${roof(1334, 280, 50, 17)}${roof(180, 284, 50, 17)}
      </g>`;

    const leftTower = `
      <rect x="55" y="318" width="130" height="42"/>
      <rect x="88" y="270" width="64" height="50"/>
      ${roof(120, 246, 108, 26)}
      <rect x="103" y="224" width="34" height="26"/>
      ${roof(120, 198, 62, 28)}
      <rect x="118" y="154" width="4" height="46"/>
      <path d="M122 158h26l-7 7 7 7h-26z"/>
    `;

    const beacon = `
      <rect x="288" y="304" width="60" height="42"/>
      <rect x="296" y="230" width="44" height="86"/>
      ${roof(318, 208, 74, 24)}
      <rect x="310" y="190" width="16" height="20"/>
      <rect x="317" y="164" width="3" height="28"/>
      <g fill="none" stroke="currentColor" stroke-width="5" opacity=".32">
        <path d="M318 158c-15-14 11-22 0-38s12-22 2-32"/>
      </g>
    `;

    const palace = `
      <rect x="560" y="322" width="280" height="38"/>
      <rect x="604" y="272" width="192" height="52"/>
      ${roof(700, 246, 242, 30)}
      <rect x="662" y="208" width="76" height="42"/>
      ${roof(700, 180, 146, 32)}
      <rect x="684" y="154" width="32" height="28"/>
      ${roof(700, 130, 74, 28)}
      <rect x="698" y="92" width="4" height="40"/>
      <path d="M702 96h30l-8 8 8 8h-30z"/>
      <rect x="552" y="292" width="50" height="32"/>
      ${roof(577, 272, 74, 22)}
      <rect x="798" y="292" width="50" height="32"/>
      ${roof(823, 272, 74, 22)}
    `;

    const rightTower = `
      <rect x="1140" y="316" width="250" height="44"/>
      ${crenels(1140, 316, 250, 28, 14, 10)}
      <rect x="1202" y="272" width="56" height="48"/>
      ${roof(1230, 250, 96, 26)}
      <rect x="1214" y="226" width="32" height="26"/>
      ${roof(1230, 202, 58, 26)}
      <rect x="1228" y="158" width="4" height="46"/>
      <path d="M1232 162h26l-7 7 7 7h-26z"/>
    `;

    function r(n) { return Number(n.toFixed(1)); }

    return `<svg viewBox="0 0 1440 360" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <g fill="currentColor">
        ${back}
        <g opacity=".92">
          <rect x="0" y="316" width="560" height="44"/>
          ${crenels(0, 316, 560, 30, 14, 10)}
          <rect x="840" y="316" width="300" height="44"/>
          ${crenels(840, 316, 300, 30, 14, 10)}
          ${pagoda}
          ${beacon}
          ${palace}
          ${leftTower}
          ${rightTower}
          <rect x="0" y="342" width="1440" height="18"/>
          <rect x="0" y="358" width="1440" height="2" opacity=".5"/>
        </g>
      </g>
    </svg>`;
  })();

  function icon(name, className = '') {
    const raw = ICONS[name] || ICONS.info;
    if (!className) return raw;
    return raw.replace('<svg ', `<svg class="${className}" `);
  }

  root.GAME_ICONS = { ICONS, SKYLINE, icon };
})(typeof globalThis !== 'undefined' ? globalThis : this);
