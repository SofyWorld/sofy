/**
 *  每种样子的字段例子拼出一份数据：单测拿它验每种样子读得出来，网页的样子库（lab）拿它摆样张。
 * 清单字段没写整串例子时按每格的例子拼 min 条（没写 min 拼 3 条），没例子的数按位置给一个。
 */

export interface FormFieldSpec {
  key: string;
  type?: string;
  example?: unknown;
  min?: number;
  item?: unknown;
}

export interface FormSpec {
  id: string;
  name?: string;
  fields: FormFieldSpec[];
  style?: { default?: { background?: string } };
}

function itemExample(item: unknown, index: number): unknown {
  if (item && typeof item === "object" && !Array.isArray(item)) {
    const fields = item as Record<string, { type?: string; example?: unknown }>;
    return Object.fromEntries(
      Object.entries(fields).flatMap(([key, spec]) => {
        if (spec?.example !== undefined) return [[key, spec.example]];
        if (spec?.type === "number" || spec?.type === "percent") return [[key, 100 - index * 20]];
        return [];
      }),
    );
  }
  if (item === "number") return 10 + index * 5;
  return undefined;
}

export function sampleData(spec: FormSpec): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  for (const field of spec.fields) {
    if (field.example !== undefined) {
      // 整串例子比 min 少（2.3.2 只写了一条）：照第一条补够。
      const example = field.example;
      data[field.key] = Array.isArray(example) && example.length > 0 && field.min !== undefined && example.length < field.min
        ? Array.from({ length: field.min }, (_, index) => example[index] ?? example[0])
        : example;
      continue;
    }
    if (field.type === "list" && field.item !== undefined) {
      const count = Math.max(field.min ?? 3, 2);
      data[field.key] = Array.from({ length: count }, (_, index) => itemExample(field.item, index)).filter((value) => value !== undefined);
    }
  }
  return data;
}
