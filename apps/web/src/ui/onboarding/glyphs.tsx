import { useId } from "react";

/*
 * 登录按钮上的两个图标，照 SofyGlyph 的四条规矩画：一种墨色，实心块、细节靠挖空，24 格、圆头圆角。
 * 和按钮上的字一样大（iPhone 的登录按钮图标是 17pt）。
 */

/** 扫码：三个定位角是挖了心的圆角方块，右下两颗点。 */
export function ScanGlyph(props: { size?: number }) {
  const size = props.size ?? 20;
  const corner = (x: number, y: number) =>
    `M${x + 2.2} ${y}h2.8a2.2 2.2 0 0 1 2.2 2.2v2.8a2.2 2.2 0 0 1 -2.2 2.2h-2.8a2.2 2.2 0 0 1 -2.2 -2.2v-2.8a2.2 2.2 0 0 1 2.2 -2.2z` +
    `M${x + 2.6} ${y + 2.3}h2a0.3 0.3 0 0 1 0.3 0.3v2a0.3 0.3 0 0 1 -0.3 0.3h-2a0.3 0.3 0 0 1 -0.3 -0.3v-2a0.3 0.3 0 0 1 0.3 -0.3z`;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <path d={corner(3.4, 3.4) + corner(13.4, 3.4) + corner(3.4, 13.4)} fill="currentColor" fillRule="evenodd" />
      <circle cx="15.3" cy="15.3" r="1.9" fill="currentColor" />
      <circle cx="18.9" cy="18.9" r="1.9" fill="currentColor" />
    </svg>
  );
}

/** 邮件：实心的信封，封口那道 V 是挖出来的缝。 */
export function MailGlyph(props: { size?: number }) {
  const size = props.size ?? 20;
  const mask = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <mask id={mask} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
        <rect width="24" height="24" fill="#fff" />
        <path d="M6.6 9.6 12 13.4l5.4-3.8" fill="none" stroke="#000" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      </mask>
      <rect x="3.2" y="5.4" width="17.6" height="13.2" rx="3.2" fill="currentColor" mask={`url(#${mask})`} />
    </svg>
  );
}

/** 苹果：两家都要求登录按钮上用自己的标，这里照苹果的标画，单色、跟着字的颜色。 */
export function AppleGlyph(props: { size?: number }) {
  const size = props.size ?? 20;
  return (
    <svg width={size} height={size} viewBox="-1.5 -1.5 27 27" aria-hidden>
      <path
        d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"
        fill="currentColor"
      />
    </svg>
  );
}

/** 谷歌：一个 G，和 iPhone 登录页一样用单色（彩色的 G 放在黑白的界面里太跳）。 */
export function GoogleGlyph(props: { size?: number }) {
  const size = props.size ?? 20;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <path d="M19.2 10.4h-7v3.3h4.1a4.7 4.7 0 1 1-1.3-5.1l2.4-2.4a8.1 8.1 0 1 0 1.8 4.2z" fill="currentColor" />
    </svg>
  );
}
