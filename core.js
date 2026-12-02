// Kenshi Biome Map Editor - Core Engine (pure JavaScript, zero dependencies)
// Works identically in browser (window.KenshiBiomeCore) and Node.js (module.exports).

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KenshiBiomeCore = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const CELLS = 32;
  const RESOLUTION = 32;
  const MAP_SIZE = CELLS * RESOLUTION; // 1024
  const SLOTS_PER_CELL = 5;
  const NODE_COUNT = 2 * RESOLUTION * RESOLUTION; // 2048

  const RECORD_TYPE_BIOMES = 28;
  const RECORD_TYPE_BIOME_GROUP = 95;

  // --- Utility helpers ---

  function rgbToHex(rgb) {
    return '#' + ((rgb & 0xFFFFFF) >>> 0).toString(16).padStart(6, '0').toUpperCase();
  }

  function hexToRgb(hex) {
    const clean = hex.replace(/^#/, '');
    if (clean.length !== 6) return 0;
    return parseInt(clean, 16) & 0xFFFFFF;
  }

  function popcount5(mask) {
    let n = mask & 0x1F;
    let c = 0;
    while (n) { c += n & 1; n >>= 1; }
    return c;
  }

  function encodeNodeByte(mask) {
    const m = mask & 0x1F;
    return ((popcount5(m) & 0x07) << 5) | m;
  }

  function morton(x, z) {
    let m = 0;
    for (let b = 0; b < 5; b++) {
      m |= ((x >> b) & 1) << (2 * b) | ((z >> b) & 1) << (2 * b + 1);
    }
    return m;
  }

  // --- FCS (.base / .mod) binary parser ---
  // Reads BIOMES (type 28) and BIOME_GROUP (type 95) records cleanly from V15, V16, or V17 files.

  function parseFcsFile(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const bytes = new Uint8Array(arrayBuffer);
    const decoder = new TextDecoder('utf-8', { fatal: false });
    let pos = 0;

    function readInt32() {
      if (pos + 4 > bytes.length) throw new Error('Unexpected end of FCS file.');
      const v = view.getInt32(pos, true);
      pos += 4;
      return v;
    }

    function readUint32() {
      if (pos + 4 > bytes.length) throw new Error('Unexpected end of FCS file.');
      const v = view.getUint32(pos, true);
      pos += 4;
      return v;
    }

    function readString() {
      const len = readInt32();
      if (len < 0 || pos + len > bytes.length) throw new Error('Invalid string length in FCS file.');
      if (len === 0) return '';
      const s = decoder.decode(bytes.subarray(pos, pos + len));
      pos += len;
      return s;
    }

    function skipString() {
      const len = readInt32();
      if (len < 0 || pos + len > bytes.length) throw new Error('Invalid string length in FCS file.');
      pos += len;
    }

    const fileType = readInt32();
    if (fileType !== 15 && fileType !== 16 && fileType !== 17) {
      throw new Error('Unsupported FCS file type: ' + fileType);
    }

    if (fileType === 16 || fileType === 17) {
      let headerEnd = -1;
      if (fileType === 17) {
        const headerLen = readInt32();
        headerEnd = pos + headerLen;
      }
      readInt32(); // version
      skipString(); // author
      skipString(); // description
      skipString(); // dependencies
      skipString(); // references
      if (headerEnd >= 0) {
        if (headerEnd > bytes.length) throw new Error('FCS header extends past end of file.');
        pos = headerEnd;
      }
    }

    readInt32(); // nextId
    const recordCount = readInt32();
    const biomes = [];
    const biomeGroups = [];

    for (let i = 0; i < recordCount; i++) {
      readUint32(); // byteSize
      const type = readInt32();
      const id = readInt32();
      const name = readString();
      const stringId = readString();
      const flags = readUint32();
      const want = (type === RECORD_TYPE_BIOMES || type === RECORD_TYPE_BIOME_GROUP);

      // 1. Bools (1 byte each)
      let removed = false;
      const boolCount = readInt32();
      for (let k = 0; k < boolCount; k++) {
        if (want) {
          const key = readString();
          const val = bytes[pos++] !== 0;
          if (key === 'REMOVED' && val) removed = true;
        } else {
          skipString();
          pos += 1;
        }
      }

      // 2. Floats (4 bytes each)
      const floatCount = readInt32();
      for (let k = 0; k < floatCount; k++) { skipString(); pos += 4; }

      // 3. Ints (4 bytes each)
      let indexColor = null;
      let groundColor = null;
      const intCount = readInt32();
      for (let k = 0; k < intCount; k++) {
        if (want) {
          const key = readString();
          const val = readInt32();
          if (key === 'index') indexColor = val & 0xFFFFFF;
          else if (key === 'ground colour') groundColor = val & 0xFFFFFF;
        } else {
          skipString();
          pos += 4;
        }
      }

      // 4. Vector3 (12 bytes each)
      const vec3Count = readInt32();
      for (let k = 0; k < vec3Count; k++) { skipString(); pos += 12; }

      // 5. Vector4 (16 bytes each)
      const vec4Count = readInt32();
      for (let k = 0; k < vec4Count; k++) { skipString(); pos += 16; }

      // 6. Strings
      const strCount = readInt32();
      for (let k = 0; k < strCount; k++) { skipString(); skipString(); }

      // 7. Filenames
      const fileCount = readInt32();
      for (let k = 0; k < fileCount; k++) { skipString(); skipString(); }

      // 8. Reference lists
      let foliageCount = 0;
      const refCatCount = readInt32();
      for (let c = 0; c < refCatCount; c++) {
        const cat = want ? readString() : (skipString(), '');
        const refCount = readInt32();
        if (want && cat === 'foliage') foliageCount = refCount;
        for (let r = 0; r < refCount; r++) {
          skipString();
          pos += 12; // 3 x int32
        }
      }

      // 9. Instances
      const instCount = readInt32();
      for (let n = 0; n < instCount; n++) {
        skipString(); // id
        skipString(); // target
        pos += 28; // vec3 pos (12) + quat rot (16)
        const stateCount = readInt32();
        for (let s = 0; s < stateCount; s++) skipString();
      }

      if (want && (indexColor !== null || removed)) {
        const entry = {
          id,
          name: name || stringId,
          stringId,
          color: indexColor !== null ? indexColor : 0,
          hex: rgbToHex(indexColor !== null ? indexColor : 0),
          groundColor: groundColor !== null ? groundColor : (indexColor !== null ? indexColor : 0),
          foliageLayers: foliageCount,
          deleted: removed
        };
        if (type === RECORD_TYPE_BIOMES) biomes.push(entry);
        else biomeGroups.push(entry);
      }
    }

    return { biomes, biomeGroups };
  }

  // Merge multiple FCS files in load order (base game first, then mods)
  function mergeBiomeDatabases(parsedFiles) {
    const biomeById = new Map();
    const groupById = new Map();
    for (const file of parsedFiles) {
      for (const b of file.biomes) {
        if (b.deleted) biomeById.delete(b.stringId);
        else biomeById.set(b.stringId, b);
      }
      for (const g of file.biomeGroups) {
        if (g.deleted) groupById.delete(g.stringId);
        else groupById.set(g.stringId, g);
      }
    }
    const biomes = Array.from(biomeById.values()).sort((a, b) => a.name.localeCompare(b.name));
    const biomeGroups = Array.from(groupById.values()).sort((a, b) => a.name.localeCompare(b.name));
    return { biomes, biomeGroups };
  }

  // --- BlendInfoFile (.dat) reader ---

  function parseBlendInfo(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const bytes = new Uint8Array(arrayBuffer);
    if (bytes.length < 12 ||
        bytes[0] !== 0x4B || bytes[1] !== 0x42 || bytes[2] !== 0x49 || bytes[3] !== 0x31) {
      throw new Error('Not a valid blendinfo.dat file (missing KBI1 header).');
    }
    const cells = view.getInt32(4, true);
    const resolution = view.getInt32(8, true);
    const slotCount = cells * cells * SLOTS_PER_CELL;
    const tableBytes = slotCount * 4;
    if (12 + tableBytes > bytes.length) throw new Error('Truncated blendinfo.dat slot table.');

    const slots = new Uint32Array(slotCount);
    for (let i = 0; i < slotCount; i++) {
      slots[i] = view.getUint32(12 + i * 4, true) & 0xFFFFFF;
    }

    let p = 12 + tableBytes;
    let nodes = null;
    if (p < bytes.length) {
      const nodeCount = view.getInt32(p, true);
      p += 4;
      nodes = new Array(cells * cells);
      for (let c = 0; c < cells * cells; c++) {
        const root = bytes[p++];
        const count = root >> 5;
        if (count === 1) {
          nodes[c] = new Uint8Array([root]);
        } else {
          const arr = new Uint8Array(nodeCount);
          arr[0] = root;
          arr.set(bytes.subarray(p, p + nodeCount - 1), 1);
          p += nodeCount - 1;
          nodes[c] = arr;
        }
      }
    }
    return { cells, resolution, slots, nodes };
  }

  // --- Cell analyzer & compiler: biomemap.png (1024x1024 RGBA) -> blendinfo.dat + blendmap.png ---

  function analyzeBiomeMap(rgba, width, height, knownBiomeColors) {
    if (width !== MAP_SIZE || height !== MAP_SIZE) {
      throw new Error(`Biome map must be ${MAP_SIZE}x${MAP_SIZE} pixels (got ${width}x${height}).`);
    }
    const cellCounts = new Uint8Array(CELLS * CELLS);
    const overcrowdedCells = [];
    const unknownColors = new Map();
    const cellColorMaps = new Array(CELLS * CELLS);

    for (let cz = 0; cz < CELLS; cz++) {
      for (let cx = 0; cx < CELLS; cx++) {
        const counts = new Map();
        for (let lz = 0; lz < RESOLUTION; lz++) {
          const py = cz * RESOLUTION + lz;
          for (let lx = 0; lx < RESOLUTION; lx++) {
            const px = cx * RESOLUTION + lx;
            const o = (py * MAP_SIZE + px) * 4;
            const rgb = (rgba[o] << 16) | (rgba[o + 1] << 8) | rgba[o + 2];
            counts.set(rgb, (counts.get(rgb) || 0) + 1);
            if (knownBiomeColors && knownBiomeColors.size > 0 && rgb !== 0 && !knownBiomeColors.has(rgb)) {
              unknownColors.set(rgb, (unknownColors.get(rgb) || 0) + 1);
            }
          }
        }
        const ci = cz * CELLS + cx;
        counts.delete(0);
        cellColorMaps[ci] = counts;
        const distinct = counts.size;
        cellCounts[ci] = distinct;
        if (distinct > SLOTS_PER_CELL) {
          const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
          overcrowdedCells.push({ cx, cz, count: distinct, colors: sorted });
        }
      }
    }

    return {
      cellCounts,
      overcrowdedCells,
      unknownColors: Array.from(unknownColors.entries()).map(([color, count]) => ({ color, hex: rgbToHex(color), count })),
      cellColorMaps
    };
  }

  // Compile 1024x1024 RGBA biomemap into { blendInfoBytes, blendMapRgba, stats, warnings }
  // options:
  //   featherRadius: 0 (crisp, matches vanilla hard borders) or 1 (smooth 3x3 border blending)
  //   autoReduceOverflow: if true, cells with >5 biomes keep top 5 and remap rarer pixels to nearest kept biome in cell
  //   preserveSlotOrderFrom: optional parsed BlendInfoFile whose existing slot order is kept where possible
  function compileBiomeMap(rgba, width, height, options) {
    const opts = options || {};
    const featherRadius = opts.featherRadius ? Math.min(2, Math.max(0, opts.featherRadius | 0)) : 0;
    const autoReduceOverflow = !!opts.autoReduceOverflow;
    const preserve = opts.preserveSlotOrderFrom || null;

    if (width !== MAP_SIZE || height !== MAP_SIZE) {
      throw new Error(`Biome map must be ${MAP_SIZE}x${MAP_SIZE} pixels (got ${width}x${height}).`);
    }

    const analysis = analyzeBiomeMap(rgba, width, height, null);
    if (analysis.overcrowdedCells.length > 0 && !autoReduceOverflow) {
      const sample = analysis.overcrowdedCells.slice(0, 5)
        .map(c => `cell (${c.cx}, ${c.cz}) has ${c.count} biomes`).join(', ');
      throw new Error(`Cannot compile: ${analysis.overcrowdedCells.length} cell(s) exceed the 5-biome limit (${sample}).`);
    }

    // Working copy of biomemap colors (may be adjusted if autoReduceOverflow is enabled)
    const pixelColors = new Uint32Array(MAP_SIZE * MAP_SIZE);
    for (let i = 0; i < MAP_SIZE * MAP_SIZE; i++) {
      const o = i * 4;
      pixelColors[i] = (rgba[o] << 16) | (rgba[o + 1] << 8) | rgba[o + 2];
    }

    const slots = new Uint32Array(CELLS * CELLS * SLOTS_PER_CELL);
    const warnings = [];
    let remappedPixels = 0;

    // Step 1: Assign up to 5 biome slots per cell
    for (let cz = 0; cz < CELLS; cz++) {
      for (let cx = 0; cx < CELLS; cx++) {
        const ci = cz * CELLS + cx;
        const counts = analysis.cellColorMaps[ci];
        const sorted = Array.from(counts.entries())
          .filter(([c]) => c !== 0)
          .sort((a, b) => b[1] - a[1]);

        let chosen = sorted.slice(0, SLOTS_PER_CELL).map(([c]) => c);

        // Optionally preserve slot order from an existing blendinfo.dat for cells with the same set of biomes
        if (preserve && preserve.cells === CELLS) {
          const ordered = [];
          const chosenSet = new Set(chosen);
          for (let s = 0; s < SLOTS_PER_CELL; s++) {
            const existing = preserve.slots[ci * SLOTS_PER_CELL + s];
            if (existing !== 0 && chosenSet.has(existing)) {
              ordered.push(existing);
              chosenSet.delete(existing);
            }
          }
          for (const c of chosen) {
            if (chosenSet.has(c)) ordered.push(c);
          }
          chosen = ordered;
        }

        for (let s = 0; s < chosen.length; s++) {
          slots[ci * SLOTS_PER_CELL + s] = chosen[s];
        }

        if (sorted.length > SLOTS_PER_CELL) {
          warnings.push(`Cell (${cx}, ${cz}) had ${sorted.length} biomes; kept top 5 and remapped extra pixels.`);
          const keptSet = new Set(chosen);
          const fallback = chosen[0] || 0;
          for (let lz = 0; lz < RESOLUTION; lz++) {
            const py = cz * RESOLUTION + lz;
            for (let lx = 0; lx < RESOLUTION; lx++) {
              const px = cx * RESOLUTION + lx;
              const idx = py * MAP_SIZE + px;
              if (!keptSet.has(pixelColors[idx])) {
                // Find nearest pixel in this cell with a kept biome
                let bestColor = fallback;
                let bestDist = 1e9;
                for (let dz = -4; dz <= 4; dz++) {
                  const nz = lz + dz;
                  if (nz < 0 || nz >= RESOLUTION) continue;
                  for (let dx = -4; dx <= 4; dx++) {
                    const nx = lx + dx;
                    if (nx < 0 || nx >= RESOLUTION) continue;
                    const nc = pixelColors[(cz * RESOLUTION + nz) * MAP_SIZE + (cx * RESOLUTION + nx)];
                    if (keptSet.has(nc)) {
                      const d = dx * dx + dz * dz;
                      if (d < bestDist) { bestDist = d; bestColor = nc; }
                    }
                  }
                }
                pixelColors[idx] = bestColor;
                remappedPixels++;
              }
            }
          }
        }
      }
    }

    // Step 2: Build blendmap.png (1024x1024 RGBA)
    // Channels R, G, B, A hold weights of slots 0..3; slot 4 weight is 255 - (R + G + B + A).
    // At every pixel, the slot matching pixelColors[idx] MUST hold the strictly largest weight so
    // Kenshi and MeitouClient agree 100% with biomemap.png.
    const blendMapRgba = new Uint8ClampedArray(MAP_SIZE * MAP_SIZE * 4);
    const outBiomeRgba = new Uint8ClampedArray(rgba);
    if (remappedPixels > 0) {
      for (let i = 0; i < MAP_SIZE * MAP_SIZE; i++) {
        const c = pixelColors[i];
        outBiomeRgba[i * 4] = (c >> 16) & 0xFF;
        outBiomeRgba[i * 4 + 1] = (c >> 8) & 0xFF;
        outBiomeRgba[i * 4 + 2] = c & 0xFF;
        outBiomeRgba[i * 4 + 3] = 255;
      }
    }

    for (let cz = 0; cz < CELLS; cz++) {
      for (let cx = 0; cx < CELLS; cx++) {
        const ci = cz * CELLS + cx;
        const cellSlots = [
          slots[ci * 5], slots[ci * 5 + 1], slots[ci * 5 + 2], slots[ci * 5 + 3], slots[ci * 5 + 4]
        ];
        const colorToSlot = new Map();
        for (let s = 0; s < SLOTS_PER_CELL; s++) {
          if (cellSlots[s] !== 0) colorToSlot.set(cellSlots[s], s);
        }

        for (let lz = 0; lz < RESOLUTION; lz++) {
          const py = cz * RESOLUTION + lz;
          for (let lx = 0; lx < RESOLUTION; lx++) {
            const px = cx * RESOLUTION + lx;
            const o = (py * MAP_SIZE + px) * 4;
            const centerColor = pixelColors[py * MAP_SIZE + px];
            const centerSlot = colorToSlot.has(centerColor) ? colorToSlot.get(centerColor) : 0;

            if (featherRadius === 0 || colorToSlot.size <= 1) {
              // Crisp: 255 on centerSlot, 0 on others (if centerSlot == 4, RGBA = 0,0,0,0)
              blendMapRgba[o] = centerSlot === 0 ? 255 : 0;
              blendMapRgba[o + 1] = centerSlot === 1 ? 255 : 0;
              blendMapRgba[o + 2] = centerSlot === 2 ? 255 : 0;
              blendMapRgba[o + 3] = centerSlot === 3 ? 255 : 0;
            } else {
              // Smooth border feathering while keeping centerSlot dominant (matches biomemap.png 100%)
              const acc = [0, 0, 0, 0, 0];
              let total = 0;
              for (let dz = -featherRadius; dz <= featherRadius; dz++) {
                const ny = Math.max(0, Math.min(MAP_SIZE - 1, py + dz));
                for (let dx = -featherRadius; dx <= featherRadius; dx++) {
                  const nx = Math.max(0, Math.min(MAP_SIZE - 1, px + dx));
                  const nc = pixelColors[ny * MAP_SIZE + nx];
                  const ns = colorToSlot.get(nc);
                  if (ns !== undefined) {
                    // Weight center pixel strongly so it always stays dominant (10 > 8 for r=1, 26 > 24 for r=2)
                    const w = (dx === 0 && dz === 0) ? (featherRadius === 1 ? 10 : 26) : 1;
                    acc[ns] += w;
                    total += w;
                  }
                }
              }
              if (total === 0) {
                blendMapRgba[o] = centerSlot === 0 ? 255 : 0;
                blendMapRgba[o + 1] = centerSlot === 1 ? 255 : 0;
                blendMapRgba[o + 2] = centerSlot === 2 ? 255 : 0;
                blendMapRgba[o + 3] = centerSlot === 3 ? 255 : 0;
              } else {
                const wByte = [0, 0, 0, 0, 0];
                let sum = 0;
                for (let s = 0; s < 5; s++) {
                  wByte[s] = Math.floor((acc[s] * 255) / total);
                  sum += wByte[s];
                }
                wByte[centerSlot] += (255 - sum);
                blendMapRgba[o] = wByte[0];
                blendMapRgba[o + 1] = wByte[1];
                blendMapRgba[o + 2] = wByte[2];
                blendMapRgba[o + 3] = wByte[3];
              }
            }
          }
        }
      }
    }

    // Step 3: Build blendinfo.dat quadtrees per cell
    // Each leaf holds the 5-bit mask of slots weighted at its own pixel OR in its 3x3 neighborhood
    // (clamped to the cell so masks only refer to that cell's slots).
    const cellNodes = new Array(CELLS * CELLS);
    let singleSlotCells = 0;
    let multiSlotCells = 0;
    let totalNodeBytes = 0;

    for (let cz = 0; cz < CELLS; cz++) {
      for (let cx = 0; cx < CELLS; cx++) {
        const ci = cz * CELLS + cx;
        // Precompute per-pixel used slot mask in this 32x32 cell
        const ownMask = new Uint8Array(RESOLUTION * RESOLUTION);
        for (let lz = 0; lz < RESOLUTION; lz++) {
          const py = cz * RESOLUTION + lz;
          for (let lx = 0; lx < RESOLUTION; lx++) {
            const px = cx * RESOLUTION + lx;
            const o = (py * MAP_SIZE + px) * 4;
            const r = blendMapRgba[o], g = blendMapRgba[o + 1], b = blendMapRgba[o + 2], a = blendMapRgba[o + 3];
            let m = 0;
            if (r > 0) m |= 1;
            if (g > 0) m |= 2;
            if (b > 0) m |= 4;
            if (a > 0) m |= 8;
            if (255 - r - g - b - a > 0) m |= 16;
            ownMask[lz * RESOLUTION + lx] = m;
          }
        }

        const tree = new Uint8Array(NODE_COUNT);
        // Leaves at indices 1024..2047 (dilated by 1 pixel within cell for bilinear filtering)
        for (let lz = 0; lz < RESOLUTION; lz++) {
          for (let lx = 0; lx < RESOLUTION; lx++) {
            let dilated = 0;
            for (let dz = -1; dz <= 1; dz++) {
              const nz = lz + dz;
              if (nz < 0 || nz >= RESOLUTION) continue;
              for (let dx = -1; dx <= 1; dx++) {
                const nx = lx + dx;
                if (nx < 0 || nx >= RESOLUTION) continue;
                dilated |= ownMask[nz * RESOLUTION + nx];
              }
            }
            tree[1024 | morton(lx, lz)] = encodeNodeByte(dilated);
          }
        }

        // Propagate up the 4-ary heap: 256..511 -> 64..127 -> 16..31 -> 4..7 -> 1
        const levels = [
          [256, 511],
          [64, 127],
          [16, 31],
          [4, 7],
          [1, 1]
        ];
        for (const [start, end] of levels) {
          for (let i = start; i <= end; i++) {
            const m = (tree[4 * i] | tree[4 * i + 1] | tree[4 * i + 2] | tree[4 * i + 3]) & 0x1F;
            tree[i] = encodeNodeByte(m);
          }
        }
        tree[0] = tree[1];

        const rootCount = tree[0] >> 5;
        if (rootCount === 1) {
          cellNodes[ci] = new Uint8Array([tree[0]]);
          singleSlotCells++;
          totalNodeBytes += 1;
        } else {
          cellNodes[ci] = tree;
          multiSlotCells++;
          totalNodeBytes += NODE_COUNT;
        }
      }
    }

    // Serialize KBI1 binary
    const headerAndTableBytes = 12 + CELLS * CELLS * SLOTS_PER_CELL * 4;
    const totalBytes = headerAndTableBytes + 4 + totalNodeBytes;
    const outBuf = new ArrayBuffer(totalBytes);
    const outView = new DataView(outBuf);
    const outBytes = new Uint8Array(outBuf);

    // Magic "KBI1"
    outBytes[0] = 0x4B; outBytes[1] = 0x42; outBytes[2] = 0x49; outBytes[3] = 0x31;
    outView.setInt32(4, CELLS, true);
    outView.setInt32(8, RESOLUTION, true);
    for (let i = 0; i < slots.length; i++) {
      outView.setUint32(12 + i * 4, slots[i] & 0xFFFFFF, true);
    }
    let p = headerAndTableBytes;
    outView.setInt32(p, NODE_COUNT, true);
    p += 4;
    for (let ci = 0; ci < CELLS * CELLS; ci++) {
      outBytes.set(cellNodes[ci], p);
      p += cellNodes[ci].length;
    }

    return {
      blendInfoBytes: outBytes,
      blendMapRgba,
      biomeMapRgba: outBiomeRgba,
      stats: {
        cells: CELLS,
        resolution: RESOLUTION,
        singleSlotCells,
        multiSlotCells,
        totalBytes,
        remappedPixels
      },
      warnings
    };
  }

  // --- TGA (24/32-bit uncompressed or RLE) reader & 24-bit writer for areasmap.tga ---

  function parseTga(arrayBuffer) {
    const b = new Uint8Array(arrayBuffer);
    if (b.length < 18) throw new Error('TGA file is too short.');
    const idLen = b[0];
    const colorMapType = b[1];
    const imageType = b[2];
    const cmLen = b[5] | (b[6] << 8);
    const cmBits = b[7];
    const width = b[12] | (b[13] << 8);
    const height = b[14] | (b[15] << 8);
    const bits = b[16];
    const topDown = (b[17] & 0x20) !== 0;

    if (colorMapType !== 0 || (imageType !== 2 && imageType !== 10)) {
      throw new Error('Unsupported TGA format (must be uncompressed or RLE true-color).');
    }
    if (bits !== 24 && bits !== 32) {
      throw new Error('Unsupported TGA bit depth: ' + bits);
    }
    const bpp = bits / 8;
    let srcOffset = 18 + idLen + cmLen * Math.ceil(cmBits / 8);
    let raw;

    if (imageType === 10) {
      raw = new Uint8Array(width * height * bpp);
      let out = 0;
      while (out < raw.length && srcOffset < b.length) {
        const hdr = b[srcOffset++];
        const count = (hdr & 0x7F) + 1;
        if (hdr & 0x80) {
          for (let i = 0; i < count; i++) {
            for (let k = 0; k < bpp; k++) raw[out++] = b[srcOffset + k];
          }
          srcOffset += bpp;
        } else {
          const byteCount = count * bpp;
          raw.set(b.subarray(srcOffset, srcOffset + byteCount), out);
          srcOffset += byteCount;
          out += byteCount;
        }
      }
      srcOffset = 0;
    } else {
      raw = b;
    }

    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
      const srcRow = topDown ? y : (height - 1 - y);
      for (let x = 0; x < width; x++) {
        const s = srcOffset + (srcRow * width + x) * bpp;
        const d = (y * width + x) * 4;
        rgba[d] = raw[s + 2];
        rgba[d + 1] = raw[s + 1];
        rgba[d + 2] = raw[s];
        rgba[d + 3] = bpp === 4 ? raw[s + 3] : 255;
      }
    }
    return { width, height, rgba };
  }

  function encodeTga24(rgba, width, height) {
    const out = new Uint8Array(18 + width * height * 3);
    out[2] = 2; // uncompressed true-color
    out[12] = width & 0xFF;
    out[13] = (width >> 8) & 0xFF;
    out[14] = height & 0xFF;
    out[15] = (height >> 8) & 0xFF;
    out[16] = 24;
    out[17] = 0; // bottom-left origin, matching vanilla areasmap.tga

    let p = 18;
    for (let y = height - 1; y >= 0; y--) {
      for (let x = 0; x < width; x++) {
        const s = (y * width + x) * 4;
        out[p++] = rgba[s + 2];
        out[p++] = rgba[s + 1];
        out[p++] = rgba[s];
      }
    }
    return out;
  }

  // --- RE_Kenshi.json generator ---

  function buildReKenshiJson(modName) {
    const safeName = (modName || 'MyBiomeMod').trim() || 'MyBiomeMod';
    const target = `$(modroot "${safeName}")/newland/land/blendinfo.dat`;
    const obj = {
      FileRebinds: {
        './data/newland//land/blendinfo.dat': target,
        'data\\newland/land\\blendinfo.dat': target,
        './data/newland/land/blendinfo.dat': target,
        'data/newland/land/blendinfo.dat': target
      }
    };
    return JSON.stringify(obj, null, 2) + '\n';
  }

  // --- Minimal zero-dependency ZIP builder (STORE mode, standard CRC-32) ---

  const crcTable = (function () {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  // files: array of { path: 'ModName/RE_Kenshi.json', data: Uint8Array }
  function buildZip(files) {
    const enc = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const file of files) {
      const nameBytes = enc.encode(file.path.replace(/\\/g, '/'));
      const data = file.data instanceof Uint8Array ? file.data : new Uint8Array(file.data);
      const crc = crc32(data);

      // Local file header (30 bytes + name)
      const local = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034B50, true);
      lv.setUint16(4, 20, true); // version needed
      lv.setUint16(6, 0x0800, true); // UTF-8 flag
      lv.setUint16(8, 0, true); // STORE
      lv.setUint32(14, crc, true);
      lv.setUint32(18, data.length, true);
      lv.setUint32(22, data.length, true);
      lv.setUint16(26, nameBytes.length, true);
      local.set(nameBytes, 30);

      localParts.push(local, data);

      // Central directory header (46 bytes + name)
      const central = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(central.buffer);
      cv.setUint32(0, 0x02014B50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true); // STORE
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint32(42, offset, true);
      central.set(nameBytes, 46);

      centralParts.push(central);
      offset += local.length + data.length;
    }

    const centralStart = offset;
    let centralSize = 0;
    for (const c of centralParts) centralSize += c.length;

    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054B50, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, centralStart, true);

    const out = new Uint8Array(offset + centralSize + 22);
    let p = 0;
    for (const part of localParts) { out.set(part, p); p += part.length; }
    for (const part of centralParts) { out.set(part, p); p += part.length; }
    out.set(eocd, p);
    return out;
  }

  // --- Non-premultiplied RGBA PNG encoder (uses CompressionStream('deflate'), bypasses canvas) ---

  async function encodePngRgba(rgba, width, height) {
    const stride = width * 4;
    const raw = new Uint8Array(height * (stride + 1));
    for (let y = 0; y < height; y++) {
      const rowOut = y * (stride + 1);
      const rowIn = y * stride;
      raw[rowOut] = 1; // Sub filter
      for (let x = 0; x < stride; x++) {
        const a = x >= 4 ? rgba[rowIn + x - 4] : 0;
        raw[rowOut + 1 + x] = (rgba[rowIn + x] - a) & 0xFF;
      }
    }

    const cs = new CompressionStream('deflate');
    const writer = cs.writable.getWriter();
    writer.write(raw);
    writer.close();
    const idat = new Uint8Array(await new Response(cs.readable).arrayBuffer());

    function makeChunk(type, data) {
      const out = new Uint8Array(12 + data.length);
      const v = new DataView(out.buffer);
      v.setUint32(0, data.length, false);
      out[4] = type.charCodeAt(0); out[5] = type.charCodeAt(1);
      out[6] = type.charCodeAt(2); out[7] = type.charCodeAt(3);
      out.set(data, 8);
      v.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)), false);
      return out;
    }

    const ihdr = new Uint8Array(13);
    const iv = new DataView(ihdr.buffer);
    iv.setUint32(0, width, false);
    iv.setUint32(4, height, false);
    ihdr[8] = 8; // 8-bit
    ihdr[9] = 6; // RGBA

    const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const c1 = makeChunk('IHDR', ihdr);
    const c2 = makeChunk('IDAT', idat);
    const c3 = makeChunk('IEND', new Uint8Array(0));
    const png = new Uint8Array(sig.length + c1.length + c2.length + c3.length);
    let p = 0;
    png.set(sig, p); p += sig.length;
    png.set(c1, p); p += c1.length;
    png.set(c2, p); p += c2.length;
    png.set(c3, p);
    return png;
  }

  return {
    CELLS,
    RESOLUTION,
    MAP_SIZE,
    SLOTS_PER_CELL,
    NODE_COUNT,
    rgbToHex,
    hexToRgb,
    popcount5,
    encodeNodeByte,
    morton,
    parseFcsFile,
    mergeBiomeDatabases,
    parseBlendInfo,
    analyzeBiomeMap,
    compileBiomeMap,
    parseTga,
    encodeTga24,
    encodePngRgba,
    buildReKenshiJson,
    buildZip
  };
});
