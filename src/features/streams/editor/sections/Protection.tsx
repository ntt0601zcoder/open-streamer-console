import { SecretField } from '../../../../ui/SecretField';
import { OUTPUTS_OFF, type OutputsDraft } from '../draft';
import { storedPassphrase } from '../effective';
import type { EditorModel } from '../model';
import { AfterSave, UnitHead } from '../UnitHead';
import { errAt, SectionCard, SwitchField } from './controls';

export const PLAY_AUTH_HINT =
  'The config needs sessions.token_secret. Turning it on ends the viewers who have no token.';
export const PASSPHRASE_HINT =
  'Asked of SRT players: 10 to 79 of A–Z, a–z, 0–9, . _ ~ -. Empty: none. xxxxx alone keeps the stored value.';

/**
 * Play protection, part of the outputs unit: the play token switch and the
 * SRT passphrase. The passphrase is write-only: a stored one shows xxxxx
 * with Replace, and stays stored unless replaced (storedPassphrase says
 * whether the server holds one, own or the template's).
 */
export function ProtectionSection({ model }: { model: EditorModel }) {
  const v = model.unitView('outputs');
  const o = model.view<OutputsDraft>('outputs') ?? OUTPUTS_OFF;
  const set = (key: string, f: (o: OutputsDraft) => OutputsDraft) =>
    model.edit<OutputsDraft>(key, 'outputs', (cur) => f(cur ?? OUTPUTS_OFF));
  return (
    <SectionCard id="protection" head={<UnitHead model={model} unit="outputs" part />}>
      {v.kind === 'after-save' ? (
        <AfterSave model={model} unit="outputs" undo={false} />
      ) : (
        <div className="editor-fields">
          <SwitchField
            label="Require a play token on every output"
            hint={PLAY_AUTH_HINT}
            error={errAt(model, 'outputs.play_auth')}
            ekey="outputs.play_auth"
            checked={o.play_auth}
            onChange={(play_auth) => set('outputs.play_auth', (x) => ({ ...x, play_auth }))}
          />
          <SecretField
            label="SRT passphrase"
            hint={PASSPHRASE_HINT}
            value={o.srt_passphrase}
            stored={storedPassphrase(model.ctx)}
            error={errAt(model, 'outputs.srt_passphrase')}
            ekey="outputs.srt_passphrase"
            onChange={(srt_passphrase) => set('outputs.srt_passphrase', (x) => ({ ...x, srt_passphrase }))}
          />
        </div>
      )}
    </SectionCard>
  );
}
