/** 강함: 데이터 센터처럼 지은 건물 한 채. 서버 랙(Compute), 원통 저장고(Storage), 통신동(Network) */
import { createKit } from './strong-kit.js'
import THREE from './three.js'

/** place 는 { service, h, base, limit, grade }. 한 변이 2 인 터에 선다. index 는 불빛의 차례를 건물마다 달리한다 */
export function raise(resources, place, index, dark) {
  const kit = createKit(resources)
  const group = new THREE.Group();
  const PI = Math.PI;
  const TAU = PI * 2;
  const HALF = PI / 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const noise = n => kit.rand(n + 4703);
  const choose = (light, night) => dark ? night : light;

  const concrete = kit.batch();
  const shell = kit.batch();
  const steel = kit.batch();
  const recess = kit.batch();
  const signal = kit.batch();
  const light = kit.batch();
  const threshold = kit.batch();

  const P = {
    warning: choose("#e46b57", "#eb7965"),
    caution: choose("#e3b44e", "#e9bf65"),
    foundation: choose("#a7bac3", "#5d7583"),
    foundationTop: choose("#d7e1e5", "#7b939f"),
    pearl: choose("#e3eaed", "#95abb6"),
    pearlAlt: choose("#d9e3e7", "#89a1ae"),
    panel: choose("#cad8de", "#7892a2"),
    trim: choose("#b5c8d1", "#708c9c"),
    alloy: choose("#9aafba", "#648090"),
    brightMetal: choose("#d5e1e5", "#9cb3be"),
    darkMetal: choose("#738c9a", "#4c6879"),
    vent: choose("#607b8a", "#395666"),
    glass: choose("#7695a1", "#46697a"),
    wire: choose("#7398a2", "#608e99"),
    wireLight: choose("#9bbfc3", "#86b4bd"),
    led: choose("#9dd8cf", "#99ded3"),
    ledWhite: choose("#d8efed", "#c2e9e6"),
    line: choose("#658c9b", "#9bc5d2")
  };

  function cut(w, d, r) {
    const a = w / 2;
    const b = d / 2;
    const c = Math.min(r, a * 0.95, b * 0.95);
    return [
      [-a + c, -b],
      [a - c, -b],
      [a, -b + c],
      [a, b - c],
      [a - c, b],
      [-a + c, b],
      [-a, b - c],
      [-a, -b + c]
    ];
  }

  function frame(cx, cz, scale = 1, turn = 0) {
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);

    function point(x, y, z) {
      return [
        cx + (x * cos + z * sin) * scale,
        y * scale,
        cz + (z * cos - x * sin) * scale
      ];
    }

    function box(batch, x, y, z, w, h, d, color, angle = 0) {
      if (w <= 0 || h <= 0 || d <= 0) return;
      const p = point(x, y, z);
      batch.box(
        p[0], p[1], p[2],
        w * scale, h * scale, d * scale,
        color, turn + angle
      );
    }

    function cyl(batch, x, y, z, rt, rb, h, color, seg = 16) {
      if (h <= 0) return;
      const p = point(x, y, z);
      batch.cyl(
        p[0], p[1], p[2],
        rt * scale, rb * scale, h * scale,
        color, seg
      );
    }

    function ball(batch, x, y, z, r, color, sy = 1) {
      const p = point(x, y, z);
      batch.ball(p[0], p[1], p[2], r * scale, color, sy);
    }

    function prism(batch, vertices, y, h, color) {
      if (h <= 0.0001) return;
      batch.prism(
        vertices.map(v => {
          const p = point(v[0], 0, v[1]);
          return [p[0], p[2]];
        }),
        y * scale,
        h * scale,
        color
      );
    }

    function slab(batch, x, y, z, w, h, d, bevel, color) {
      const shape = cut(w, d, bevel).map(v => [
        v[0] + x,
        v[1] + z
      ]);
      prism(batch, shape, y, h, color);
    }

    function bar(batch, a, b, width, color) {
      batch.bar(
        point(a[0], a[1], a[2]),
        point(b[0], b[1], b[2]),
        width * scale,
        color
      );
    }

    function path(batch, points, width, color, closed = false) {
      for (let i = 1; i < points.length; i++) {
        bar(batch, points[i - 1], points[i], width, color);
      }
      if (closed && points.length > 2) {
        bar(batch, points[points.length - 1], points[0], width, color);
      }
    }

    return { point, box, cyl, ball, prism, slab, bar, path };
  }

  function outline(f, batch, vertices, y, thickness, color) {
    f.path(
      batch,
      vertices.map(v => [v[0], y, v[1]]),
      thickness,
      color,
      true
    );
  }

  function rotor(f, x, y, z, radius, scale, index) {
    const blades = kit.batch();
    const r = radius * scale;

    for (let i = 0; i < 5; i++) {
      const angle = TAU * i / 5;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);

      const vertices = [
        [0.15, -0.14],
        [0.62, -0.23],
        [0.94, -0.04],
        [0.86, 0.27],
        [0.48, 0.23],
        [0.15, 0.12]
      ].map(v => [
        (v[0] * cos - v[1] * sin) * r,
        (v[0] * sin + v[1] * cos) * r
      ]);

      blades.prism(vertices, 0, 0.016 * scale, P.trim);
    }

    blades.cyl(
      0, 0.005 * scale, 0,
      0.23 * r, 0.26 * r,
      0.034 * scale, P.brightMetal, 16
    );

    const mesh = blades.mesh({
      cast: false,
      receive: true
    });

    const pos = f.point(x, y, z);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.y = noise(index * 19 + 8) * TAU;
    group.add(mesh);
  }

  function cooler(f, x, y, z, r, scale, index) {
    const extent = r * 2.22;

    f.slab(
      shell, x, y, z,
      extent, 0.064, extent,
      r * 0.32, P.panel
    );

    f.cyl(
      steel, x, y + 0.064, z,
      r * 1.035, r * 1.07,
      0.045, P.brightMetal, 24
    );

    f.cyl(
      recess, x, y + 0.109, z,
      r * 0.90, r * 0.90,
      0.009, P.vent, 24
    );

    rotor(f, x, y + 0.122, z, r * 0.85, scale, index);
  }

  function radiator(f, x, y, z, w, d, h) {
    f.slab(
      shell, x, y, z,
      w, h, d, 0.06, P.pearlAlt
    );

    f.box(
      recess, x, y + h, z,
      w - 0.085, 0.009, d - 0.10, P.darkMetal
    );

    const count = Math.max(2, Math.round(d / 0.22));
    for (let i = 0; i < count; i++) {
      const pz = z - d / 2 + (i + 0.5) * d / count;

      f.box(
        steel, x, y + h + 0.009, pz,
        w - 0.074, 0.017, 0.047, P.panel
      );
    }
  }

  function entrance(f, x, z, width, top) {
    const bottom = 0.15;
    const h = top - bottom;
    if (h < 0.22) return;

    f.box(
      steel, x, bottom, z,
      width + 0.075, h, 0.063, P.alloy
    );
    f.box(
      recess, x, bottom + 0.018, z + 0.034,
      width, h - 0.058, 0.014, P.glass
    );
    f.box(
      steel, x, bottom + 0.018, z + 0.043,
      0.022, h - 0.058, 0.012, P.panel
    );
    f.box(
      steel, x, top - 0.012, z + 0.035,
      width + 0.115, 0.032, 0.115, P.brightMetal
    );
    f.box(
      concrete, x, 0.091, z + 0.044,
      width + 0.14, 0.058, 0.19, P.foundationTop
    );
  }

  function tiers(place, scale, pitch, callback) {
    const h = place.h / scale;
    const bottom = 0.154;
    const alarm = place.grade === "warning"
      ? P.warning
      : place.grade === "caution" ? P.caution : null;
    const split = alarm
      ? clamp(place.base / scale, bottom, h)
      : h;

    let index = 0;

    function interval(a, b, color) {
      if (b - a < 0.0001) return;
      const count = Math.max(1, Math.round((b - a) / pitch));
      const height = (b - a) / count;

      for (let i = 0; i < count; i++) {
        callback({
          y: a + i * height,
          h: height,
          top: a + (i + 1) * height,
          index: index++,
          alarm: color,
          first: i === 0 && a === bottom,
          last: i === count - 1 && b === h,
          batch: color ? signal : shell,
          color: color || (index % 3 === 0 ? P.pearlAlt : P.pearl)
        });
      }
    }

    interval(bottom, split, null);
    if (alarm) interval(split, h, alarm);
  }

  function pedestal(f, type) {
    const isStorage = type === "Storage";
    const w = isStorage ? 1.94 : 1.93;
    const d = isStorage ? 1.94 : 1.84;

    f.slab(
      concrete, 0, 0.085, 0,
      w, 0.047, d, 0.135, P.foundation
    );
    f.slab(
      concrete, 0, 0.132, 0,
      w - 0.055, 0.022, d - 0.055,
      0.115, P.foundationTop
    );
  }

  function limitLine(place, f, scale) {
    const y = place.limit / scale;
    if (!Number.isFinite(y) || y <= 0) return;

    const storage = place.service === "Storage";
    const network = place.service === "Network";
    const shape = storage
      ? cut(1.90, 1.90, 0.29)
      : network
        ? cut(1.95, 1.85, 0.30)
        : cut(1.97, 1.91, 0.16);

    outline(f, threshold, shape, y, 0.015, P.line);

    for (const i of [0, 2, 4, 6]) {
      const a = shape[i];
      const b = shape[(i + 1) % shape.length];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      const span = Math.min(0.13, len * 0.36);

      f.bar(
        threshold,
        [a[0], y, a[1]],
        [a[0] + dx * span / len, y, a[1] + dz * span / len],
        0.024, P.line
      );
    }

    const gap = y - place.h / scale;
    if (gap > 0.16) {
      for (const i of [1, 5]) {
        const a = shape[i];
        f.bar(
          threshold,
          [a[0], y - Math.min(0.10, gap * 0.4), a[1]],
          [a[0], y, a[1]],
          0.012, P.line
        );
      }
    }
  }

  function rackFace(f, layer, rear) {
    const { y, h, alarm } = layer;
    const gap = Math.min(0.017, h * 0.055);
    const front = rear ? 0.838 : 0.846;

    f.box(
      layer.batch, 0, y + gap, front - 0.032,
      1.424, h - gap * 1.5, 0.064, layer.color
    );

    if (h < 0.105) return;

    f.box(
      steel, 0, y + gap * 0.25, front - 0.005,
      1.434, Math.min(0.022, h * 0.065),
      0.034, P.alloy
    );

    if (layer.first && !rear) {
      for (const side of [-1, 1]) {
        f.box(
          recess, side * 0.495, y + h * 0.23,
          front + 0.005,
          0.255, h * 0.54, 0.014, P.darkMetal
        );
        f.box(
          steel, side * 0.495, y + h * 0.49,
          front + 0.014,
          0.255, 0.025, 0.012, P.trim
        );
      }
      return;
    }

    const ventW = rear ? 1.01 : alarm ? 0.75 : 0.91;
    const ventH = h * (alarm ? 0.34 : 0.49);
    const vx = rear ? 0 : -0.104;
    const vy = y + (h - ventH) / 2;

    f.box(
      recess, vx, vy, front + 0.005,
      ventW, ventH, 0.014, P.vent
    );

    const dividers = rear && h > 0.56 ? 2 : 1;
    for (let i = 1; i <= dividers; i++) {
      f.box(
        steel, vx,
        vy + ventH * i / (dividers + 1) - 0.012,
        front + 0.014,
        ventW, 0.024, 0.012,
        alarm ? P.darkMetal : P.alloy
      );
    }

    if (rear) return;

    f.box(
      recess, 0.488, y + h * 0.29, front + 0.005,
      0.148, h * 0.42, 0.014, P.darkMetal
    );

    f.box(
      light, 0.488, y + h * 0.485, front + 0.015,
      0.092, Math.min(0.038, h * 0.09), 0.009,
      layer.index % 3 === 0 ? P.ledWhite : P.led
    );
  }

  function rackSide(f, layer) {
    const { y, h, alarm } = layer;
    const gap = Math.min(0.017, h * 0.055);

    f.box(
      layer.batch, 0, y + gap, 0.842,
      1.30, h - gap * 1.5, 0.052, layer.color
    );

    if (h < 0.12) return;

    const ventW = alarm ? 0.69 : 0.91;
    const ventH = h * (alarm ? 0.39 : 0.54);

    f.box(
      recess, 0, y + (h - ventH) / 2, 0.873,
      ventW, ventH, 0.014, P.darkMetal
    );

    const count = alarm ? 2 : 3;
    for (let i = 1; i < count; i++) {
      const x = -ventW / 2 + ventW * i / count;

      f.box(
        steel, x, y + (h - ventH) / 2, 0.883,
        0.032, ventH, 0.015,
        alarm ? P.alloy : P.trim
      );
    }

    f.box(
      steel, 0, y + gap * 0.25, 0.863,
      1.31, Math.min(0.022, h * 0.07),
      0.034, P.alloy
    );
  }

  function rearPipes(f, h, network) {
    if (h < 0.25) return;

    const xs = network ? [-0.46] : [-0.49, 0.49];
    const z = network ? 0.859 : 0.884;

    for (let i = 0; i < xs.length; i++) {
      const x = xs[i];
      const color = i === 0 ? P.wire : P.brightMetal;

      f.cyl(
        steel, x, 0.19, z,
        0.033, 0.033, h - 0.19,
        color, 12
      );

      f.path(
        steel,
        [
          [x, h - 0.025, z],
          [x, h + 0.039, z - 0.044],
          [x, h + 0.039, 0.60],
          [x, h + 0.018, 0.565]
        ],
        0.052, color
      );
    }
  }

  function compute(place, index, scale) {
    const f = frame(0, 0, scale);
    const faces = [0, 1, 2, 3].map(i =>
      frame(0, 0, scale, i * HALF)
    );
    const h = place.h / scale;

    pedestal(f, "Compute");

    tiers(place, scale, 0.69, layer => {
      f.slab(
        layer.alarm ? signal : steel,
        0, layer.y, 0,
        1.648, layer.h, 1.58, 0.125,
        layer.alarm || P.alloy
      );

      rackFace(faces[0], layer, false);
      rackFace(faces[2], layer, true);
      rackSide(faces[1], layer);
      rackSide(faces[3], layer);
    });

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        f.slab(
          steel, sx * 0.766, 0.154, sz * 0.717,
          0.161, h - 0.154, 0.165,
          0.034, P.trim
        );
      }
    }

    entrance(faces[0], 0, 0.847, 0.435, Math.min(0.63, h - 0.09));
    rearPipes(faces[2], h, false);

    f.slab(
      steel, 0, h - 0.031, 0,
      1.814, 0.031, 1.755, 0.135, P.brightMetal
    );
    f.slab(
      shell, 0, h, 0,
      1.682, 0.023, 1.612, 0.112, P.panel
    );

    cooler(f, -0.292, h + 0.023, 0.025, 0.442, scale, index);
    radiator(f, 0.472, h + 0.023, 0.025, 0.445, 1.092, 0.184);

    limitLine(place, f, scale);
  }

  function storage(place, index, scale) {
    const f = frame(0, 0, scale);
    const h = place.h / scale;
    const spacing = 0.446;
    const radius = 0.409;

    pedestal(f, "Storage");

    f.slab(
      steel, 0, 0.154, 0,
      0.395, h - 0.154, 0.395, 0.059, P.alloy
    );

    const tanks = [];
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const x = sx * spacing;
        const z = sz * spacing;
        const center = f.point(x, 0, z);

        tanks.push({
          x, z, sx, sz,
          faces: [
            frame(center[0], center[2], scale, sz > 0 ? 0 : PI),
            frame(center[0], center[2], scale, sx > 0 ? HALF : -HALF)
          ]
        });

        f.cyl(
          steel, x, 0.154, z,
          radius, radius + 0.018,
          0.068, P.alloy, 24
        );
      }
    }

    tiers(place, scale, 0.80, layer => {
      const band = Math.min(0.034, layer.h * 0.09);

      for (let i = 0; i < tanks.length; i++) {
        const tank = tanks[i];
        const { x, z } = tank;

        f.cyl(
          layer.batch, x, layer.y, z,
          radius, radius, layer.h,
          layer.alarm || (i % 2 ? P.pearl : P.pearlAlt),
          28
        );

        f.cyl(
          steel, x, layer.y + band * 0.15, z,
          radius + 0.010, radius + 0.010,
          band, P.alloy, 28
        );

        if (layer.h < 0.17) continue;

        for (const face of tank.faces) {
          const panelH = Math.min(0.182, layer.h * 0.29);
          const py = layer.y + (layer.h - panelH) / 2;

          face.box(
            recess, 0, py, radius - 0.002,
            0.18, panelH, 0.021, P.darkMetal
          );

          face.box(
            light, 0, py + panelH * 0.42, radius + 0.011,
            0.103, panelH * 0.19, 0.009,
            (index + layer.index + i) % 3 ? P.led : P.ledWhite
          );
        }
      }
    });

    for (const tank of tanks) {
      const { x, z } = tank;

      f.cyl(
        steel, x, h - 0.031, z,
        radius + 0.012, radius + 0.012,
        0.031, P.alloy, 28
      );
      f.cyl(
        shell, x, h, z,
        radius * 0.85, radius,
        0.068, P.pearl, 28
      );
      f.cyl(
        steel, x, h + 0.068, z,
        radius * 0.62, radius * 0.64,
        0.026, P.trim, 24
      );
      f.cyl(
        steel, x, h + 0.094, z,
        0.105, 0.12, 0.042, P.brightMetal, 16
      );

      f.path(
        steel,
        [
          [x, h + 0.123, z],
          [x * 0.83, h + 0.185, z * 0.83],
          [x * 0.19, h + 0.185, z * 0.19],
          [0, h + 0.165, 0]
        ],
        0.046, P.alloy
      );
    }

    f.cyl(
      steel, 0, h, 0,
      0.137, 0.152, 0.206, P.darkMetal, 16
    );
    f.cyl(
      shell, 0, h + 0.206, 0,
      0.108, 0.148, 0.068, P.panel, 16
    );

    for (let side = 0; side < 4; side++) {
      const face = frame(0, 0, scale, side * HALF);

      face.cyl(
        steel, 0, 0.19, 0.663,
        0.042, 0.042, h - 0.17,
        P.alloy, 12
      );

      const count = Math.max(1, Math.floor(h / 1.25));

      for (let i = 0; i < count; i++) {
        face.box(
          steel, 0, 0.23 + (h - 0.31) * i / count,
          0.659, 0.25, 0.042, 0.057, P.trim
        );
      }
    }

    f.slab(
      shell, 0, 0.154, 0.757,
      0.519, Math.min(0.486, h - 0.23),
      0.23, 0.045, P.panel
    );

    entrance(f, 0, 0.858, 0.335, Math.min(0.591, h - 0.13));
    limitLine(place, f, scale);
  }

  function patchPanel(f, layer, side, seed) {
    const { y, h, alarm } = layer;
    const isEnd = side === 0 || side === 2;
    const front = isEnd ? 0.819 : 0.878;
    const width = isEnd ? 1.221 : 1.116;
    const gap = Math.min(0.016, h * 0.06);

    f.box(
      layer.batch, 0, y + gap, front - 0.027,
      width, h - gap * 1.5, 0.054, layer.color
    );

    if (h < 0.13) return;

    if (!isEnd) {
      const ventH = h * (alarm ? 0.38 : 0.51);

      for (const sx of [-1, 1]) {
        f.box(
          recess, sx * 0.25,
          y + (h - ventH) / 2, front + 0.005,
          0.422, ventH, 0.014, P.darkMetal
        );

        f.box(
          steel, sx * 0.25,
          y + h * 0.5 - 0.012, front + 0.014,
          0.422, 0.024, 0.012, P.alloy
        );
      }
      return;
    }

    if (layer.first && side === 0) {
      for (const sx of [-1, 1]) {
        f.box(
          recess, sx * 0.448, y + h * 0.245,
          front + 0.005,
          0.23, h * 0.51, 0.014, P.darkMetal
        );
      }
      return;
    }

    const panelH = h * (alarm ? 0.39 : 0.47);
    const py = y + (h - panelH) / 2;

    f.box(
      recess, 0, py, front + 0.005,
      1.058, panelH, 0.014, P.vent
    );

    const ports = 4;
    const pitch = 0.238;

    for (let k = 0; k < ports; k++) {
      const x = (k - (ports - 1) / 2) * pitch;

      f.box(
        steel, x, py + panelH * 0.19, front + 0.016,
        0.163, panelH * 0.48, 0.014, P.alloy
      );

      if (k % 2 === 0) {
        f.box(
          light, x, py + panelH * 0.76, front + 0.016,
          0.076, Math.min(0.026, panelH * 0.12), 0.011,
          noise(seed * 109 + layer.index * 13 + k) > 0.38
            ? P.led : P.ledWhite
        );
      }
    }

    const direction = side === 2 ? -1 : 1;
    const a = -0.357 * direction;
    const b = 0.119 * direction;
    const cy = py + panelH * 0.42;
    const sag = Math.min(0.105, h * 0.22);

    f.path(
      steel,
      [
        [a, cy, front + 0.024],
        [a, cy - sag * 0.56, front + 0.055],
        [a * 0.76, cy - sag, front + 0.062],
        [b * 0.50, cy - sag, front + 0.062],
        [b, cy - sag * 0.56, front + 0.055],
        [b, cy, front + 0.024]
      ],
      0.023, P.wireLight
    );
  }

  function antenna(f, x, y, z) {
    f.slab(
      shell, x, y, z,
      0.486, 0.066, 0.473, 0.062, P.panel
    );

    f.cyl(
      steel, x, y + 0.066, z,
      0.026, 0.047, 0.73, P.alloy, 12
    );

    const tops = [];

    for (let i = 0; i < 3; i++) {
      const angle = TAU * i / 3 + 0.28;
      const dx = Math.cos(angle);
      const dz = Math.sin(angle);

      const base = [x + dx * 0.155, y + 0.066, z + dz * 0.155];
      const top = [x + dx * 0.046, y + 0.625, z + dz * 0.046];

      tops.push(top);
      f.bar(steel, base, top, 0.031, P.trim);
    }

    f.path(steel, tops, 0.026, P.alloy, true);

    f.cyl(
      steel, x, y + 0.61, z,
      0.074, 0.074, 0.054, P.darkMetal, 12
    );
    f.cyl(
      steel, x, y + 0.796, z,
      0.014, 0.021, 0.088, P.alloy, 8
    );
    f.ball(light, x, y + 0.889, z, 0.022, P.ledWhite);

    for (let i = 0; i < 3; i++) {
      const a = TAU * i / 3 + 0.31;
      const dx = Math.sin(a);
      const dz = Math.cos(a);
      const px = x + dx * 0.192;
      const pz = z + dz * 0.192;

      f.bar(
        steel,
        [x, y + 0.503, z],
        [px, y + 0.503, pz],
        0.029, P.alloy
      );

      f.box(
        shell, px, y + 0.347, pz,
        0.128, 0.323, 0.058, P.pearl, a
      );
    }
  }

  function network(place, index, scale) {
    const f = frame(0, 0, scale);
    const faces = [0, 1, 2, 3].map(i =>
      frame(0, 0, scale, i * HALF)
    );
    const h = place.h / scale;

    pedestal(f, "Network");

    tiers(place, scale, 0.59, layer => {
      f.slab(
        layer.batch, 0, layer.y, 0,
        1.713, layer.h, 1.585,
        0.242, layer.color
      );

      f.slab(
        steel, 0, layer.y + 0.002, 0,
        1.78, Math.min(0.027, layer.h * 0.085),
        1.65, 0.254, P.alloy
      );

      for (let side = 0; side < 4; side++) {
        patchPanel(faces[side], layer, side, index);
      }
    });

    entrance(faces[0], 0, 0.821, 0.412, Math.min(0.552, h - 0.1));
    rearPipes(faces[2], h, true);

    f.slab(
      steel, 0, h - 0.027, 0,
      1.864, 0.027, 1.729, 0.264, P.brightMetal
    );
    f.slab(
      shell, 0, h, 0,
      1.724, 0.021, 1.598, 0.234, P.panel
    );

    cooler(f, -0.371, h + 0.021, 0.113, 0.354, scale, index);
    antenna(f, 0.339, h + 0.021, -0.145);

    limitLine(place, f, scale);
  }

  const make = place.service === "Storage" ? storage : place.service === "Network" ? network : compute;
  make(place, index, 1);

  group.add(concrete.mesh({
    cast: true,
    receive: true
  }));

  group.add(shell.mesh({
    cast: true,
    receive: true
  }));

  group.add(steel.mesh({
    cast: true,
    receive: true
  }));

  group.add(recess.mesh({
    cast: false,
    receive: true
  }));

  if (place.grade && place.h > place.base) {
    group.add(signal.mesh({
      glow: dark ? 0.17 : 0.045,
      cast: true,
      receive: true
    }));
  }

  group.add(light.mesh({
    glow: dark ? 0.58 : 0.23,
    cast: false,
    receive: false
  }));

  group.add(threshold.mesh({
    opacity: dark ? 0.61 : 0.47,
    glow: dark ? 0.24 : 0.065,
    cast: false,
    receive: false
  }));

  return group;
}
