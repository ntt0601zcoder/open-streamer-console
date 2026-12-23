import type { LiveSegments } from '../../../../api/contract';
import type { Stream } from '../../../../api/queries';
import {
  DEFAULT_SEGMENT_SEC,
  DEFAULT_WINDOW,
  keyframeEvery,
  LIVE_OFF,
  liveOf,
  MAX_LIVE_SEC,
  playlistText,
} from '../../config/segments';
import { type LiveDraft, toNum } from '../draft';
import type { EditorModel } from '../model';
import { AfterSave, UnitHead } from '../UnitHead';
import { errAt, GroupError, SectionCard, TextField } from './controls';

const EMPTY: LiveDraft = { segment: '', window: '' };

/** The block the draft makes, or null while a field holds what is no whole number. */
function typed(d: LiveDraft): Required<LiveSegments> | null {
  const sec = toNum(d.segment);
  const win = toNum(d.window);
  return typeof sec === 'string' || typeof win === 'string' || (sec ?? 0) < 0 || (win ?? 0) < 0
    ? null
    : liveOf({ segment_sec: sec ?? 0, window_segments: win ?? 0 });
}

/**
 * Live segments (server v2.0.1): how long an HLS or DASH segment is and how
 * many a playlist lists, one unit, with the seconds that makes. A segment
 * ends only at a key frame, so the ladder's key frame interval counts.
 */
export function LiveSection({ model }: { model: EditorModel }) {
  const v = model.unitView('live');
  const d = model.view<LiveDraft>('live') ?? EMPTY;
  const set = (key: string, f: (d: LiveDraft) => LiveDraft) =>
    model.edit<LiveDraft>(key, 'live', (cur) => f(cur ?? EMPTY));

  const known = (u: 'transcode.renditions' | 'transcode.video' | 'outputs') => {
    const e = model.shown(u);
    return e.known ? e.value : undefined;
  };
  const t = { renditions: known('transcode.renditions'), video: known('transcode.video') } as Stream['transcode'];
  const outputs = model.shown('outputs');
  const o = (outputs.known ? outputs.value : undefined) as Stream['outputs'];
  const l = typed(d);
  return (
    <SectionCard id="live" head={<UnitHead model={model} unit="live" />}>
      {v.kind === 'after-save' ? (
        <AfterSave model={model} unit="live" undo={v.undo} />
      ) : (
        <>
          <div className="editor-fields editor-fields--pair">
            <TextField
              label="Segment length (s)"
              hint={`From 1 to 10. Empty or 0: ${DEFAULT_SEGMENT_SEC} s. A segment ends at the first key frame after it.`}
              error={errAt(model, 'live.segment_sec')}
              ekey="live.segment_sec"
              numeric
              className="editor-num"
              value={d.segment}
              onChange={(segment) => set('live.segment_sec', (x) => ({ ...x, segment }))}
            />
            <TextField
              label="Segments listed"
              hint={`From 3 to 60. Empty or 0: ${DEFAULT_WINDOW}. They are kept in memory. A playlist lists more where they last less than three times the longest one, in whole seconds.`}
              error={errAt(model, 'live.window_segments')}
              ekey="live.window_segments"
              numeric
              className="editor-num"
              value={d.window}
              onChange={(window) => set('live.window_segments', (x) => ({ ...x, window }))}
            />
          </div>
          <GroupError text={errAt(model, 'live')} />
          {l !== null && (
            <p className="editor-live m-0" data-live-playlist>
              {`A playlist lists ${playlistText(l, keyframeEvery(t)).replace('About', 'about')}.`}
              {l.segment_sec * l.window_segments > MAX_LIVE_SEC &&
                ` The two values together may make at most ${MAX_LIVE_SEC} s.`}
            </p>
          )}
          <p className="field-hint m-0">
            Short segments shorten the delay, long ones and a longer list ride out a slow network. An edit reaches the
            running stream, and no viewer is cut.
          </p>
          {outputs.known && o?.hls !== true && o?.dash !== true && <p className="field-hint m-0">{LIVE_OFF}</p>}
        </>
      )}
    </SectionCard>
  );
}
