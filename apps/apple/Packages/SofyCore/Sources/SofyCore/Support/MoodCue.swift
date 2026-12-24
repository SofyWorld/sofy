/// Sofy 此刻是什么样子：闲着、在听、在想、在说、高兴。store 只说是哪一种，App 换成角色的表情（SofyMood）。
public enum MoodCue: String, CaseIterable, Sendable {
    case idle, listen, think, speak, happy
}
