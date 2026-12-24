import { useEffect, useRef, useState } from "react";
import type { FormBody } from "@sofy/client/things/forms";
import { apiURL } from "../../config.ts";
import { t } from "../../i18n.ts";
import { clockText, FormButton, FormFooter, type FormState } from "./FormContent.tsx";

/** 照片、短片、节目、条目（照 iPhone FormMedia）。卡上只放播放，点别处看细节。 */

type Of<K extends FormBody["kind"]> = Extract<FormBody, { kind: K }>;

/** 3.1.1 照片铺满做底；要完整显示的图画在标题和左下角之间，不裁、不压字。 */
export function PhotoForm(props: { state: FormState }) {
  const ground = props.state.face.ground;
  return (
    <>
      {ground.kind === "picture" ? (
        <div className="form-picture">
          <img src={apiURL(ground.src)} alt="" draggable={false} />
        </div>
      ) : (
        <span className="thing-spacer" />
      )}
      <FormFooter state={props.state} lines={2} />
    </>
  );
}

/** 4.1.2 一段短片：封面在标题下面，点播放就在卡里放（不出声，再点停）。 */
export function ClipForm(props: { clip: Of<"clip">; state: FormState }) {
  const [playing, setPlaying] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const { clip } = props;
  return (
    <>
      <div className="form-clip">
        {playing ? (
          <video ref={video} src={apiURL(clip.url)} poster={apiURL(clip.poster)} autoPlay muted playsInline loop onClick={(event) => event.stopPropagation()} />
        ) : (
          <img src={apiURL(clip.poster)} alt="" draggable={false} loading="lazy" />
        )}
        {clip.duration > 0 && !playing ? <span className="form-clip-time thing-digits">{clockText(clip.duration)}</span> : null}
      </div>
      <FormFooter state={props.state}>
        <FormButton title={playing ? t("thing.media.pause") : t("thing.media.play")} done={playing} onClick={() => setPlaying(!playing)} />
      </FormFooter>
    </>
  );
}

/** 5.1.2 一段节目：一排声波，放到哪亮到哪；左下角写放到几分几秒。 */
export function EpisodeForm(props: { episode: Of<"episode">; state: FormState }) {
  const { episode, state } = props;
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(episode.position);
  useEffect(() => () => audio.current?.pause(), []);
  const bars = episode.waveform.length >= 8 ? episode.waveform : Array.from({ length: 32 }, (_, index) => 0.35 + 0.5 * Math.abs(Math.sin(index * 1.7)));
  const top = Math.max(...bars, 1e-6);
  const played = episode.duration > 0 ? position / episode.duration : 0;
  const toggle = () => {
    if (!audio.current) {
      const player = new Audio(apiURL(episode.url));
      player.currentTime = position;
      player.ontimeupdate = () => setPosition(player.currentTime);
      player.onended = () => setPlaying(false);
      audio.current = player;
    }
    if (playing) {
      audio.current.pause();
      setPlaying(false);
    } else {
      void audio.current.play().then(() => setPlaying(true), () => setPlaying(false));
    }
  };
  return (
    <>
      <div className="form-wave" aria-hidden>
        {bars.map((value, index) => (
          <span key={index} className={index / bars.length < played ? "on" : ""} style={{ height: `${Math.max(value / top, 0.12) * 100}%` }} />
        ))}
      </div>
      <FormFooter state={state} label={playing || position > 0 ? `${clockText(position)} / ${clockText(episode.duration)}` : state.label}>
        <FormButton title={playing ? t("thing.media.pause") : t("thing.media.play")} done={playing} onClick={toggle} />
      </FormFooter>
    </>
  );
}

/** 6.1.10 条目卡：封面、评分、出处、一句话；名字就是左上角的大标题。 */
export function EntryForm(props: { entry: Of<"entry">; state: FormState }) {
  const { entry } = props;
  return (
    <>
      <div className="form-entry">
        <img className="form-entry-cover" src={apiURL(entry.cover)} alt="" draggable={false} loading="lazy" />
        <div className="form-entry-text">
          {entry.score !== undefined ? (
            <p className="form-entry-score">
              <span className="form-value">{entry.score.toFixed(1)}</span>
              <span className="form-stars">{"★".repeat(Math.round(entry.score / 2))}</span>
            </p>
          ) : null}
          {entry.meta ? <p className="form-note mute">{entry.meta}</p> : null}
          {entry.oneLine ? <p className="form-note">{entry.oneLine}</p> : null}
        </div>
      </div>
      <FormFooter state={props.state} />
    </>
  );
}
