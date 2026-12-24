/**
 * 把 SofyRig 的一帧画到 2D 画布上（照 SofyView.draw）。三种画法共用这里的几何：
 * 扁平版（眼睛真的挖空）、给黏土光影用的位置图（clay.ts），以及黏土版身体底下那团软影。
 */
import { ground, smoothClosed, type SofyFrame, type SofyStyle } from "@sofy/client/sofy/rig";

export type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** 取景框等比放进 width×height 像素的画布、居中。返回一个单位多少像素。 */
export function placeViewBox(ctx: Canvas2D, style: SofyStyle, width: number, height: number): number {
  const box = style.viewBox;
  const scale = Math.min(width / box.width, height / box.height);
  ctx.setTransform(scale, 0, 0, scale, (width - box.width * scale) / 2 - box.x * scale, (height - box.height * scale) / 2 - box.y * scale);
  return scale;
}

/** 扁平画法里地上的影子：墨色 10%，蹦起来时变小。 */
export function drawFlatShadow(ctx: Canvas2D, frame: SofyFrame, style: SofyStyle, width: number, height: number, ink: string): void {
  ctx.save();
  placeViewBox(ctx, style, width, height);
  const rx = 62 * (1 + frame.hop / 110);
  ctx.globalAlpha = 0.1;
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.ellipse(0, ground + 3, Math.max(rx, 0), 5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * 黏土版坐在地上的那团软影（SofyClayFrame.contactShadow）：比扁平版的影子更糊、更暖，蹦起来时变小变淡。
 * 画布的 filter 不是每个浏览器都有，糊开用影子（shadowBlur 是标准差的两倍，不跟着变换走）：
 * 椭圆本身画到画布外面老远，只让它的影子落回原处。
 */
export function drawContactShadow(
  ctx: Canvas2D,
  frame: SofyFrame,
  style: SofyStyle,
  width: number,
  height: number,
  dark: boolean,
): void {
  const box = style.viewBox;
  const unit = Math.min(width / box.width, height / box.height);
  const lift = 1 + frame.hop / 110;
  const rx = 60 * lift * unit;
  const ry = 4.5 * unit;
  const cx = (width - box.width * unit) / 2 - box.x * unit;
  const cy = (height - box.height * unit) / 2 + (ground + 1.5 - box.y) * unit;
  const opacity = Math.max(0.3, lift);
  const away = width + rx * 2 + 64;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.shadowColor = dark ? `rgba(0, 0, 0, ${0.55 * opacity})` : `rgba(61, 51, 41, ${0.24 * opacity})`;
  ctx.shadowBlur = 8 * unit;
  ctx.shadowOffsetX = away;
  ctx.fillStyle = "#000";
  ctx.beginPath();
  ctx.ellipse(cx - away, cy, Math.max(rx, 0), ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * 身形和眼睛（SofyView.draw 的 figure 和 eyes 两样）。eyes 是 "cut" 时眼睛从身上挖空（destination-out），
 * 所以这一层要单独一块画布，不然会把底下的东西一起挖掉；给颜色时眼睛用这个颜色实心盖在上面。
 */
export function drawFigure(
  ctx: Canvas2D,
  frame: SofyFrame,
  style: SofyStyle,
  width: number,
  height: number,
  body: string,
  eyes: "cut" | string,
): void {
  ctx.save();
  placeViewBox(ctx, style, width, height);
  ctx.translate(0, frame.hop + ground);
  ctx.rotate((frame.tilt * Math.PI) / 180);
  ctx.scale(frame.scaleX, frame.scaleY);
  ctx.translate(0, -ground);
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.fillStyle = body;
  ctx.strokeStyle = body;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const tail = frame.tail;
  const tip = tail[tail.length - 1];
  if (tip) {
    ctx.lineWidth = style.tailWidth;
    ctx.beginPath();
    tail.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, style.tailWidth * 0.95, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.beginPath();
  smoothClosed(frame.body, ctx);
  ctx.fill();

  if (eyes === "cut") {
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = "#000";
    ctx.strokeStyle = "#000";
  } else {
    ctx.fillStyle = eyes;
    ctx.strokeStyle = eyes;
  }
  const e = frame.eyes;
  for (const side of [-1, 1]) {
    const cx = side * e.separation + e.lookX;
    const cy = e.y + e.lookY;
    const open = 1 - e.smile;
    if (open > 0.01) {
      ctx.globalAlpha = open;
      ctx.beginPath();
      ctx.ellipse(cx, cy, e.rx, Math.max(1.4, e.ry * frame.blink), 0, 0, Math.PI * 2);
      ctx.fill();
    }
    if (e.smile > 0.01) {
      const w = e.rx + 2;
      ctx.globalAlpha = e.smile;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(cx - w, cy + 3);
      ctx.quadraticCurveTo(cx, cy - 10, cx + w, cy + 3);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * 给黏土光影用的位置图，三个通道各管一样（不透明的黑底上画，通道值就是覆盖率）：
 * 红是整个身形（不挖眼睛），绿是眼睛，蓝是挖掉眼睛以后的身体（扁平版画出来的样子）。
 * 身形用品红画，眼睛用黄色盖上去：眼睛都在身体里面，红不变；绿是眼睛的覆盖率；蓝被眼睛按比例压掉，正好等于挖空。
 */
export function drawClayMasks(ctx: Canvas2D, frame: SofyFrame, style: SofyStyle, width: number, height: number): void {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
  drawFigure(ctx, frame, style, width, height, "#f0f", "#ff0");
}
