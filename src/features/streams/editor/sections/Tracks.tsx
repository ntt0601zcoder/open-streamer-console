import { Segmented } from '../../../../ui/Segmented';
import type { EditorModel } from '../model';
import { AfterSave, UnitHead } from '../UnitHead';
import { errAt, SectionCard, TextField } from './controls';

type Tracks = 'both' | 'video' | 'audio';

const OPTIONS = [
  { value: 'both', label: 'Video and audio' },
  { value: 'video', label: 'Video only' },
  { value: 'audio', label: 'Audio only' },
] as const;

const tracksOf = (l: readonly string[] | undefined): Tracks =>
  l === undefined || l.length === 0 || (l.includes('video') && l.includes('audio'))
    ? 'both'
    : l.includes('video')
      ? 'video'
      : 'audio';

/** Tracks and language: the layout and the audio language tag, two units. */
export function TracksSection({ model }: { model: EditorModel }) {
  const lv = model.unitView('layout');
  const av = model.unitView('audio_language');
  const layout = model.view<('video' | 'audio')[]>('layout');
  const lang = model.view<string>('audio_language') ?? '';
  const withTemplate = model.template !== '';
  return (
    <SectionCard
      id="tracks"
      head={
        <div className="unit-heads">
          <UnitHead model={model} unit="layout" label="Tracks" />
          <UnitHead model={model} unit="audio_language" label="Language tag" />
        </div>
      }
    >
      <div className="editor-fields">
        {lv.kind === 'after-save' ? (
          <AfterSave model={model} unit="layout" undo={lv.undo} />
        ) : (
          <div className="field" data-ekey-group="layout">
            <span className="field-label" aria-hidden="true">
              Tracks
            </span>
            <Segmented
              label="Tracks"
              options={OPTIONS}
              value={tracksOf(layout)}
              {...(errAt(model, 'layout') === undefined ? {} : { error: errAt(model, 'layout') })}
              onChange={(v) =>
                model.edit<('video' | 'audio')[]>('layout', 'layout', () => (v === 'both' ? ['video', 'audio'] : [v]))
              }
            />
            <p className="field-hint">
              Which tracks the stream keeps from its input. Changing this rebuilds the stream: its viewers reconnect.
            </p>
          </div>
        )}
        {av.kind === 'after-save' ? (
          <AfterSave model={model} unit="audio_language" undo={av.undo} />
        ) : (
          <TextField
            label="Language tag"
            hint={
              withTemplate
                ? 'A BCP 47 tag such as en or vi. Empty: not declared. With a template, this also stops its language.'
                : 'A BCP 47 tag such as en or vi. Empty: not declared.'
            }
            error={errAt(model, 'audio_language')}
            ekey="audio_language"
            mono
            className="editor-short"
            value={lang}
            onChange={(t) => model.edit<string>('audio_language', 'audio_language', () => t)}
          />
        )}
      </div>
    </SectionCard>
  );
}
