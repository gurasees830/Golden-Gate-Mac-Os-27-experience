/*
 * A small ray tracer that renders the Golden Gate wallpapers from scratch: no photographs, no
 * downloaded models. The bridge is built from its real dimensions (metres), the fog is a volume lit
 * by the sun, the sky is a scattering model, and the hills and water are noise.
 *
 *   gcc -O3 -march=native -ffast-math -fopenmp scene.c -o scene -lm
 *   ./scene day|golden|night <width> <height> <samples per axis> out.raw [layers]
 *
 * out.raw holds linear RGB floats. With `layers` it holds nine floats per pixel instead, for the
 * moving version of the wallpaper: the scene without bridge or fog (3), the light the fog adds (3),
 * how much light the fog lets through, how much of the bridge shows, and how much of its ropes.
 *
 * CROP=x0,y0,x1,y1 in the environment renders only that part, for trying things out.
 *
 * x points right when you face along the bridge, y up, z from the near tower (0) to the far one (1280).
 */
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define PI 3.14159265f
typedef struct { float x, y, z; } v3;
static inline v3 V(float x, float y, float z) { v3 r = {x, y, z}; return r; }
static inline v3 add(v3 a, v3 b) { return V(a.x + b.x, a.y + b.y, a.z + b.z); }
static inline v3 sub(v3 a, v3 b) { return V(a.x - b.x, a.y - b.y, a.z - b.z); }
static inline v3 mul(v3 a, v3 b) { return V(a.x * b.x, a.y * b.y, a.z * b.z); }
static inline v3 sc(v3 a, float s) { return V(a.x * s, a.y * s, a.z * s); }
static inline v3 mad(v3 a, v3 b, float s) { return V(a.x + b.x * s, a.y + b.y * s, a.z + b.z * s); }
static inline float dot(v3 a, v3 b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static inline v3 cross(v3 a, v3 b) { return V(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x); }
static inline v3 norm(v3 a) { return sc(a, 1.f / sqrtf(dot(a, a) + 1e-20f)); }
static inline float mixf(float a, float b, float t) { return a + (b - a) * t; }
static inline v3 mix3(v3 a, v3 b, float t) { return add(sc(a, 1 - t), sc(b, t)); }
static inline float clampf(float x, float a, float b) { return x < a ? a : x > b ? b : x; }
static inline float sat(float x) { return clampf(x, 0, 1); }
static inline float smooth(float a, float b, float x) { float t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); }
static inline float gauss(float x, float s) { return expf(-x * x / (2 * s * s)); }

/* ------------------------------------------------------------------ noise */
static inline uint32_t mixh(uint32_t h) { h ^= h >> 15; h *= 0x2c1b3c6du; h ^= h >> 12; h *= 0x297a2d39u; h ^= h >> 15; return h; }
static inline float h3(int x, int y, int z) { return (float)(mixh((uint32_t)x * 0x8da6b343u ^ (uint32_t)y * 0xd8163841u ^ (uint32_t)z * 0xcb1ab31fu) >> 8) * (1.f / 16777216.f); }
static inline float h1(int x) { return h3(x, 17, 91); }
static inline float q5(float t) { return t * t * t * (t * (t * 6 - 15) + 10); }
static float vn2(float x, float y, int s) {
  float fx = floorf(x), fy = floorf(y);
  int X = (int)fx, Y = (int)fy;
  float u = q5(x - fx), v = q5(y - fy);
  float a = h3(X, Y, s), b = h3(X + 1, Y, s), c = h3(X, Y + 1, s), d = h3(X + 1, Y + 1, s);
  return mixf(mixf(a, b, u), mixf(c, d, u), v);
}
static float vn3(float x, float y, float z) {
  float fx = floorf(x), fy = floorf(y), fz = floorf(z);
  int X = (int)fx, Y = (int)fy, Z = (int)fz;
  float u = q5(x - fx), v = q5(y - fy), w = q5(z - fz);
  float a = mixf(mixf(h3(X, Y, Z), h3(X + 1, Y, Z), u), mixf(h3(X, Y + 1, Z), h3(X + 1, Y + 1, Z), u), v);
  float b = mixf(mixf(h3(X, Y, Z + 1), h3(X + 1, Y, Z + 1), u), mixf(h3(X, Y + 1, Z + 1), h3(X + 1, Y + 1, Z + 1), u), v);
  return mixf(a, b, w);
}
static float fbm2(float x, float y, int oct, int s) {
  float a = 0.5f, r = 0, t = 0;
  for (int i = 0; i < oct; i++) {
    r += a * vn2(x, y, s + i); t += a; a *= 0.5f;
    float nx = 1.616f * x + 1.212f * y, ny = -1.212f * x + 1.616f * y; x = nx; y = ny;
  }
  return r / t;
}
/* rounded lumps with sharp creases between them: bushes, trees, the tops of a fog bank */
static float puff2(float x, float y, int oct, int s) {
  float a = 0.5f, r = 0, t = 0;
  for (int i = 0; i < oct; i++) {
    float n = fabsf(vn2(x, y, s + i) * 2 - 1);
    r += a * n; t += a; a *= 0.5f;
    float nx = 1.616f * x + 1.212f * y, ny = -1.212f * x + 1.616f * y; x = nx; y = ny;
  }
  return r / t;
}
static float puff3(float x, float y, float z, int oct) {
  float a = 0.5f, r = 0, t = 0;
  for (int i = 0; i < oct; i++) {
    float n = vn3(x, y, z) * 2 - 1;
    r += a * sqrtf(n * n + 0.004f); t += a; a *= 0.52f;
    float nx = 1.62f * x + 1.17f * z, nz = -1.17f * x + 1.62f * z; x = nx + 3.1f; z = nz + 1.7f; y = y * 2.03f + 5.3f;
  }
  return r / t;
}

/* ------------------------------------------------------------------ the look of each version */
typedef struct {
  int night;
  v3 sun;            /* direction to the sun (or the moon) */
  v3 sunE;           /* its light at the ground */
  v3 skyUp, skySide; /* ambient light from above and from the horizon */
  v3 fogUp;          /* light coming back up from the fog */
  v3 haze;           /* distance haze, extinction per metre */
  float cover;       /* how much of the strait the fog fills */
} Look;
static Look L;
static int mode; /* 0 day, 1 golden, 2 night */

/* ------------------------------------------------------------------ sky */
#define RG 6360e3f
#define RA 6420e3f
static float raySphere(float r, float mu, float R) { float d = r * r * (mu * mu - 1) + R * R; return d < 0 ? -1 : -r * mu + sqrtf(d); }
static const v3 bR = {5.8e-6f, 13.5e-6f, 33.1e-6f}, bO = {0.65e-6f, 1.881e-6f, 0.085e-6f};
static float bM = 7e-6f;
/* sunlight that reaches the ground, after the air has taken its share (Rayleigh, haze and ozone) */
static v3 sunAtGround(float mu) {
  const int N = 40; float r = RG + 120, t = raySphere(r, mu, RA), s = t / N, dr = 0, dm = 0, dz = 0;
  for (int i = 0; i < N; i++) {
    float q = (i + 0.5f) * s, h = fmaxf(0, sqrtf(r * r + q * q + 2 * r * mu * q) - RG);
    dr += expf(-h / 7994.f) * s; dm += expf(-h / 1200.f) * s; dz += fmaxf(0, 1 - fabsf(h - 25e3f) / 15e3f) * s;
  }
  return V(expf(-(bR.x * dr + 1.1f * bM * dm + bO.x * dz)), expf(-(bR.y * dr + 1.1f * bM * dm + bO.y * dz)), expf(-(bR.z * dr + 1.1f * bM * dm + bO.z * dz)));
}
/* four bands of colour from the horizon up, each mixed from the side away from the sun to the side near it */
static const v3 BAND[3][4][2] = {
  {{{1.55f, 1.86f, 2.10f}, {1.95f, 2.10f, 2.15f}}, {{0.92f, 1.40f, 1.98f}, {1.22f, 1.62f, 2.05f}}, {{0.36f, 0.78f, 1.56f}, {0.50f, 0.94f, 1.68f}}, {{0.105f, 0.33f, 0.94f}, {0.13f, 0.37f, 0.98f}}},
  {{{1.05f, 0.62f, 0.52f}, {2.60f, 1.34f, 0.56f}}, {{0.78f, 0.48f, 0.54f}, {1.95f, 0.86f, 0.40f}}, {{0.27f, 0.28f, 0.52f}, {0.62f, 0.38f, 0.44f}}, {{0.048f, 0.095f, 0.285f}, {0.070f, 0.110f, 0.290f}}},
  {{{0.042f, 0.055f, 0.108f}, {0.310f, 0.140f, 0.090f}}, {{0.026f, 0.040f, 0.091f}, {0.125f, 0.070f, 0.092f}}, {{0.0085f, 0.0175f, 0.0500f}, {0.0175f, 0.0220f, 0.0560f}}, {{0.0020f, 0.0048f, 0.0165f}, {0.0023f, 0.0050f, 0.0168f}}},
};
static const float BANDAT[3][4] = {{0, 0.075f, 0.24f, 0.58f}, {0, 0.065f, 0.20f, 0.44f}, {0, 0.055f, 0.19f, 0.44f}};
static v3 glowDir;
static v3 sky(v3 d) {
  float e = sat(d.y), l = sqrtf(d.x * d.x + d.z * d.z) + 1e-6f, w = 0.5f + 0.5f * (d.x * glowDir.x + d.z * glowDir.z) / l; w = powf(w, mode ? 2.2f : 1.4f);
  const float *at = BANDAT[mode]; v3 c = mix3(BAND[mode][0][0], BAND[mode][0][1], w);
  for (int i = 1; i < 4; i++) c = mix3(c, mix3(BAND[mode][i][0], BAND[mode][i][1], w), smooth(at[i - 1], at[i], e));
  return c;
}
static v3 skyWithClouds(v3 d) {
  v3 c = sky(d);
  if (d.y < 0.004f) return c;
  float cs = dot(d, L.sun);
  if (!L.night) c = add(c, sc(L.sunE, 0.9f * smooth(0.99994f, 0.99998f, cs) * 40));
  else { /* stars */
    float u = atan2f(d.x, d.z) * 260, v = asinf(d.y) * 260; int X = (int)floorf(u), Y = (int)floorf(v); float s = 0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      float r = h3(X + i, Y + j, 5); if (r < 0.90f) continue;
      float dx = X + i + h3(X + i, Y + j, 6) - u, dy = Y + j + h3(X + i, Y + j, 7) - v, b = powf(h3(X + i, Y + j, 8), 9);
      s += (0.05f + b) * expf(-(dx * dx + dy * dy) * 60);
    }
    c = add(c, sc(V(0.8f, 0.88f, 1.f), s * 0.42f * smooth(0.06f, 0.42f, d.y)));
  }
  /* high thin cloud, combed out by the wind */
  float k = 7000 / (d.y + 0.05f), x = d.x * k, z = d.z * k;
  float wx = fbm2(x / 9000, z / 9000, 4, 40) * 2 - 1, wz = fbm2(x / 9000 + 7, z / 9000 + 3, 4, 50) * 2 - 1;
  float a1 = (x * 0.82f + z * 0.57f) / 11000 + wx * 0.85f, a2 = (-x * 0.57f + z * 0.82f) / 2900 + wz * 0.95f;
  float big = fbm2(x / 15000 + 2.3f, z / 15000 + 8.1f, 3, 70), n = fbm2(a1, a2, 7, 60);
  float dn = smooth(mode == 1 ? 0.53f : 0.50f, mode == 1 ? 0.80f : 0.86f, n * 0.66f + big * 0.48f) * smooth(0.02f, 0.12f, d.y);
  float ph = 0.55f + 2.2f * powf(sat(cs), 10);
  v3 lit = add(sc(L.sunE, 0.125f * ph), sc(L.skyUp, 0.24f));
  if (mode == 1) lit = add(sc(V(L.sunE.x * 1.15f, L.sunE.y * 0.92f, L.sunE.z * 1.35f), 0.16f * ph), sc(L.skyUp, 0.20f));
  if (L.night) lit = V(0.030f, 0.032f, 0.066f);
  return mix3(c, lit, dn * (L.night ? 0.42f : 0.72f));
}

/* ------------------------------------------------------------------ fog */
static float fogTop(float x, float z) {
  float n = fbm2(x / 900 + 3.7f, z / 620 + 1.2f, 3, 100);
  float t = 12 + 60 * n;
  t += 30 * smooth(1000, 2600, z) + 22 * smooth(300, 1500, x) * smooth(200, 1200, z);          /* thicker out to sea and beyond */
  t += 20 * gauss(z - 1180, 330) * gauss(x - 60, 420);                                           /* rolls through at the far tower */
  return t;
}
static float fogHole(float x, float z) { /* where the fog has not reached: open water nearer the camera */
  float n = fbm2(x / 430 + 11, z / 290 + 4, 5, 130), edge = z + 0.30f * x + 330 * (fbm2(x / 760 + 2, z / 760 + 9, 3, 150) - 0.5f);
  float open = smooth(560, -60, edge);
  return smooth(0.0f, 0.24f, n - 0.27f - open * (0.40f - L.cover));
}
static float fog(v3 p, int oct) {
  if (p.y > 190 || p.y < -2) return 0;
  float top = fogTop(p.x, p.z), H = 44, d = (top - p.y) / H;
  if (d < -0.62f) return 0;
  float n = puff3(p.x / 175 + 5, p.y / 92, p.z / 135, oct);
  d += (n - 0.36f) * 1.95f;
  if (d <= 0) return 0;
  float dn = smooth(0, 0.62f, d) * fogHole(p.x, p.z);
  dn *= mixf(0.45f, 1, smooth(0, 14, p.y)); /* thinner just above the water */
  return dn * 0.036f;
}
static float fogToSun(v3 p) {
  float s = 7, t = 0, tau = 0;
  for (int i = 0; i < 7; i++) { tau += fog(mad(p, L.sun, t + s * 0.5f), i < 3 ? 3 : 2) * s; t += s; s *= 1.75f; if (p.y + L.sun.y * t > 190) break; }
  return tau;
}

/* ------------------------------------------------------------------ the bridge */
#define DECK 67.f
#define HALF 13.7f       /* half the distance between the two cables */
#define SPAN 1280.f
#define SIDE 343.f
#define TOP 227.f
typedef struct { v3 c, h; float ao; } Box;
static Box tb[512]; static int ntb;
static void box(float x0, float x1, float y0, float y1, float z0, float z1) {
  Box b = {V((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), V((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2), 1}; tb[ntb++] = b;
}
static void buildTower(void) {
  const float lv[6] = {0, DECK - 4, 110, 152, 191, TOP}, w[5] = {10.2f, 9.0f, 8.0f, 7.1f, 6.2f}, d[5] = {16.4f, 13.8f, 11.9f, 10.3f, 8.9f};
  for (int s = -1; s <= 1; s += 2) {
    float x = s * HALF;
    box(x - 7.5f, x + 7.5f, -2, 9, -11, 11); /* pier */
    for (int i = 0; i < 5; i++) {
      float a = w[i] / 2, b = d[i] / 2, y0 = lv[i], y1 = lv[i + 1];
      /* stepped corners give the tower its vertical lines */
      box(x - a, x + a, y0, y1, -b * 0.46f, b * 0.46f);
      box(x - a * 0.84f, x + a * 0.84f, y0, y1 + 0.7f, -b * 0.72f, b * 0.72f);
      box(x - a * 0.62f, x + a * 0.62f, y0, y1 + 1.5f, -b * 0.90f, b * 0.90f);
      box(x - a * 0.34f, x + a * 0.34f, y0, y1 + 2.2f, -b, b);
      if (i > 0) box(x - w[i - 1] / 2 * 0.97f, x + w[i - 1] / 2 * 0.97f, y0 - 0.2f, y0 + 1.5f, -d[i - 1] / 2 * 0.86f, d[i - 1] / 2 * 0.86f);
    }
    box(x - 2.7f, x + 2.7f, TOP, TOP + 3.0f, -3.9f, 3.9f); /* cable saddle */
    box(x - 1.8f, x + 1.8f, TOP + 3.0f, TOP + 4.3f, -2.6f, 2.6f);
  }
  /* portal struts, taller towards the road */
  const float st[4] = {110, 152, 191, TOP - 1}, sh[4] = {17.0f, 13.5f, 12.0f, 11.0f};
  for (int i = 0; i < 4; i++) {
    float in = HALF - w[i + 1] / 2 + 0.6f, z = d[i + 1] / 2 * 0.62f, y1 = st[i], y0 = y1 - sh[i];
    box(-in, in, y0 + 2.0f, y1 - 1.2f, -z * 0.80f, z * 0.80f);
    box(-in, in, y1 - 2.4f, y1, -z, z);
    box(-in, in, y0 + 1.0f, y0 + 2.6f, -z * 0.94f, z * 0.94f);
    for (int k = -4; k <= 4; k++) { float x = k * in / 4.6f; box(x - 0.52f, x + 0.52f, y0 + 2.4f, y1 - 1.6f, -z * 0.95f, z * 0.95f); }
    for (int s = -1; s <= 1; s += 2) for (int k = 0; k < 4; k++) { /* stepped brackets */
      float x = s * in, a = 1.05f * (4 - k); box(fminf(x, x - s * a), fmaxf(x, x - s * a), y0 + 1.2f - (k + 1) * 1.35f, y0 + 1.4f - k * 1.35f, -z * 0.80f, z * 0.80f);
    }
  }
  box(-HALF, HALF, DECK - 15, DECK - 9, -4.0f, 4.0f); /* under the road */
  box(-HALF, HALF, 11, 16, -4.5f, 4.5f);
}
typedef struct { float t; v3 n; int m; float a; } Hit; /* m: material */
enum { SKY, STEEL, ROAD, CAR, WATER, LAND, CITY, CABLE };
static inline int slab(v3 o, v3 inv, v3 c, v3 h, float tmax, float *t, v3 *n) {
  float ax = (c.x - h.x - o.x) * inv.x, bx = (c.x + h.x - o.x) * inv.x, ay = (c.y - h.y - o.y) * inv.y, by = (c.y + h.y - o.y) * inv.y, az = (c.z - h.z - o.z) * inv.z, bz = (c.z + h.z - o.z) * inv.z;
  float x0 = fminf(ax, bx), x1 = fmaxf(ax, bx), y0 = fminf(ay, by), y1 = fmaxf(ay, by), z0 = fminf(az, bz), z1 = fmaxf(az, bz);
  float t0 = fmaxf(x0, fmaxf(y0, z0)), t1 = fminf(x1, fminf(y1, z1));
  if (t0 > t1 || t1 < 1e-3f || t0 > tmax || t0 < 1e-3f) return 0;
  *t = t0;
  if (n) *n = t0 == x0 ? V(inv.x > 0 ? -1 : 1, 0, 0) : t0 == y0 ? V(0, inv.y > 0 ? -1 : 1, 0) : V(0, 0, inv.z > 0 ? -1 : 1);
  return 1;
}
static inline int hits(v3 o, v3 inv, v3 c, v3 h, float tmax) {
  float ax = (c.x - h.x - o.x) * inv.x, bx = (c.x + h.x - o.x) * inv.x, ay = (c.y - h.y - o.y) * inv.y, by = (c.y + h.y - o.y) * inv.y, az = (c.z - h.z - o.z) * inv.z, bz = (c.z + h.z - o.z) * inv.z;
  float t0 = fmaxf(fminf(ax, bx), fmaxf(fminf(ay, by), fminf(az, bz))), t1 = fminf(fmaxf(ax, bx), fminf(fmaxf(ay, by), fmaxf(az, bz)));
  return t0 <= t1 && t1 > 1e-3f && t0 < tmax;
}
static inline float cableY(float z) {
  const float low = DECK + 4.2f, hi = TOP + 1.6f;
  if (z >= 0 && z <= SPAN) { float k = (z - SPAN / 2) / (SPAN / 2); return low + (hi - low) * k * k; }
  float t = z < 0 ? -z / SIDE : (z - SPAN) / SIDE; return mixf(hi, DECK + 2, t) - 4 * 11 * t * (1 - t);
}
static inline float cableSlope(float z) { return (cableY(z + 0.5f) - cableY(z - 0.5f)); }
static int trussAt(float y, float z) { /* pattern of the stiffening truss between y0 and y1 */
  const float y1 = DECK - 0.9f, y0 = DECK - 8.5f, P = 7.62f;
  if (y > y1 - 0.85f || y < y0 + 0.85f) return 1;
  float k = floorf(z / P), f = z - k * P; if (f < 0.36f || f > P - 0.36f) return 1;
  float u = f / P, v = (y - y0) / (y1 - y0); if ((int)k & 1) u = 1 - u;
  return fabsf(u - v) * P * 0.72f < 0.40f;
}
static v3 carAt(int lane, int k, float *len) { /* paint */
  float r = h3(lane, k, 301); *len = 2.2f + 0.5f * h3(lane, k, 302);
  if (r < 0.30f) return V(0.62f, 0.63f, 0.64f); if (r < 0.52f) return V(0.030f, 0.032f, 0.036f); if (r < 0.72f) return V(0.22f, 0.23f, 0.25f);
  if (r < 0.84f) return V(0.05f, 0.10f, 0.24f); if (r < 0.93f) return V(0.34f, 0.03f, 0.03f); return V(0.55f, 0.42f, 0.10f);
}
static void bridge(v3 o, v3 d, Hit *h, v3 *paint) {
  v3 inv = V(1 / (fabsf(d.x) < 1e-7f ? 1e-7f : d.x), 1 / (fabsf(d.y) < 1e-7f ? 1e-7f : d.y), 1 / (fabsf(d.z) < 1e-7f ? 1e-7f : d.z));
  float t; v3 n;
  for (int k = 0; k < 2; k++) {
    v3 q = V(o.x, o.y, o.z - k * SPAN);
    if (hits(q, inv, V(0, 115, 0), V(21.5f, 118, 11.5f), h->t)) {
      for (int i = 0; i < ntb; i++) if (slab(q, inv, tb[i].c, tb[i].h, h->t, &t, &n)) { h->t = t; h->n = n; h->m = STEEL; }
      for (int s = -1; s <= 1; s += 2) { /* cross-bracing below the road */
        float tz = (s * 5.0f - q.z) * inv.z; if (tz < 1e-3f || tz > h->t) continue;
        float x = q.x + d.x * tz, y = q.y + d.y * tz; if (fabsf(x) > HALF - 4 || y < 14 || y > DECK - 14) continue;
        float v = (y - 15) / (DECK - 30), u = x / (HALF - 4.6f); v = (v - floorf(v * 1.f)) * 2 - 1;
        if (fabsf(fabsf(u) - fabsf(v)) < 0.17f) { h->t = tz; h->n = V(0, 0, d.z > 0 ? -1 : 1); h->m = STEEL; }
      }
    }
  }
  if (hits(o, inv, V(0, DECK - 3.4f, SPAN / 2), V(HALF + 1, 5.6f, SPAN / 2 + SIDE), h->t)) {
    if (slab(o, inv, V(0, DECK - 0.5f, SPAN / 2), V(HALF + 0.5f, 0.5f, SPAN / 2 + SIDE), h->t, &t, &n)) { h->t = t; h->n = n; h->m = n.y > 0.5f ? ROAD : STEEL; }
    for (int s = -1; s <= 1; s++) for (int e = -1; e <= 1; e += 2) { /* truss, front and back plates */
      if (!s) continue;
      float tx = (s * HALF + e * 0.28f - o.x) * inv.x; if (tx < 1e-3f || tx > h->t) continue;
      float y = o.y + d.y * tx, z = o.z + d.z * tx; if (y > DECK - 0.9f || y < DECK - 8.5f || z < -SIDE || z > SPAN + SIDE) continue;
      if (trussAt(y, z)) { h->t = tx; h->n = V(d.x > 0 ? -1 : 1, 0, 0); h->m = STEEL; }
    }
    float ty = (DECK - 8.5f - o.y) * inv.y; /* lower bracing */
    if (ty > 1e-3f && ty < h->t) {
      float x = o.x + d.x * ty, z = o.z + d.z * ty;
      if (fabsf(x) < HALF && z > -SIDE && z < SPAN + SIDE) { float f = fabsf(z / 7.62f - roundf(z / 7.62f)) * 7.62f; if (f < 0.4f || fabsf(x) > HALF - 0.6f) { h->t = ty; h->n = V(0, d.y > 0 ? -1 : 1, 0); h->m = STEEL; } }
    }
    if (paint) for (int l = 0; l < 6; l++) { /* traffic */
      float cx = -8.0f + l * 3.2f, tl = (cx - o.x) * inv.x; if (tl < 1e-3f) continue;
      float z = o.z + d.z * tl, S = 34 + 9 * (l % 3); int k0 = (int)floorf(z / S);
      for (int k = k0 - 1; k <= k0 + 1; k++) {
        if (h3(l, k, 300) < 0.34f) continue;
        float len; v3 c = carAt(l, k, &len), p = V(cx, DECK + 0.72f, (k + 0.2f + 0.6f * h3(l, k, 303)) * S);
        if (slab(o, inv, p, V(0.92f, 0.46f, len), h->t, &t, &n)) { h->t = t; h->n = n; h->m = CAR; *paint = c; }
        p.y += 0.72f; p.z -= 0.2f; if (slab(o, inv, p, V(0.78f, 0.34f, len * 0.55f), h->t, &t, &n)) { h->t = t; h->n = n; h->m = CAR; *paint = n.y > 0.5f ? c : V(0.03f, 0.035f, 0.04f); }
      }
    }
  }
  for (int s = -1; s <= 1; s += 2) { /* main cables */
    float tx = (s * HALF - o.x) * inv.x; if (tx < 1e-3f || tx > h->t) continue;
    float y = o.y + d.y * tx, z = o.z + d.z * tx; if (z < -SIDE || z > SPAN + SIDE) continue;
    float dy = y - cableY(z); if (fabsf(dy) > 4) continue;
    v3 T = norm(V(0, cableSlope(z), 1)), c = cross(d, T); float l = sqrtf(dot(c, c)), dist = dy * c.y / l, R = 0.50f;
    float band = fabsf(z / 15.24f - roundf(z / 15.24f)) * 15.24f; if (band < 0.5f) R = 0.62f;
    if (fabsf(dist) < R) {
      v3 a = sc(c, 1 / l), b = norm(cross(T, a)); if (dot(b, d) > 0) b = sc(b, -1);
      float q = dist / R; h->t = tx; h->n = norm(add(sc(a, q), sc(b, sqrtf(1 - q * q)))); h->m = CABLE;
    }
  }
}
static int bridgeShadow(v3 p, v3 d) {
  v3 inv = V(1 / (fabsf(d.x) < 1e-7f ? 1e-7f : d.x), 1 / (fabsf(d.y) < 1e-7f ? 1e-7f : d.y), 1 / (fabsf(d.z) < 1e-7f ? 1e-7f : d.z));
  int a = hits(p, inv, V(0, 115, 0), V(21.5f, 118, 11.5f), 1e9f), b = hits(p, inv, V(0, 115, SPAN), V(21.5f, 118, 11.5f), 1e9f), c = hits(p, inv, V(0, DECK - 3.4f, SPAN / 2), V(HALF + 1, 5.6f, SPAN / 2 + SIDE), 1e9f);
  if (!a && !b && !c) return 0;
  Hit h = {1e9f, {0, 0, 0}, SKY, 0}; bridge(p, d, &h, NULL); return h.m != SKY;
}

/* ------------------------------------------------------------------ land, city, water */
static float land(float x, float z, int oct, float fine) {
  float h = -20;
  if (z < 60 && z > -900) { /* the headland beside the camera */
    float cz = -96 + 60 * (fbm2(x / 150, 3.3f, 3, 200) - 0.5f), s = sat((cz - z) / 250), e = smooth(292, 150, x + 0.42f * (z + 480));
    float hh = 118 * powf(s, 0.62f) * e; hh += (fbm2(x / 62, z / 62, oct < 6 ? oct : 6, 210) - 0.5f) * 30 * sat(s * 2) * e;
    if (fine > 0) hh += (puff2(x / 7.5f, z / 7.5f, 3, 220) * 2.6f + puff2(x / 2.1f, z / 2.1f, 3, 230) * 0.9f * sat(fine * 2)) * sat(s * 4);
    h = fmaxf(h, hh - 6);
  }
  if (z > 1500) { /* the city side */
    float c = 1610 + 260 * (fbm2(x / 900, 1.7f, 3, 240) - 0.5f) + 1500 * smooth(900, 3600, x) + 900 * smooth(-500, -2600, x);
    float s = smooth(0, 420, z - c); float hill = 26 + 118 * fbm2(x / 1250, z / 1250, oct, 250);
    hill += 235 * gauss(x - 1500, 620) * gauss(z - 9300, 900) + 205 * gauss(x - 2650, 700) * gauss(z - 9000, 800) + 120 * gauss(x - 250, 900) * gauss(z - 7600, 900);
    if (fine > 0 && z < 5200) hill += puff2(x / 34, z / 34, 3, 260) * 15 * smooth(0.36f, 0.56f, fbm2(x / 500, z / 500, 3, 270));
    h = fmaxf(h, s * hill - 8 + 4 * s);
    float e = smooth(-6400, -9800, x + 0.30f * (z - 9000)); h = fmaxf(h, e * (120 + 560 * fbm2(x / 3600, z / 3600, oct, 280) + 60 * puff2(x / 900, z / 900, 3, 290)) - 10); /* hills across the bay */
  }
  return h;
}
static int landHit(v3 o, v3 d, float tmax, float *tt) {
  if (d.y > 0.045f) return 0;
  float t = 8, pt = 0, pd = 1e9f;
  for (int i = 0; i < 420 && t < tmax; i++) {
    v3 p = mad(o, d, t);
    if (p.y > 640) return 0;
    if (p.z > 60 && p.z < 1500 && d.z > 0) { t = fmaxf(t + 1, (1500 - o.z) / d.z + 0.5f); pt = t; pd = 1e9f; continue; }
    float g = p.y - land(p.x, p.z, t < 900 ? 6 : 5, t < 900 ? 1 : 0.5f);
    if (g < 0) { float a = pt, b = t; if (pd < 1e8f) for (int k = 0; k < 7; k++) { float m = (a + b) / 2; v3 q = mad(o, d, m); if (q.y < land(q.x, q.z, t < 900 ? 6 : 5, t < 900 ? 1 : 0.5f)) b = m; else a = m; } *tt = b; return 1; }
    pt = t; pd = g; t += fmaxf(g * 0.42f, 0.12f + t * 0.0016f);
  }
  return 0;
}
static Box city[1024]; static int ncity, spireAt;
static void buildCity(void) {
  for (int i = 0; i < 430; i++) {
    float a = h3(i, 1, 400) * 2 - 1, b = h3(i, 2, 400) * 2 - 1, r = h3(i, 3, 400);
    float x = -2350 + a * fabsf(a) * 620 + a * 420, z = 7300 + b * 900, dx = (x + 2400) / 360;
    float tall = expf(-dx * dx) + 0.40f * gauss(x + 1750, 190), hh = 18 + 34 * h3(i, 4, 400) + tall * (36 + 190 * r * r * r), w = 10 + 13 * h3(i, 5, 400), g = land(x, z, 5, 0) - 4;
    Box k = {V(x, g + hh / 2, z), V(w, hh / 2, w * (0.7f + 0.7f * h3(i, 6, 400))), h3(i, 7, 400)}; city[ncity++] = k;
    if (hh > 120 && h3(i, 8, 400) > 0.4f) { Box c = {V(x, g + hh + 7, z), V(w * 0.55f, 9, w * 0.5f), k.ao}; city[ncity++] = c; }
  }
  /* one tall slender tower with a tapered top */
  for (int i = 0; i < 14; i++) { float f = i / 13.f; Box k = {V(-2290, 40 + 120 + i * 10.f, 6900), V(23 - 12 * f * f, 5.5f, 23 - 12 * f * f), 0.2f}; if (!i) { k.c.y = 95; k.h.y = 70; } city[ncity++] = k; }
  /* a radio mast on the hill */
  float g = land(1500, 9300, 5, 0); spireAt = ncity;
  for (int s = -1; s <= 1; s++) { Box k = {V(1500 + s * 17, g + 135, 9300 + (s ? 0 : 22)), V(2.0f, 145, 2.0f), 0}; city[ncity++] = k; }
  for (int s = 0; s < 4; s++) { Box k = {V(1500, g + 55 + s * 55, 9300), V(19, 2.2f, 2.f), 0}; city[ncity++] = k; }
}
static v3 waterNormal(float x, float z, float t) {
  float e = fmaxf(0.25f, t * 0.0009f), a = 0; (void)a;
  int oct = t < 700 ? 6 : t < 2500 ? 5 : 3;
#define WH(X, Z) (fbm2((X) / 21, (Z) / 11, oct, 500) * 2.1f + fbm2((X) / 90 + 4, (Z) / 60, 3, 520) * 2.6f)
  float h = WH(x, z), hx = WH(x + e, z), hz = WH(x, z + e);
  float k = 0.95f / (1 + t * 0.0020f);
  return norm(V(-(hx - h) / e * k, 1, -(hz - h) / e * k));
}

/* ------------------------------------------------------------------ light on surfaces */
static float rnd(uint32_t *s) { *s = *s * 747796405u + 2891336453u; uint32_t w = ((*s >> ((*s >> 28) + 4)) ^ *s) * 277803737u; return (float)(((w >> 22) ^ w) >> 8) * (1.f / 16777216.f); }
static v3 ambient(v3 n) { float u = n.y * 0.5f + 0.5f; v3 a = mix3(L.fogUp, L.skyUp, smooth(0.15f, 1, u)); return mix3(a, L.skySide, 0.55f * (1 - fabsf(n.y))); }
static v3 lampLight(v3 p, v3 n) { /* the bridge's own lights, at night */
  if (!L.night) return V(0, 0, 0);
  v3 warm = V(1.0f, 0.56f, 0.24f); float e = 0;
  for (int k = 0; k < 2; k++) { /* floodlights climb the towers and fade */
    float dz = p.z - k * SPAN; if (fabsf(dz) < 13 && fabsf(p.x) < 23) { float up = p.y - DECK; e += up > 0 ? 0.95f * expf(-up / 88) * (0.45f + 0.55f * fabsf(n.z) + 0.25f * fabsf(n.x)) : 0.42f * expf(up / 26); }
  }
  if (p.z > -SIDE && p.z < SPAN + SIDE) { /* road lamps, as a line of light above the road */
    float dy = DECK + 8 - p.y, r = sqrtf(p.x * p.x + dy * dy) + 3; e += 2.6f / r * (0.35f + 0.65f * sat(dy / r * n.y + fabsf(p.x) / r * 0.4f + 0.25f));
  }
  return sc(warm, e);
}
static float occlusion(v3 p, v3 n, uint32_t *s, int N, float R) {
  int hit = 0;
  for (int i = 0; i < N; i++) {
    float u = 2 * PI * rnd(s), z = 2 * rnd(s) - 1, r = sqrtf(1 - z * z); v3 d = norm(add(n, V(r * cosf(u), z, r * sinf(u))));
    Hit h = {R, {0, 0, 0}, SKY, 0}; bridge(mad(p, n, 0.02f), d, &h, NULL); hit += h.m != SKY;
  }
  return 1 - (float)hit / N;
}
static v3 shadeSteel(v3 p, v3 d, v3 n, float t, uint32_t *s, int cable) {
  float g = fbm2((p.x + p.z) / 3.1f, p.y / 9.0f, 4, 600), st = fbm2((p.x * 1.3f + p.z) * 1.1f, p.y / 34, 3, 610);
  v3 a = mix3(V(0.490f, 0.088f, 0.034f), V(0.370f, 0.062f, 0.028f), sat(g * 1.2f - 0.1f)); a = sc(a, 0.84f + 0.32f * st);
  if (p.y < 16 && !cable) a = mix3(a, sc(V(0.215f, 0.205f, 0.185f), 0.55f + 0.9f * st * smooth(-1, 6, p.y)), smooth(9.2f, 8.8f, p.y));
  /* plate joints */
  float seam = fabsf(p.y / 6.4f - roundf(p.y / 6.4f)) * 6.4f; if (!cable && fabsf(n.y) < 0.5f && t < 1100) a = sc(a, 1 - 0.16f * smooth(0.16f, 0.02f, seam));
  float ao = cable ? 0.9f : occlusion(p, n, s, 3, 16);
  float nl = dot(n, L.sun), vis = 0;
  if (nl > 0) { v3 j = norm(add(L.sun, V((rnd(s) - 0.5f) * 0.009f, (rnd(s) - 0.5f) * 0.009f, (rnd(s) - 0.5f) * 0.009f))); vis = bridgeShadow(mad(p, n, 0.03f), j) ? 0 : 1; if (vis > 0 && p.y < 150) vis *= expf(-0.8f * fogToSun(p)); }
  v3 c = mul(a, add(sc(L.sunE, sat(nl) * vis / PI), sc(ambient(n), ao)));
  c = add(c, mul(a, sc(lampLight(p, n), 0.35f + 0.65f * ao)));
  v3 hv = norm(sub(L.sun, d)); float sp = powf(sat(dot(n, hv)), 42) * vis * sat(nl);
  v3 r = sub(d, sc(n, 2 * dot(d, n))); float f = 0.03f + 0.30f * powf(1 - sat(-dot(d, n)), 5);
  c = add(c, sc(L.sunE, sp * 0.16f)); return add(c, sc(sky(V(r.x, fabsf(r.y), r.z)), f * ao * 0.55f));
}
static v3 shadeRoad(v3 p, uint32_t *s) {
  float n = fbm2(p.x / 1.3f, p.z / 16, 4, 620), w = fabsf(p.x); v3 a = sc(V(0.082f, 0.083f, 0.088f), 0.75f + 0.5f * n);
  if (w > 9.7f) a = sc(V(0.27f, 0.25f, 0.23f), 0.85f + 0.3f * n); /* pavement */
  else { float lane = p.x / 3.2f, f = fabsf(lane - roundf(lane)) * 3.2f, dash = p.z / 12 - floorf(p.z / 12); if (f < 0.10f && dash < 0.42f && fabsf(p.x) < 8.6f) a = V(0.62f, 0.62f, 0.58f); if (fabsf(w - 9.55f) < 0.12f) a = V(0.5f, 0.45f, 0.30f); }
  float vis = bridgeShadow(V(p.x, p.y + 0.04f, p.z), L.sun) ? 0 : expf(-0.8f * fogToSun(p));
  v3 c = mul(a, add(sc(L.sunE, L.sun.y * vis / PI), sc(L.skyUp, 0.8f)));
  if (L.night) {
    float k = 0; for (int i = -1; i <= 1; i++) { float dz = p.z - (roundf(p.z / 45.7f) + i) * 45.7f; k += 1 / (1 + dz * dz / 90 + p.x * p.x * 0.004f); }
    c = add(c, sc(mul(a, V(1.0f, 0.60f, 0.27f)), k * 1.5f));
    for (int l = 0; l < 6; l++) { /* streaks of traffic, as in a long exposure */
      float dx = p.x - (-8.0f + l * 3.2f), q = gauss(fabsf(dx) - 0.62f, 0.13f) * (0.35f + 0.9f * vn2(p.z / 60, l * 7.3f, 640)); c = add(c, sc(l < 3 ? V(1.0f, 0.10f, 0.035f) : V(1.0f, 0.86f, 0.62f), q * (l < 3 ? 0.9f : 1.3f)));
    }
  }
  return c;
}
static v3 shadeLand(v3 p, float t) {
  float e = t < 900 ? fmaxf(0.10f, t * 0.0009f) : fmaxf(3, t * 0.0012f), f = t < 900 ? 1 : 0.5f; int o = t < 900 ? 6 : 5;
  float h = land(p.x, p.z, o, f); v3 n = norm(V(h - land(p.x + e, p.z, o, f), e, h - land(p.x, p.z + e, o, f)));
  v3 a;
  if (p.z < 60) {
    float g = fbm2(p.x / 26, p.z / 26, 4, 700), q = fbm2(p.x / 1.1f, p.z / 1.1f, 3, 710), pf = puff2(p.x / 7.5f, p.z / 7.5f, 3, 220);
    v3 grass = mix3(V(0.168f, 0.134f, 0.062f), V(0.096f, 0.094f, 0.038f), g), bush = mix3(V(0.027f, 0.038f, 0.016f), V(0.058f, 0.066f, 0.027f), q);
    a = mix3(grass, bush, smooth(0.20f, 0.42f, pf + (g - 0.5f) * 0.5f)); a = sc(a, 0.7f + 0.6f * q);
    a = mix3(a, V(0.165f, 0.125f, 0.092f), smooth(0.66f, 0.46f, n.y) * smooth(0.35f, 0.6f, g + 0.12f));
  } else if (p.x < -6000) a = mix3(V(0.10f, 0.095f, 0.045f), V(0.05f, 0.06f, 0.03f), fbm2(p.x / 900, p.z / 900, 4, 720));
  else {
    float wood = smooth(0.36f, 0.56f, fbm2(p.x / 500, p.z / 500, 3, 270)) * smooth(6000, 4500, p.z); float b = h3((int)floorf(p.x / 26), (int)floorf(p.z / 26), 730);
    float green = fbm2(p.x / 260, p.z / 260, 4, 750); b = mixf(0.35f, b, smooth(4200, 6200, p.z)); a = mix3(mix3(V(0.15f, 0.145f, 0.13f), V(0.24f, 0.23f, 0.21f), b), V(0.045f, 0.062f, 0.030f), smooth(0.35f, 0.60f, green)); a = mix3(a, V(0.028f, 0.044f, 0.020f), wood); if (p.y < 26) a = mix3(a, V(0.16f, 0.13f, 0.10f), 0.7f);
  }
  float nl = sat(dot(n, L.sun)), vis = 1;
  if (nl > 0) { float s = t < 900 ? 0.6f : 30; for (int i = 0; i < 9; i++) { v3 q = mad(p, L.sun, s); vis = fminf(vis, sat(0.5f + 3.f * (q.y - land(q.x, q.z, t < 900 ? 5 : 4, f)) / s)); s *= 1.75f; } vis *= expf(-0.8f * fogToSun(p)); }
  v3 c = mul(a, add(sc(L.sunE, nl * vis / PI), sc(ambient(n), 0.75f)));
  if (L.night && p.z > 1500) { /* street and house lights */
    float cs = 46; int X = (int)floorf(p.x / cs), Z = (int)floorf(p.z / cs); float r = h3(X, Z, 740), k = p.x < -6000 ? 0.72f : 0.45f;
    if (r > k) { float dx = p.x - (X + 0.2f + 0.6f * h3(X, Z, 741)) * cs, dz = p.z - (Z + 0.2f + 0.6f * h3(X, Z, 742)) * cs, w = 3 + t * 0.00035f; float q = expf(-(dx * dx + dz * dz) / (w * w)); c = add(c, sc(mix3(V(1.0f, 0.55f, 0.22f), V(1.0f, 0.86f, 0.66f), h3(X, Z, 743)), q * 1.15f * (0.2f + h3(X, Z, 744) * h3(X, Z, 745)))); }
    c = add(c, sc(V(0.034f, 0.021f, 0.013f), 1));
  }
  return c;
}
static v3 shadeCity(v3 p, v3 n, int id, float t) {
  float k = city[id].ao; v3 a = k < 0.35f ? V(0.34f, 0.32f, 0.29f) : k < 0.6f ? V(0.19f, 0.22f, 0.26f) : k < 0.85f ? V(0.42f, 0.39f, 0.34f) : V(0.11f, 0.13f, 0.16f);
  float u = fabsf(n.x) > 0.5f ? p.z : p.x, wu = u / (L.night ? 8.f : 6.5f), wv = p.y / (L.night ? 7.f : 4.2f); int X = (int)floorf(wu), Y = (int)floorf(wv); float in = (fabsf(wu - X - 0.5f) < 0.32f && fabsf(wv - Y - 0.5f) < 0.30f && n.y < 0.5f);
  if (id >= spireAt) { a = ((int)floorf(p.y / 26) & 1) ? V(0.42f, 0.07f, 0.04f) : V(0.6f, 0.6f, 0.6f); in = 0; }
  a = sc(a, in ? 0.62f : 1);
  v3 c = mul(a, add(sc(L.sunE, sat(dot(n, L.sun)) / PI), sc(ambient(n), 0.85f)));
  if (L.night) { float on = h3(X * 3 + id * 131, Y, 800); if (in && on > 0.46f) { float w = h3(X, Y + id, 801); c = add(c, sc(mix3(V(1.0f, 0.50f, 0.17f), V(1.0f, 0.74f, 0.44f), w * w), 0.10f + 1.5f * (on - 0.46f) * (on - 0.46f))); } c = add(c, V(0.012f, 0.0085f, 0.0080f)); if (id >= spireAt) c = add(c, V(0.05f, 0.02f, 0.015f)); }
  (void)t; return c;
}
static v3 shadeWater(v3 p, v3 d, float t) {
  v3 n = waterNormal(p.x, p.z, t), r = sub(d, sc(n, 2 * dot(d, n))); r.y = fabsf(r.y) + 0.01f; r = norm(r);
  float f = 0.02f + 0.98f * powf(1 - sat(-dot(d, n)), 5); f = fminf(f, 0.55f);
  v3 deep = mul(V(0.010f, 0.044f, 0.058f), add(sc(L.sunE, 0.30f * L.sun.y), L.skyUp));
  v3 c = sky(r); Hit h = {1e9f, {0, 0, 0}, SKY, 0}; if (t < 2600) bridge(V(p.x, 0.1f, p.z), r, &h, NULL);
  if (h.m != SKY) { /* the bridge, softened by ripples too small to see */
    v3 q = mad(V(p.x, 0.1f, p.z), r, h.t), a = h.m == ROAD ? V(0.08f, 0.08f, 0.08f) : q.y < 9.2f ? V(0.13f, 0.125f, 0.115f) : V(0.43f, 0.080f, 0.034f);
    v3 b = mul(a, add(sc(L.sunE, sat(dot(h.n, L.sun)) * 0.7f / PI), ambient(h.n))); if (L.night) b = add(b, mul(a, lampLight(q, h.n)));
    c = mix3(b, c, 0.34f);
  }
  v3 o = add(sc(c, f), sc(deep, 1 - f));
  v3 hv = norm(sub(L.sun, d)); float m = sat(dot(n, hv)), a = 260; float sp = powf(m, a) * (a + 8) / (8 * PI) * f * 0.8f; if (h.m != SKY) sp = 0;
  o = add(o, sc(L.sunE, fminf(sp, 7) * expf(-0.8f * fogToSun(p))));
  if (L.night) { float dx = fabsf(p.x) + 14; o = add(o, sc(V(1.0f, 0.52f, 0.20f), f * 0.62f * expf(-dx / 75) * (0.3f + 1.2f * sat(n.z * 3 + 0.3f)))); }
  return o;
}
static v3 air(v3 c, v3 d, float t) { /* distance turns things the colour of the horizon */
  v3 q = norm(V(d.x, fmaxf(d.y, 0.012f), d.z)), s = sky(q), T = V(expf(-L.haze.x * t), expf(-L.haze.y * t), expf(-L.haze.z * t));
  return add(mul(c, T), mul(s, V(1 - T.x, 1 - T.y, 1 - T.z)));
}

/* ------------------------------------------------------------------ one sample, then one pixel */
static int layers;
static float ropes(v3 o, v3 d, float px, float tmax) { /* how much of a pixel the ropes and railings cover */
  float seen = 0;
  for (int e = -1; e <= 1; e += 2) for (int k = 0; k < 2; k++) {
    float tx = (e * (k ? HALF + 0.35f : HALF) - o.x) / d.x; if (tx < 1 || tx > tmax) continue;
    float y = o.y + d.y * tx, z = o.z + d.z * tx, w = tx * px, lx = fabsf(d.x) / sqrtf(d.x * d.x + d.z * d.z); if (z < -SIDE || z > SPAN + SIDE || y < DECK) continue;
    if (k) { if (y < DECK + 1.35f) seen = fmaxf(seen, 0.8f); continue; }
    float zk = roundf(z / 15.24f) * 15.24f, zl = (floorf(z / 45.72f) + 0.5f) * 45.72f;
    if (y < cableY(z)) seen = fmaxf(seen, smooth(0.40f + 0.55f * w, 0.34f, fabsf(z - zk) * lx));
    if (y < DECK + 9.6f) seen = fmaxf(seen, smooth(0.15f + w * (L.night ? 5 : 0.8f), 0.12f, fabsf(z - zl) * lx));
  }
  return seen;
}
static v3 surface(v3 o, v3 d, float px, float *depth, uint32_t *s) {
  Hit h = {1e9f, {0, 0, 0}, SKY, 0}; v3 paint = V(0, 0, 0), c; if (!layers) bridge(o, d, &h, &paint);
  float t; int id = -1;
  if (d.y < -1e-4f) { t = -o.y / d.y; if (t < h.t && t < 60000) { h.t = t; h.m = WATER; } }
  if (landHit(o, d, fminf(h.t, 34000), &t)) { h.t = t; h.m = LAND; }
  v3 inv = V(1 / d.x, 1 / d.y, 1 / d.z);
  if (hits(o, inv, V(-2350, 190, 7300), V(1250, 200, 1100), h.t) || hits(o, inv, V(1500, 330, 9300), V(24, 330, 30), h.t))
    for (int i = 0; i < ncity; i++) if (slab(o, inv, city[i].c, city[i].h, h.t, &t, &h.n)) { h.t = t; h.m = CITY; id = i; }
  v3 p = mad(o, d, h.t);
  switch (h.m) {
    case STEEL: c = shadeSteel(p, d, h.n, h.t, s, 0); break;
    case CABLE: c = shadeSteel(p, d, h.n, h.t, s, 1); break;
    case ROAD: c = shadeRoad(p, s); break;
    case CAR: { float nl = sat(dot(h.n, L.sun)); v3 r = sub(d, sc(h.n, 2 * dot(d, h.n))); c = mul(paint, add(sc(L.sunE, nl / PI), sc(ambient(h.n), 0.8f))); c = add(c, sc(sky(V(r.x, fabsf(r.y), r.z)), 0.10f)); if (L.night) { c = add(c, mul(paint, sc(V(1, 0.6f, 0.27f), 0.5f))); if (fabsf(h.n.z) > 0.5f) c = add(c, p.x < -1 ? V(2.2f, 0.12f, 0.05f) : V(2.4f, 2.1f, 1.6f)); } break; }
    case WATER: c = shadeWater(p, d, h.t); break;
    case LAND: c = shadeLand(p, h.t); break;
    case CITY: c = shadeCity(p, h.n, id, h.t); break;
    default: c = skyWithClouds(d); h.t = 1e9f;
  }
  if (h.m != SKY) c = air(c, d, h.t);
  if (layers) { *depth = h.t; return c; }
  /* ropes, railings and lamp posts are thinner than a pixel: blend them by how much of it they cover */
  for (int pass = 0; pass < 2; pass++) {
    int near = o.x > 0 ? 1 : -1, sd = pass ? near : -near; /* far side first */
    for (int k = 0; k < 2; k++) {
      float X = sd * (k ? HALF + 0.35f : HALF), tx = (X - o.x) / d.x; if (tx < 1 || tx > h.t) continue;
      float y = o.y + d.y * tx, z = o.z + d.z * tx, w = tx * px, a = 0; if (z < -SIDE || z > SPAN + SIDE) continue;
      float lx = fabsf(d.x) / sqrtf(d.x * d.x + d.z * d.z); v3 rc = V(0, 0, 0);
      if (!k && y > DECK && y < cableY(z)) {
        if (fabsf(z) < 9 || fabsf(z - SPAN) < 9) continue;
        float zk = roundf(z / 15.24f) * 15.24f;
        for (int e = -1; e <= 1; e += 2) { float q = fabsf(z - zk - e * 0.30f) * lx, r = 0.062f, R = fmaxf(r, w * 0.62f); a = 1 - (1 - a) * (1 - fminf(1, r / R) * smooth(R * 1.25f, R * 0.55f, q)); }
        rc = add(sc(mul(V(0.34f, 0.056f, 0.026f), L.sunE), 0.11f), mul(V(0.34f, 0.056f, 0.026f), sc(L.skySide, 0.5f))); if (L.night) rc = add(rc, sc(V(0.36f, 0.075f, 0.022f), 0.9f * expf(-(y - DECK) / 26)));
      } else if (k && y > DECK && y < DECK + 1.35f) {
        float f = y - DECK, post = fabsf(z / 3.81f - roundf(z / 3.81f)) * 3.81f; a = f > 1.15f || f < 0.12f ? 0.95f : 0.38f; if (post < 0.12f) a = 0.95f;
        rc = add(sc(mul(V(0.44f, 0.060f, 0.032f), L.sunE), 0.22f), mul(V(0.44f, 0.06f, 0.032f), L.skySide)); if (L.night) rc = add(rc, V(0.20f, 0.040f, 0.012f));
      }
      if (!k && y > DECK && y < DECK + 9.6f) { /* lamp posts */
        float zl = (floorf(z / 45.72f) + 0.5f) * 45.72f, q = fabsf(z - zl) * lx, r = 0.13f, R = fmaxf(r, w * 0.6f), b = fminf(1, r / R) * smooth(R * 1.3f, R * 0.5f, q);
        if (b > 0) { a = 1 - (1 - a) * (1 - b); }
        if (L.night) { float dy = y - (DECK + 9.2f), g = (q * q + dy * dy) / fmaxf(0.10f, w * w * 0.9f); c = add(c, sc(V(1.0f, 0.66f, 0.32f), 5.0f * expf(-g) + 0.05f * expf(-g * 0.03f))); }
      }
      if (a > 0) c = mix3(c, air(rc, d, tx), a);
    }
  }
  if (L.night) for (int k = 0; k < 2; k++) for (int e = -1; e <= 1; e += 2) { /* beacons */
    v3 b = sub(V(e * HALF, TOP + 6.5f, k * SPAN), o); float l = sqrtf(dot(b, b)); if (l > h.t + 5) continue; float an = acosf(clampf(dot(b, d) / l, -1, 1)) / px; c = add(c, sc(V(1.0f, 0.09f, 0.04f), 3.2f * expf(-an * an * 0.30f) + 0.07f * expf(-an * 0.20f)));
  }
  *depth = h.t; return c;
}

static float phase(float c, float g) { return (1 - g * g) / (4 * PI * powf(1 + g * g - 2 * g * c, 1.5f)); }
static v3 fogLight(v3 p, float cth) { /* light scattered towards the camera from one point in the fog */
  float tau = fogToSun(p), lit = !L.night && tau < 6 && fabsf(p.x) < 900 && bridgeShadow(p, L.sun) ? 0.32f : 1;
  float ph = 0, wa = 1, wb = 1, g = 0.62f; for (int o = 0; o < 4; o++) { ph += wa * expf(-wb * tau) * phase(cth, g); wa *= 0.62f; wb *= 0.34f; g *= 0.55f; }
  v3 li = sc(L.sunE, ph * lit * 1.25f);
  float open = expf(-fmaxf(0, fogTop(p.x, p.z) - p.y - 6) / 42); li = add(li, sc(mix3(L.skySide, L.skyUp, 0.45f), 0.24f + 0.62f * open));
  if (L.night) { /* the road and the city glow inside the fog */
    if (p.z > -SIDE - 40 && p.z < SPAN + SIDE + 60) { float dy = DECK + 7 - p.y, rr = sqrtf(p.x * p.x + dy * dy) + 5; li = add(li, sc(V(1.0f, 0.50f, 0.20f), 3.4f / rr * expf(-rr / 85))); }
    for (int o = 0; o < 2; o++) { v3 e = V(p.x, 0, p.z - o * SPAN); float rr = sqrtf(e.x * e.x + e.z * e.z) + 10; li = add(li, sc(V(1.0f, 0.42f, 0.16f), 3.2f / rr * expf(-rr / 80) * expf(-fabsf(p.y - 60) / 60))); }
    float cy = sqrtf((p.x + 2300) * (p.x + 2300) + (p.z - 7300) * (p.z - 7300)); li = add(li, sc(V(0.40f, 0.215f, 0.110f), 0.60f * expf(-cy / 1500)));
    if (p.z > 1700) li = add(li, sc(V(0.075f, 0.046f, 0.032f), 0.6f));
  }
  return li;
}
#define KNOTS 112
typedef struct { float t0, t1, T[KNOTS + 1]; v3 S[KNOTS + 1]; } Curve; /* how much light gets through, and is added, up to a given depth */
static void march(v3 eye, v3 d, Curve *c, float jit) {
  float a = 0, b = 15000; if (d.y < -1e-5f) { b = fminf(b, -eye.y / d.y); a = fmaxf(0, (118 - eye.y) / d.y); } else if (d.y > 1e-5f) b = fminf(b, (170 - eye.y) / d.y);
  c->t0 = a; c->t1 = b; float t = a, tr = 1, cth = dot(d, L.sun), prev = 0; v3 sum = {0, 0, 0}; int k = 0, calm = 9; c->T[0] = 1; c->S[0] = sum;
  while (t < b) {
    float fine = fmaxf(3.5f, t * 0.0030f), coarse = fmaxf(16, t * 0.012f), st = calm > 3 ? coarse : fine; if (t + st > b) st = b - t + 0.01f;
    float q = t + st * jit; v3 p = mad(eye, d, q); float dn = tr > 0.004f ? fog(p, q < 2500 ? 6 : 5) : 0;
    if (dn > 1e-6f && calm > 3 && st > fine * 1.5f) { calm = 0; continue; } /* found the edge: go over this stretch again in small steps */
    calm = dn > 1e-6f ? 0 : calm + 1;
    float t2 = t + st, tr0 = tr; v3 s0 = sum;
    if (dn > 1e-6f) { v3 li = air(fogLight(p, cth), d, q); float e = expf(-dn * st); sum = mad(sum, li, tr * (1 - e)); tr *= e; }
    for (; k < KNOTS; k++) { float u = (k + 1.f) / KNOTS, tk = a + (b - a) * u * u; if (tk > t2) break; float w = sat((tk - t) / st); c->T[k + 1] = mixf(tr0, tr, w); c->S[k + 1] = mix3(s0, sum, w); }
    prev = dn; t = t2;
  }
  (void)prev; for (; k < KNOTS; k++) { c->T[k + 1] = tr; c->S[k + 1] = sum; }
}
static inline void lookup(const Curve *c, float depth, float w, float *T, v3 *S) {
  if (c->t1 <= c->t0) { *T += w; return; }
  float u = sqrtf(sat((depth - c->t0) / (c->t1 - c->t0))) * KNOTS; int m = (int)u; if (m >= KNOTS) m = KNOTS - 1; float f = u - m;
  *T += w * mixf(c->T[m], c->T[m + 1], f); *S = mad(*S, mix3(c->S[m], c->S[m + 1], f), w);
}
int main(int argc, char **argv) {
  if (argc < 6) { fprintf(stderr, "usage: scene day|golden|night width height samples out.raw\n"); return 2; }
  layers = argc > 6; mode = !strcmp(argv[1], "day") ? 0 : !strcmp(argv[1], "golden") ? 1 : 2;
  int W = atoi(argv[2]), H = atoi(argv[3]), A = atoi(argv[4]);
  memset(&L, 0, sizeof L);
  if (mode == 0) { L.sun = norm(V(0.86f, 0.55f, -0.24f)); bM = 5e-6f; L.haze = V(3.0e-5f, 4.2e-5f, 6.2e-5f); L.cover = 0.06f; }
  if (mode == 1) { L.sun = norm(V(0.95f, 0.115f, 0.10f)); bM = 7e-6f; L.haze = V(4.6e-5f, 5.6e-5f, 7.0e-5f); L.cover = 0.07f; }
  if (mode == 2) { L.sun = norm(V(-0.35f, 0.55f, -0.45f)); L.haze = V(4.5e-5f, 5.0e-5f, 6.0e-5f); L.night = 1; L.cover = 0.07f; }
  glowDir = norm(mode == 2 ? V(0.86f, 0, 0.51f) : V(L.sun.x, 0, L.sun.z));
  if (L.night) { L.sunE = V(0.012f, 0.017f, 0.033f); L.skyUp = V(0.0070f, 0.0135f, 0.0390f); L.skySide = V(0.026f, 0.031f, 0.066f); L.fogUp = V(0.024f, 0.021f, 0.034f); }
  else {
    L.sunE = sc(sunAtGround(L.sun.y), mode ? 20.f : 21.f); if (mode == 1) L.sunE = add(L.sunE, V(0, 0.5f, 1.0f));
    v3 u = V(0, 0, 0), sd = V(0, 0, 0); int n = 0, m = 0;
    for (int i = 0; i < 4000; i++) { float q = h1(i), r = h1(i + 9000) * 2 * PI, y = sqrtf(q), k = sqrtf(1 - q); u = add(u, sky(V(k * cosf(r), y, k * sinf(r)))); n++; if (i < 600) { float e = h1(i + 20000) * 0.5f, ce = cosf(e); sd = add(sd, sky(V(ce * cosf(r), sinf(e), ce * sinf(r)))); m++; } }
    L.skyUp = sc(u, 1.f / n); L.skySide = sc(sd, 1.f / m); L.fogUp = add(sc(L.sunE, 0.62f * L.sun.y / PI), sc(L.skyUp, 0.55f));
  }
  buildTower(); buildCity();
  fprintf(stderr, "sun %.2f %.2f %.2f  sky %.2f %.2f %.2f  boxes %d + %d\n", L.sunE.x, L.sunE.y, L.sunE.z, L.skyUp.x, L.skyUp.y, L.skyUp.z, ntb, ncity);

  v3 eye = V(300, 112, -480); float yaw = -0.392f, fov = 0.415f, horizon = 0.565f; /* fov: half the width at distance 1 */
  v3 f = V(sinf(yaw), 0, cosf(yaw)), r = V(cosf(yaw), 0, -sinf(yaw)); float px = 2 * fov / W;
  const int C = layers ? 9 : 3; float *out = calloc((size_t)W * H, sizeof(float) * C); int done = 0;
  int x0 = 0, y0 = 0, x1 = W, y1 = H; if (getenv("CROP")) sscanf(getenv("CROP"), "%d,%d,%d,%d", &x0, &y0, &x1, &y1);
  const int B = 24, gw = W / 2 + 2, gh = B / 2 + 2; /* bands of rows; the fog grid has one ray for every 2 x 2 pixels */
#pragma omp parallel
  {
    Curve *grid = malloc(sizeof(Curve) * gw * gh);
#pragma omp for schedule(dynamic, 1)
    for (int j0 = 0; j0 < H; j0 += B) {
      if (j0 + B <= y0 || j0 >= y1) continue;
      for (int b = 0; b < gh; b++) for (int a = x0 / 2; a < gw && a <= x1 / 2 + 1; a++) { /* the ray through pixel corner (2a, j0 + 2b) */
        float x = 2.f * a / W * 2 - 1, y = horizon * H - (j0 + 2 * b); march(eye, norm(add(add(f, sc(r, x * fov)), V(0, y * px, 0))), &grid[b * gw + a], 0.5f);
      }
      for (int j = j0; j < j0 + B && j < H; j++) for (int i = x0; i < x1; i++) {
        uint32_t s = mixh((uint32_t)(j * W + i) + 77u); v3 c = {0, 0, 0};
        for (int b = 0; b < A; b++) for (int a = 0; a < A; a++) {
          float sx = i + (a + rnd(&s)) / A, sy = j + (b + rnd(&s)) / A, x = sx / W * 2 - 1, y = horizon * H - sy, dep, T = 0; v3 S = {0, 0, 0};
          v3 q = surface(eye, norm(add(add(f, sc(r, x * fov)), V(0, y * px, 0))), px, &dep, &s);
          float gx = sx / 2, gy = (sy - j0) / 2; int X = (int)gx, Y = (int)gy; float u = gx - X, v = gy - Y; const Curve *g = grid + Y * gw + X;
          lookup(g, dep, (1 - u) * (1 - v), &T, &S); lookup(g + 1, dep, u * (1 - v), &T, &S); lookup(g + gw, dep, (1 - u) * v, &T, &S); lookup(g + gw + 1, dep, u * v, &T, &S);
          if (layers) {
            float *o = out + (size_t)C * (j * W + i), k = 1.f / (A * A); o[0] += q.x * k; o[1] += q.y * k; o[2] += q.z * k; o[3] += S.x * k; o[4] += S.y * k; o[5] += S.z * k; o[6] += T * k;
            v3 d = norm(add(add(f, sc(r, x * fov)), V(0, y * px, 0))); Hit h = {dep, {0, 0, 0}, SKY, 0}; bridge(eye, d, &h, NULL);
            float seen = h.m != SKY ? 1 : ropes(eye, d, px, dep), at = 0; v3 z = {0, 0, 0};
            if (seen > 0) { float dd = h.m != SKY ? h.t : fminf(dep, 60 + (HALF - eye.x) / fminf(d.x, -0.05f)); lookup(g, dd, 0.25f, &at, &z); lookup(g + 1, dd, 0.25f, &at, &z); lookup(g + gw, dd, 0.25f, &at, &z); lookup(g + gw + 1, dd, 0.25f, &at, &z); o[h.m != SKY ? 7 : 8] += seen * at * k; }
            continue;
          }
          q = add(sc(q, T), S);
          float l = fmaxf(q.x, fmaxf(q.y, q.z)); if (l > 14) q = sc(q, 14 / l); /* no hard dots from single glints */
          c = add(c, q);
        }
        if (layers) continue;
        c = sc(c, 1.f / (A * A)); float *o = out + 3 * (j * W + i); o[0] = c.x; o[1] = c.y; o[2] = c.z;
      }
#pragma omp critical
      { done += B; if (done % 240 == 0) fprintf(stderr, "%d/%d\n", done, H); }
    }
    free(grid);
  }
  FILE *fp = fopen(argv[5], "wb"); fwrite(out, sizeof(float) * C, (size_t)W * H, fp); fclose(fp); return 0;
}
