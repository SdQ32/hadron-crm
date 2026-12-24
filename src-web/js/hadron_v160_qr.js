/**
 * src-web/js/hadron_v160_qr.js
 * HADRON v1.6.0-nightly.1 — Generador QR SVG 100 % offline (ISO/IEC 18004, Byte mode, ECC L, V1–V20)
 * Soporta tickets P2P de hasta ~850 bytes sin dependencias ni CDN externos.
 */
(function () {
  'use strict';

  // Tabla ECC Nivel L para versiones 1..20: [totalCodewords, ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data]
  const VER_L = [
    null,
    [26, 7, 1, 19, 0, 0],
    [44, 10, 1, 34, 0, 0],
    [70, 15, 1, 55, 0, 0],
    [100, 20, 1, 80, 0, 0],
    [134, 26, 1, 108, 0, 0],
    [172, 18, 2, 68, 0, 0],
    [196, 20, 2, 78, 0, 0],
    [242, 24, 2, 97, 0, 0],
    [292, 30, 2, 116, 0, 0],
    [346, 18, 2, 68, 2, 69],
    [404, 20, 4, 81, 0, 0],
    [466, 24, 2, 92, 2, 93],
    [532, 26, 4, 107, 0, 0],
    [581, 30, 3, 115, 1, 116],
    [655, 22, 5, 87, 1, 88],
    [733, 24, 5, 98, 1, 99],
    [815, 28, 1, 107, 5, 108],
    [901, 30, 5, 120, 1, 121],
    [991, 28, 3, 113, 4, 114],
    [1085, 28, 3, 107, 5, 108]
  ];

  const ALIGN_POS = [
    null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
    [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50], [6, 30, 54],
    [6, 32, 58], [6, 34, 62], [6, 26, 46, 66], [6, 26, 48, 70],
    [6, 26, 50, 74], [6, 30, 54, 78], [6, 30, 56, 82], [6, 30, 58, 86], [6, 34, 62, 90]
  ];

  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  (function initGalois() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsGeneratorPoly(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = GF_EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsCompute(data, ecLen) {
    const gen = rsGeneratorPoly(ecLen);
    const res = new Uint8Array(data.length + ecLen);
    res.set(data);
    for (let i = 0; i < data.length; i++) {
      const coef = res[i];
      if (coef !== 0) {
        for (let j = 0; j < gen.length; j++) {
          res[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    return res.slice(data.length);
  }

  function pickVersion(byteLen) {
    for (let v = 1; v < VER_L.length; v++) {
      const [, , b1, d1, b2, d2] = VER_L[v];
      const capBytes = b1 * d1 + b2 * d2;
      const countBits = v < 10 ? 8 : 16;
      const totalBitsNeeded = 4 + countBits + byteLen * 8;
      if (totalBitsNeeded <= capBytes * 8) return v;
    }
    return -1;
  }

  function encodeBytes(text) {
    const raw = typeof TextEncoder !== 'undefined'
      ? Array.from(new TextEncoder().encode(String(text || '')))
      : Array.from(unescape(encodeURIComponent(String(text || ''))), (c) => c.charCodeAt(0));
    const v = pickVersion(raw.length);
    if (v < 1) throw new Error('Texto demasiado largo para QR');
    const [, ecPerBlock, b1, d1, b2, d2] = VER_L[v];
    const totalDataBytes = b1 * d1 + b2 * d2;

    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    };
    pushBits(0b0100, 4); // Byte mode
    pushBits(raw.length, v < 10 ? 8 : 16);
    for (const b of raw) pushBits(b, 8);

    const maxBits = totalDataBytes * 8;
    const term = Math.min(4, maxBits - bits.length);
    for (let i = 0; i < term; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);

    const dataBytes = [];
    for (let i = 0; i < bits.length; i += 8) {
      let byte = 0;
      for (let k = 0; k < 8; k++) byte = (byte << 1) | bits[i + k];
      dataBytes.push(byte);
    }
    let padToggle = true;
    while (dataBytes.length < totalDataBytes) {
      dataBytes.push(padToggle ? 0xec : 0x11);
      padToggle = !padToggle;
    }

    const blocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (let i = 0; i < b1; i++) {
      const blk = dataBytes.slice(offset, offset + d1);
      offset += d1;
      blocks.push(blk);
      ecBlocks.push(rsCompute(blk, ecPerBlock));
    }
    for (let i = 0; i < b2; i++) {
      const blk = dataBytes.slice(offset, offset + d2);
      offset += d2;
      blocks.push(blk);
      ecBlocks.push(rsCompute(blk, ecPerBlock));
    }

    const interleaved = [];
    const maxDataLen = Math.max(d1, d2);
    for (let i = 0; i < maxDataLen; i++) {
      for (const blk of blocks) {
        if (i < blk.length) interleaved.push(blk[i]);
      }
    }
    for (let i = 0; i < ecPerBlock; i++) {
      for (const ec of ecBlocks) {
        if (i < ec.length) interleaved.push(ec[i]);
      }
    }

    return { version: v, codewords: interleaved };
  }

  function buildMatrix(text) {
    const { version: v, codewords } = encodeBytes(text);
    const size = v * 4 + 17;
    const mod = Array.from({ length: size }, () => new Uint8Array(size));
    const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

    const setFunc = (r, c, dark) => {
      if (r < 0 || c < 0 || r >= size || c >= size) return;
      mod[r][c] = dark ? 1 : 0;
      isFunc[r][c] = 1;
    };

    const drawFinder = (tr, tc) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = tr + dr;
          const c = tc + dc;
          if (r < 0 || c < 0 || r >= size || c >= size) continue;
          const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const border = dr === 0 || dr === 6 || dc === 0 || dc === 6;
          const inner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          setFunc(r, c, inOuter && (border || inner));
        }
      }
    };
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      setFunc(6, i, i % 2 === 0);
      setFunc(i, 6, i % 2 === 0);
    }

    // Alignment patterns
    const pos = ALIGN_POS[v] || [];
    for (const r of pos) {
      for (const c of pos) {
        if ((r === 6 && c === 6) || (r === 6 && c === size - 7) || (r === size - 7 && c === 6)) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dist = Math.max(Math.abs(dr), Math.abs(dc));
            setFunc(r + dr, c + dc, dist === 0 || dist === 2);
          }
        }
      }
    }

    // Dark module & reserve format/version areas
    setFunc(size - 8, 8, true);
    for (let i = 0; i < 9; i++) {
      if (i !== 6) {
        isFunc[8][i] = 1;
        isFunc[i][8] = 1;
      }
    }
    for (let i = 0; i < 8; i++) {
      isFunc[8][size - 1 - i] = 1;
      isFunc[size - 1 - i][8] = 1;
    }
    if (v >= 7) {
      let rem = v;
      for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
      const vbits = (v << 12) | rem;
      for (let i = 0; i < 18; i++) {
        const bit = ((vbits >>> i) & 1) === 1;
        const a = size - 11 + (i % 3);
        const b = Math.floor(i / 3);
        setFunc(a, b, bit);
        setFunc(b, a, bit);
      }
    }

    // Place data bits (mask 0: (r + c) % 2 === 0)
    let bitIdx = 0;
    const totalBits = codewords.length * 8;
    let upward = true;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) {
        const r = upward ? size - 1 - vert : vert;
        for (let j = 0; j < 2; j++) {
          const c = right - j;
          if (!isFunc[r][c]) {
            let dark = false;
            if (bitIdx < totalBits) {
              dark = ((codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) === 1;
              bitIdx++;
            }
            if ((r + c) % 2 === 0) dark = !dark;
            mod[r][c] = dark ? 1 : 0;
          }
        }
      }
      upward = !upward;
    }

    // Format bits for ECC Level L (01) + Mask 0 (000) => 5-bit data = 0b01000
    const fmtData = 0b01000;
    let fmtRem = fmtData;
    for (let i = 0; i < 10; i++) fmtRem = (fmtRem << 1) ^ ((fmtRem >>> 9) * 0x537);
    const fmtBits = ((fmtData << 10) | fmtRem) ^ 0x5412;

    for (let i = 0; i <= 5; i++) mod[8][i] = (fmtBits >>> (14 - i)) & 1;
    mod[8][7] = (fmtBits >>> 8) & 1;
    mod[8][8] = (fmtBits >>> 7) & 1;
    mod[7][8] = (fmtBits >>> 6) & 1;
    for (let i = 9; i < 15; i++) mod[14 - i][8] = (fmtBits >>> (14 - i)) & 1;

    for (let i = 0; i < 8; i++) mod[8][size - 1 - i] = (fmtBits >>> i) & 1;
    for (let i = 0; i < 7; i++) mod[size - 7 + i][8] = (fmtBits >>> (14 - i)) & 1;

    return { size, mod };
  }

  function renderSvg(text, pxSize) {
    const { size, mod } = buildMatrix(text);
    const quiet = 4;
    const dim = size + quiet * 2;
    const outPx = pxSize || 220;
    let d = '';
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (mod[r][c]) {
          d += `M${c + quiet},${r + quiet}h1v1h-1z`;
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" width="${outPx}" height="${outPx}" shape-rendering="crispEdges" role="img" aria-label="Código QR de vinculación HADRON"><rect width="${dim}" height="${dim}" fill="#ffffff" rx="2"/><path d="${d}" fill="#0f172a"/></svg>`;
  }

  window.HadronQR = {
    buildMatrix,
    renderSvg
  };
})();
