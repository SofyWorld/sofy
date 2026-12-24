/** 这台设备是什么：系统和浏览器的名字，都是品牌名，不翻译。认不出来的那一样是 null。 */
export interface DeviceKind {
  system: "Mac" | "Windows" | "Linux" | "Chromebook" | "Android" | "iPhone" | "iPad" | null;
  browser: "Chrome" | "Edge" | "Firefox" | "Safari" | "Opera" | "Samsung Internet" | null;
}

/**
 * 从浏览器的 User-Agent 认出系统和浏览器：扫码登录时报给手机（「Mac 上的 Chrome 已经登进你的账号」），
 * 不拿来判断功能（功能一律看浏览器有没有那个接口）。
 * maxTouchPoints 用来认 iPad：iPadOS 的 Safari 默认装成 Mac 的样子。
 */
export function deviceKind(userAgent: string, maxTouchPoints = 0): DeviceKind {
  const agent = userAgent;
  let system: DeviceKind["system"] = null;
  if (/iPad/.test(agent) || (/Macintosh/.test(agent) && maxTouchPoints > 1)) system = "iPad";
  else if (/iPhone|iPod/.test(agent)) system = "iPhone";
  else if (/Android/.test(agent)) system = "Android";
  else if (/CrOS/.test(agent)) system = "Chromebook";
  else if (/Windows/.test(agent)) system = "Windows";
  else if (/Macintosh|Mac OS X/.test(agent)) system = "Mac";
  else if (/Linux|X11/.test(agent)) system = "Linux";

  let browser: DeviceKind["browser"] = null;
  // 先认套了 Chromium 的几家，它们的 User-Agent 里也写着 Chrome、Safari。
  if (/Edg(e|A|iOS)?\//.test(agent)) browser = "Edge";
  else if (/OPR\/|Opera/.test(agent)) browser = "Opera";
  else if (/SamsungBrowser\//.test(agent)) browser = "Samsung Internet";
  else if (/Firefox\/|FxiOS\//.test(agent)) browser = "Firefox";
  else if (/Chrome\/|CriOS\//.test(agent)) browser = "Chrome";
  else if (/Safari\//.test(agent) && /Version\//.test(agent)) browser = "Safari";
  return { system, browser };
}
