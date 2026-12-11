/**
 * B｜回音消除（AEC）核心：把「喇叭播出、又被麥克風收回來的伴奏」從麥克風訊號裡減掉。
 *
 * 為什麼可以做：伴奏和導唱是我們自己播的，知道「喇叭正在播什麼」（參考訊號）。
 * 喇叭 → 房間 → 麥克風這條路徑近似一個線性濾波器（延遲＋音色改變），用自適應濾波器邊播邊學，
 * 學到之後「參考訊號 × 濾波器」就是麥克風裡的伴奏，減掉剩下的就是使用者的聲音。
 *
 * 演算法：分段頻域自適應濾波（partitioned-block FDAF／MDF）。
 * - 區塊 = 128 樣本（AudioWorklet 一個 render quantum），不額外增加延遲
 * - 濾波器長度預設 200 ms（MacBook 內建喇叭→麥克風實測 92 ms，留餘裕）
 * - 每塊做一次「無約束」更新，並輪流把其中一段濾波器限制回 128 點（省運算）
 * - 步長用參考訊號功率正規化；參考訊號安靜時不更新（避免學到使用者的聲音）
 * - 若輸出比原始麥克風還大很多（濾波器發散）就重設
 *
 * 用錄下來的實際聲音離線模擬（MacBook Pro 內建喇叭＋麥克風）：伴奏減少 7～14 dB，
 * 音高偵測抓到的比例從約 60% 提高到約 80%。
 *
 * 程式碼寫成字串，因為 AudioWorklet 要從 URL 載入模組；
 * 測試用 new Function(AEC_CORE + "return createEchoCanceller;") 直接跑同一份程式碼。
 * （刻意不用 class field、spread 等語法，避免被編譯器加 helper。）
 */

export const AEC_BLOCK = 128;

export const AEC_CORE = `
function createEchoCanceller(sampleRate, opts) {
  opts = opts || {};
  var B = 128, N = 256, K = 129;
  var P = Math.max(1, Math.ceil(((opts.filterMs || 200) / 1000) * sampleRate / B));
  var mu = opts.mu || 0.2;

  // ---- FFT（radix-2，N = 256）
  var rev = new Uint16Array(N);
  for (var i = 0; i < N; i++) {
    var r = 0;
    for (var b = 0; b < 8; b++) r |= ((i >> b) & 1) << (7 - b);
    rev[i] = r;
  }
  var cosT = new Float64Array(N / 2), sinT = new Float64Array(N / 2);
  for (var k = 0; k < N / 2; k++) {
    cosT[k] = Math.cos((2 * Math.PI * k) / N);
    sinT[k] = Math.sin((2 * Math.PI * k) / N);
  }
  var fr = new Float64Array(N), fi = new Float64Array(N);
  function fft(inverse) {
    for (var i = 0; i < N; i++) {
      var j = rev[i];
      if (j > i) {
        var t = fr[i]; fr[i] = fr[j]; fr[j] = t;
        t = fi[i]; fi[i] = fi[j]; fi[j] = t;
      }
    }
    for (var size = 2; size <= N; size *= 2) {
      var half = size / 2, step = N / size;
      for (var s = 0; s < N; s += size) {
        for (var k = 0; k < half; k++) {
          var wr = cosT[k * step], wi = inverse ? sinT[k * step] : -sinT[k * step];
          var a = s + k, c = a + half;
          var tr = wr * fr[c] - wi * fi[c], ti = wr * fi[c] + wi * fr[c];
          fr[c] = fr[a] - tr; fi[c] = fi[a] - ti;
          fr[a] += tr; fi[a] += ti;
        }
      }
    }
  }
  // 實數 N 點 → 前 K 個頻率（re, im 從 offset 開始寫）
  function rfft(x, re, im, offset) {
    for (var i = 0; i < N; i++) { fr[i] = x[i]; fi[i] = 0; }
    fft(false);
    for (var k = 0; k < K; k++) { re[offset + k] = fr[k]; im[offset + k] = fi[k]; }
  }
  // 前 K 個頻率 → 實數 N 點
  function irfft(re, im, offset, out) {
    for (var k = 0; k < K; k++) { fr[k] = re[offset + k]; fi[k] = im[offset + k]; }
    for (var k2 = K; k2 < N; k2++) { fr[k2] = re[offset + N - k2]; fi[k2] = -im[offset + N - k2]; }
    fft(true);
    for (var i = 0; i < N; i++) out[i] = fr[i] / N;
  }

  // ---- 狀態
  var Xre = new Float64Array(P * K), Xim = new Float64Array(P * K); // 最近 P 塊參考訊號的頻譜（環狀）
  var Wre = new Float64Array(P * K), Wim = new Float64Array(P * K); // 濾波器，第 p 段對應 p 塊以前的參考訊號
  var head = 0, blocks = 0;
  var pw = new Float64Array(K).fill(1e-8);
  var xb = new Float64Array(N), tmp = new Float64Array(N);
  var Yre = new Float64Array(K), Yim = new Float64Array(K), Ere = new Float64Array(K), Eim = new Float64Array(K);
  var echoE = new Float64Array(16), echoI = 0, echoSum = 0; // 最近 16 塊（2048 樣本）估計回音的能量
  var micE = new Float64Array(16), micSum = 0; // 最近 16 塊原始麥克風的能量
  var micS = 0, outS = 0, resets = 0, quiet = 1e9; // quiet = 參考訊號連續安靜了幾塊
  var trained = 0; // 重設後實際學了幾塊（有播放才算）；暫停再繼續不歸零，因為濾波器還記得

  function reset() {
    Wre.fill(0); Wim.fill(0);
    micS = 0; outS = 0; resets++; trained = 0;
  }

  function process(mic, ref, out) {
    // 1. 新一塊參考訊號的頻譜（前 128 = 上一塊，後 128 = 這一塊）
    xb.copyWithin(0, B);
    var refE = 0;
    for (var i = 0; i < B; i++) { var x = ref ? ref[i] : 0; xb[B + i] = x; refE += x * x; }
    head = (head - 1 + P) % P;
    var h0 = head * K;
    rfft(xb, Xre, Xim, h0);

    // 2. 估計麥克風裡的回音 = Σ W[p] · X[p 塊以前]
    Yre.fill(0); Yim.fill(0);
    for (var p = 0; p < P; p++) {
      var xo = ((head + p) % P) * K, wo = p * K;
      for (var k = 0; k < K; k++) {
        var wr = Wre[wo + k], wi = Wim[wo + k], xr = Xre[xo + k], xi = Xim[xo + k];
        Yre[k] += wr * xr - wi * xi;
        Yim[k] += wr * xi + wi * xr;
      }
    }
    irfft(Yre, Yim, 0, tmp);

    // 3. 輸出 = 麥克風 − 估計回音
    var eE = 0, mE = 0, yE = 0;
    for (var n = 0; n < B; n++) {
      var y = tmp[B + n], e = mic[n] - y;
      out[n] = e;
      tmp[n] = 0; tmp[B + n] = e; // 順便組好誤差區塊（前半補 0）
      eE += e * e; mE += mic[n] * mic[n]; yE += y * y;
    }
    var mE2 = mE < Infinity ? mE : 0; // NaN 不能進累加器
    micSum += mE2 - micE[echoI]; micE[echoI] = mE2; // 和 echoE 共用 echoI（下面才前進）
    if (!(eE < Infinity) || !(yE < Infinity) || eE > 100 * mE + B * 1e-4) {
      // 輸入有 NaN／Inf，或輸出比麥克風大 20 dB 以上（只是在減掉回音，不可能變這麼大 = 濾波器壞了）：
      // 立刻重設，這一塊直接輸出原始麥克風
      reset(); echoE.fill(0); echoSum = 0; pw.fill(1e-8); Xre.fill(0); Xim.fill(0); xb.fill(0);
      for (var n3 = 0; n3 < B; n3++) out[n3] = mic[n3] === mic[n3] ? mic[n3] : 0;
      return;
    }
    echoSum += yE - echoE[echoI]; echoE[echoI] = yE; echoI = (echoI + 1) & 15;

    // 4. 更新濾波器（只在有播放時；步長用參考訊號功率正規化）
    // 剛開始播（或暫停後繼續）時平均功率還接近 0，直接用這一塊的功率，否則第一步會跨太大而發散
    var onset = refE > 1e-9 * B && quiet >= 8;
    quiet = refE > 1e-9 * B ? 0 : quiet + 1;
    for (var k3 = 0; k3 < K; k3++) {
      var ar = Xre[h0 + k3], ai = Xim[h0 + k3], xp = ar * ar + ai * ai;
      pw[k3] = onset ? xp + 1e-10 : 0.95 * pw[k3] + 0.05 * xp;
    }
    if (refE > 1e-9 * B) {
      trained++;
      rfft(tmp, Ere, Eim, 0);
      for (var k4 = 0; k4 < K; k4++) {
        var g = mu / (P * pw[k4] + 1e-10);
        Ere[k4] *= g; Eim[k4] *= g;
      }
      for (var p2 = 0; p2 < P; p2++) {
        var xo2 = ((head + p2) % P) * K, wo2 = p2 * K;
        for (var k5 = 0; k5 < K; k5++) {
          var xr2 = Xre[xo2 + k5], xi2 = Xim[xo2 + k5]; // W += conj(X) · E
          Wre[wo2 + k5] += xr2 * Ere[k5] + xi2 * Eim[k5];
          Wim[wo2 + k5] += xr2 * Eim[k5] - xi2 * Ere[k5];
        }
      }
    }

    // 5. 輪流把一段濾波器限制回 128 點（避免循環摺積的誤差累積）
    var j = blocks % P;
    irfft(Wre, Wim, j * K, tmp);
    for (var n2 = B; n2 < N; n2++) tmp[n2] = 0;
    rfft(tmp, Wre, Wim, j * K);
    blocks++;

    // 6. 發散保護：輸出長時間比麥克風原始訊號大很多 → 重設
    // （約 0.3 秒平均；麥克風很安靜時，-50 dBFS 以下的小誤差不算，否則暫停後繼續播放的瞬間會被誤判）
    micS = 0.99 * micS + 0.01 * mE; outS = 0.99 * outS + 0.01 * eE;
    if (blocks > 200 && outS > 4 * micS + B * 1e-5) reset();
  }

  return {
    process: process,
    reset: reset,
    /** 最近 2048 個樣本裡估計回音的 RMS */
    echoRms: function () { return Math.sqrt(Math.max(0, echoSum) / (16 * B)); },
    resets: function () { return resets; },
    /** 最近 2048 個樣本原始麥克風的 RMS */
    micRms: function () { return Math.sqrt(Math.max(0, micSum) / (16 * B)); },
    /** 上次重設後，濾波器跟著播放學了幾秒 */
    trainedSeconds: function () { return trained * B / sampleRate; },
    /** 參考訊號現在有沒有聲音（安靜超過 8 塊 ≈ 20 ms 算停） */
    playing: function () { return quiet < 8; },
    partitions: P,
  };
}
`;

/** AudioWorklet：輸入 0 = 麥克風，輸入 1 = 參考訊號（正在播的伴奏＋導唱），輸出 = 消掉伴奏後的麥克風 */
export const AEC_WORKLET = `${AEC_CORE}
class KoeEchoCanceller extends AudioWorkletProcessor {
  constructor(options) {
    super();
    var o = (options && options.processorOptions) || {};
    this.aec = createEchoCanceller(sampleRate, o);
    this.quanta = 0;
    this.rec = null;
    var self = this;
    this.port.onmessage = function (e) {
      var m = e.data;
      if (m === "reset") self.aec.reset();
      else if (m === "record") self.rec = { t: 0, n: 0, mic: new Float32Array(4096), ref: new Float32Array(4096), out: new Float32Array(4096) };
      else if (m === "stop") { self.flush(); self.rec = null; self.port.postMessage({ type: "stopped" }); }
    };
  }
  flush() {
    var r = this.rec;
    if (!r || !r.n) return;
    this.port.postMessage({ type: "chunk", t: r.t, mic: r.mic.slice(0, r.n), ref: r.ref.slice(0, r.n), out: r.out.slice(0, r.n) });
    r.n = 0;
  }
  process(inputs, outputs) {
    var out = outputs[0] && outputs[0][0];
    if (!out) return true;
    var mic = inputs[0] && inputs[0][0];
    var ref = inputs[1] && inputs[1][0];
    if (!mic) { out.fill(0); return true; }
    if (mic.length === 128) this.aec.process(mic, ref || null, out);
    else out.set(mic);
    if (++this.quanta % 4 === 0) this.port.postMessage({ type: "stats", echoRms: this.aec.echoRms(), micRms: this.aec.micRms(), trained: this.aec.trainedSeconds(), playing: this.aec.playing(), resets: this.aec.resets() });
    var r = this.rec;
    if (r) {
      if (r.n + mic.length > r.mic.length) this.flush();
      if (r.n === 0) r.t = currentTime;
      r.mic.set(mic, r.n);
      if (ref) r.ref.set(ref, r.n); else r.ref.fill(0, r.n, r.n + mic.length);
      r.out.set(out, r.n);
      r.n += mic.length;
    }
    return true;
  }
}
registerProcessor("koe-echo-canceller", KoeEchoCanceller);
`;

export interface EchoCancellerCore {
  process(mic: Float32Array, ref: Float32Array | null, out: Float32Array): void;
  reset(): void;
  echoRms(): number;
  resets(): number;
  micRms(): number;
  trainedSeconds(): number;
  playing(): boolean;
  partitions: number;
}

/** 測試／離線用：在主執行緒建立同一份核心 */
export function createEchoCancellerCore(sampleRate: number, opts: { filterMs?: number; mu?: number } = {}): EchoCancellerCore {
  const factory = new Function(`${AEC_CORE}\nreturn createEchoCanceller;`)() as (
    sr: number,
    o: { filterMs?: number; mu?: number },
  ) => EchoCancellerCore;
  return factory(sampleRate, opts);
}
