import { decodeForm } from "@sofy/client/things/forms";
import type { ThingFace } from "@sofy/client/things/face";
import { sampleData, type FormSpec } from "@sofy/client/things/samples";
import rawSpecs from "../../../../packages/client/src/things/form-specs.json";
import { ThingFaceView } from "../ui/main/ThingCard.tsx";
import "../ui/main/main.css";

/**
 * 卡片样子的样张（/lab.html?lab=things）：forms.json 里每种样子照它的例子填一张，网页画得出的摆出来，画不出的列在最后。
 * 四种底轮着换，对着 iPhone 的 CardLab 看；不连后端。
 */
const specs = rawSpecs as unknown as FormSpec[];
const GROUNDS = ["paper", "ink", "klein", "cadmium"] as const;
const NOW = new Date();

export default function ThingsLab() {
  const built: { id: string; name: string; face: ThingFace }[] = [];
  const missing: string[] = [];
  specs.forEach((spec, index) => {
    const form = decodeForm(spec.id, sampleData(spec), spec.name ?? spec.id, NOW);
    if (!form) {
      missing.push(spec.id);
      return;
    }
    const ground = GROUNDS[index % GROUNDS.length]!;
    built.push({
      id: spec.id,
      name: spec.name ?? spec.id,
      face: { ground: { kind: "color", ground }, title: { kind: "words", text: spec.name ?? spec.id }, content: [], why: { kind: "said", text: spec.id }, corner: { kind: "none" }, form: { id: spec.id, body: form } },
    });
  });
  return (
    <main style={{ padding: 20, background: "var(--canvas)", minHeight: "100vh" }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, 174px)", gap: 16 }}>
        {built.map((item) => (
          <ThingFaceView key={item.id} face={item.face} title={item.name} />
        ))}
      </div>
      <p style={{ marginTop: 24, color: "var(--mute)", fontSize: 13 }}>
        {built.length} / {specs.length}. Not built: {missing.join(" ")}
      </p>
    </main>
  );
}
