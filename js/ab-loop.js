/* Echo A-B-Loop: reine Hilfsfunktionen, ohne DOM. Immer normales Tempo. */
(function (root) {
  var MIN = 0.05, FINE = 0.1, SNAP = 0.05;

  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
  function clampLoop(a, b, duration, minLen) {
    duration = Math.max(0, +duration || 0);
    minLen = Math.max(MIN, +minLen || MIN);
    if (!(duration > 0)) return { a: 0, b: 0 };
    a = +a || 0; b = +b || 0;
    if (b < a) { var t = a; a = b; b = t; }
    var maxStart = Math.max(0, duration - minLen);
    a = clamp(a, 0, maxStart);
    b = clamp(b, a + minLen, duration);
    if (b - a < minLen) {
      if (a + minLen <= duration) b = a + minLen;
      else { b = duration; a = Math.max(0, duration - minLen); }
    }
    return { a: a, b: b };
  }
  function formatFine(s) {
    if (!isFinite(s) || s < 0) return '—';
    var m = Math.floor(s / 60);
    var rest = s - m * 60;
    var sec = Math.floor(rest);
    var tenth = Math.round((rest - sec) * 10);
    if (tenth >= 10) { sec += 1; tenth = 0; if (sec >= 60) { m += 1; sec = 0; } }
    return String(m).padStart(2, '0') + ':' + String(sec).padStart(2, '0') + '.' + tenth;
  }
  function loopKey(a, b) {
    return (Math.round((+a || 0) * 20) / 20).toFixed(2) + '-' + (Math.round((+b || 0) * 20) / 20).toFixed(2);
  }
  function shouldAutoNext(setting, wordMode) { return !!setting && !wordMode; }
  function playSpec(a, b, duration) {
    var r = clampLoop(a, b, duration == null ? Math.max(+a || 0, +b || 0) + 1 : duration);
    return { offset: r.a, duration: r.b - r.a, playbackRate: 1 };
  }
  function nudge(a, b, which, delta, duration) {
    if (which === 'a') a = (+a || 0) + delta; else b = (+b || 0) + delta;
    return clampLoop(a, b, duration);
  }
  function defaultLoop(start, seg, duration) {
    start = Math.max(0, +start || 0);
    seg = Math.max(MIN, +seg || 5);
    return clampLoop(start, start + seg, duration);
  }
  function nextLoop(a, b, duration) {
    var r = clampLoop(a, b, duration);
    var len = Math.max(MIN, r.b - r.a);
    if (r.b >= duration - 1e-6) return clampLoop(r.a, r.b, duration);
    return clampLoop(r.b, r.b + len, duration);
  }
  function prevLoop(a, b, duration) {
    var r = clampLoop(a, b, duration);
    var len = Math.max(MIN, r.b - r.a);
    if (r.a <= 1e-6) return r;
    return clampLoop(r.a - len, r.a, duration);
  }
  function mixMono(buf) {
    if (!buf || !buf.numberOfChannels) return null;
    if (buf.numberOfChannels === 1) return buf.getChannelData(0);
    var n = buf.length, ch = buf.numberOfChannels, out = new Float32Array(n);
    for (var c = 0; c < ch; c++) {
      var d = buf.getChannelData(c);
      for (var i = 0; i < n; i++) out[i] += d[i] / ch;
    }
    return out;
  }
  function samplesForRange(channel, sampleRate, a, b) {
    if (!channel || !(sampleRate > 0)) return new Float32Array(0);
    var r = clampLoop(a, b, channel.length / sampleRate);
    var i0 = Math.max(0, Math.floor(r.a * sampleRate));
    var i1 = Math.min(channel.length, Math.ceil(r.b * sampleRate));
    if (i1 <= i0) return new Float32Array(0);
    return channel.slice(i0, i1);
  }
  function downsampleTo(channel, fromSr, toSr) {
    if (!channel) return new Float32Array(0);
    if (!(toSr > 0) || fromSr === toSr) return channel;
    if (fromSr < toSr) {
      var up = new Float32Array(Math.max(1, Math.round(channel.length * toSr / fromSr)));
      for (var i = 0; i < up.length; i++) {
        var x = i * fromSr / toSr, i0 = Math.floor(x), f = x - i0;
        var s0 = channel[i0] || 0, s1 = channel[Math.min(channel.length - 1, i0 + 1)] || 0;
        up[i] = s0 + (s1 - s0) * f;
      }
      return up;
    }
    var ratio = fromSr / toSr, n = Math.max(1, Math.floor(channel.length / ratio));
    var out = new Float32Array(n);
    for (var j = 0; j < n; j++) {
      var a = Math.floor(j * ratio), b = Math.min(channel.length, Math.floor((j + 1) * ratio)), s = 0, c = 0;
      for (var k = a; k < b; k++) { s += channel[k]; c++; }
      out[j] = c ? s / c : 0;
    }
    return out;
  }
  function waveformPeaks(channel, sampleRate, viewStart, viewEnd, width) {
    width = Math.max(1, Math.floor(width) || 1);
    var mins = new Float32Array(width), maxs = new Float32Array(width);
    if (!channel || !(sampleRate > 0) || !(viewEnd > viewStart)) return { min: mins, max: maxs };
    var dur = channel.length / sampleRate;
    var vs = clamp(viewStart, 0, dur), ve = clamp(viewEnd, vs, dur);
    var span = Math.max(MIN, ve - vs);
    for (var x = 0; x < width; x++) {
      var t0 = vs + span * x / width, t1 = vs + span * (x + 1) / width;
      var i0 = Math.max(0, Math.floor(t0 * sampleRate));
      var i1 = Math.min(channel.length, Math.max(i0 + 1, Math.ceil(t1 * sampleRate)));
      var mn = 1, mx = -1;
      for (var i = i0; i < i1; i++) { var v = channel[i]; if (v < mn) mn = v; if (v > mx) mx = v; }
      mins[x] = mn; maxs[x] = mx;
    }
    return { min: mins, max: maxs };
  }
  function timeFromX(x, width, viewStart, viewEnd) {
    width = Math.max(1, +width || 1);
    var t = (+viewStart || 0) + ((+viewEnd || 0) - (+viewStart || 0)) * clamp(x, 0, width) / width;
    return t;
  }
  function xFromTime(t, width, viewStart, viewEnd) {
    var span = (+viewEnd || 0) - (+viewStart || 0);
    if (!(span > 0)) return 0;
    return clamp((t - viewStart) / span, 0, 1) * width;
  }
  function zoomView(viewStart, viewEnd, duration, factor, center) {
    duration = Math.max(0, +duration || 0);
    var span = Math.max(MIN, (+viewEnd || 0) - (+viewStart || 0));
    var c = center == null ? ((+viewStart || 0) + (+viewEnd || 0)) / 2 : +center;
    var next = clamp(span * factor, 0.5, Math.max(0.5, duration || span));
    var a = c - next / 2, b = a + next;
    if (a < 0) { a = 0; b = next; }
    if (b > duration) { b = duration; a = Math.max(0, duration - next); }
    return { start: a, end: Math.max(a + MIN, b) };
  }

  root.EchoAB = {
    MIN: MIN, FINE: FINE, SNAP: SNAP,
    clampLoop: clampLoop, formatFine: formatFine, loopKey: loopKey,
    shouldAutoNext: shouldAutoNext, playSpec: playSpec, nudge: nudge,
    defaultLoop: defaultLoop, nextLoop: nextLoop, prevLoop: prevLoop,
    mixMono: mixMono, samplesForRange: samplesForRange, downsampleTo: downsampleTo,
    waveformPeaks: waveformPeaks, timeFromX: timeFromX, xFromTime: xFromTime, zoomView: zoomView
  };
})(typeof window !== 'undefined' ? window : globalThis);
