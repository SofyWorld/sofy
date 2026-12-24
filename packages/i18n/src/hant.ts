/**
 * 繁中先用 OpenCC 打底：逐字转繁体，再按台湾的说法换词（设置→設定、视频→影片、软件→軟體）。
 * 它换不好的（帐号→帳號 这类多义字、iPhone 上的叫法）由模型在底稿上修。
 */
import { Converter } from "opencc-js/cn2t";

let converter: ((text: string) => string) | null = null;

export function toTaiwan(text: string): string {
  converter ??= Converter({ from: "cn", to: "twp" });
  return converter(text);
}
