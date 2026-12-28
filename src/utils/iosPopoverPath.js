/**
 * Native-iOS-style popover outline as an SVG path: superellipse
 * (squircle) corners with the arrow fused into the body — its sides
 * curve smoothly into the top edge and the tip is rounded, exactly
 * like UIPopover's continuous-corner shape. React Native has no CSS
 * clip-path, so the shape is generated here and drawn with
 * react-native-svg.
 *
 * Coordinates: the arrow occupies the top `arrowHeight` px (tip at
 * y=0, feet on the body's top edge at y=arrowHeight); the body is
 * `height` px tall below that. `arrowX` is the arrow tip's centre,
 * measured from the body's left edge.
 */

const CORNER_STEPS = 10;
const EXPONENT = 4; // superellipse exponent: 2 = ellipse, 4 = squircle

function cornerPoints(cx, cy, r, t0, t1) {
  const points = [];
  const power = 2 / EXPONENT;
  for (let i = 0; i <= CORNER_STEPS; i += 1) {
    const t = t0 + ((t1 - t0) * i) / CORNER_STEPS;
    const c = Math.cos(t);
    const s = Math.sin(t);
    points.push([
      cx + r * Math.sign(c) * Math.pow(Math.abs(c), power),
      cy + r * Math.sign(s) * Math.pow(Math.abs(s), power),
    ]);
  }
  return points;
}

function quadPoints(p0, pc, p1, steps = 6) {
  const points = [];
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const u = 1 - t;
    points.push([
      u * u * p0[0] + 2 * u * t * pc[0] + t * t * p1[0],
      u * u * p0[1] + 2 * u * t * pc[1] + t * t * p1[1],
    ]);
  }
  return points;
}

export function buildIosPopoverPath({
  width,
  height,
  arrowX,
  arrowHeight = 13,
  arrowHalfWidth = 13,
  radius = 13,
}) {
  const topY = arrowHeight;
  const bottomY = topY + height;
  const r = Math.min(radius, width / 2, height / 2 + arrowHeight);
  const tipRadius = 4;
  const footL = [arrowX - arrowHalfWidth, topY];
  const footR = [arrowX + arrowHalfWidth, topY];
  const tipL = [arrowX - tipRadius, tipRadius];
  const tipR = [arrowX + tipRadius, tipRadius];

  const points = [];
  const push = (pt) => {
    const last = points[points.length - 1];
    if (!last || Math.hypot(pt[0] - last[0], pt[1] - last[1]) > 0.01) points.push(pt);
  };
  const pushAll = (pts) => pts.forEach(push);

  // Top edge into the arrow's left foot, up and over the rounded tip,
  // and back down to the right foot (sides curve into the body).
  push([r, topY]);
  push(footL);
  pushAll(quadPoints(footL, [arrowX - arrowHalfWidth + 2, tipRadius - 1], tipL));
  for (let i = 1; i <= 6; i += 1) {
    const t = Math.PI - (Math.PI * i) / 6;
    push([arrowX + tipRadius * Math.cos(t), tipRadius - tipRadius * Math.sin(t)]);
  }
  pushAll(quadPoints(tipR, [arrowX + arrowHalfWidth - 2, tipRadius - 1], footR));

  // Body perimeter, clockwise from the top edge.
  push([width - r, topY]); // TR corner
  pushAll(cornerPoints(width - r, topY + r, r, -Math.PI / 2, 0));
  push([width, bottomY - r]); // BR corner
  pushAll(cornerPoints(width - r, bottomY - r, r, 0, Math.PI / 2));
  push([r, bottomY]); // BL corner (travelled right-to-left along the bottom)
  pushAll(cornerPoints(r, bottomY - r, r, Math.PI / 2, Math.PI));
  push([0, topY + r]); // TL corner back to the start
  pushAll(cornerPoints(r, topY + r, r, Math.PI, Math.PI / 2));

  return (
    points
      .map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt[0].toFixed(2)},${pt[1].toFixed(2)}`)
      .join(' ') + ' Z'
  );
}
