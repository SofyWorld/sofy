import { useEffect, useRef } from "react";

/**
 * 改说法的输入框（放在确认框里）：可能是一长句，至少三行、跟着字长高；打开时光标停在最后，接着改。
 * 回车是保存，Shift 加回车换行（打拼音时的回车不算）。
 */
export function EditField(props: { value: string; label: string; placeholder?: string; onChange: (text: string) => void; onSubmit: () => void }) {
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    // 确认框打开时会先把焦点放进框里（它只认 input），等它放完再进来。
    const frame = requestAnimationFrame(() => {
      const element = field.current;
      if (!element) return;
      element.focus({ preventScroll: true });
      element.setSelectionRange(element.value.length, element.value.length);
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <textarea
      ref={field}
      className="hub-dialog-input memory-edit-field"
      value={props.value}
      rows={3}
      maxLength={200}
      placeholder={props.placeholder}
      aria-label={props.label}
      onChange={(event) => props.onChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
        event.preventDefault();
        props.onSubmit();
      }}
    />
  );
}
