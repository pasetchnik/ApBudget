import { formatMoney } from './format.js';

const DONUT_PADDING = 8;

function cssColor(name, fallback) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function canvasSize(canvas) {
  const rect = canvas.getBoundingClientRect();
  const width = rect.width || canvas.clientWidth || 240;
  const height = rect.height || canvas.clientHeight || width;
  return { width, height };
}

function prepareCanvas(canvas, width, height) {
  const dpr = window.devicePixelRatio || 1;
  const pixelWidth = Math.max(1, Math.round(width * dpr));
  const pixelHeight = Math.max(1, Math.round(height * dpr));

  if (canvas.width !== pixelWidth) {
    canvas.width = pixelWidth;
  }
  if (canvas.height !== pixelHeight) {
    canvas.height = pixelHeight;
  }

  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return ctx;
}

function donutGeometry(canvas, thickness) {
  const { width, height } = canvasSize(canvas);
  const size = Math.min(width, height);
  return {
    width,
    height,
    size,
    centerX: width / 2,
    centerY: height / 2,
    radius: size / 2 - thickness / 2 - DONUT_PADDING,
  };
}

export function drawDonutChart(canvas, {
  items = [],
  thickness = 22,
  selectedKey = null,
} = {}) {
  const { width, height, centerX, centerY, radius } = donutGeometry(canvas, thickness);
  const ctx = prepareCanvas(canvas, width, height);
  const trackColor = cssColor('--surface-2', '#e9edf4');
  const total = items.reduce((sum, item) => sum + (Number(item.minor) || Number(item.amount) || 0), 0);

  ctx.lineCap = 'butt';
  ctx.lineWidth = thickness;
  ctx.strokeStyle = trackColor;
  ctx.beginPath();
  ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
  ctx.stroke();

  if (items.length === 0 || total <= 0) {
    return;
  }

  const hasSelection = items.some((item) => item.key === selectedKey);
  const gap = items.length > 1 ? 0.025 : 0;
  let angle = -Math.PI / 2;

  items.forEach((item) => {
    const value = Number(item.minor) || Number(item.amount) || 0;
    const sweep = (value / total) * Math.PI * 2;
    const selected = item.key === selectedKey;
    const start = angle + gap / 2;
    const end = angle + sweep - gap / 2;

    ctx.globalAlpha = hasSelection && !selected ? 0.38 : 1;
    ctx.strokeStyle = item.color || '#607D8B';
    ctx.lineWidth = selected ? thickness + 5 : thickness;
    const drawRadius = selected ? radius + 2 : radius;

    if (items.length === 1 && !hasSelection) {
      ctx.beginPath();
      ctx.arc(centerX, centerY, drawRadius, 0, Math.PI * 2);
      ctx.stroke();
    } else if (end > start) {
      ctx.beginPath();
      ctx.arc(centerX, centerY, drawRadius, start, end);
      ctx.stroke();
    }

    angle += sweep;
  });

  ctx.globalAlpha = 1;
}

export function donutHitTest(canvas, event, items, { thickness = 22 } = {}) {
  if (items.length === 0) {
    return -1;
  }

  const rect = canvas.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) {
    return -1;
  }

  const { width, height, centerX, centerY, radius } = donutGeometry(canvas, thickness);
  const scaleX = width / rect.width;
  const scaleY = height / rect.height;
  const x = (event.clientX - rect.left) * scaleX;
  const y = (event.clientY - rect.top) * scaleY;
  const dx = x - centerX;
  const dy = y - centerY;
  const distance = Math.hypot(dx, dy);
  const inner = radius - thickness / 2 - 6;
  const outer = radius + thickness / 2 + 10;

  if (distance < inner || distance > outer) {
    return -1;
  }

  const total = items.reduce((sum, item) => sum + (Number(item.minor) || Number(item.amount) || 0), 0);
  if (total <= 0) {
    return -1;
  }

  let angle = Math.atan2(dy, dx) + Math.PI / 2;
  while (angle < 0) {
    angle += Math.PI * 2;
  }
  while (angle >= Math.PI * 2) {
    angle -= Math.PI * 2;
  }

  let cursor = 0;
  for (let index = 0; index < items.length; index += 1) {
    const value = Number(items[index].minor) || Number(items[index].amount) || 0;
    const sweep = (value / total) * Math.PI * 2;
    if (angle >= cursor && angle <= cursor + sweep) {
      return index;
    }
    cursor += sweep;
  }

  return items.length - 1;
}

function niceScale(maxValue) {
  if (!Number.isFinite(maxValue) || maxValue <= 0) {
    return { max: 1, step: 1 };
  }

  const rough = maxValue / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const normalized = rough / power;
  const factor = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  const step = factor * power;
  const max = Math.ceil(maxValue / step) * step;

  return { max, step };
}

function roundRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function barGeometry(canvas) {
  const { width, height } = canvasSize(canvas);
  const left = 56;
  const right = 10;
  const top = 12;
  const bottom = 28;
  return {
    width,
    height,
    left,
    right,
    top,
    bottom,
    plotWidth: Math.max(1, width - left - right),
    plotHeight: Math.max(1, height - top - bottom),
  };
}

export function drawBarChart(canvas, {
  buckets = [],
  currency = 'RUB',
  color = '#2f6fed',
  selectedKey = null,
} = {}) {
  const geometry = barGeometry(canvas);
  const { width, height, left, right, top, bottom, plotWidth, plotHeight } = geometry;
  const ctx = prepareCanvas(canvas, width, height);
  const muted = cssColor('--muted', '#687184');
  const border = cssColor('--border', '#dce1ea');

  const maxValue = buckets.reduce((max, bucket) => Math.max(max, Number(bucket.amount) || 0), 0);
  const scale = niceScale(maxValue);
  const slot = plotWidth / Math.max(1, buckets.length);
  const barWidth = Math.max(3, Math.min(28, slot * 0.64));

  ctx.font = '10px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.textBaseline = 'middle';

  for (let value = 0; value <= scale.max + scale.step / 2; value += scale.step) {
    const ratio = scale.max > 0 ? value / scale.max : 0;
    const y = top + plotHeight - ratio * plotHeight;

    ctx.strokeStyle = border;
    ctx.globalAlpha = value === 0 ? 0.9 : 0.55;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(left, y + 0.5);
    ctx.lineTo(width - right, y + 0.5);
    ctx.stroke();

    ctx.globalAlpha = 1;
    ctx.fillStyle = muted;
    ctx.textAlign = 'right';
    const label = value === 0 ? '0' : formatMoney(value, currency, { compact: true });
    ctx.fillText(label, left - 7, y);
  }

  if (selectedKey && buckets.some((bucket) => bucket.key === selectedKey)) {
    const index = buckets.findIndex((bucket) => bucket.key === selectedKey);
    ctx.fillStyle = cssColor('--surface-2', '#e9edf4');
    ctx.globalAlpha = 0.55;
    ctx.fillRect(left + index * slot + 1, top, Math.max(2, slot - 2), plotHeight);
    ctx.globalAlpha = 1;
  }

  const labelStep = buckets.length <= 7 ? 1 : Math.max(1, Math.ceil(buckets.length / 7));

  buckets.forEach((bucket, index) => {
    const value = Number(bucket.amount) || 0;
    const barHeight = scale.max > 0 ? (value / scale.max) * plotHeight : 0;
    const x = left + index * slot + (slot - barWidth) / 2;
    const y = top + plotHeight - barHeight;

    if (value > 0) {
      const selected = bucket.key === selectedKey;
      ctx.globalAlpha = selectedKey && !selected ? 0.42 : 1;
      ctx.fillStyle = color;
      roundRect(ctx, x, y, barWidth, Math.max(2, barHeight), Math.min(5, barWidth / 2));
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    if (index % labelStep === 0 || index === buckets.length - 1) {
      ctx.fillStyle = muted;
      ctx.textAlign = 'center';
      ctx.fillText(bucket.label, left + index * slot + slot / 2, height - bottom / 2 + 2);
    }
  });

  ctx.strokeStyle = border;
  ctx.globalAlpha = 0.9;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(left, top + plotHeight + 0.5);
  ctx.lineTo(width - right, top + plotHeight + 0.5);
  ctx.stroke();
  ctx.globalAlpha = 1;
}

export function barHitTest(canvas, event, count) {
  if (count <= 0) {
    return -1;
  }

  const rect = canvas.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) {
    return -1;
  }

  const { width, left, right, top, plotHeight } = barGeometry(canvas);
  const x = (event.clientX - rect.left) * (width / rect.width);
  const y = (event.clientY - rect.top) * (canvasSize(canvas).height / rect.height);

  if (x < left || x > width - right || y < top - 4 || y > top + plotHeight + 24) {
    return -1;
  }

  const slot = (width - left - right) / count;
  const index = Math.floor((x - left) / slot);
  return index >= 0 && index < count ? index : -1;
}
