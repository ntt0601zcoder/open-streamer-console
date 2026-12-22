import { useId, useState } from 'react';
import type { LiveSegments, Rendition } from '../../../../api/contract';
import { liveOf, segmentLength } from '../../config/segments';
import { DEINTERLACE_LABEL, videoOff } from '../codecs';
import { unitOf, type VideoDraft } from '../draft';
import type { EditorModel } from '../model';
import { AfterSave } from '../UnitHead';
import { TEXT } from '../validate';
import { errAt, GroupError, SelectField, TextField, withStored } from './controls';

const V = 'transcode.video' as const;

export const VIDEO_PASSES = "No transcoder: the source's pictures pass as they come. Add a rendition to set the video.";
export const KEYFRAME_HINT =
  "0 follows the source's key frames. Every rendition gets a key frame at the same moments, so players can switch renditions cleanly.";

/** What the key frames do to the live segments: every whole number of seconds typed, 0 for the source's. */
export function segmentHint(every: number, sec: number): string {
  const rule = 'HLS and DASH segments end only at a key frame';
  if (every === 0) return `${rule}: a source with rare ones makes them longer.`;
  const len = segmentLength(sec, every);
  return `${rule}: with a segment length of ${sec} s, each lasts ${len} s.`;
}

const VIDEO_OFF: VideoDraft = { deinterlace: '', keyframe: '' };

const DEINTERLACE_OPTIONS = [
  { value: '', label: 'Off (progressive, default)' },
  ...Object.entries(DEINTERLACE_LABEL).map(([value, label]) => ({ value, label })),
];

/**
 * The transcoder's video settings (server v2.0.1), one unit for every
 * rendition: the deinterlacer and the key frame interval. With no ladder
 * and nothing set, the block says so and shows nothing to set. A copy
 * rendition keeps the source's key frames, so the interval is then
 * disabled; one that holds a value stays open, so that it can be cleared.
 */
export function VideoBlock({ model }: { model: EditorModel }) {
  // The interval doesn't close under the caret when its last digit goes.
  const [typing, setTyping] = useState(false);
  const v = model.unitView(V);
  const ladder = model.shown('transcode.renditions');
  const rungs = ladder.known && Array.isArray(ladder.value) ? (ladder.value as Rendition[]) : [];
  const eff = model.shown(V);
  const d = model.view<VideoDraft>(V) ?? VIDEO_OFF;
  const set = (key: string, f: (d: VideoDraft) => VideoDraft) =>
    model.edit<VideoDraft>(key, V, (cur) => f(cur ?? VIDEO_OFF));

  const nothing =
    ladder.known &&
    rungs.length === 0 &&
    unitOf(model.draft, V) === undefined &&
    eff.known &&
    (eff.value === undefined || videoOff(eff.value));
  const segId = useId();
  const live = model.shown('live');
  const sec = live.known ? liveOf(live.value as LiveSegments | undefined).segment_sec : null;
  // A written 0 and an empty field are the source's own; text that is no number gets no hint, Save says so.
  const every = /^\d*$/.test(d.keyframe) ? Number(d.keyframe) : null;
  const copied = rungs.some((r) => r.copy === true);
  const keyframeError = errAt(model, `${V}.keyframe_interval_sec`);
  // A written progressive is the default, by its other name.
  const deinterlace = d.deinterlace === 'progressive' ? '' : d.deinterlace;
  return (
    <div className="editor-sub">
      <h3 className="editor-sub-title">Video</h3>
      {v.kind === 'after-save' ? (
        <AfterSave model={model} unit={V} undo={v.undo} />
      ) : nothing ? (
        <p className="text-secondary m-0">{VIDEO_PASSES}</p>
      ) : (
        <>
          <div className="editor-fields editor-fields--pair">
            <SelectField
              label="Deinterlace"
              error={errAt(model, `${V}.deinterlace`)}
              ekey={`${V}.deinterlace`}
              className="editor-select"
              value={deinterlace}
              options={withStored(DEINTERLACE_OPTIONS, deinterlace)}
              onChange={(m) => set(`${V}.deinterlace`, (x) => ({ ...x, deinterlace: m as VideoDraft['deinterlace'] }))}
            />
            <div>
              <TextField
                label="Key frame every"
                hint={copied && keyframeError === undefined ? TEXT.keyframeCopy : KEYFRAME_HINT}
                error={keyframeError}
                ekey={`${V}.keyframe_interval_sec`}
                numeric
                className="editor-num"
                unit={['s', 'seconds']}
                placeholder="0"
                onFocused={setTyping}
                disabled={copied && !typing && Number(d.keyframe) === 0}
                value={d.keyframe}
                onChange={(keyframe) => set(`${V}.keyframe_interval_sec`, (x) => ({ ...x, keyframe }))}
                describedBy={segId}
              />
              <p className="field-hint mt-1 mb-0" id={segId}>
                {every !== null && typeof sec === 'number' && segmentHint(copied ? 0 : every, sec)}
              </p>
            </div>
          </div>
          <GroupError text={errAt(model, V)} />
        </>
      )}
    </div>
  );
}
