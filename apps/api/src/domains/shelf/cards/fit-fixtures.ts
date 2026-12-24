import type { PreviewCard } from "./preview.ts";

/**
 * 卡片不出边的样本：几种容易撑出边的排法。都是从零排的（t 为 null），
 * 引擎不认识内容，只能靠量出来的尺寸兜住。
 */
const row = (cells: string[], extra = "") =>
  `<div ${extra} style="display:grid;grid-template-columns:${cells.map(() => "1fr").join(" ")};align-items:baseline;padding:8px 12px">${cells.join("")}</div>`;

export const FIT_FIXTURES: PreviewCard[] = [
  {
    // 表格里高亮的那一行把主角大字放进了一格，大字按整行宽撑满，另一格被挤出卡外，各行也对不齐。
    name: "睡眠倒推表",
    spec: {
      kind: "rest",
      t: null,
      html: `<div style="padding:20px">
  <div class="t-title c-ink">按 90 分钟倒推睡点</div>
  <div class="t-note c-mute" style="margin-top:4px">今晚挑这组，5 个周期 7.5 小时</div>
  <div style="margin-top:12px;display:flex;flex-direction:column;gap:4px">
    <div style="display:grid;grid-template-columns:1fr 1fr;padding:0 12px">
      <span class="t-label c-mute">躺下</span>
      <span class="t-label c-mute">起床</span>
    </div>
    <div class="bg-k-soft" style="display:grid;grid-template-columns:1fr 1fr;align-items:baseline;padding:8px 12px;border-radius:12px">
      <span class="t-display c-k">23:00</span>
      <span class="t-num c-k">06:30</span>
    </div>
    ${row(['<span class="t-num-s c-ink">23:30</span>', '<span class="t-num-s c-ink">07:00</span>'])}
    ${row(['<span class="t-num-s c-ink">00:00</span>', '<span class="t-num-s c-ink">07:30</span>'])}
    ${row(['<span class="t-num-s c-ink">00:30</span>', '<span class="t-num-s c-ink">08:00</span>'])}
  </div>
  <div class="t-note c-mute" style="margin-top:12px">22:30 调暗灯、收起屏幕</div>
</div>`,
    },
  },
  {
    name: "三列表格里的主角",
    spec: {
      kind: "study",
      t: null,
      html: `<div class="t-title">这周背了多少</div>
${row(['<span class="t-label c-mute">周一</span>', '<span class="t-display c-k">1,280</span>', '<span class="t-num-s">个词</span>'], 'class="bg-k-soft"')}
${row(['<span class="t-label c-mute">周二</span>', '<span class="t-num-s">960</span>', '<span class="t-num-s">个词</span>'])}`,
    },
  },
  {
    name: "一行里主角挨着说明",
    spec: {
      kind: "move",
      t: null,
      html: `<div style="display:flex;align-items:baseline;gap:12px"><span class="t-display c-k">42.195</span><span class="t-body">公里，全程马拉松的距离</span></div>`,
    },
  },
  {
    name: "不肯换行的长数字",
    spec: {
      kind: "life",
      t: null,
      html: `<div class="t-title">十月花了多少</div>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><span class="t-num" style="white-space:nowrap">¥128,460.00</span><span class="t-num" style="white-space:nowrap">¥96,320.50</span></div>`,
    },
  },
];
