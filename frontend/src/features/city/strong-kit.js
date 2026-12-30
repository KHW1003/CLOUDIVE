/** 강함: 상자, 원통, 각기둥을 한 덩이로 모으는 코드. 덩이마다 한 번에 그려서 건물이 많아도 가볍다 */
import THREE from './three.js'

const T = THREE
const { PI, abs, cos, floor, hypot, max, min, sin, sqrt } = Math
const TAU = PI * 2
const clamp = (v, a, b) => max(a, min(b, v))
const sampleBox = new T.Box();
const BufferGeometry = Object.getPrototypeOf(Object.getPrototypeOf(sampleBox)).constructor;
const Attribute = sampleBox.getAttribute('position').constructor;
sampleBox.dispose();

const colorCache = new Map();

function parseColor(color) {
  if (typeof color === 'number') return color & 0xffffff;
  let hex = String(color).trim().replace(/^#/, '');
  if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
  const value = parseInt(hex, 16);
  if (!Number.isFinite(value)) throw new Error(`색을 읽을 수 없습니다. ${color}`);
  return value & 0xffffff;
}

function linearChannel(value) {
  const x = value / 255;
  return x <= .04045 ? x / 12.92 : Math.pow((x + .055) / 1.055, 2.4);
}

function linearColor(color) {
  const key = parseColor(color);
  let value = colorCache.get(key);
  if (!value) {
    value = [
      linearChannel((key >> 16) & 255),
      linearChannel((key >> 8) & 255),
      linearChannel(key & 255)
    ];
    if (colorCache.size > 4096) colorCache.clear();
    colorCache.set(key, value);
  }
  return value;
}

function rand(seed) {
  const text = String(seed);
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function triangulate(input) {
  const raw = input.map(p => [Number(p[0]), Number(p[1])]);
  if (raw.length < 3) return { points: [], triangles: [] };

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const p of raw) {
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) {
      throw new Error('다각형에 올바르지 않은 좌표가 있습니다.');
    }
    minX = min(minX, p[0]);
    maxX = max(maxX, p[0]);
    minZ = min(minZ, p[1]);
    maxZ = max(maxZ, p[1]);
  }

  const scale = max(maxX - minX, maxZ - minZ, 1e-9);
  const distanceEpsilon = scale * 1e-10;
  const epsilon = scale * scale * 1e-12;
  const same = (a, b) =>
    abs(a[0] - b[0]) <= distanceEpsilon &&
    abs(a[1] - b[1]) <= distanceEpsilon;

  const cross = (a, b, c) =>
    (b[0] - a[0]) * (c[1] - a[1]) -
    (b[1] - a[1]) * (c[0] - a[0]);

  const points = [];
  for (const p of raw) {
    if (!points.length || !same(points[points.length - 1], p)) points.push(p);
  }
  if (points.length > 1 && same(points[0], points[points.length - 1])) points.pop();

  let changed = true;
  while (changed && points.length > 3) {
    changed = false;
    for (let i = 0; i < points.length; i++) {
      const a = points[(i + points.length - 1) % points.length];
      const b = points[i];
      const c = points[(i + 1) % points.length];

      if (
        abs(cross(a, b, c)) <= epsilon &&
        (b[0] - a[0]) * (b[0] - c[0]) +
        (b[1] - a[1]) * (b[1] - c[1]) <= epsilon
      ) {
        points.splice(i, 1);
        changed = true;
        break;
      }
    }
  }

  if (points.length < 3) return { points: [], triangles: [] };

  let area = 0;
  for (let i = 1; i < points.length - 1; i++) {
    area += cross(points[0], points[i], points[i + 1]);
  }
  if (abs(area) <= epsilon) return { points: [], triangles: [] };
  if (area < 0) points.reverse();

  const remaining = points.map((_, i) => i);
  const triangles = [];

  while (remaining.length > 3) {
    let clipped = false;
    const n = remaining.length;

    for (let i = 0; i < n; i++) {
      const ia = remaining[(i + n - 1) % n];
      const ib = remaining[i];
      const ic = remaining[(i + 1) % n];
      const a = points[ia];
      const b = points[ib];
      const c = points[ic];

      if (cross(a, b, c) <= epsilon) continue;

      let occupied = false;
      for (const j of remaining) {
        if (j === ia || j === ib || j === ic) continue;
        const p = points[j];
        if (
          cross(a, b, p) >= -epsilon &&
          cross(b, c, p) >= -epsilon &&
          cross(c, a, p) >= -epsilon
        ) {
          occupied = true;
          break;
        }
      }

      if (occupied) continue;
      triangles.push([ia, ib, ic]);
      remaining.splice(i, 1);
      clipped = true;
      break;
    }

    if (!clipped) {
      let removed = false;
      for (let i = 0; i < remaining.length; i++) {
        const a = points[remaining[(i + remaining.length - 1) % remaining.length]];
        const b = points[remaining[i]];
        const c = points[remaining[(i + 1) % remaining.length]];
        if (abs(cross(a, b, c)) <= epsilon) {
          remaining.splice(i, 1);
          removed = true;
          break;
        }
      }
      if (!removed) throw new Error('다각형의 외곽선을 삼각형으로 나눌 수 없습니다.');
    }
  }

  if (remaining.length === 3) {
    const [a, b, c] = remaining;
    if (cross(points[a], points[b], points[c]) > epsilon) {
      triangles.push([a, b, c]);
    }
  }

  return { points, triangles };
}

function createBatch(resources) {
  let positions = [];
  let normals = [];
  let colors = [];
  let indices = [];

  function vertex(x, y, z, nx, ny, nz, color) {
    const index = positions.length / 3;
    positions.push(x, y, z);
    normals.push(nx, ny, nz);
    colors.push(color[0], color[1], color[2]);
    return index;
  }

  function flat(a, b, c, d, color) {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const length = hypot(nx, ny, nz);

    if (length < 1e-15) {
      if (d) flat(a, c, d, null, color);
      return;
    }

    nx /= length;
    ny /= length;
    nz /= length;

    const i = vertex(a[0], a[1], a[2], nx, ny, nz, color);
    vertex(b[0], b[1], b[2], nx, ny, nz, color);
    vertex(c[0], c[1], c[2], nx, ny, nz, color);
    indices.push(i, i + 1, i + 2);

    if (d) {
      vertex(d[0], d[1], d[2], nx, ny, nz, color);
      indices.push(i, i + 2, i + 3);
    }
  }

  function solid(bottom, top, color) {
    flat(bottom[0], bottom[1], bottom[2], bottom[3], color);
    flat(top[3], top[2], top[1], top[0], color);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      flat(bottom[i], top[i], top[j], bottom[j], color);
    }
  }

  function box(x, y, z, w, h, d, color, turn = 0) {
    if (!(w > 0 && h > 0 && d > 0)) return;
    const c = cos(turn);
    const s = sin(turn);
    const a = w * .5;
    const b = d * .5;
    const bottom = [];
    const top = [];

    for (const [u, v] of [[-a, -b], [a, -b], [a, b], [-a, b]]) {
      const px = x + c * u + s * v;
      const pz = z - s * u + c * v;
      bottom.push([px, y, pz]);
      top.push([px, y + h, pz]);
    }

    solid(bottom, top, linearColor(color));
  }

  function cyl(x, y, z, rTop, rBottom, h, color, seg = 16) {
    if (!(h > 0)) return;
    const rt = max(0, rTop);
    const rb = max(0, rBottom);
    if (!(rt > 0 || rb > 0)) return;

    const n = max(3, floor(seg));
    const col = linearColor(color);
    const slope = (rb - rt) / h;
    const normalScale = 1 / sqrt(1 + slope * slope);
    const start = positions.length / 3;
    const ring = [];

    for (let i = 0; i < n; i++) {
      const angle = TAU * i / n;
      const u = cos(angle);
      const v = sin(angle);
      ring.push([u, v]);

      vertex(
        x + rb * u, y, z + rb * v,
        u * normalScale, slope * normalScale, v * normalScale, col
      );

      vertex(
        x + rt * u, y + h, z + rt * v,
        u * normalScale, slope * normalScale, v * normalScale, col
      );
    }

    for (let i = 0; i < n; i++) {
      const a = start + i * 2;
      const b = start + ((i + 1) % n) * 2;
      if (rt > 0) indices.push(a, a + 1, b + 1);
      if (rb > 0) indices.push(a, b + 1, b);
    }

    function cap(radius, height, top) {
      if (radius <= 0) return;
      const ny = top ? 1 : -1;
      const center = vertex(x, height, z, 0, ny, 0, col);
      for (const [u, v] of ring) {
        vertex(x + radius * u, height, z + radius * v, 0, ny, 0, col);
      }
      for (let i = 0; i < n; i++) {
        const a = center + 1 + i;
        const b = center + 1 + (i + 1) % n;
        if (top) indices.push(center, b, a);
        else indices.push(center, a, b);
      }
    }

    cap(rb, y, false);
    cap(rt, y + h, true);
  }

  function ball(x, y, z, r, color, sy = 1) {
    if (!(r > 0 && sy > 0)) return;
    const across = 12;
    const down = 8;
    const col = linearColor(color);
    const start = positions.length / 3;

    for (let j = 0; j <= down; j++) {
      const latitude = -PI / 2 + PI * j / down;
      const horizontal = cos(latitude);
      const vertical = sin(latitude);
      const length = hypot(horizontal, vertical / sy);

      for (let i = 0; i < across; i++) {
        const angle = TAU * i / across;
        const u = horizontal * cos(angle);
        const v = horizontal * sin(angle);

        vertex(
          x + r * u,
          y + r * sy * vertical,
          z + r * v,
          u / length,
          vertical / sy / length,
          v / length,
          col
        );
      }
    }

    for (let j = 0; j < down; j++) {
      for (let i = 0; i < across; i++) {
        const a = start + j * across + i;
        const b = start + j * across + (i + 1) % across;
        const c = a + across;
        const d = b + across;
        if (j < down - 1) indices.push(a, c, d);
        if (j > 0) indices.push(a, d, b);
      }
    }
  }

  function prism(input, y, h, color) {
    if (!(h > 0)) return;
    const { points, triangles } = triangulate(input);
    if (!triangles.length) return;

    const col = linearColor(color);
    const bottom = [];
    const top = [];
    const start = positions.length / 3;

    for (const [x, z] of points) {
      bottom.push([x, y, z]);
      top.push([x, y + h, z]);
      vertex(x, y, z, 0, -1, 0, col);
    }
    for (const [x, z] of points) {
      vertex(x, y + h, z, 0, 1, 0, col);
    }

    const upper = start + points.length;
    for (const [a, b, c] of triangles) {
      indices.push(start + a, start + b, start + c);
      indices.push(upper + c, upper + b, upper + a);
    }

    for (let i = 0; i < points.length; i++) {
      const j = (i + 1) % points.length;
      flat(bottom[i], top[i], top[j], bottom[j], col);
    }
  }

  function bar(a, b, thick, color) {
    if (!(thick > 0)) return;

    let dx = b[0] - a[0];
    let dy = b[1] - a[1];
    let dz = b[2] - a[2];
    const length = hypot(dx, dy, dz);
    if (length < 1e-12) return;

    dx /= length;
    dy /= length;
    dz /= length;

    const horizontal = hypot(dx, dz);
    let ux, uy, uz;

    if (horizontal > 1e-8) {
      ux = dz / horizontal;
      uy = 0;
      uz = -dx / horizontal;
    } else {
      ux = 1;
      uy = 0;
      uz = 0;
    }

    const vx = uy * dz - uz * dy;
    const vy = uz * dx - ux * dz;
    const vz = ux * dy - uy * dx;
    const half = thick * .5;
    const bottom = [];
    const top = [];

    for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const ox = half * (s * ux + t * vx);
      const oy = half * (s * uy + t * vy);
      const oz = half * (s * uz + t * vz);
      bottom.push([a[0] + ox, a[1] + oy, a[2] + oz]);
      top.push([b[0] + ox, b[1] + oy, b[2] + oz]);
    }

    solid(bottom, top, linearColor(color));
  }

  function mesh(options = {}) {
    const {
      opacity = 1,
      glow = 0,
      cast = true,
      receive = true
    } = options;

    const geometry = new BufferGeometry();
    resources.geometries.add(geometry);

    geometry.setAttribute('position', new Attribute(new Float32Array(positions), 3));
    geometry.setAttribute('normal', new Attribute(new Float32Array(normals), 3));
    geometry.setAttribute('color', new Attribute(new Float32Array(colors), 3));
    geometry.setIndex(indices);

    if (positions.length) {
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
    }

    const alpha = clamp(opacity, 0, 1);
    const material = new T.Material({
      color: 0xffffff,
      vertexColors: true,
      opacity: alpha,
      transparent: alpha < 1,
      depthWrite: alpha >= 1
    });

    resources.materials.add(material);

    const emission = clamp(glow, 0, 1);
    if (emission > 0) {
      material.onBeforeCompile = shader => {
        shader.uniforms.cityGlow = { value: emission };
        shader.fragmentShader =
          'uniform float cityGlow;\n' +
          shader.fragmentShader.replace(
            '#include <emissivemap_fragment>',
            `#include <emissivemap_fragment>
             #if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
               totalEmissiveRadiance += vColor.rgb * cityGlow;
             #endif`
          );
      };
      material.customProgramCacheKey = () => 'city-glow';
    }

    const result = new T.Mesh(geometry, material);
    result.castShadow = Boolean(cast);
    result.receiveShadow = Boolean(receive);

    if (!indices.length) result.visible = false;

    positions = [];
    normals = [];
    colors = [];
    indices = [];

    return result;
  }

  return { box, cyl, ball, prism, bar, mesh };
}

/** resources 에는 다 쓴 뒤 지울 모양과 재료를 담는다 */
export const createKit = (resources) => ({ rand, batch: () => createBatch(resources) })
