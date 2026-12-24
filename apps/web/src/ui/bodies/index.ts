/**
 * 对话里那几样不走卡片数据的东西（照 iPhone）：票根、任意门、旅程、写好的一段话、文件和阅读器、Sofy 排的卡。
 * 外面只从这里拿。
 */
export { TicketPicker } from "./TicketPicker.tsx";
export { DoorCard, HostBadge, JourneyCard } from "./World.tsx";
export { DraftCard } from "./DraftCard.tsx";
export { DocumentCard, FileTile } from "./FileCards.tsx";
export { FileGlyph, FileRowLabel, fileSubtitle } from "./FileParts.tsx";
export { FileReaderSheet } from "./FileReader.tsx";
export { MarkdownView } from "./MarkdownView.tsx";
export { PageCard, PagePlaceholder, type PageCardProps, type PageSignal } from "./PageCard.tsx";
export { BodyShell, ChipButton } from "./CardShell.tsx";
export { FileKindSymbol, ThumbGlyph } from "./glyphs.tsx";
export { usePageDark } from "./dark.ts";
export { fileKindFromName, fileTitle, formatBytes, isImageFile, knownKind } from "@sofy/client/bodies/files";
