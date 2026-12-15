import { Link } from 'wouter';
import { useSession } from '../../../../api/queries';
import { Icon } from '../../../../ui/icons';
import { ALL_OUTPUTS, type OutputName } from '../../../play/urls';
import { LISTENER_REFUSED, listenerGap, OUTPUT_HINT } from '../../config/listeners';
import { OUTPUT_LABEL } from '../../rows';
import type { OutputsDraft } from '../draft';
import type { EditorModel } from '../model';
import { AfterSave, UnitHead } from '../UnitHead';
import { errAt, GroupError, SectionCard, SwitchField } from './controls';

const OFF: OutputsDraft = {
  hls: false,
  dash: false,
  httpts: false,
  rtmp: false,
  rtsp: false,
  srt: false,
  play_auth: false,
  srt_passphrase: '',
  push: [],
};

/** The outputs whose listener refusal is the server's own check, not only a warning. */
const REFUSED: ReadonlySet<OutputName> = new Set(['rtmp', 'rtsp', 'srt']);

/**
 * Outputs: a switch per output, with what it is and what plays it. While a
 * switch is on and this server has no listener for it, a live note says
 * so, with Open Config: a fact about the server, never a check of what
 * was typed, so it never blocks a save.
 */
export function OutputsSection({ model }: { model: EditorModel }) {
  const endpoints = useSession()?.endpoints ?? {};
  const v = model.unitView('outputs');
  const o = model.view<OutputsDraft>('outputs') ?? OFF;
  const t = model.template;
  return (
    <SectionCard id="outputs" head={<UnitHead model={model} unit="outputs" />}>
      {v.kind === 'after-save' ? (
        <AfterSave model={model} unit="outputs" undo={v.undo} />
      ) : (
        <>
          <div className="editor-switches">
            {ALL_OUTPUTS.map((k) => {
              const gap = o[k] ? listenerGap(k, endpoints) : null;
              return (
                <SwitchField
                  key={k}
                  label={OUTPUT_LABEL[k]}
                  hint={OUTPUT_HINT[k]}
                  error={errAt(model, `outputs.${k}`)}
                  ekey={`outputs.${k}`}
                  checked={o[k]}
                  onChange={(on) =>
                    model.edit<OutputsDraft>(`outputs.${k}`, 'outputs', (cur) => ({ ...(cur ?? OFF), [k]: on }))
                  }
                >
                  {gap !== null && (
                    <p className="editor-warn m-0">
                      <Icon name="warn" size={14} />
                      <span>
                        {REFUSED.has(k) ? `${gap} ${LISTENER_REFUSED}` : gap} <Link href="/config">Open Config</Link>
                      </span>
                    </p>
                  )}
                </SwitchField>
              );
            })}
          </div>
          {model.mode === 'new' && t !== '' && model.draft.outputs !== undefined && (
            <p className="field-hint">
              {`Writing outputs replaces template ${t}'s outputs, its play token and SRT passphrase included: set them here to keep them.`}
            </p>
          )}
          <GroupError text={errAt(model, 'outputs')} />
        </>
      )}
    </SectionCard>
  );
}
