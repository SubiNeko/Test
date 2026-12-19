// Browser-side inference with ONNX Runtime Web. Handles letterbox preprocessing, YOLO output decoding and NMS.
const Detector = (() => {
  ort.env.wasm.wasmPaths = new URL("lib/", document.baseURI).href;
  ort.env.wasm.numThreads = 1;
  const sessions = {};
  const prep = document.createElement("canvas"), pctx = prep.getContext("2d", { willReadFrequently: true });

  async function load(model) {
    if (!sessions[model.id]) sessions[model.id] = ort.InferenceSession.create(model.file, { executionProviders: ["wasm"] });
    return sessions[model.id];
  }
  function toTensor(source, sw, sh, size) {
    const scale = Math.min(size / sw, size / sh), nw = Math.round(sw * scale), nh = Math.round(sh * scale);
    const padX = (size - nw) / 2, padY = (size - nh) / 2;
    prep.width = prep.height = size;
    pctx.fillStyle = "rgb(114,114,114)"; pctx.fillRect(0, 0, size, size);
    pctx.drawImage(source, padX, padY, nw, nh);
    const px = pctx.getImageData(0, 0, size, size).data, plane = size * size, data = new Float32Array(3 * plane);
    for (let i = 0; i < plane; i++) { data[i] = px[i * 4] / 255; data[plane + i] = px[i * 4 + 1] / 255; data[2 * plane + i] = px[i * 4 + 2] / 255; }
    return { tensor: new ort.Tensor("float32", data, [1, 3, size, size]), scale, padX, padY };
  }
  const iou = (a, b) => {
    const x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y), x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h);
    const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
    return inter / (a.w * a.h + b.w * b.h - inter || 1);
  };
  // Runs one model on an image/video/canvas. Returns boxes in source pixel coordinates and the inference time.
  async function detect(model, source, sw, sh, conf) {
    const session = await load(model), t0 = performance.now();
    const { tensor, scale, padX, padY } = toTensor(source, sw, sh, model.size);
    const out = await session.run({ [session.inputNames[0]]: tensor });
    const o = out[session.outputNames[0]], rows = o.dims[1], n = o.dims[2], d = o.data, nc = rows - 4, cand = [];
    for (let i = 0; i < n; i++) {
      let best = 0, cls = 0;
      for (let c = 0; c < nc; c++) { const s = d[(4 + c) * n + i]; if (s > best) { best = s; cls = c; } }
      if (best < conf) continue;
      const cx = d[i], cy = d[n + i], w = d[2 * n + i], h = d[3 * n + i];
      const x = Math.max(0, (cx - w / 2 - padX) / scale), y = Math.max(0, (cy - h / 2 - padY) / scale);
      cand.push({ model: model.id, label: model.label, score: best, x, y, w: Math.min(w / scale, sw - x), h: Math.min(h / scale, sh - y) });
    }
    cand.sort((a, b) => b.score - a.score);
    const keep = [];
    for (const c of cand) if (keep.every((k) => iou(k, c) < 0.45)) keep.push(c);
    return { boxes: keep, ms: Math.round(performance.now() - t0) };
  }
  function draw(ctx, boxes, colors, lw = 3) {
    ctx.lineWidth = lw; ctx.font = `600 ${Math.max(12, lw * 5)}px system-ui, sans-serif`; ctx.textBaseline = "top";
    for (const b of boxes) {
      const c = colors[b.model] || "#3D6BFF", t = `${b.label} ${Math.round(b.score * 100)}%`, tw = ctx.measureText(t).width + 10, th = Math.max(12, lw * 5) + 8;
      ctx.strokeStyle = c; ctx.strokeRect(b.x, b.y, b.w, b.h);
      const ty = b.y - th < 0 ? b.y : b.y - th;
      ctx.fillStyle = c; ctx.fillRect(b.x, ty, tw, th); ctx.fillStyle = "#fff"; ctx.fillText(t, b.x + 5, ty + 4);
    }
  }
  return { load, detect, draw };
})();
