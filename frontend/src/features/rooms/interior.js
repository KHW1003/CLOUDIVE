/* 화면 왼쪽에 놓는 방 그림: 관제실(건 목록), 서버실(원인 확인), 창고(태그), 사무실(요청서), 우편실(요청서 목록).
   비용 도시와 같은 재료로 그린 실내 단면 모형이다. 숫자는 받은 값만 그리고 지어내지 않는다.
   모양은 interior.d.ts 에 있다 */
/* global document, window, innerWidth, getComputedStyle, requestAnimationFrame, cancelAnimationFrame, IntersectionObserver, ResizeObserver */
import { look } from '@/lib/look'

const LIVE = ["list", "requests"];

export function createRoom(slot, kind, start, on = {}) {
  const W = 512;
  const H = 426;
  const X = 292;
  const Y = 202;
  const WALL = 162;
  const A = 30 / 78;
  const B = 38 / 61;
  const PI = Math.PI;
  const TAU = PI * 2;
  const { sin, cos, abs, min, max, hypot, atan2 } = Math;

  const clamp = (n, a = 0, b = 1) => min(b, max(a, n));
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = t => {
    t = clamp(t);
    return t * t * (3 - 2 * t);
  };
  const between = (t, a, b) => smooth((t - a) / (b - a));
  const pulse = (t, a, b, c, d) =>
    between(t, a, b) * (1 - between(t, c, d));
  const keys = (t, frames) => {
    for (let i = 1; i < frames.length; i++) {
      const [end, value] = frames[i];
      const [start, before] = frames[i - 1];
      if (t <= end) return mix(before, value, between(t, start, end));
    }
    return frames[frames.length - 1][1];
  };

  /* draw.ts의 두 축과 동일한 화면 기울기 */
  const P = (x, y, z = 0) => [211 + x - y, 174 + A * x + B * y - z];
  const add = (p, x, y) => [p[0] + x, p[1] + y];
  const lerp = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t)];
  /** 움직임을 껐거나 줄이기로 한 때는 한 장면만 그린다 */
  const still = () => !look.read().motion;
  let C;
  let pen;
  let unit = 1;
  let person = 1;
  let animation = 0;
  let lastTime = 0;

  const frame = document.createElement("div");
  const back = document.createElement("canvas");
  const front = document.createElement("canvas");
  const targets = document.createElement("div");

  frame.className = "room-frame";
  targets.className = "room-targets";
  back.setAttribute("aria-hidden", "true");
  front.setAttribute("aria-hidden", "true");
  frame.append(back, front, targets);

  const background = back.getContext("2d", { alpha: true });
  const foreground = front.getContext("2d", { alpha: true });
  // 그림을 그릴 수 없는 곳에서는 빈자리로 둔다
  if (!background || !foreground) return { update() {}, destroy() {} };

  const current = {
    kind, items: [], time: 0, started: 0, pose: null, previous: null,
    assignmentAge: 10, visible: true, sized: false, dirty: true, layers: null
  };

  const names = {
    ink: "ink", text: "secondary", muted: "muted", paper: "bg", white: "surface", soft: "hover",
    line: "line", line2: "line-strong", red: "warning", redFill: "warning-roof", redWash: "room-red-wash",
    gold: "caution", goldFill: "caution-roof", goldWash: "room-gold-wash", floor: "room-floor",
    wallA: "room-wall-a", wallB: "room-wall-b", top: "room-wall-top", edge: "room-edge", joint: "room-joint",
    shadow: "room-shadow", deep: "room-shadow-deep", metal: "room-metal", side: "room-metal-side",
    metalTop: "room-metal-top", recess: "room-recess", screen: "room-screen", screenOn: "room-screen-on",
    stock: "room-stock", stockSide: "room-stock-side", stockTop: "room-stock-top", leaf: "room-leaf",
    leafLight: "room-leaf-light", leafDark: "room-leaf-dark", beam: "room-beam", coat: "room-coat",
    coatLight: "room-coat-light", trim: "room-trim", boot: "room-boot", wood: "room-wood",
    woodLine: "room-wood-line", light: "room-light", glass: "room-glass", led: "room-led", rubber: "room-rubber"
  };
  function palette() {
    const style = getComputedStyle(document.documentElement);
    const colors = Object.fromEntries(Object.entries(names).map(([key, name]) =>
      [key, style.getPropertyValue("--" + name).trim()]));
    return { ...colors, dark: look.read().theme === "dark",
      skin: "#f3ece6", skinSide: "#d8ccc2", eye: "#161718", badge: "#ffffff" };
  }
  const gradeColor = grade =>
    grade === "warning" ? C.redFill : grade === "caution" ? C.goldFill : C.muted;

  function path(points, close = false) {
    pen.beginPath();
    pen.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i++) {
      pen.lineTo(points[i][0], points[i][1]);
    }
    if (close) pen.closePath();
  }

  function stroke(color, width = .8) {
    if (!color) return;
    pen.strokeStyle = color;
    pen.lineWidth = width;
    pen.stroke();
  }

  function line(points, color = C.edge, width = .8) {
    path(points);
    stroke(color, width);
  }

  function poly(points, fill, edge, width = .8) {
    path(points, true);
    if (fill) {
      pen.fillStyle = fill;
      pen.fill();
    }
    stroke(edge, width);
  }

  function oval(x, y, rx, ry, fill, edge, width = .8, rotation = 0) {
    if (rx <= 0 || ry <= 0) return;
    pen.beginPath();
    pen.ellipse(x, y, rx, ry, rotation, 0, TAU);
    if (fill) {
      pen.fillStyle = fill;
      pen.fill();
    }
    stroke(edge, width);
  }

  function rect(x, y, w, h, fill, edge, width = .8) {
    if (fill) {
      pen.fillStyle = fill;
      pen.fillRect(x, y, w, h);
    }
    if (edge) {
      pen.strokeStyle = edge;
      pen.lineWidth = width;
      pen.strokeRect(x, y, w, h);
    }
  }

  function alpha(value, draw) {
    pen.save();
    pen.globalAlpha *= clamp(value);
    draw();
    pen.restore();
  }

  function plane(x, y, z, w, d, fill, edge, width = .8) {
    poly([
      P(x, y, z), P(x + w, y, z),
      P(x + w, y + d, z), P(x, y + d, z)
    ], fill, edge, width);
  }

  function box(x, y, z, w, d, h,
    face = C.wallB, side = C.wallA, lid = C.top,
    edge = C.edge, width = .8) {
    const a = P(x, y + d, z);
    const b = P(x + w, y + d, z);
    const c = P(x + w, y, z);

    poly([a, b, add(b, 0, -h), add(a, 0, -h)], face, edge, width);
    poly([b, c, add(c, 0, -h), add(b, 0, -h)], side, edge, width);
    plane(x, y, z + h, w, d, lid, edge, width);

    if (h >= 4 && w >= 6 && d >= 4) {
      alpha(.56, () => {
        line([
          P(x + .8, y + d, z + h - .9),
          P(x + w - .8, y + d, z + h - .9)
        ], C.light, .65);
        line([
          P(x + w - .7, y + d, z + .8),
          P(x + w - .7, y + d, z + h - 1)
        ], C.shadow, 1);
      });
    }
  }

  function metal(x, y, z, w, d, h) {
    box(x, y, z, w, d, h, C.metal, C.side, C.metalTop);
  }

  function shade(x, y, w, d, height = 0) {
    plane(x + 3, y + 3, height, w + 4, d + 3, C.shadow);
    plane(x + 1, y + 1, height, w + 1, d + 1, C.deep);
  }

  /* 벽의 그림을 정면 좌표로 그린 뒤 등각면에 붙인다. */
  function panel(x, y, z, left, draw) {
    const p = P(x, y, z);
    pen.save();
    pen.transform(1, left ? -B : A, 0, 1, p[0], p[1]);
    draw();
    pen.restore();
  }

  function sheetPlane(x, y, z, draw) {
    const p = P(x, y, z);
    pen.save();
    pen.transform(1, A, -1, B, p[0], p[1]);
    draw();
    pen.restore();
  }

  const fine = () => unit >= .62;
  const tiny = () => unit < .42;

  /* 고정된 앞쪽 가구도 화면과 같은 해상도로 한 번만 그린다. */
  function layer(key, x, y, w, h, draw) {
    const s = current;
    if (!s) return;

    if (!s.layers) s.layers = new Map();

    let canvas = s.layers.get(key);
    if (!canvas) {
      const sx = front.width / W;
      const sy = front.height / H;
      canvas = document.createElement("canvas");
      canvas.width = max(1, Math.ceil(w * sx));
      canvas.height = max(1, Math.ceil(h * sy));

      const saved = pen;
      const ctx = canvas.getContext("2d", { alpha: true });
      if (!ctx) {
        draw();
        return;
      }

      pen = ctx;
      try {
        pen.setTransform(
          canvas.width / w, 0, 0, canvas.height / h,
          -x * canvas.width / w, -y * canvas.height / h
        );
        pen.lineJoin = "round";
        pen.lineCap = "round";
        draw();
      } finally {
        pen = saved;
      }
      s.layers.set(key, canvas);
    }

    pen.drawImage(canvas, x, y, w, h);
  }

  function bolt(x, y, r = .75) {
    if (!fine()) return;
    oval(x, y, r, r, C.side);
    line([[x - r * .45, y], [x + r * .45, y]], C.top, .35);
  }

  function pull(x, y, w = 14) {
    rect(x - 1, y, 3, 3.8, C.side, C.edge, .45);
    rect(x + w - 2, y, 3, 3.8, C.side, C.edge, .45);
    line([[x, y + 2.8], [x + w, y + 2.8]], C.recess, 2.3);
    line([[x, y + 2.1], [x + w, y + 2.1]], C.metalTop, .8);
  }

  function pool(x, y, rx, ry, opacity) {
    const p = P(x, y);
    pen.save();
    pen.translate(...p);
    pen.scale(rx, ry);
    const light = pen.createRadialGradient(0, 0, 0, 0, 0, 1);
    light.addColorStop(0, C.light);
    light.addColorStop(1, "rgba(255,255,255,0)");
    pen.globalAlpha *= opacity;
    oval(0, 0, 1, 1, light);
    pen.restore();
  }

  function floorSurface(kind) {
    pen.save();
    path([P(0, 0), P(X, 0), P(X, Y), P(0, Y)], true);
    pen.clip();

    const carpet = kind === "list";
    const steel = kind === "case";
    const wood = kind === "request";
    const concrete = kind === "tags";

    if (wood) {
      alpha(.42, () => plane(0, 0, 0, X, Y, C.wood));
      const pitch = tiny() ? 28 : 17;

      for (let j = 0; j * pitch < Y; j++) {
        const y = j * pitch;
        line([P(0, y), P(X, y)], C.woodLine, .65);
        if (j % 3 === 1) {
          alpha(.13, () => plane(0, y, 0, X, pitch, C.stockSide));
        }

        for (let x = 23 + j % 3 * 32; x < X; x += 98) {
          line([P(x, y), P(x, y + pitch)], C.woodLine, .65);
          if (fine()) {
            alpha(.42, () => {
              line([P(x + 6, y + 5), P(x + 36, y + 5)],
                C.woodLine, .5);
              line([P(x + 17, y + 11), P(x + 47, y + 11)],
                C.woodLine, .5);
            });
          }
        }
      }
    } else {
      const nx = concrete ? 4 : steel ? 8 : 6;
      const ny = concrete ? 3 : steel ? 6 : 5;
      const dx = X / nx;
      const dy = Y / ny;

      for (let i = 0; i < nx; i++) {
        for (let j = 0; j < ny; j++) {
          const x = i * dx;
          const y = j * dy;
          if (carpet && (i + j) % 2) {
            alpha(.22, () => plane(x, y, 0, dx, dy, C.metalTop));
          }

          if (carpet && fine()) {
            alpha(.42, () => {
              for (let k = 1; k < 6; k++) {
                const u = k / 6;
                const pts = (i + j) % 2
                  ? [P(x + 3, y + dy * u), P(x + dx - 3, y + dy * u)]
                  : [P(x + dx * u, y + 3), P(x + dx * u, y + dy - 3)];
                line(pts, C.joint, .4);
              }
            });
          }

          if (steel && !tiny()) {
            for (const u of [3, dx - 3]) {
              for (const v of [3, dy - 3]) {
                oval(...P(x + u, y + v), .7, .42, C.side);
              }
            }
            if (j === 2 || j === 4 && i % 3 === 1) {
              alpha(.65, () => {
                for (let u = 7; u < dx - 5; u += 4) {
                  for (let v = 8; v < dy - 5; v += fine() ? 4 : 7) {
                    oval(...P(x + u, y + v), .8, .42, C.side);
                  }
                }
              });
            }
          }

          if (concrete && fine()) {
            alpha(.58, () => {
              for (let k = 0; k < 12; k++) {
                const u = (k * 31 + i * 7 + j * 11) % 67;
                const v = (k * 19 + i * 13 + j * 3) % 61;
                oval(...P(x + u, y + v), .7, .35, C.joint);
              }
            });
          }
        }
      }

      for (let i = 1; i < nx; i++) {
        const x = i * dx;
        line([P(x, 0), P(x, Y)], C.joint, steel ? .85 : .65);
        if (steel && fine()) {
          line([P(x + .9, 0), P(x + .9, Y)], C.top, .6);
        }
      }
      for (let j = 1; j < ny; j++) {
        const y = j * dy;
        line([P(0, y), P(X, y)], C.joint, steel ? .85 : .65);
        if (steel && fine()) {
          line([P(0, y + .9), P(X, y + .9)], C.top, .6);
        }
      }

      if (concrete) {
        alpha(.64, () => {
          line([P(16, 55), P(279, 55), P(279, 174), P(243, 174)],
            C.metal, 1.75);
          line([P(103, 103), P(103, 181), P(222, 181)],
            C.metal, 1.75);
          for (let x = 30; x < 270; x += 27) {
            line([P(x, 58), P(x + 9, 58)], C.top, 1.4);
          }
        });
      }

      if (kind === "requests") {
        for (let i = 1; i < nx; i += 2) {
          for (let j = 1; j < ny; j += 2) {
            const p = P(i * dx, j * dy);
            oval(...p, 1.35, .75, C.metal);
            oval(...p, .55, .32, C.top);
          }
        }
      }
    }

    pool(60, 121, 145, 57, C.dark ? .085 : .46);
    alpha(.75, () => {
      plane(0, 0, 0, X, 5, C.shadow);
      plane(0, 0, 0, 5, Y, C.shadow);
    });
    pen.restore();
  }

  function wallHardware(kind) {
    box(0, 0, 0, X, 2.5, 7, C.metalTop, C.metal, C.top,
      C.joint, .6);
    box(0, 0, 0, 2.5, Y, 7, C.metalTop, C.metal, C.top,
      C.joint, .6);

    const switchY = kind === "request" ? 196 : 185;
    panel(1.1, switchY, 42, true, () => {
      rect(1, 1, 11, 15, C.shadow);
      rect(0, 0, 11, 15, C.top, C.metal, .65);
      rect(2.5, 3, 6, 8, C.wallA, C.metal, .55);
      line([[3.5, 5], [7.5, 5]], C.top, .8);
      bolt(5.5, 13);
    });

    if (fine()) {
      panel(1, 108, 22, true, () => {
        rect(0, 0, 17, 10, C.top, C.metal, .6);
        for (const x of [4.5, 12.5]) {
          oval(x, 5, 3, 3, C.wallA, C.metal, .5);
          oval(x - 1, 5, .5, .8, C.edge);
          oval(x + 1, 5, .5, .8, C.edge);
        }
      });
    }

    const y = kind === "list" ? 151 : 148;
    panel(1, y + 3, 156, true, () => {
      rect(0, 2, 68, 10, C.shadow);
    });
    box(1, y - 59, 145, 6, 61, 7,
      C.metal, C.metalTop, C.top, C.metal, .65);
    panel(7, y + 2, 151, true, () => {
      rect(3, 1, 55, 4.7, C.light, C.metal, .5);
      for (const x of [1, 59]) {
        rect(x, 0, 1.5, 6, C.side);
      }
    });

    alpha(C.dark ? .08 : .12, () => {
      poly([P(6, y, 145), P(6, y - 58, 145),
        P(1, y - 80, 75), P(1, y + 20, 75)], C.light);
    });
  }

  function room() {
    const a = P(0, 0);
    const b = P(X, 0);
    const c = P(X, Y);
    const d = P(0, Y);

    poly([add(a, 0, 8), add(b, 3, 9), add(c, 2, 10), add(d, -1, 8)], C.shadow);
    box(0, 0, -7, X, Y, 7, C.metalTop, C.metal, C.floor);

    floorSurface(current.kind);

    poly([a, b, P(X, 0, WALL), P(0, 0, WALL)], C.wallB, C.edge);
    poly([a, d, P(0, Y, WALL), P(0, 0, WALL)], C.wallA, C.edge);

    plane(-5, -5, WALL, X + 5, 5, C.top, C.edge);
    plane(-5, 0, WALL, 5, Y, C.top, C.edge);

    poly([
      P(-5, Y, WALL), P(0, Y, WALL),
      P(0, Y, -7), P(-5, Y, -7)
    ], C.metalTop, C.edge);

    poly([
      P(X, -5, WALL), P(X, 0, WALL),
      P(X, 0, -7), P(X, -5, -7)
    ], C.metalTop, C.edge);

    for (let x = 48; x < X; x += 48) {
      line([P(x, 0, 8), P(x, 0, WALL - 4)], C.joint, .65);
    }
    for (let y = 50; y < Y; y += 50) {
      line([P(0, y, 8), P(0, y, WALL - 4)], C.joint, .65);
    }

    line([P(0, Y, 8), P(0, 0, 8), P(X, 0, 8)], C.edge, .85);
    line([P(0, Y, 5), P(0, 0, 5), P(X, 0, 5)], C.joint, 1.5);
    line([P(0, Y, 155), P(0, 0, 155), P(X, 0, 155)], C.joint, .8);
    wallHardware(current.kind);
    line([d, c, b], C.edge, 1);
  }

  function plant(x, y, scale = 1) {
    const p = P(x, y);
    pen.save();
    pen.translate(...p);
    pen.scale(scale, scale);

    oval(3, 1, 18, 6, C.shadow);
    poly([[-12, -19], [12, -19], [9, -2], [-9, -2]],
      C.wallB, C.edge);
    poly([[4, -19], [12, -19], [9, -2], [4, -2]], C.metalTop);
    oval(0, -19, 12, 4, C.top, C.edge);
    oval(0, -19, 9, 2.6, C.recess);

    const leaves = [
      [-14, -42, -6, C.leafDark],
      [12, -45, 6, C.leaf],
      [-2, -57, -4, C.leaf],
      [20, -32, 7, C.leafDark],
      [-19, -31, -5, C.leaf],
      [4, -46, 7, C.leafLight],
      [-8, -37, -7, C.leafLight]
    ];

    for (const [lx, ly, bend, color] of leaves) {
      pen.beginPath();
      pen.moveTo(0, -19);
      pen.quadraticCurveTo(lx * .6 + bend, ly + 5, lx, ly);
      pen.quadraticCurveTo(lx * .5 - bend, ly + 3, 0, -19);
      pen.fillStyle = color;
      pen.fill();
      line([[0, -19], [lx * .72, mix(-19, ly, .72)]], C.leafDark, .5);
    }
    pen.restore();
  }

  function desk(x, y, w, d, z = 43) {
    shade(x + 2, y + 2, w - 4, d - 4);
    for (const dx of [4, w - 9]) {
      for (const dy of [4, d - 9]) {
        const lx = x + dx;
        const ly = y + dy;
        plane(lx - 1, ly - 1, .1, 8, 8, C.deep);
        box(lx - .6, ly - .6, 0, 6.2, 6.2, 2.1,
          C.side, C.recess, C.metal);
        metal(lx, ly, 2, 5, 5, z - 7);
        line([P(lx + 1, ly + 5, 3), P(lx + 1, ly + 5, z - 7)],
          C.metalTop, .7);
        if (fine()) {
          box(lx - .5, ly - .5, z - 10, 6, 6, 4,
            C.metalTop, C.side, C.metalTop, C.edge, .55);
        }
      }
    }
    box(x + 3, y + 5, z - 14, w - 6, 4, 9,
      C.metalTop, C.metal, C.metalTop);
    box(x, y, z - 5, w, d, 5, C.wallB, C.metal, C.top);
    line([P(x + 1, y + d, z - 2), P(x + w - 1, y + d, z - 2)],
      C.joint, .7);
  }

  function paper(x, y, z, w = 30, d = 33, amount = 1) {
    sheetPlane(x, y, z, () => {
      rect(2, 2, w, d, C.shadow);
      rect(0, 0, w, d, C.top, C.edge, .8);
      rect(4, 5, w * .37, 1.5, C.muted);
      const n = clamp(amount) * 4;
      for (let i = 0; i < 4; i++) {
        const part = clamp(n - i);
        if (!part) continue;
        const length = (w - 8) * (i === 3 ? .66 : 1);
        line([[4, 11 + i * 4], [4 + length * part, 11 + i * 4]],
          C.line2, 1);
      }
    });
  }

  function stampTool(x, y, z) {
    shade(x - 5, y - 4, 11, 8, z);
    box(x - 6, y - 4, z, 12, 8, 2.5,
      C.side, C.recess, C.metalTop);
    const p = P(x, y, z + 2.5);
    line([p, add(p, 0, -7)], C.recess, 3.6);
    oval(p[0], p[1] - 8, 5, 3, C.metal, C.edge);
    oval(p[0] - .8, p[1] - 9, 3.3, 1.2, C.metalTop);
  }

  function deskLamp(x, y, z, direction = -1) {
    const p = P(x, y, z);
    const elbow = add(p, -4 * direction, -19);
    const head = add(p, 13 * direction, -32);
    oval(p[0] + 1, p[1] + 1, 9, 4, C.shadow);
    oval(...p, 8, 3.2, C.metal, C.edge);
    oval(p[0], p[1] - 1, 6.5, 2.2, C.metalTop, C.edge, .5);

    for (const offset of [-1.2, 1.2]) {
      line([add(p, offset, -2), add(elbow, offset, 0),
        add(head, offset, 0)], C.edge, 1.1);
    }
    for (const joint of [elbow, head]) {
      oval(...joint, 2, 2, C.metalTop, C.edge, .7);
    }
    poly([add(head, -3, -1), add(head, 3, -1),
      add(head, 9, 7), add(head, -9, 7)],
      C.metal, C.edge, .8);
    oval(head[0], head[1] + 7, 9, 2.8, C.light, C.edge, .6);

    alpha(C.dark ? .09 : .13, () => {
      poly([add(head, -7, 8), add(head, 7, 8),
        add(p, 24 * direction, 3), add(p, -3 * direction, -3)], C.light);
    });
  }

  /* 의자 앉는 곳과 등받이를 나눠 몸통 앞뒤의 가림을 맞춘다. */
  function officeChair(at, backrest = false, facingBack = true) {
    pen.save();
    pen.translate(...at);
    pen.scale(person, person);

    const side = facingBack ? -1 : 1;
    layer("chair-" + side + "-" + backrest, -32, -58, 64, 72, () => {
      if (!backrest) {
        oval(1, 2, 23, 7, C.shadow);
        const hub = [0, -5];
        for (let i = 0; i < 5; i++) {
          const a = TAU * i / 5 + .45;
          const p = [cos(a) * 17, sin(a) * 7 - 2];
          line([hub, p], C.recess, 2.5);
          line([add(hub, 0, -.6), add(p, 0, -.6)], C.metal, .9);
          oval(p[0], p[1] + 1.4, 2.7, 2.5, C.rubber, C.edge, .5);
          oval(p[0] + .4, p[1] + 1.2, .9, .9, C.metal);
        }
        const drop = facingBack ? 5.5 : 0;
        line([[0, -5], [0, -19 + drop]], C.recess, 5.6);
        line([[-1, -7], [-1, -17 + drop]], C.metalTop, 1.2);
        pen.translate(0, drop);
        oval(0, -18, 16.8, 6.9, C.side, C.edge);
        oval(0, -21, 17.2, 7.1, C.metalTop, C.edge);
        oval(0, -22, 15.2, 5.8, C.metal, C.side, .6);
        line([[10, -16], [16, -14]], C.recess, 1.4);
        oval(16, -14, 2, 1.3, C.side);
      } else {
        const x = side * 10;
        const y = facingBack ? -10.5 : -25;
        line([[x * .6, y], [x, y - 17]], C.recess, 3.5);
        pen.save();
        pen.translate(x, y - 20);
        pen.rotate(side * -.1);
        pen.beginPath();
        pen.roundRect(-12.5, -10.5, 25, 20, 5.5);
        pen.fillStyle = C.side;
        pen.fill();
        stroke(C.edge, .8);
        pen.beginPath();
        pen.roundRect(-11.5, -11.5, 23, 18.5, 5);
        pen.fillStyle = C.metal;
        pen.fill();
        stroke(C.edge, .65);
        line([[-8, -8.5], [8, -8.5]], C.metalTop, .9);
        if (fine()) {
          for (let i = -6; i <= 6; i += 3) {
            line([[i, -5], [i, 3]], C.side, .5);
          }
        }
        pen.restore();
      }
    });
    pen.restore();
  }

  function angleMix(a, b, u) {
    return a + atan2(sin(b - a), cos(b - a)) * u;
  }

  const straight = (a, b) => u => lerp(a, b, u);

  function standing(pos, angle, u = 0) {
    return { pos, at: P(...pos), angle, u, bounce: 0, feet: null };
  }

  function footOffset(angle, side) {
    return [side * 6.2 * cos(angle), -.49 * side * 6.2 * sin(angle)];
  }

  /* 회전할 때도 한쪽 발씩 떼어 디딘다. */
  function pivot(pos, a, b, u, routeU) {
    const angle = angleMix(a, b, smooth(u));
    const pose = standing(pos, angle, routeU);
    const amount = min(1, abs(atan2(sin(b - a), cos(b - a))) / 1.2);
    pose.feet = [-1, 1].map((side, i) => {
      const q = clamp(u * 2 - i);
      const yaw = angleMix(a, b, smooth(q));
      const [x, y] = footOffset(yaw, side);
      return { side, x, y, yaw, lift: sin(PI * q) * 3.2 * amount };
    });
    pose.bounce = -.65 * abs(sin(TAU * u)) * amount;
    return pose;
  }

  /*
   * 바닥에 투영된 경로의 실제 길이로 보폭을 정한다.
   * 지지하는 발의 위치는 다음 착지까지 같은 바닥 좌표를 유지한다.
   */
  function walk(t, start, end, route, from, to) {
    const first = route(0);
    const last = route(1);
    if (t <= start) return standing(first, from, 0);
    if (t >= end) return standing(last, to, 1);

    const count = 16;
    const points = [];
    const distances = [0];
    let length = 0;

    for (let i = 0; i <= count; i++) {
      const p = P(...route(i / count));
      points.push(p);
      if (i) {
        const prev = points[i - 1];
        length += hypot(p[0] - prev[0], (p[1] - prev[1]) / .49);
        distances.push(length);
      }
    }

    if (length < .4) {
      const u = clamp((t - start) / (end - start));
      return pivot(first, from, to, u, u);
    }

    function routeAt(d) {
      d = clamp(d, 0, length);
      let i = 1;
      while (i < count && distances[i] < d) i++;
      const part = (d - distances[i - 1]) /
        max(.0001, distances[i] - distances[i - 1]);
      return (i - 1 + part) / count;
    }

    function heading(d) {
      const a = P(...route(routeAt(d - 2.2)));
      const b = P(...route(routeAt(d + 2.2)));
      return atan2(b[0] - a[0], (b[1] - a[1]) / .49);
    }

    const startAngle = heading(0);
    const endAngle = heading(length);
    const turnTime = min(.32, (end - start) * .18);

    if (t < start + turnTime) {
      return pivot(first, from, startAngle, (t - start) / turnTime, 0);
    }
    if (t > end - turnTime) {
      return pivot(last, endAngle, to, (t - end + turnTime) / turnTime, 1);
    }

    const steps = max(2, Math.round(length / (16.8 * person)) + 1);
    const raw = clamp((t - start - turnTime) / (end - start - turnTime * 2));
    const progress = mix(raw, smooth(raw), .22) * steps;
    const k = min(steps - 1, Math.floor(progress));
    const q = progress - k;

    const distance = n => clamp(n / (steps - 1)) * length;
    const previous = distance(k - 1);
    const planted = distance(k);
    const next = distance(k + 1);
    const center = mix((previous + planted) * .5, (planted + next) * .5, q);
    const u = routeAt(center);
    const pose = standing(route(u), heading(center), u);
    const swingSide = k % 2 ? 1 : -1;

    function anchor(d, side) {
      const p = P(...route(routeAt(d)));
      const yaw = heading(d);
      const offset = footOffset(yaw, side);
      return {
        x: (p[0] - pose.at[0]) / person + offset[0],
        y: (p[1] - pose.at[1]) / person + offset[1],
        yaw
      };
    }

    pose.feet = [-1, 1].map(side => {
      if (side !== swingSide) {
        return { side, ...anchor(planted, side), lift: 0 };
      }

      const a = anchor(previous, side);
      const b = anchor(next, side);
      const f = smooth(q);
      const size = min(1, (next - previous) / (20 * person));
      return {
        side,
        x: mix(a.x, b.x, f),
        y: mix(a.y, b.y, f),
        yaw: angleMix(a.yaw, b.yaw, f),
        lift: sin(PI * q) * 5.1 * size
      };
    });

    pose.bounce = -1.65 * sin(PI * q) *
      min(1, length / (14 * person));
    return pose;
  }

  function roundTrip(t, a, b, c, d, route, home, destination) {
    if (t <= b) return walk(t, a, b, route, home, destination);
    if (t < c) return standing(route(1), destination, 1);
    const pose = walk(t, c, d, u => route(1 - u), destination, home);
    pose.u = 1 - pose.u;
    return pose;
  }

  /* 머리와 모자, 얼굴은 도시 경비원의 비례를 유지한다. */
  function guard(pose, time, options = {}) {
    const { at, angle } = pose;
    const g = person;
    const forward = sin(angle);
    const toward = cos(angle);
    const look = angle + (options.turn || 0);
    const face = sin(look);
    const near = cos(look);
    const sit = clamp(options.sit || 0);
    const lift = options.lift || 0;
    const lean = options.lean || 0;
    const breath = still() ? 0 : sin(time * 1.9) * .34;
    const bob = breath + pose.bounce * (1 - sit) + sit * 3.7;
    const hx = lean * 4 + face * 1.3;
    const hy = -63.5 + bob - lift * 1.7;
    const blink = still() ? 0 :
      max(0, 1 - abs((time % 4.13) - 3.18) / .095);

    const local = p => [(p[0] - at[0]) / g, (p[1] - at[1]) / g];
    const axis = (side, ahead, height) => [
      side * toward + ahead * forward,
      -height + .49 * (ahead * toward - side * forward)
    ];

    const feet = (pose.feet || [-1, 1].map(side => {
      const [x, y] = footOffset(angle, side);
      return { side, x, y, yaw: angle, lift: 0 };
    })).map(f => {
      const seated = axis(f.side * (options.seatDepth ? 6.2 : 6.5),
        options.seatDepth || 12, 0);
      return {
        ...f,
        x: mix(f.x, seated[0], sit),
        y: mix(f.y, seated[1], sit),
        lift: f.lift * (1 - sit)
      };
    });

    function strideOf(side) {
      const f = feet.find(item => item.side === side);
      const offset = footOffset(angle, side);
      return clamp(
        (f.x - offset[0]) * forward +
        (f.y - offset[1]) / .49 * toward, -11, 11
      ) * (1 - sit);
    }

    function leg(f) {
      const side = f.side;
      const hip = add(axis(side * 6.1, 0, 25), lean * 1.2, bob);
      const ankle = [f.x, f.y - 6 - f.lift];
      const knee = lerp(hip, ankle, .53);
      const bend = 1.6 + f.lift * .58 + sit * 7.4;
      knee[0] += forward * bend;
      knee[1] += toward * bend * .49 - sit * 2.7;

      if (options.seatDepth && sit) {
        const bent = axis(side * 6.2, options.seatDepth - 1.5, 21.3);
        knee[0] = mix(knee[0], bent[0], sit);
        knee[1] = mix(knee[1], bent[1], sit);
      }

      pen.save();
      pen.lineJoin = "round";
      pen.lineCap = "round";

      line([hip, knee, ankle], C.trim, 11.7);
      line([hip, knee, ankle], C.coat, 10.2);
      line([add(hip, -2.4, 1), add(knee, -2.3, 0),
        add(ankle, -2.1, -1)], C.coatLight, 1.05);

      const cuff = lerp(knee, ankle, .78);
      line([add(cuff, -4.4, 0), add(cuff, 4.4, 0)], C.trim, 2.3);
      line([add(cuff, -4, -.8), add(cuff, 4, -.8)], C.coatLight, .8);

      const fx = sin(f.yaw);
      const fy = cos(f.yaw);
      const toeX = f.x + fx * 2.8;
      const toeY = f.y - f.lift + fy * 1.35;
      const width = 5.45 + abs(fx) * 2.5;
      const depth = 2.35 + abs(fy) * .85;
      const rotation = fx * fy * .2;

      oval(toeX, toeY - 1.25, width + .35, depth,
        C.trim, C.trim, .55, rotation);
      oval(toeX, toeY - 3.1, width, depth + 1.15,
        C.boot, C.trim, .65, rotation);
      oval(toeX + fx * 1.9, toeY - 3.35, width * .69, depth * .83,
        C.boot, null, .5, rotation);

      line([[toeX - width * .62, toeY - .35],
        [toeX + width * .62, toeY - .35]], C.coatLight, .65);
      line([[toeX - width * .35 + fx, toeY - 5.1],
        [toeX + width * .24 + fx, toeY - 5.45]], C.coatLight, .8);
      pen.restore();
    }

    function sleeve(a, hand, elbowOffset = 0) {
      const elbow = [
        mix(a[0], hand[0], .46) + elbowOffset,
        mix(a[1], hand[1], .46) + 3.1
      ];
      pen.save();
      pen.lineCap = "round";
      pen.lineJoin = "round";
      line([a, elbow, hand], C.trim, 8.8);
      line([a, elbow, hand], C.coat, 7.45);
      oval(hand[0], hand[1], 4.1, 4.1, C.skin, C.skinSide, .55);
      pen.restore();
    }

    function relaxedHand(side) {
      const swing = -strideOf(side) * .88;
      const p = axis(side * 14.1, 3.2 + swing + sit * 6,
        27.3 + abs(swing) * .18 + sit * 4);
      return add(p, lean * 2.1, bob * .72);
    }

    function visor() {
      const x = hx + face * 12;
      const y = hy - 5.9 + near * 4.2 + lift * 1.3;
      oval(x, y, 16.2 - abs(face) * 4.2, 3.9,
        C.trim, C.trim, .6, face * .09);
    }

    function head() {
      if (near < -.07) visor();

      oval(hx, hy, 19.4, 16.7, C.skinSide, C.trim, .55);
      oval(hx - .9, hy - .8, 18.7, 15.9, C.skin);

      if (near > -.2) {
        pen.save();
        pen.beginPath();
        pen.ellipse(hx, hy, 19, 16.4, 0, 0, TAU);
        pen.clip();

        for (const side of [-1, 1]) {
          const visible = near + side * face * -.33;
          if (visible < -.05) continue;
          const x = hx + 15.3 * face + side * 5.3 * near;
          const y = hy + 4.1 + 2.2 * near - lift * 3;
          oval(x, y, 1.37, max(.18, 2.62 * (1 - blink)), C.eye);
          line([[x - 2, y - 5.4 + side * .5],
            [x + 2, y - 5.4 - side * .5]], C.eye, 1.28);
        }
        pen.restore();
      }

      const brim = hy - 7.2 + lift * 1.1;
      pen.beginPath();
      pen.moveTo(hx - 19.8, brim);
      pen.lineTo(hx - 21.6, brim - 8.2);
      pen.bezierCurveTo(hx - 23, brim - 19.4, hx - 11, brim - 21.5, hx, brim - 21.5);
      pen.bezierCurveTo(hx + 13, brim - 21.5, hx + 22, brim - 17.8, hx + 21.6, brim - 9.2);
      pen.lineTo(hx + 19.8, brim);
      pen.bezierCurveTo(hx + 13, brim + 6.4, hx - 13, brim + 6.4, hx - 19.8, brim);
      pen.fillStyle = C.coat;
      pen.fill();
      stroke(C.trim, .7);

      oval(hx, brim - 13.2, 20.6, 8.4, C.coatLight);
      oval(hx, brim - 12.2, 20.2, 7.8, C.coat);

      pen.beginPath();
      pen.moveTo(hx - 20.4, brim - 3.1);
      pen.quadraticCurveTo(hx, brim + 5.1, hx + 20.4, brim - 3.1);
      pen.lineTo(hx + 19.8, brim + .6);
      pen.quadraticCurveTo(hx, brim + 9.1, hx - 19.8, brim + .6);
      pen.closePath();
      pen.fillStyle = C.trim;
      pen.fill();

      if (near >= -.07) visor();

      if (near > .02) {
        const bx = hx + face * 17.4;
        const by = brim - 6.4 + near * 2.2;
        pen.save();
        pen.translate(bx, by);
        pen.scale(max(.28, near), 1);
        oval(0, 0, 4.45, 4.45, C.badge);
        pen.rotate(-PI / 4);
        oval(-1.35, 0, 1.15, 1.15, null, C.eye, .62);
        line([[-.1, 0], [2.7, 0], [2.7, 1.4]], C.eye, .8);
        line([[1.3, 0], [1.3, 1]], C.eye, .7);
        pen.restore();
      }
    }

    pen.save();
    pen.translate(...at);
    pen.scale(g, g);
    pen.lineJoin = "round";

    oval(2, 1, 18, 5.7, C.shadow);
    for (const f of feet) {
      alpha(1 - f.lift * .13, () => {
        oval(f.x + sin(f.yaw) * 2, f.y + .5,
          6.5 + abs(sin(f.yaw)) * 1.5, 2.7, C.deep);
      });
    }

    const farSide = options.nearSide != null
      ? -options.nearSide : forward >= 0 ? 1 : -1;
    const nearSide = -farSide;
    const ordered = feet.slice().sort((a, b) => a.y - b.y);
    for (const f of ordered) leg(f);

    const shoulder = side => {
      const p = axis(side * 12, 0, 43);
      return add(p, lean * 2.5, bob);
    };
    const farGrip = relaxedHand(farSide);
    const farHand = options.farHand
      ? lerp(farGrip, local(options.farHand), options.farReach ?? 1)
      : farGrip;

    sleeve(shoulder(farSide), farHand, -forward * 1.7);

    pen.save();
    pen.translate(lean * 2.5, bob);
    pen.beginPath();
    pen.moveTo(-13.2, -25);
    pen.bezierCurveTo(-14, -32, -13, -44, -8, -48);
    pen.quadraticCurveTo(0, -52, 8, -48);
    pen.bezierCurveTo(13, -44, 14, -32, 13.2, -25);
    pen.quadraticCurveTo(0, -18, -13.2, -25);
    pen.fillStyle = C.coat;
    pen.fill();
    stroke(C.trim, .75);

    pen.beginPath();
    pen.moveTo(-13, -31);
    pen.quadraticCurveTo(0, -26, 13, -31);
    pen.lineTo(13, -28);
    pen.quadraticCurveTo(0, -23, -13, -28);
    pen.fillStyle = C.trim;
    pen.fill();

    if (toward > .05) {
      const tx = forward * 9;
      oval(tx, -42, 2.4, 2.2, C.badge);
      poly([[tx - 1.2, -40], [tx + 1.2, -40],
        [tx + 2.7, -34], [tx, -31.8], [tx - 2.7, -34]], C.badge);
    }
    pen.restore();

    const grip = relaxedHand(nearSide);
    const hand = options.hand
      ? lerp(grip, local(options.hand), options.reach ?? 1)
      : grip;
    const shoulderPoint = shoulder(nearSide);

    if (!options.deferHand) {
      sleeve(shoulderPoint, hand, options.elbow || 0);
    }

    pen.save();
    pen.translate(hx, hy + 13);
    pen.rotate(options.tilt || 0);
    pen.translate(-hx, -hy - 13);
    head();
    pen.restore();
    pen.restore();

    /* 책상이나 소포에 가려지는 팔은 해당 물건 다음에 그린다. */
    return () => {
      pen.save();
      pen.translate(...at);
      pen.scale(g, g);
      sleeve(shoulderPoint, hand, options.elbow || 0);
      pen.restore();
    };
  }

  function torch(from, to) {
    const angle = atan2(to[1] - from[1], to[0] - from[0]);
    pen.save();
    pen.translate(...from);
    pen.rotate(angle);
    const s = person;
    pen.scale(s, s);
    rect(-5, -3.2, 14, 6.4, C.trim);
    poly([[7, -3], [13, -5], [15, -5], [15, 5], [13, 5], [7, 3]],
      C.coat, C.trim, .7);
    rect(14.2, -4.1, 1.7, 8.2, C.beam);
    pen.restore();
  }

  function lightCone(from, to, radius, opacity) {
    const angle = atan2(to[1] - from[1], to[0] - from[0]);
    const dx = -sin(angle);
    const dy = cos(angle);
    const head = add(from, cos(angle) * 15 * person, sin(angle) * 15 * person);

    const beam = pen.createLinearGradient(head[0], head[1], to[0], to[1]);
    beam.addColorStop(0, C.beam);
    beam.addColorStop(.72, C.beam);
    beam.addColorStop(1, C.beam);

    alpha(opacity, () => {
      poly([
        add(head, dx * 3.1, dy * 3.1),
        add(to, dx * radius, dy * radius),
        add(to, -dx * radius, -dy * radius),
        add(head, -dx * 3.1, -dy * 3.1)
      ], beam);
    });

    alpha(opacity * .32, () => {
      poly([
        add(head, dx * 2.2, dy * 2.2),
        add(to, dx * radius * .55, dy * radius * .55),
        add(to, -dx * radius * .55, -dy * radius * .55),
        add(head, -dx * 2.2, -dy * 2.2)
      ], C.beam);
    });
  }

  /** 모니터의 그래프. 하루 비용을 받으면 선으로, 아니면 평소와 최근 7일을 막대 두 개로 그린다 */
  function chart(c, width, height, selected, reveal = 1) {
    const color = gradeColor(c.grade);
    const weight = selected ? 2.4 : 1.8;

    pen.save();
    rect(0, 0, width, height, selected ? C.screenOn : C.screen);
    for (let j = 1; j < 4; j++) {
      line([[0, j * height / 4], [width, j * height / 4]], C.joint, .6);
    }
    for (let j = 1; j < 5; j++) {
      line([[j * width / 5, 0], [j * width / 5, height]], C.joint, .5);
    }
    pen.beginPath();
    pen.rect(0, 0, width * clamp(reveal), height);
    pen.clip();

    const days = c.days || [];
    if (days.length > 1) {
      const low = min(...days), high = max(...days);
      line(days.map((value, i) => [
        5 + i * (width - 10) / (days.length - 1),
        high === low ? height * .7 : height - 7 - (value - low) / (high - low) * (height - 14)
      ]), color, weight);
    } else {
      const most = max(c.usual, c.recent, 1);
      const tall = height - 9;
      const [was, now] = [c.usual / most * tall, c.recent / most * tall];
      rect(width * .2, height - was, width * .22, was, C.metal);
      rect(width * .58, height - now, width * .22, now, color);
    }
    pen.restore();
  }

  /* 1. 관제실 */
  function monitors() {
    return current.items.slice(0, 5).map((c, i) => ({
      id: c.id,
      c,
      left: i < 2,
      far: i === 3,
      x: i < 2 ? 5 : 11 + (i - 2) * 93,
      y: i < 2 ? 191 - i * 94 : 5,
      z: 137,
      w: i < 2 ? 82 : 84,
      h: 56
    }));
  }

  function monitor(m, selected) {
    const { x, y, z, w, h, left, c } = m;

    panel(left ? 1 : x, left ? y : 1, z, left, () => {
      rect(3, 4, w, h, C.shadow);
      rect(w / 2 - 8, h - 3, 16, 11, C.metal, C.edge, .65);
      rect(w / 2 - 3, h + 3, 6, 8, C.side, C.edge, .55);
      line([[w / 2, h + 9], [w / 2, h + 17],
        [w / 2 + 5, h + 20], [w / 2 + 5, h + 27]],
        C.side, 1.1);
      if (!tiny()) {
        line([[w / 2 + 3, h + 10], [w / 2 + 4, h + 15],
          [w / 2 + 9, h + 18], [w / 2 + 9, h + 27]],
          C.metal, .7);
        rect(w / 2 + 2, h + 25, 10, 3, C.metalTop, C.metal, .5);
      }
    });

    if (left) {
      box(1, y - w, z - h, 4, w, h, C.side, C.recess, C.metalTop);
    } else {
      box(x, 1, z - h, w, 4, h, C.recess, C.side, C.metalTop);
    }

    panel(x, y, z, left, () => {
      rect(0, 0, w, h, selected ? C.recess : C.metal, C.edge,
        selected ? 1.3 : .8);
      rect(3, 3, w - 6, h - 9, C.screen, C.recess, .65);
      pen.save();
      pen.translate(4, 4);
      chart(c, w - 8, h - 11, selected, selected ? 0 : 1);
      pen.restore();

      const color = gradeColor(c.grade);
      line([[5, h - 3], [selected ? 23 : 12, h - 3]], color, 2);
      oval(w - 6, h - 3, 1.2, 1.2, selected ? C.top : C.side);
      line([[3, 1.5], [w - 3, 1.5]], C.metalTop, .7);
      bolt(1.7, 2);
      bolt(w - 1.7, 2);
      bolt(1.7, h - 2);
      bolt(w - 1.7, h - 2);
      if (selected) rect(-1.4, -1.4, w + 2.8, h + 2.8, null, C.ink, 1);
    });
  }

  function consoleDesk() {
    layer("console", 130, 142, 286, 220, drawConsoleDesk);
  }

  function drawConsoleDesk() {
    desk(51, 60, 185, 55, 43);

    shade(198, 73, 29, 34);
    box(198, 73, 4, 29, 34, 34,
      C.wallA, C.metal, C.metalTop);
    panel(198, 107, 38, false, () => {
      for (let i = 0; i < 2; i++) {
        const y = 2 + i * 16;
        rect(2, y, 25, 14, C.wallB, C.metal, .65);
        pull(10, y + 3, 9);
      }
    });

    box(81, 64, 43, 131, 17, 6, C.metalTop, C.metal, C.wallB);
    sheetPlane(84, 66, 49.3, () => {
      for (let group = 0; group < 5; group++) {
        const x = group * 25;
        rect(x, 0, 22, 11, C.wallA, C.edge, .55);
        for (let i = 0; i < 4; i++) {
          rect(x + 2 + i * 4.8, 3, 3.2, 5, C.metal, C.edge, .4);
        }
      }
    });

    /* 전화기와 수화기 */
    shade(56, 66, 18, 23, 43);
    box(56, 66, 43, 18, 23, 4,
      C.metalTop, C.side, C.wallA);
    sheetPlane(56, 66, 47.2, () => {
      rect(6, 3, 10, 5, C.screen, C.metal, .5);
      if (!tiny()) {
        for (let r = 0; r < 3; r++) {
          for (let j = 0; j < 3; j++) {
            rect(7 + j * 3, 10 + r * 3, 1.8, 1.7, C.side);
          }
        }
      }
      line([[3, 4], [2, 10], [3, 19]], C.recess, 3.7);
      oval(3, 4, 3, 3, C.side, C.edge, .5);
      oval(3, 19, 3, 3, C.side, C.edge, .5);
    });

    const mug = P(65, 102, 43);
    oval(mug[0] + 1, mug[1] + 1, 8, 3.1, C.shadow);
    oval(mug[0] + 5.6, mug[1] - 5, 3.8, 4.1, null, C.edge, 1.2);
    rect(mug[0] - 5, mug[1] - 10, 10, 10, C.stockTop, C.edge, .7);
    oval(...mug, 5, 1.8, C.stock, C.edge, .6);
    oval(mug[0], mug[1] - 10, 5, 2.2, C.top, C.edge, .65);
    oval(mug[0], mug[1] - 10, 3.7, 1.4, C.stockSide);

    deskLamp(227, 70, 43);

    metal(79, 89, 43, 129, 19, 2.2);
    sheetPlane(82, 91, 45.4, () => {
      for (let row = 0; row < 3; row++) {
        for (let k = 0; k < 15; k++) {
          rect(k * 8.1 + (row % 2) * 1.3, row * 4.9,
            6.5, 3.6, C.top, C.edge, .42);
        }
      }
    });

    sheetPlane(215, 91, 43.5, () => {
      rect(0, 0, 12, 15, C.wallA, C.edge, .55);
      oval(6, 7, 3.7, 5, C.top, C.edge, .7);
    });
  }

  function controlStatic(s) {
    for (const m of monitors()) monitor(m, m.id === s.pick);
    plant(24, 171, .91);

    if (!tiny()) {
      line([P(2, 190, 52), P(2, 12, 52), P(280, 2, 52)],
        C.metal, 1.4);
      line([P(2, 190, 53.2), P(2, 12, 53.2), P(280, 2, 53.2)],
        C.top, .6);
    }
  }

  /* 의자를 비켜 책상 앞쪽과 왼쪽 통로를 잇는다. */
  const chairX = 126;
  const chairY = 132;
  const seatDepth = 20;
  const chairClearance = () => 36 * person;

  function consoleRoute(r) {
    if (r >= 44) {
      const gap = chairClearance();
      const around = 1 - smooth(abs(r - chairX) / gap);
      return [r, chairY + gap * around];
    }
    if (r <= 8) return [26, 121 + r - 8];

    const u = (44 - r) / 36;
    return [
      26 + 18 * (1 - u) * (1 - u),
      chairY - (chairY - 121) * u * u
    ];
  }

  function controlLive(s, t) {
    const list = monitors();
    const m = list.find(item => item.id === s.pick) || list[0];
    if (!m) {
      consoleDesk();
      return;
    }

    const age = still() ? t : max(0, t - s.started);
    const p = age % 10.8;
    const center = m.x + m.w / 2;
    const home = chairX + chairClearance();
    const stop = m.left
      ? (m.y > 120 ? 59 : 8 + m.y - m.w / 2 - 121)
      : m.far ? home + 28 : center;

    const initial = !still() && age < 2.8 && s.previous;
    const start = initial ? initial[0] : home;
    const seated = initial ? initial[2] : 1;
    const look = pulse(p, 2.2, 3.05, 4.95, 5.8);
    const work = (initial ? initial[3] : 1) * (1 - between(p, 0, .2)) +
      between(p, 8.48, 8.83);
    const sit = seated * (1 - between(p, .32, .8)) +
      between(p, 7.76, 8.22);

    const screen = P(
      m.x + (m.left ? 0 : m.w / 2),
      m.y - (m.left ? m.w / 2 : 0)
    );
    const stopPoint = P(...consoleRoute(stop));
    const glance = atan2(screen[0] - stopPoint[0],
      (screen[1] - stopPoint[1]) / .49);

    const deskAngle = 2.14;
    const exitAngle = atan2(1, A / .49);
    const firstAngle = initial ? initial[1] : deskAngle;
    const seatX = home - seatDepth * sin(exitAngle) * person;

    let pose;
    let r;
    if (p <= 5.15) {
      const from = seated
        ? angleMix(firstAngle, exitAngle, between(p, .08, .32))
        : firstAngle;
      pose = walk(p, seated ? .8 : 0, 2.8,
        u => consoleRoute(mix(start, stop, u)), from, glance);
      r = mix(start, stop, pose.u);
    } else {
      pose = walk(p, 5.15, 7.75,
        u => consoleRoute(mix(stop, home, u)), glance, exitAngle);
      r = mix(stop, home, pose.u);
      if (p >= 7.75) {
        pose.angle = angleMix(exitAngle, deskAngle, between(p, 8.22, 8.48));
      }
    }

    /* 발을 바닥에 둔 채 골반을 좌판 중심으로 옮긴다. */
    if (sit > 0) {
      pose = standing([mix(home, seatX, sit), chairY], pose.angle);
      r = home;
    }

    const { angle } = pose;
    s.pose = [r, angle, sit, work];

    /* 선택 직후 선의 시작을 보여 주고 한 번만 그린다. */
    const reveal = still() ? 1 : mix(.12, 1, between(age, 0, 1));
    panel(m.x, m.y, m.z, m.left, () => {
      pen.save();
      pen.translate(4, 4);
      chart(m.c, m.w - 8, m.h - 11, true, reveal);
      pen.restore();
    });

    const keyX = seatX - 2;
    const beat = t * 14.5;
    const hand = P(
      keyX + 5 + sin(t * 3.2) * 3,
      105, 46 + max(0, sin(beat)) * 3.1
    );
    const farHand = P(
      keyX - 8 + cos(t * 3.1) * 2.5,
      102, 46 + max(0, -sin(beat)) * 2.9
    );

    const behind = r < 40;
    const chair = P(mix(chairX, seatX, sit), chairY);
    const backInFront = sit > .4;

    if (!behind) consoleDesk();
    officeChair(chair);
    if (!backInFront) officeChair(chair, true);

    guard(pose, t, {
      hand,
      farHand,
      reach: work,
      farReach: work,
      sit,
      seatDepth,
      lift: -.25 + look * 2.15 - work * .85,
      lean: work * .65,
      tilt: look * (m.left ? -.105 : .085) + work * .035 * sin(beat),
      turn: atan2(sin(glance - angle), cos(glance - angle)) * look * .4 +
        .07 * look * sin(t * 2),
      elbow: 2
    });

    if (backInFront) officeChair(chair, true);
    if (behind) consoleDesk();
  }

  /* 2. 서버실. 아래 6칸씩 24대, 위 4 + 4 + 4 + 5칸 17대. */
  const racks = [0, 1, 2, 3].map(i => ({
    x: 13 + i * 67,
    y: 12,
    w: 57,
    d: 42,
    extra: i === 3 ? 5 : 4
  }));

  function serverSlots() {
    const slots = [];

    racks.forEach((rack, index) => {
      const count = 6 + rack.extra;
      for (let i = 0; i < count; i++) {
        slots.push({
          rack: index,
          x: rack.x + 4,
          y: rack.y + rack.d,
          z: 10 + i * 10.8 + (i >= 6 ? 2.5 : 0),
          w: rack.w - 8,
          h: 8.5,
          extra: i >= 6
        });
      }
    });
    return slots;
  }

  const slots = serverSlots();

  function drawSlot(slot, increased) {
    const { x, y, z, w, h } = slot;
    const red = increased && slot.extra;
    // 늘어난 서버는 건의 등급과 같은 색으로 칠한다
    const [fill, deep, wash] = current.grade === "warning"
      ? [C.redFill, C.red, C.redWash] : [C.goldFill, C.gold, C.goldWash];

    panel(x, y, z + h, false, () => {
      rect(0, 0, w, h, red ? fill : C.metalTop,
        red ? deep : C.edge, .7);

      const detail = red ? wash : C.side;
      const aperture = red ? deep : C.recess;

      alpha(.65, () => {
        line([[1, 1], [w - 1, 1]], red ? wash : C.top, .65);
        line([[1, h - .7], [w - 1, h - .7]], aperture, .6);
      });

      rect(2.1, 1.7, 2, h - 3.4, aperture);
      rect(w - 3.9, 1.7, 1.8, h - 3.4, aperture);

      if (tiny()) {
        for (let i = 0; i < 5; i++) {
          rect(6 + i * 4, 2.5, 1.4, h - 5, detail);
        }
      } else {
        for (let i = 0; i < 9; i++) {
          for (const row of [2.9, 5.5]) {
            oval(6.7 + i * 2.55, row, .75, .72, detail);
          }
        }
      }

      rect(30, 2.1, 7.4, 4.3, aperture, null);
      rect(31, 2.8, 5.3, .65, detail);
      oval(w - 8.5, h / 2, .92, .92, C.led);
      if (fine()) oval(w - 6.1, h / 2, .68, .68, C.metalTop);
    });
  }

  function serverEquipment() {
    /* 냉방기의 두께와 흡입구, 토출구 */
    box(1, 111, 47, 10, 68, 76,
      C.metalTop, C.wallB, C.top);
    panel(11, 179, 123, true, () => {
      rect(3, 3, 62, 69, C.wallA, C.metal, .7);
      rect(7, 7, 54, 26, C.metalTop, C.edge, .65);
      rect(7, 45, 54, 21, C.metalTop, C.edge, .65);
      for (const start of [10, 48]) {
        for (let k = 0; k < (tiny() ? 3 : 5); k++) {
          const y = start + k * (tiny() ? 5 : 3.5);
          line([[10, y], [58, y]], C.side, .85);
          line([[10, y + .9], [58, y + .9]], C.top, .55);
        }
      }
      rect(44, 36, 14, 5, C.side, C.edge, .5);
      oval(54, 38.5, 1, 1, C.led);
      bolt(5, 5);
      bolt(63, 69);
    });
    line([P(5, 119, 48), P(5, 119, 17), P(5, 91, 17)],
      C.metal, 2.8);

    /* 소화기와 벽 고정쇠 */
    const p = P(12, 76);
    oval(...p, 10, 4, C.deep);
    pen.save();
    pen.translate(...p);
    rect(-8, -33, 16, 30, C.stockSide, C.edge, .8);
    oval(0, -3, 8, 3, C.side, C.edge, .7);
    oval(0, -33, 8, 3.5, C.stock, C.edge, .8);
    rect(-2.5, -39, 5, 5, C.metal, C.edge, .6);
    rect(-6, -40, 13, 2.5, C.recess, C.edge, .5);
    rect(-8, -24, 16, 4, C.metal, C.edge, .55);
    rect(-4, -18, 8, 8, C.top, C.metal, .5);
    line([[-3, -37], [-10, -34], [-12, -26], [-11, -14]],
      C.recess, 1.6);
    line([[-11, -17], [-11, -12]], C.side, 3.1);
    oval(3, -35, 2.8, 2.8, C.top, C.edge, .6);
    line([[3, -35], [4.3, -36]], C.edge, .7);
    pen.restore();

    /* 전선은 보관함 뒤로 올라가고 받침은 벽에 붙어 있다 */
    box(8, 2, 145, 272, 9, 4,
      C.metal, C.side, C.metalTop, C.edge, .7);
    for (let x = 15; x < 280; x += 21) {
      line([P(x, 2, 150), P(x, 12, 150)], C.edge, .7);
      if (fine()) {
        line([P(x, 2, 140), P(x, 2, 147), P(x, 11, 147)],
          C.side, 1.15);
      }
    }

    for (const rack of racks) {
      const x = rack.x + rack.w * .56;
      const h = 10 + (6 + rack.extra) * 10.8 + 9;
      for (let i = 0; i < (tiny() ? 2 : 4); i++) {
        const u = x + i * 2.3;
        line([P(u, 17, h - 6), P(u, 12, h + 5),
          P(u, 9, 143), P(u + 5, 7, 148)],
          i % 2 ? C.metal : C.side, 1.2);
      }
      if (!tiny()) {
        line([P(x - 1, 10, 140), P(x + 8, 10, 140)], C.recess, 1.2);
      }
    }
  }

  function serverStatic(s) {
    serverEquipment();

    plane(10, 75, .1, 271, 13, C.wallA, C.edge, .7);
    for (let x = 13; x < 280; x += 6) {
      line([P(x, 77, .2), P(x, 86, .2)], C.edge, .65);
    }

    const increased = s.grown;
    const accent = gradeColor(s.grade);

    racks.forEach((rack, i) => {
      const { x, y, w, d } = rack;
      const height = 10 + (6 + rack.extra) * 10.8 + 9;
      shade(x, y, w, d);
      box(x, y, 0, w, d, height, C.recess, C.metal, C.metalTop);

      for (let k = 0; k < 5; k++) {
        const y1 = y + 5 + k * 7;
        line([P(x + 8, y1, height + .1), P(x + w - 8, y1, height + .1)],
          C.edge, .6);
      }

      for (let k = 1; k < 8; k++) {
        const z = height * k / 8;
        line([P(x + w, y + 4, z), P(x + w, y + d - 4, z)], C.side, .65);
      }

      panel(x, y + d, height, false, () => {
        rect(0, 0, 2.6, height, C.metalTop, C.edge, .6);
        rect(w - 2.6, 0, 2.6, height, C.metalTop, C.edge, .6);
        rect(3, height - 7, w - 6, 6, C.metal, C.edge, .65);
        rect(3, 1.5, w - 6, 5, C.metalTop, C.edge, .65);
        line([[1.3, 2], [1.3, height - 3]], C.top, .8);
        line([[w - 1.3, 2], [w - 1.3, height - 3]], C.side, .8);
        for (const z of [12, height * .48, height - 18]) {
          rect(-.7, z, 3.2, 6, C.metal, C.edge, .6);
          line([[.5, z + 1], [.5, z + 5]], C.top, .55);
          bolt(w - 1.4, z + 3);
        }
        rect(w - 3.6, height * .45, 3.5, 13, C.side, C.edge, .6);
        line([[w - 2, height * .45 + 2],
          [w - 2, height * .45 + 11]], C.top, .75);
        for (const u of [5, w - 10]) {
          rect(u, height - 4, 5, 4, C.recess);
          rect(u, height - 4, 5, 1, C.metal);
        }

        if (!increased && i === 1) {
          rect(7, 3.1, 12, 2.2, accent);
        }
      });

      for (const slot of slots) {
        if (slot.rack !== i) continue;
        drawSlot(slot, increased);
      }
    });
  }

  function serverLive(s, t) {
    const p = t % 9.4;
    const y = min(188, 60 + 96 * person);
    const stops = [65, 65 + 192 * .33, 65 + 192 * .66, 257];
    const facing = 2.08;
    let pose;

    if (p < 2.5) {
      pose = walk(p, .55, 2.05,
        straight([stops[0], y], [stops[1], y]), facing, facing);
    } else if (p < 4.3) {
      pose = walk(p, 2.5, 3.85,
        straight([stops[1], y], [stops[2], y]), facing, facing);
    } else if (p < 6.5) {
      pose = walk(p, 4.3, 5.8,
        straight([stops[2], y], [stops[3], y]), facing, facing);
    } else {
      pose = walk(p, 6.5, 9.05,
        straight([stops[3], y], [stops[0], y]), facing, facing);
    }

    const travel = (pose.pos[0] - 65) / 192;

    const height = keys(p, [
      [0, 83], [.7, 109], [1.8, 44], [2.5, 101],
      [3.8, 62], [4.5, 113], [5.85, 52], [6.55, 119],
      [7.85, 71], [9.1, 83], [9.4, 83]
    ]);

    const at = pose.at;
    const tx = 41 + travel * 201;
    const target = P(tx, 54, height);
    const hand = add(at,
      (16 - 4 * cos(pose.angle)) * person,
      (-42 - height * .055 + pose.bounce) * person);
    const intensity = .78 + .22 * pulse(p, .2, .7, 6.55, 7.3);

    /* 추가 칸을 덮지 않도록 빛이 그려지는 영역에서 제외한다. */
    pen.save();
    if (s.grown) {
      pen.beginPath();
      pen.rect(0, 0, W, H);
      for (const rack of racks) {
        const bottom = 10 + 6 * 10.8 + 2.5;
        const top = bottom + (rack.extra - 1) * 10.8 + 8.5;
        const x = rack.x + 3.6;
        const w = rack.w - 7.2;
        const a = P(x, 54, top);
        const b = P(x + w, 54, top);
        const c = P(x + w, 54, bottom);
        const d = P(x, 54, bottom);
        pen.moveTo(...a);
        pen.lineTo(...b);
        pen.lineTo(...c);
        pen.lineTo(...d);
        pen.closePath();
      }
      pen.clip("evenodd");
    }

    lightCone(hand, target, 17.5, (C.dark ? .31 : .58) * intensity);

    /* 빛이 닿는 자리는 랙의 앞면 안으로 제한한다. */
    for (const rack of racks) {
      if (tx < rack.x - 19 || tx > rack.x + rack.w + 19) continue;
      const h = 10 + (6 + rack.extra) * 10.8 + 9;

      pen.save();
      path([
        P(rack.x, 54), P(rack.x + rack.w, 54),
        P(rack.x + rack.w, 54, h), P(rack.x, 54, h)
      ], true);
      pen.clip();
      alpha((C.dark ? .23 : .19) * intensity, () => {
        oval(...target, 17.5, 15.3, C.beam);
      });
      alpha(.13 * intensity, () => {
        oval(...target, 12.2, 10.5, C.beam);
      });
      pen.restore();
    }

    for (const slot of slots) {
      if (s.grown && slot.extra) continue;
      const dx = max(0, slot.x - tx, tx - slot.x - slot.w);
      const dz = abs(slot.z + slot.h / 2 - height);
      const hit = clamp(1 - hypot(dx, dz) / 17);
      if (hit <= 0) continue;
      panel(slot.x, slot.y, slot.z + slot.h, false, () => {
        alpha(.21 * hit, () => {
          rect(.6, .5, slot.w - 1.2, slot.h - 1,
            C.beam, C.beam, .6);
        });
      });
    }

    pen.restore();

    const aim = atan2(target[0] - at[0],
      (P(tx, 54)[1] - at[1]) / .49);
    guard(pose, t, {
      hand,
      nearSide: -1,
      turn: clamp(atan2(sin(aim - pose.angle), cos(aim - pose.angle)),
        -.52, .52) + .08 * sin(p * 1.6),
      lift: (height - 62) / 55,
      lean: .28,
      elbow: 2
    });
    torch(hand, target);
  }

  /* 3. 보관 창고 */
  const shelfX = 18;
  const shelfY = 7;
  const shelfPitch = 51;
  const levels = [9, 52, 95];
  const parcelX = shelfX + 7 + shelfPitch * 2;

  /* 상자의 중심을 축으로 바닥면에서 회전한 뒤 각 모서리를 투영한다. */
  function cartonPoint(x, y, z, yaw, u, v, height) {
    const a = u - 19;
    const b = v - 13.5;
    return P(
      x + 19 + a * cos(yaw) - b * sin(yaw),
      y + 13.5 + a * sin(yaw) + b * cos(yaw),
      z + height
    );
  }

  function carton(x, y, z, tagged = true, warning = false, label = 1, yaw = 0) {
    const w = 38;
    const d = 27;
    const h = 28;
    const edge = warning ? C.red : C.edge;
    const weight = warning ? 1.65 : .75;
    const q = (u, v, height) => cartonPoint(x, y, z, yaw, u, v, height);

    const a = q(0, d, h);
    const b = q(w, d, h);
    const c = q(w, 0, h);

    poly([q(0, d, 0), q(w, d, 0), b, a],
      C.stock, edge, weight);
    poly([q(w, d, 0), q(w, 0, 0), c, b],
      C.stockSide, edge, weight);
    poly([q(0, 0, h), c, b, a],
      C.stockTop, edge, weight);

    poly([q(16, 0, h + .1), q(22, 0, h + .1),
      q(22, d, h + .1), q(16, d, h + .1)],
      C.metalTop, C.edge, .4);

    line([q(0, d, h - 4), q(w, d, h - 4), q(w, 0, h - 4)],
      edge, warning ? 1.1 : .55);

    pen.save();
    pen.transform(
      (b[0] - a[0]) / w, (b[1] - a[1]) / w,
      0, 1, a[0], a[1]
    );
    rect(16, .5, 6, 7, C.metalTop, C.edge, .4);
    if (tagged && label > 0) {
      pen.save();
      pen.translate(6, 12 - (1 - label) * 7);
      pen.scale(1, max(.05, label));
      rect(0, 0, 16, 9, C.top, C.edge, .7);
      line([[3, 3], [12, 3]], C.muted, .75);
      line([[3, 5.8], [8, 5.8]], C.line2, .7);
      pen.restore();
    }
    pen.restore();
  }

  function stockCarton(x, y, z, row, col) {
    const variation = (row * 3 + col * 5) % 5;
    const widths = [1, .92, .97, .88, .95];
    const heights = [1, .89, 1.06, .95, .84];
    const sx = widths[variation];
    const sy = heights[(row + col * 2) % 5];

    const p = P(x + 19, y + 13.5, z);
    alpha(.8, () => plane(x + 1, y + 2, z + .1, 38, 27, C.shadow));

    pen.save();
    pen.translate(...p);
    pen.scale(sx, sy);
    pen.translate(-p[0], -p[1]);
    carton(x, y, z, true);
    if (fine()) {
      panel(x, y + 27, z + 28, false, () => {
        rect(26, 12, 7, 5, C.stockTop, C.metal, .45);
        line([[27, 14], [32, 14]], C.metal, .5);
        line([[3, 25.5], [35, 25.5]], C.stockSide, .65);
      });
    }
    pen.restore();
  }

  function shelfPost(x) {
    box(x - .7, 38.3, 0, 5, 5, 3,
      C.side, C.recess, C.metal);
    metal(x, 39, 3, 3.5, 3.5, 135);
    panel(x, 42.5, 138, false, () => {
      line([[.7, 1], [.7, 133]], C.top, .65);
      if (!tiny()) {
        for (let y = 5; y < 132; y += fine() ? 6.5 : 12) {
          rect(1.45, y, 1.15, 2.1, C.recess);
        }
      }
      for (const y of [3, 43, 86, 129]) {
        rect(-.6, y, 4.7, 3.2, C.metal, C.edge, .45);
        bolt(1.7, y + 1.5, .65);
      }
    });
  }

  function shelves() {
    shade(shelfX, shelfY, 256, 35);

    for (let i = 0; i <= 5; i++) {
      const x = shelfX + i * shelfPitch;
      metal(x, shelfY, 0, 3.5, 3.5, 139);
    }

    for (let row = 0; row < 3; row++) {
      const z = levels[row];
      metal(shelfX - 2, shelfY - 1, z - 4, 262, 36, 4);
      line([P(shelfX, 42, z - 3), P(shelfX + 256, 42, z - 3)],
        C.side, .75);
      line([P(shelfX, 42, z - .6), P(shelfX + 256, 42, z - .6)],
        C.top, .8);
      for (let col = 0; col < 5; col++) {
        if (col === 2 && row === 1) continue;
        stockCarton(shelfX + 7 + col * shelfPitch, 11, z, row, col);
      }
    }

    metal(shelfX - 2, shelfY - 1, 135, 262, 36, 4);
    for (let i = 0; i <= 5; i++) {
      const x = shelfX + i * shelfPitch;
      shelfPost(x);
    }
  }

  function ladder() {
    shade(5, 72, 17, 34);
    for (const y of [75, 101]) {
      const a = P(19, y, 2);
      const b = P(4, y, 103);
      line([a, b], C.edge, 4.7);
      line([add(a, -.5, 0), add(b, -.5, 0)], C.metalTop, 3);
      oval(...a, 3.2, 1.8, C.rubber);
      oval(...b, 2.4, 2.1, C.metal, C.edge, .6);
    }
    for (let k = 0; k < 7; k++) {
      const u = (k + 1) / 8;
      const x = mix(19, 4, u);
      const z = mix(2, 103, u);
      const a = P(x, 75, z);
      const b = P(x, 101, z);
      line([a, b], C.edge, 3.6);
      line([add(a, 0, -.5), add(b, 0, -.5)], C.metalTop, 2.1);
    }
  }

  function warehouseStatic() {
    ladder();
    shelves();
    plant(25, 159, .95);
  }

  function warehouseDesk() {
    layer("packing", 150, 200, 230, 190, () => {
      desk(119, 107, 105, 58, 43);
      alpha(.45, () => plane(120, 108, 43.1, 103, 56, C.wood));
      paper(182, 117, 43.4, 25, 32, .7);
      stampTool(200, 115, 43.3);

      const p = P(207, 151, 43.3);
      oval(p[0] + 1, p[1] + 1, 9, 3.7, C.shadow);
      oval(...p, 8.2, 3.6, C.stockSide, C.edge, .7);
      rect(p[0] - 8.2, p[1] - 5, 16.4, 5, C.stockSide);
      oval(p[0], p[1] - 5, 8.2, 3.6, C.stockTop, C.edge, .7);
      oval(p[0], p[1] - 5, 4.4, 2, C.metal, C.edge, .55);
      oval(p[0], p[1] - 4.5, 3.3, 1.35, C.wallA);
      plane(208, 152, 43.4, 9, 4, C.stockTop, C.metal, .5);

      line([P(122, 164, 43.3), P(220, 164, 43.3)], C.woodLine, .8);
      if (fine()) {
        for (let x = 126; x < 219; x += 6) {
          line([P(x, 161, 43.4), P(x, 164, 43.4)], C.metal, .5);
        }
      }
    });
  }

  function inspectParcel(t) {
    const p = t % 12.4;
    const grip = pulse(p, .15, .65, 4.1, 4.55);
    const lift = pulse(p, .58, 1.42, 3.42, 4.13);
    const yaw = keys(p, [
      [0, 0], [1.05, 0], [1.85, -.52],
      [2.2, -.52], [2.98, .49], [3.35, .49],
      [3.98, 0], [12.4, 0]
    ]);

    const bx = 130 - lift * 12;
    const by = 120 + lift * 3;
    const bz = 43 + lift * 23;
    const hand = cartonPoint(bx, by, bz, yaw, 1, 26, 12);
    const farHand = cartonPoint(bx, by, bz, yaw, 1, 7, 12);

    const route = u => {
      if (u < .45) return [105, mix(141, 89, u / .45)];
      const q = (u - .45) / .55;
      return [105 + 41 * q * q, 89 - 20 * (2 * q - q * q)];
    };
    const pose = roundTrip(p, 4.65, 7.1, 9.05, 11.8,
      route, 1.48, 2.34);
    const away = pose.u;
    const across = smooth(clamp((away - .45) / .55));

    const tilt = keys(p, [
      [0, 0], [1.1, 0], [1.9, -.15], [2.3, -.15],
      [3.05, .15], [4.2, 0], [7.15, 0],
      [7.68, -.29], [8.02, -.29], [8.53, .19],
      [9.12, 0], [12.4, 0]
    ]);

    const arm = guard(pose, t, {
      hand,
      farHand,
      reach: grip,
      farReach: grip,
      tilt,
      lift: -.72 * grip + lift * .95 + away * .85,
      lean: grip * .78 + across * .22,
      turn: -.13 * grip + .16 * tilt,
      elbow: 2,
      deferHand: grip > .001
    });

    warehouseDesk();

    alpha(1 - lift * .58, () => {
      shade(130 - lift * 5, 120, 38, 27, 43.1);
    });

    carton(bx, by, bz, false, true, 0, yaw);

    if (grip > .001) arm();
  }

  function warehouseLive(s, t) {
    if (!s.assigned) {
      inspectParcel(t);
      return;
    }

    const elapsed = s.assignmentAge;
    const placing = elapsed < 4.9;
    const p = still() ? 1.15 : max(0, elapsed - 4.9) % 8.8;
    const label = between(elapsed, .05, .65);
    const lift = pulse(elapsed, .45, 1.25, 3.15, 3.95);
    const release = between(elapsed, 3.7, 4.55);

    const carryRoute = u => [
      105 + 12 * smooth(clamp((u - .48) / .52)),
      mix(141, 65, u)
    ];

    let pose;
    if (elapsed < 3.7) {
      pose = walk(elapsed, 1.1, 3.7, carryRoute, 1.48, 2.55);
    } else if (placing) {
      pose = walk(elapsed, 3.85, 4.9,
        straight([117, 65], [142, 90]), 2.55, 2.55);
    } else {
      pose = roundTrip(p, .45, 2.7, 4.5, 7.7,
        straight([142, 90], [207, 90]), 2.55, 2.55);
    }

    const transfer = elapsed < 3.7 ? pose.u : 1;
    const bx = mix(130, parcelX, transfer);
    const by = mix(120, 11, transfer);
    const bz = mix(43, 52, transfer) + lift * 10;
    const at = pose.at;
    const handStart = add(at, 15 * person, -40 * person);
    const atBox = P(bx + 1, by + 26, bz + 13);
    const hand = lerp(handStart, atBox, 1 - release);

    if (transfer > .8) {
      pen.save();
      path([
        P(0, 42, 91), P(X, 42, 91),
        P(X, 42, -150), P(0, 42, -150)
      ], true);
      pen.clip();
      carton(bx, by, bz, true, false, label);
      pen.restore();

      layer("parcel-post", 315, 105, 42, 190, () => {
        shelfPost(shelfX + shelfPitch * 3);
      });
    }

    const forearm = guard(pose, t, {
      hand,
      reach: 1 - release,
      farHand: P(bx + 2, by + 7, bz + 12),
      farReach: (1 - release) * .88,
      turn: placing ? 0 : -.13 * pose.u,
      lift: .35,
      lean: .35 * (1 - release),
      deferHand: transfer <= .8
    });

    warehouseDesk();

    if (transfer <= .8) {
      carton(bx, by, bz, true, false, label);
      forearm();
    }
  }

  /* 4. 접수 창구 */
  function serviceWindow() {
    panel(1, 179, 136, true, () => {
      rect(0, 0, 148, 82, C.metalTop, C.edge);
      rect(5, 5, 138, 72, C.screen, C.edge, .8);
      rect(8, 8, 132, 58, C.glass, C.joint, .8);

      alpha(C.dark ? .09 : .46, () => {
        poly([[12, 10], [24, 10], [51, 64], [39, 64]], C.top);
        poly([[32, 10], [36, 10], [63, 64], [59, 64]], C.top);
        poly([[86, 10], [96, 10], [123, 64], [113, 64]], C.top);
      });

      rect(70, 5, 4, 72, C.metalTop, C.edge, .65);
      rect(5, 65, 138, 4, C.metal, C.edge, .65);
      line([[7, 66], [141, 66]], C.top, .7);

      oval(40, 42, 12, 12, C.metalTop, C.edge, .85);
      oval(40, 42, 9.7, 9.7, C.wallA, C.metal, .65);
      for (let j = -2; j <= 2; j++) {
        for (let i = -2; i <= 2; i++) {
          if (i * i + j * j > 5) continue;
          oval(40 + i * 3, 42 + j * 3, .72, .72, C.side);
        }
      }
      for (const x of [27, 34, 41, 48, 104, 111, 118, 125]) {
        line([[x, 56], [x, 61]], C.edge, .85);
      }
      rect(83, 61, 46, 4, C.recess, C.edge, .5);
      rect(85, 62, 42, 1, C.metalTop);
      for (const x of [2.5, 145.5]) {
        bolt(x, 3);
        bolt(x, 79);
      }
    });

    shade(3, 30, 36, 150);
    for (const y of [36, 164]) {
      metal(20, y, 0, 4, 5, 49);
      box(18.5, y - 1, 0, 7, 7, 2,
        C.side, C.recess, C.metal);
      line([P(21, y, 31), P(36, y, 48)], C.side, 2.6);
    }
    box(0, 26, 49, 42, 159, 5, C.wallB, C.metal, C.top);
    alpha(.35, () => plane(1, 27, 54.1, 40, 157, C.wood));

    /* 승인할 문서를 담는 받침 */
    box(5, 75, 54, 36, 48, 3, C.metal, C.side, C.metalTop);
    box(5, 75, 57, 3, 48, 7, C.metal, C.side, C.metalTop);
    box(5, 75, 57, 36, 2, 7, C.metal, C.side, C.metalTop);
    box(5, 121, 57, 36, 2, 7, C.metal, C.side, C.metalTop);
  }

  function door() {
    panel(205, 1, 138, false, () => {
      rect(0, 0, 72, 138, C.metalTop, C.edge, 1);
      rect(4, 4, 64, 134, C.wallA, C.edge, .8);
      rect(12, 15, 48, 43, C.screen, C.edge);
      rect(15, 18, 42, 37, C.wallB, C.joint);
      rect(14, 70, 44, 6, C.recess, C.edge);
      rect(14, 70, 44, 2, C.metalTop, C.edge, .5);
      rect(5, 5, 2, 132, C.side);
      line([[7, 6], [65, 6], [65, 134]], C.top, .8);
      rect(10, 82, 7, 16, C.metalTop, C.edge, .65);
      oval(13.5, 87, 3.1, 3.1, C.metal, C.edge);
      line([[13.5, 87], [14, 89], [25, 89]], C.recess, 2.8);
      line([[14, 88], [24, 88]], C.metalTop, .9);
      oval(13.5, 94, 1.2, 1.4, C.recess);
      line([[13.5, 94], [13.5, 96]], C.recess, 1.1);
      for (const y of [18, 65, 112]) {
        rect(65, y, 4, 10, C.metal, C.edge, .6);
        line([[67, y + 1], [67, y + 9]], C.top, .65);
        bolt(66, y + 2, .55);
        bolt(66, y + 8, .55);
      }
      rect(5, 126, 62, 11, C.metalTop, C.edge, .6);
      line([[8, 128], [64, 128]], C.top, .7);
    });

    plane(205, 3, .2, 72, 24, C.metalTop, C.edge, .6);
    for (let k = 0; k < 4; k++) {
      line([P(209, 8 + k * 4), P(273, 8 + k * 4)], C.edge, .55);
    }
  }

  function fileCabinet() {
    shade(84, 8, 92, 33);
    box(84, 8, 0, 92, 33, 74, C.wallB, C.metal, C.metalTop);

    panel(84, 41, 74, false, () => {
      for (let r = 0; r < 3; r++) {
        const y = 4 + r * 23;
        rect(4, y, 84, 20, C.wallA, C.edge, .8);
        rect(32, y + 3, 28, 8, C.metal, C.edge, .65);
        rect(34, y + 4, 24, 6, C.top, C.joint, .5);
        pull(37, y + 12, 18);
        line([[6, y + 1], [86, y + 1]], C.top, .75);
        bolt(8, y + 4);
        bolt(84, y + 4);
      }
    });

    for (let i = 0; i < 4; i++) {
      const x = 91 + i * 11;
      const h = 25 - i % 2 * 2;
      box(x, 14, 74, 9, 21, h,
        C.stock, C.stockSide, C.stockTop);
      panel(x, 35, 74 + h, false, () => {
        rect(2, 4, 5, 9, C.top, C.metal, .45);
        oval(4.5, h - 5, 1.7, 1.7, C.side);
      });
    }
  }

  function wallCalendar() {
    panel(148, 1, 143, false, () => {
      rect(2, 3, 38, 42, C.shadow);
      rect(0, 0, 38, 42, C.stockTop, C.edge, .7);
      rect(0, 0, 38, 8, C.metal, C.edge, .6);
      rect(3, 10, 32, 28, C.top, C.joint, .5);
      for (let i = 1; i < 7; i++) {
        const x = 3 + i * 32 / 7;
        line([[x, 10], [x, 38]], C.joint, .5);
      }
      for (let i = 1; i < 5; i++) {
        const y = 10 + i * 28 / 5;
        line([[3, y], [35, y]], C.joint, .5);
      }
      rect(17, 21.5, 4.2, 5.1, null, C.side, .9);
      for (const x of [7, 15, 23, 31]) {
        oval(x, 1.5, 1.2, 2.8, C.metalTop, C.edge, .6);
      }
      poly([[31, 42], [38, 35], [38, 42]], C.stockSide, C.metal, .5);
    });
  }

  function receptionStatic() {
    serviceWindow();
    wallCalendar();
    fileCabinet();
    door();
  }

  function requestDesk() {
    layer("request-desk", 110, 174, 252, 218, () => {
      desk(91, 123, 125, 52, 43);
      alpha(.37, () => plane(92, 124, 43.1, 123, 50, C.wood));
      stampTool(194, 143, 43.3);
      deskLamp(203, 163, 43.2);
      box(99, 131, 43.2, 15, 26, 2.5,
        C.metalTop, C.metal, C.wallA, C.edge, .6);
      sheetPlane(100, 132, 45.8, () => {
        rect(0, 0, 13, 24, C.wallB, C.metal, .5);
        for (let i = 0; i < 3; i++) {
          line([[3 + i * 3.3, 3], [3 + i * 3.3, 20]], C.side, 1.15);
        }
      });
    });
  }

  function envelopeAt(x, y, z, w, h, late = false, open = 0) {
    panel(x, y, z, false, () => {
      rect(0, 0, w, h, C.stockTop, C.edge, .8);
      line([[0, h], [w * .45, h * .43]], C.metal, .7);
      line([[w, h], [w * .55, h * .43]], C.metal, .7);
      poly([[0, 0], [w, 0], [w / 2, h * (.57 - open * .6)]],
        C.top, C.edge, .8);
      if (late) {
        rect(0, h - 6, w, 4.2, C.redFill);
      }
    });
  }

  function receptionLive(s, t) {
    const p = t % 8.7;
    const phase = s.workflow;

    if (phase === "draft") {
      const a = between(p, .7, 3.35);
      const b = between(p, 4, 6.55);
      const writing = pulse(p, .4, .7, 3.3, 3.75) +
        pulse(p, 3.7, 4.1, 6.5, 6.9);
      const progress = (a + b) / 2;
      const read = pulse(p, 6.65, 7.25, 7.8, 8.6);
      const px = 134 + 17 * (progress * 4 % 1);
      const py = 139 + 4.5 * min(3, Math.floor(progress * 4));
      const tip = P(px, py, 44);
      const at = P(132, 103);
      const rest = add(at, 7 * person, -40 * person);
      const hand = lerp(rest,
        add(tip, 5 + sin(t * 19) * .8, -10 + sin(t * 16) * .6),
        writing);

      officeChair(at, false, false);
      officeChair(at, true, false);
      const arm = guard(standing([132, 103], -.35), t, {
        hand,
        sit: 1,
        deferHand: true,
        turn: -.13 + read * .46,
        lift: -1 + read * 1.4,
        lean: writing * -.55,
        elbow: 3
      });

      requestDesk();
      paper(126, 127, 43.4, 37, 36, max(.17, progress));
      arm();

      const bottom = lerp(add(hand, -4, 8), tip, writing);
      line([add(hand, 4, -6), bottom], C.ink, 1.9);
      line([add(bottom, 0, -2), bottom], C.metal, 1.1);
      return;
    }

    if (phase === "approval") {
      const straighten = pulse(p, 2.1, 2.9, 3.85, 4.7);
      const pose = roundTrip(p, .65, 2.1, 4.8, 6.7,
        straight([125, 100], [65, 94]), -.35, -1.65);
      const at = pose.at;
      const chair = P(148, 94);
      officeChair(chair, false, false);
      officeChair(chair, true, false);
      const pageX = 10 + 5 * (1 - straighten);
      const pageY = 82;
      paper(pageX, pageY, 57.4, 25, 31, 1);

      const hand = lerp(
        add(at, -15 * person, -38 * person),
        P(pageX + 25, pageY + 20, 59),
        straighten
      );

      guard(pose, t, {
        hand,
        reach: straighten,
        turn: -.19 * straighten,
        lean: -.75 * straighten,
        lift: -.48 * straighten
      });
      requestDesk();
      return;
    }

    /* 요청서의 단계에 따라 전달하거나 보관하는 모습을 보여 준다 */
    const filed = phase === "finished";
    const action = pulse(p, 1.7, 3.3, 4.8, 6.1);
    const pose = roundTrip(p, .2, 2, 5.25, 8.15,
      straight([157, 106], filed ? [135, 72] : [230, 46]),
      -.35, filed ? 2.8 : 2.25);
    const at = pose.at;
    const destination = filed ? P(134, 42, 63) : P(235, 4, 66);
    const rest = add(at,
      (12 * sin(pose.angle) - 10 * cos(pose.angle)) * person,
      (-35 + pose.bounce) * person);
    const hand = lerp(rest, destination, action);

    const chair = P(130, 101);
    officeChair(chair, false, false);
    officeChair(chair, true, false);

    guard(pose, t, {
      hand,
      nearSide: -1,
      lift: action * .7,
      lean: action * .45
    });

    pen.save();
    pen.translate(...hand);
    pen.transform(1, A, 0, 1, 0, 0);
    const h = filed ? 25 : 16;
    rect(-12, -h + action * 8, 25, h, C.stockTop, C.edge);
    if (!filed) {
      line([[-12, -h + action * 8], [0, -h / 2 + action * 8],
        [13, -h + action * 8]], C.edge, .8);
    }
    pen.restore();
    requestDesk();
  }

  /* 5. 우편함 벽. 실제 목록에 있는 프로젝트와 기한 표시를 읽는다. */
  function mailGeometry(items) {
    const count = max(1, items.length);
    const columns = min(4, count);
    const rowCount = Math.ceil(count / columns);
    const pitch = min(68, 268 / columns);
    const left = (X - pitch * columns) / 2;
    const height = rowCount > 1 ? 55 : 76;
    const depth = 31;
    const start = rowCount > 1 ? 143 : 132;

    return items.map((item, i) => ({
      ...item,
      x: left + i % columns * pitch,
      y: 5,
      z: start - Math.floor(i / columns) * (height + 4),
      w: pitch - 3,
      h: height,
      d: depth
    }));
  }

  function mailBox(m, selected) {
    const { x, y, z, w, h, d, late } = m;
    const frontY = y + d;

    panel(x, 1, z, false, () => {
      rect(2, 3, w + 2, h + 4, C.shadow);
    });
    box(x, y, z - h, w, d, h, C.metalTop, C.metal, C.top);

    panel(x + w, frontY, z, true, () => {
      rect(2, 3, d - 4, h - 6, null, C.side, .6);
      line([[3, 4], [d - 3, 4]], C.metalTop, .7);
      bolt(5, 6);
      bolt(d - 5, 6);
      bolt(5, h - 6);
      bolt(d - 5, h - 6);
    });

    panel(x, frontY, z, false, () => {
      const lower = h * .67;
      const slotBottom = h * .61;
      const frameColor = selected ? C.ink : C.edge;

      rect(2, 2, w - 4, h - 4, C.wallA,
        frameColor, selected ? 1.5 : .75);
      line([[3.5, 3.5], [w - 3.5, 3.5]], C.top, .85);
      line([[w - 3.5, 4], [w - 3.5, h - 4]], C.side, .8);

      rect(5, 7, w - 10, slotBottom - 7, C.recess, C.edge, .8);
      poly([[5, 7], [w - 5, 7], [w - 10, 12], [10, 12]], C.side);
      poly([[w - 5, 7], [w - 5, slotBottom],
        [w - 10, slotBottom - 4], [w - 10, 12]], C.metal);
      poly([[5, slotBottom], [w - 5, slotBottom],
        [w - 10, slotBottom - 4], [10, slotBottom - 4]], C.side);
      rect(9, 11, w - 19, max(3, slotBottom - 15), C.recess);
      line([[7, 8.5], [w - 7, 8.5]], C.metalTop, .8);

      rect(5, lower, w - 10, h - lower - 5, C.wallB, C.edge, .7);
      line([[6, lower + 1], [w - 6, lower + 1]], C.top, .8);
      const labelY = lower + 3.6;
      const labelH = min(9, h - lower - 9);
      rect(9, labelY, w * .44, labelH, C.metal, C.edge, .65);
      rect(10.5, labelY + 1.4, w * .44 - 3,
        max(2, labelH - 2.8), C.top, C.joint, .4);

      const lockY = lower + (h - lower - 5) * .5;
      oval(w - 13, lockY, 4, 4, C.side, C.edge, .7);
      oval(w - 13.4, lockY - .4, 3.1, 3.1, C.metalTop, C.edge, .55);
      oval(w - 13.4, lockY - 1.1, 1, 1, C.recess);
      poly([[w - 13.8, lockY - .5], [w - 13, lockY - .5],
        [w - 12.5, lockY + 1.6], [w - 14.3, lockY + 1.6]], C.recess);

      for (const v of [lower + 2, h - 9]) {
        rect(3, v, 3, 5, C.side, C.edge, .5);
        line([[4, v + .7], [4, v + 4.3]], C.metalTop, .6);
      }

      for (const u of [3.5, w - 3.5]) {
        bolt(u, 4);
        bolt(u, h - 4);
      }

      if (selected) {
        line([[6, 5], [w - 6, 5]], C.ink, 1.1);
        line([[7, h - 3.7], [w - 7, h - 3.7]], C.ink, .9);
      }
    });

    if (m.closed) {
      panel(x, frontY + .2, z, false, () => {
        rect(6, 8, w - 12, h * .6 - 8, C.metalTop, C.edge, .7);
        rect(12, 14, w - 24, 4.5, C.recess, C.edge, .55);
        line([[12, 14], [w - 12, 14]], C.top, .75);
        line([[8, h * .6 - 2], [w - 8, h * .6 - 2]], C.side, .6);
      });
      return;
    }

    const reach = late ? 12 : 0;
    const eh = min(27, h * .41);
    const ew = w - 17;

    if (late) {
      plane(x + 8, frontY, z - 9 - eh, ew, reach,
        C.stockSide, C.edge, .7);
    }

    if (late) {
      panel(x + 9, frontY + reach - 1, z - 10, false, () => {
        rect(0, 0, ew, eh, C.shadow);
      });
    }
    envelopeAt(x + 8, frontY + reach, z - 9, ew, eh, late);
    if (!late) {
      panel(x, frontY + .3, z, false, () => {
        rect(5, h * .51, w - 10, h * .1, C.metalTop, C.edge, .75);
        rect(10, h * .51 + 1.2, w - 20, 2.2, C.recess);
        line([[7, h * .51], [w - 7, h * .51]], C.top, .85);
      });
    }
  }

  function mailCabinet(layout) {
    const first = layout[0];
    const last = layout[min(3, layout.length - 1)];
    const start = first.x - 4;
    const width = last.x + last.w - first.x + 8;
    const base = min(...layout.map(m => m.z - m.h));
    const columns = min(4, layout.length);

    shade(start, 3, width, 34);
    box(start + 3, 4, 0, width - 6, 30, 4,
      C.side, C.recess, C.metal);
    box(start, 3, 4, width, 32, max(4, base - 8),
      C.wallA, C.metal, C.metalTop);

    panel(start, 35, base - 4, false, () => {
      const w = width / columns;
      const h = base - 8;
      for (let i = 0; i < columns; i++) {
        const x = i * w;
        rect(x + 2, 2, w - 4, h - 4, C.wallB, C.metal, .7);
        line([[x + 3, 3], [x + w - 3, 3]], C.top, .7);
        pull(x + w / 2 - 7, 5, 14);
        if (h > 26 && !tiny()) {
          line([[x + 4, h - 7], [x + w - 4, h - 7]], C.joint, .65);
          bolt(x + 5, h - 5);
          bolt(x + w - 5, h - 5);
        }
      }
    });

    box(start - 1, 2, base - 4, width + 2, 36, 4,
      C.metal, C.side, C.metalTop, C.edge, .8);

    for (const x of [start + 5, start + width - 8]) {
      metal(x, 2, base, 3, 3, first.z - base);
      if (fine()) {
        panel(x, 5, first.z, false, () => {
          bolt(1.5, 3);
          bolt(1.5, first.z - base - 3);
        });
      }
    }
  }

  function wallClock() {
    panel(2, 161, 119, true, () => {
      oval(1.5, 2.5, 18, 18, C.shadow);
      oval(0, 0, 18, 18, C.metal, C.edge, .9);
      oval(0, 0, 15.7, 15.7, C.top, C.edge, .65);
      for (let i = 0; i < 12; i++) {
        const a = i * PI / 6;
        const inner = i % 3 ? 12.5 : 11;
        line([[sin(a) * inner, cos(a) * inner],
          [sin(a) * 14, cos(a) * 14]], C.edge, i % 3 ? .55 : .9);
      }
      line([[-5.8, -4], [0, 0], [5, -10]], C.recess, 1.35);
      oval(0, 0, 1.5, 1.5, C.side, C.edge, .5);
    });
  }

  function mailSack() {
    const p = P(32, 185);
    pen.save();
    pen.translate(...p);
    oval(2, 1, 19, 6.2, C.shadow);
    oval(0, 0, 15, 4.5, C.deep);

    pen.beginPath();
    pen.moveTo(-7, -32);
    pen.bezierCurveTo(-12, -28, -19, -13, -15, -5);
    pen.bezierCurveTo(-11, 2, 12, 2, 15, -5);
    pen.bezierCurveTo(19, -13, 11, -27, 6, -32);
    pen.closePath();
    pen.fillStyle = C.stock;
    pen.fill();
    stroke(C.edge, .85);

    pen.beginPath();
    pen.moveTo(6, -31);
    pen.bezierCurveTo(14, -21, 19, -10, 14, -5);
    pen.quadraticCurveTo(10, -1, 4, -2);
    pen.quadraticCurveTo(11, -14, 6, -31);
    pen.fillStyle = C.stockSide;
    pen.fill();

    poly([[-6, -32], [-11, -39], [-3, -37], [2, -41],
      [10, -38], [6, -32]], C.stockTop, C.edge, .7);
    line([[-7, -32], [6, -32]], C.side, 2.5);
    line([[5, -32], [11, -30], [10, -25]], C.edge, .85);
    line([[-5, -29], [-9, -20], [-10, -10]], C.stockSide, .9);
    line([[2, -29], [5, -21]], C.woodLine, .9);
    rect(-8, -19, 13, 9, C.stockTop, C.metal, .65);
    if (fine()) {
      line([[-7, -18], [-1.5, -14], [4, -18]], C.metal, .6);
    }
    pen.restore();
  }

  function mailStatic(s) {
    const layout = mailGeometry(s.items);
    wallClock();

    if (layout.length) {
      mailCabinet(layout);
      const ordered = layout.slice().sort((a, b) => a.z - b.z || a.x - b.x);
      for (const m of ordered) mailBox(m, m.id === s.pick);
    }

    plant(14, 84, .85);
  }

  function sortingDesk() {
    layer("sorting", 25, 150, 205, 205, () => {
      desk(13, 105, 61, 66, 39);
      alpha(.3, () => plane(14, 106, 39.1, 59, 64, C.wood));

      /* 두 단 서류함 */
      shade(18, 130, 29, 33, 39.2);
      box(18, 130, 39.2, 29, 33, 3, C.metal, C.side, C.metalTop);
      paper(20, 132, 42.4, 25, 28, .65);
      for (const x of [18, 45]) {
        box(x, 130, 42.2, 2, 33, 6.5,
          C.metalTop, C.side, C.top, C.edge, .6);
      }
      box(18, 130, 48.6, 29, 33, 2,
        C.metal, C.side, C.metalTop, C.edge, .65);
      paper(20, 132, 50.8, 25, 28, .65);
      box(18, 161, 50.6, 29, 2, 3.5,
        C.metalTop, C.side, C.top, C.edge, .6);
      panel(18, 163, 50.5, false, () => {
        rect(9, 1, 11, 2.8, C.top, C.metal, .45);
      });

      /* 낮은 우편 저울. 접시와 숫자창을 나눈다 */
      shade(44, 109, 22, 17, 39.2);
      box(44, 109, 39.2, 22, 17, 5,
        C.wallA, C.metal, C.metalTop);
      panel(44, 126, 44.2, false, () => {
        rect(4, 1, 10, 3, C.recess, C.edge, .4);
        oval(18, 2.5, 1, 1, C.metal);
      });
      metal(52, 114, 44.2, 6, 6, 4);
      box(43, 108, 48.2, 24, 18, 2.1,
        C.metal, C.side, C.top, C.edge, .65);
      line([P(45, 124, 50.5), P(65, 124, 50.5)], C.joint, .7);

      stampTool(60, 147, 39.3);
      mailSack();
    });
  }

  function mailStop(m) {
    const center = m.x + m.w / 2;
    const gap = min(46, X - 21 - center);

    /* 그린 뒤에 발의 가운데와 우편함 앞면의 가운데가 같은 세로줄에 오게 한다 */
    return [center + gap, m.y + m.d + gap];
  }

  function mailLive(s, t) {
    const list = mailGeometry(s.items);
    const m = list.find(item => item.id === s.pick) || list[0];
    if (!m) {
      sortingDesk();
      return;
    }

    const age = still() ? t : max(0, t - s.started);
    const p = age % 10.4;
    const home = mailStop(m);
    const late = list.find(item => item.late && item.id !== m.id) ||
      list.find(item => item.late);
    const target = late || m;

    const inspect = late ? pulse(p, 4.9, 5.65, 6.65, 7.35) : 0;
    const read = pulse(p, .65, 1.35, 2.05, 2.65);
    const reach = !target.closed
      ? pulse(p, 5.4, 5.95, 6.45, 6.95) * (late ? 1 : 0)
      : 0;

    const center = target.x + target.w / 2;
    const frontY = target.y + target.d;
    const beside = [
      center + 28 - 12 - 20,
      frontY + 28
    ];

    const initial = !still() && age < 1.65 && s.previous;
    let pose;
    if (initial) {
      pose = walk(age, 0, 1.65,
        straight(initial.slice(0, 2), home), initial[2], PI);
    } else if (late) {
      pose = roundTrip(p, 2.7, 5.05, 7.1, 9.55,
        straight(home, beside), PI, 2.25);
    } else {
      pose = standing(home, PI);
    }

    const [x, y] = pose.pos;
    const { at, angle } = pose;
    s.pose = [x, y, angle];

    const envelope = P(
      target.x + target.w * .4,
      frontY + (target.late ? 12 : 0),
      target.z - 9 - min(27, target.h * .41) * .8
    );

    const rest = add(at, 16 * person, -40 * person);
    const distance = hypot(envelope[0] - rest[0], envelope[1] - rest[1]);
    const hand = lerp(rest, envelope,
      min(1, 26 * person / max(1, distance)));

    const high = target.z > 105;
    guard(pose, t, {
      hand,
      reach,
      lift: .35 + read * .95 + inspect * (high ? 1.15 : -.6),
      lean: inspect * .95,
      turn: -.12 * read - inspect * .22,
      tilt: .065 * read + inspect * .16,
      elbow: 1.4
    });

    sortingDesk();
  }

  function stillTime(s) {
    switch (s.kind) {
      case "list": return 4.7;
      case "case": return 4.55;
      case "tags": return 2.25;
      case "request": return 2.8;
      case "requests": return 1.65;
      default: return 0;
    }
  }

  function paintStatic(s) {
    pen = background;
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, back.width, back.height);
    pen.setTransform(back.width / W, 0, 0, back.height / H, 0, 0);
    pen.lineJoin = "round";
    pen.lineCap = "round";

    const cacheKey = [
      s.kind, s.theme, back.width, back.height,
      unit, person, C.floor, C.wallA, C.metal, C.ink
    ].join("/");

    if (s.layerKey !== cacheKey) {
      if (s.layers) s.layers.clear();
      s.layerKey = cacheKey;
    }

    layer("room-shell", 0, 0, W, H, room);
    switch (s.kind) {
      case "list": controlStatic(s); break;
      case "case": serverStatic(s); break;
      case "tags": warehouseStatic(s); break;
      case "request": receptionStatic(s); break;
      case "requests": mailStatic(s); break;
    }
    s.dirty = false;
  }

  function paintLive(s) {
    pen = foreground;
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, front.width, front.height);
    pen.setTransform(front.width / W, 0, 0, front.height / H, 0, 0);
    pen.lineJoin = "round";
    pen.lineCap = "round";

    const t = still() ? stillTime(s) : s.time;
    switch (s.kind) {
      case "list": controlLive(s, t); break;
      case "case": serverLive(s, t); break;
      case "tags": warehouseLive(s, t); break;
      case "request": receptionLive(s, t); break;
      case "requests": mailLive(s, t); break;
    }
  }

  /* 모니터와 우편함은 눌러서 목록의 그 줄을 고른다. 같은 목록이 옆의 표에 있으므로 마우스로만 쓴다 */
  function makeTargets() {
    if (!LIVE.includes(kind)) return;
    const boxes = kind === "list" ? monitors() : mailGeometry(current.items);
    targets.replaceChildren(...boxes.map(item => {
      const button = document.createElement("button");
      const p = P(item.x, item.y + (item.d || 0), item.z);
      button.type = "button";
      button.tabIndex = -1;
      button.setAttribute("aria-hidden", "true");
      Object.assign(button.style, {
        left: `${p[0] / W * 100}%`, top: `${p[1] / H * 100}%`,
        width: `${item.w / W * 100}%`, height: `${item.h / H * 100}%`,
        transform: `skewY(${Math.atan(item.left ? -B : A)}rad)`
      });
      button.addEventListener("pointerenter", e => {
        if (e.pointerType !== "touch") on.onHover?.(item.id);
      });
      button.addEventListener("pointerleave", () => on.onHover?.(null));
      button.addEventListener("click", () => on.onPick?.(item.id));
      return button;
    }));
  }

  const canPaint = () => current.visible && current.sized && !document.hidden && frame.isConnected;

  function stop() {
    if (animation) cancelAnimationFrame(animation);
    animation = 0;
    lastTime = 0;
  }

  function tick(now) {
    animation = 0;
    if (!canPaint()) return void (lastTime = 0);
    const dt = lastTime ? min(.05, (now - lastTime) / 1000) : 0;
    lastTime = now;
    const s = current;
    if (still()) s.assignmentAge = 10;
    else {
      s.time += dt;
      if (s.assigned) s.assignmentAge += dt;
    }
    if (s.dirty) paintStatic(s);
    paintLive(s);
    if (still()) lastTime = 0;
    else animation = requestAnimationFrame(tick);
  }

  function wake() {
    if (canPaint() && !animation) animation = requestAnimationFrame(tick);
  }

  /** 자리의 크기에 맞춘다 */
  function measure() {
    const { clientWidth: width, clientHeight: height } = slot;
    const mobile = innerWidth <= 700;
    const scale = min(width * (mobile ? .96 : .9) / W, height * .98 / H);
    current.sized = scale > .035;
    if (!current.sized) return stop();

    const [w, h] = [W * scale, H * scale];
    const dpr = min(2, window.devicePixelRatio || 1);
    const [bw, bh] = [w, h].map(n => max(1, Math.round(n * dpr)));
    Object.assign(frame.style, {
      left: `${(width - w) / 2}px`, top: `${(height - h) / 2}px`, width: `${w}px`, height: `${h}px`
    });
    unit = scale;
    person = mobile ? 1.08 : clamp(79 / (92 * unit), .96, 1.32);
    if (back.width !== bw || back.height !== bh) {
      back.width = front.width = bw;
      back.height = front.height = bh;
      current.dirty = true;
      // 크기를 바꾸면 그림이 지워지므로 다음 장면을 기다리지 않고 바로 다시 그린다
      if (canPaint()) {
        paintStatic(current);
        paintLive(current);
      }
    }
    wake();
  }

  function recolor() {
    C = palette();
    current.theme = look.read().theme;
    current.layerKey = "";
    current.dirty = true;
    wake();
  }

  function update(data) {
    const s = current;
    const before = JSON.stringify([s.items, s.workflow, s.assigned, s.grown, s.grade]);
    const first = s.pick === undefined && s.workflow === undefined;
    const assigned = data.assigned && !s.assigned;
    const moved = data.workflow !== s.workflow;
    Object.assign(s, { items: [], ...data });
    if (assigned) s.assignmentAge = first || still() ? 10 : 0;
    if (assigned || moved) Object.assign(s, { time: 0, pose: null, previous: null });
    const pick = s.items.some(item => item.id === data.pick) ? data.pick : s.items[0]?.id;
    if (pick !== s.shown) {
      s.previous = still() || !s.pose || s.shown === undefined ? null : s.pose.slice();
      s.started = s.time;
      s.dirty = true;
    }
    s.pick = s.shown = pick;
    if (before !== JSON.stringify([s.items, s.workflow, s.assigned, s.grown, s.grade])) {
      s.dirty = true;
      makeTargets();
    }
    wake();
  }

  const onVisible = () => document.hidden ? stop() : wake();
  const seen = new IntersectionObserver(entries => {
    current.visible = entries.at(-1).isIntersecting;
    if (current.visible) wake();
    else stop();
  });
  const resized = new ResizeObserver(measure);
  const unlook = look.subscribe(recolor);
  document.addEventListener("visibilitychange", onVisible);

  slot.append(frame);
  recolor();
  update(start);
  measure();
  seen.observe(frame);
  resized.observe(slot);

  return {
    update,
    destroy() {
      stop();
      seen.disconnect();
      resized.disconnect();
      unlook();
      document.removeEventListener("visibilitychange", onVisible);
      frame.remove();
    }
  };
}
