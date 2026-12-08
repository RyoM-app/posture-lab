// 推定の共通モジュール（posture-lab と posture-vection-lab で同じファイルを使う。中身を変えるときは両方のリポジトリに同じものを置くこと）
// 解析（_handoff/analysis_quick/compare.py）の M1（②）・M4（④、m5 で hand=False）・tragus_shift() と同じ計算を、フレームごとに行う。
// 符号と座標の向きは compare.py に合わせてある：
//   ・地面基準の座標は 前 x・上 z（cm）
//   ・h：頭の前傾（下向きが＋、度）。beta：スマホの前後の傾き（画面が上を向くほど＋、度。posture-lab の deviceTiltFBDeg）
//   ・y：目の中点の、画像の中心からのずれ（画像の下向きが＋。posture-lab の eyeOffsetYPx を cm に直したもの）
// 定数（r・k・平滑の幅）は P01〜P04 で決めた全員共通の値。根拠は「解析方針_事前に決めること_20261208」。
export const ESTIMATE_VERSION = 'E-20261208';
export const ESTIMATE_DEFAULTS = {
  rBackCm: 8, rDownCm: 1,   // 目→耳珠：後ろ 8 cm・下 1 cm（compare.py の R_EYE_TRAGUS = (-8, -1)）
  k: 0.65,                  // 手持ち：頭の前傾の変化のうち CVA に効く割合（②k）
  smoothSec: 0.5,           // cvaEstSmooth：この幅の中央値
  baseWindowSec: 5,         // 基準の値：基準の最後のこの秒数
  yawClipDeg: 40,           // 眼間距離の yaw の補正を打ち切る角度
};
const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
const num = v => typeof v === 'number' && Number.isFinite(v);
export function median(a) { const b = a.filter(num).sort((x, y) => x - y), n = b.length; return n ? (b[(n - 1) >> 1] + b[n >> 1]) / 2 : null; }

// 眼間距離（画素）：左右の虹彩の中心（468 と 473）の間隔 ÷ cos(yaw)。yaw は ±yawClip で打ち切る
export function ipdPx(x468, y468, x473, y473, yawDeg, yawClipDeg = ESTIMATE_DEFAULTS.yawClipDeg) {
  if (![x468, y468, x473, y473, yawDeg].every(num)) return null;
  const d = Math.hypot(x468 - x473, y468 - y473) / Math.cos(rad(Math.max(-yawClipDeg, Math.min(yawClipDeg, yawDeg))));
  return d > 0 ? d : null;
}
// スマホから見た目の位置（地面基準、[前 x, 上 z]）。compare.py の eye_w(Z, dy, beta)
export function eyeWorld(Z, y, betaDeg) { const b = rad(betaDeg); return [-Z * Math.cos(b) - y * Math.sin(b), Z * Math.sin(b) - y * Math.cos(b)]; }
// 頭の前傾の変化 Δh で、目から見た耳珠がどれだけ動くか（[前 x, 上 z]）。compare.py の tragus_shift(dth_deg)
export function tragusShift(dhDeg, rBackCm = ESTIMATE_DEFAULTS.rBackCm, rDownCm = ESTIMATE_DEFAULTS.rDownCm) {
  const t = rad(dhDeg), a = rBackCm, b = rDownCm;
  return [(-a * Math.cos(t) - b * Math.sin(t)) + a, (a * Math.sin(t) - b * Math.cos(t)) + b];
}
// 耳珠の移動 ΔT（[前 x, 上 z]、cm）＝ 目の移動 (E − E₀) ＋ 頭の回転による分
export function tragusDelta(Z, y, betaDeg, hDeg, base, c = ESTIMATE_DEFAULTS) {
  if (![Z, y, betaDeg, hDeg].every(num) || !base || ![base.Z0, base.y0, base.beta0, base.h0].every(num)) return null;
  const e = eyeWorld(Z, y, betaDeg), e0 = eyeWorld(base.Z0, base.y0, base.beta0), r = tragusShift(hDeg - base.h0, c.rBackCm, c.rDownCm);
  return [e[0] - e0[0] + r[0], e[1] - e0[1] + r[1]];
}
// ④：cvaFixed = atan2(L sin cva0 + ΔT_z, L cos cva0 + ΔT_x)。compare.py の m5(..., hand=False)
export function cvaFromDelta(Lcm, cva0Deg, dT) { if (!dT || !num(Lcm) || !num(cva0Deg)) return null; const c0 = rad(cva0Deg); return deg(Math.atan2(Lcm * Math.sin(c0) + dT[1], Lcm * Math.cos(c0) + dT[0])); }

// 基準の値。frames：基準の最後の baseWindowSec 秒のフレーム
//   { h, beta, focalPx, zFocalCm, eyeOffsetYPx, ipdPx, occluded }（ipdPx は上の ipdPx() の値）
// compare.py と同じ：kIpd = median(zFocalCm × ipdPx)（虹彩が隠れていないフレームだけ）、IPD_mm = kIpd × 10 ÷ median(focalPx)。
// h₀・β₀・Z₀・y₀ は、窓の中の全フレームの中央値（Z = kIpd ÷ ipdPx、y = eyeOffsetYPx × Z ÷ focalPx）
export function makeBaseline(frames, source = null) {
  const open = frames.filter(f => !f.occluded && num(f.zFocalCm) && num(f.ipdPx));
  const kIpd = median(open.map(f => f.zFocalCm * f.ipdPx)), focalPx = median(open.map(f => f.focalPx));
  if (kIpd === null || focalPx === null) return null;
  const Z = f => num(f.ipdPx) ? kIpd / f.ipdPx : null;
  const h0 = median(frames.map(f => f.h)), beta0 = median(frames.map(f => f.beta)), Z0 = median(frames.map(Z));
  const y0 = median(frames.map(f => { const z = Z(f); return z !== null && num(f.eyeOffsetYPx) && num(f.focalPx) ? f.eyeOffsetYPx * z / f.focalPx : null; }));
  return { h0, beta0, Z0, y0, ipdMm: kIpd * 10 / focalPx, kIpd, focalPx, frames: frames.length, ipdFrames: open.length, source,
    ok: [h0, beta0, Z0, y0].every(num) };
}

// フレームごとの推定。
//   cfg：{ mode: 'fixed' | 'hand', Lcm, cva0Deg, k, rBackCm, rDownCm, smoothSec }（Lcm・cva0Deg が null なら CVA は出さず、ΔT と Δh だけ）
//   frame(tMs, f)：f = { h, beta, focalPx, eyeOffsetYPx, ipdPx }。戻り値の値は、求まらなければ null
export function createEstimator(cfg = {}) {
  const c = { ...ESTIMATE_DEFAULTS, mode: 'fixed', Lcm: null, cva0Deg: null, ...cfg };
  let base = null; const buf = [];
  const EMPTY = { ipdPx: null, zIpdCm: null, estDTxCm: null, estDTzCm: null, estDhDeg: null, cvaFixed: null, cvaHand: null, cvaTilt: null, cvaEst: null, cvaEstSmooth: null, estMode: c.mode };
  return {
    config: c,
    get baseline() { return base; },
    setBaseline(b) { base = b && b.ok ? b : null; buf.length = 0; return base; },
    // 定数と基準の値（解析側で同じ値を再計算できるように meta に保存する）
    describe() {
      return { version: ESTIMATE_VERSION, mode: c.mode, constants: { rEyeToTragusCm: { back: c.rBackCm, down: c.rDownCm }, k: c.k, smoothSec: c.smoothSec, baseWindowSec: c.baseWindowSec, yawClipDeg: c.yawClipDeg },
        Lcm: c.Lcm, cva0Deg: c.cva0Deg, baseline: base,
        formulas: { Z: 'zIpdCm = focalPx × IPD_mm ÷ 10 ÷ ipdPx', y: 'eyeOffsetYPx × Z ÷ focalPx', eye: 'E = (−Z cosβ − y sinβ, Z sinβ − y cosβ)（前 x・上 z）', dT: 'ΔT = (E − E₀) + tragusShift(h − h₀)', cvaFixed: 'atan2(L sin cva0 + ΔT_z, L cos cva0 + ΔT_x)', cvaHand: 'cva0 − k × (h − h₀)', cvaTilt: 'cva0 − (h − h₀)', cvaEst: 'mode が fixed なら cvaFixed、hand なら cvaHand', cvaEstSmooth: '直前 smoothSec 秒の cvaEst の中央値' } };
    },
    frame(tMs, f) {
      const out = { ...EMPTY, ipdPx: num(f.ipdPx) ? f.ipdPx : null };
      if (!base) return out;
      const Z = out.ipdPx !== null ? base.kIpd / out.ipdPx : null; out.zIpdCm = Z;
      const y = Z !== null && num(f.eyeOffsetYPx) && num(f.focalPx) ? f.eyeOffsetYPx * Z / f.focalPx : null;
      if (num(f.h)) out.estDhDeg = f.h - base.h0;
      const dT = tragusDelta(Z, y, f.beta, f.h, base, c);
      if (dT) { out.estDTxCm = dT[0]; out.estDTzCm = dT[1]; }
      if (num(c.cva0Deg) && out.estDhDeg !== null) { out.cvaHand = c.cva0Deg - c.k * out.estDhDeg; out.cvaTilt = c.cva0Deg - out.estDhDeg; }
      out.cvaFixed = cvaFromDelta(c.Lcm, c.cva0Deg, dT);
      out.cvaEst = c.mode === 'hand' ? out.cvaHand : out.cvaFixed;
      if (out.cvaEst !== null) buf.push([tMs, out.cvaEst]);
      while (buf.length && buf[0][0] < tMs - c.smoothSec * 1000) buf.shift();
      out.cvaEstSmooth = buf.length ? median(buf.map(x => x[1])) : null;
      return out;
    },
  };
}
