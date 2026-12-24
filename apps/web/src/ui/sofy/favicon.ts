/**
 * 网页的 favicon（public/icon.svg）：和 App 图标同一帧（SofyIcon：眼睛放大四成、瞟向右上，缩到 16 像素还认得出），
 * 扁平的墨色团子，透明底，眼睛用遮罩挖空；深色模式下墨色换成 #F2F2F4。
 * 图标由同一份几何导出，不单独画。改了 rig.ts 的几何以后在 apps/web 下重新生成：
 *   node -e 'import("./src/ui/sofy/favicon.ts").then((m) => process.stdout.write(m.faviconSvg()))' > public/icon.svg
 * favicon.test.ts 会核对两边是否一致。
 */
import { ground, iconFrame, smoothClosed, sofyStyles } from "@sofy/client/sofy/rig";

/** 两位小数够了：最大用到几百像素，一个单位也不到三个像素。 */
const n = (value: number): string => String(Math.round(value * 100) / 100);

export function faviconSvg(): string {
  const frame = iconFrame();
  const box = sofyStyles.icon.viewBox;
  const rect = `x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}"`;

  const path: string[] = [];
  smoothClosed(frame.body, {
    moveTo: (x, y) => path.push(`M${n(x)} ${n(y)}`),
    quadraticCurveTo: (cx, cy, x, y) => path.push(`Q${n(cx)} ${n(cy)} ${n(x)} ${n(y)}`),
    closePath: () => path.push("Z"),
  });

  // 静止的待机帧没有眨眼、没有笑眼，眼睛就是两个椭圆。
  const e = frame.eyes;
  const eyes = [-1, 1].map(
    (side) =>
      `<ellipse cx="${n(side * e.separation + e.lookX)}" cy="${n(e.y + e.lookY)}" rx="${n(e.rx)}" ry="${n(Math.max(1.4, e.ry * frame.blink))}" fill="#000"/>`,
  );

  const moved = frame.hop !== 0 || frame.tilt !== 0 || frame.scaleX !== 1 || frame.scaleY !== 1;
  const transform = moved
    ? ` transform="translate(0 ${n(frame.hop + ground)}) rotate(${n(frame.tilt)}) scale(${n(frame.scaleX)} ${n(frame.scaleY)}) translate(0 ${-ground})"`
    : "";

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.x} ${box.y} ${box.width} ${box.height}">`,
    `<style>.ink{fill:#111114}@media (prefers-color-scheme: dark){.ink{fill:#F2F2F4}}</style>`,
    `<mask id="eyes" maskUnits="userSpaceOnUse" ${rect}><rect ${rect} fill="#fff"/>${eyes.join("")}</mask>`,
    `<path class="ink" mask="url(#eyes)"${transform} d="${path.join("")}"/>`,
    `</svg>`,
    "",
  ].join("\n");
}
