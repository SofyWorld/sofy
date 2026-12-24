import { lang } from "../i18n.ts";

/** 浏览器能念字（「听一下」才出现在菜单里）。 */
export const canSpeak = typeof speechSynthesis !== "undefined" && typeof SpeechSynthesisUtterance !== "undefined";

/**
 * 「听一下」：用浏览器自带的朗读念 Sofy 这一段，正在念的先停掉。
 * 按字认是哪种话（她的回话不一定跟界面同一种语言），认不出来按界面语言念。安卓壳以后换成系统的朗读。
 */
export function speak(text: string): void {
  if (!canSpeak) return;
  speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = voiceLanguage(text);
  speechSynthesis.speak(utterance);
}

function voiceLanguage(text: string): string {
  if (/[가-힯]/.test(text)) return "ko-KR";
  if (/[぀-ヿ]/.test(text)) return "ja-JP";
  if (/[一-鿿]/.test(text)) return lang === "zh-Hant" ? "zh-TW" : "zh-CN";
  switch (lang) {
    case "es":
      return "es-ES";
    case "ja":
      return "ja-JP";
    case "ko":
      return "ko-KR";
    default:
      return "en-US";
  }
}
