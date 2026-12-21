import { Link } from 'wouter';
import type { Policy } from '../../../../api/contract';
import { usePolicies, useV201 } from '../../../../api/queries';
import { redactText } from '../../../../lib/redact';
import { ErrorBanner } from '../../../../ui/ErrorBanner';
import { NO_POLICIES, rulesSummary, tokenText } from '../../../policies/rules';
import type { OutputsDraft, PolicyDraft } from '../draft';
import type { EditorModel } from '../model';
import { AfterSave, UnitHead } from '../UnitHead';
import { errAt, SectionCard, SelectField, type SelectOption, withStored } from './controls';

const UNIT = 'playback_policy' as const;

export const PLAY_AUTH_TOO =
  'A policy applies to every output. With play_auth on as well, every viewer needs a server token.';

/** The value of the option that leaves the unit to the template: no code holds an @. */
const FROM_TEMPLATE = '@template';

const NONE: SelectOption = { value: '', label: 'None' };

const byCode = (a: Policy, b: Policy) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0);

/** A policy's option: its code, and its name when it has one. */
const optionOf = (p: Policy): SelectOption => ({
  value: p.code,
  label: (p.name ?? '') === '' ? p.code : `${p.code} · ${redactText(p.name ?? '')}`,
});

/**
 * The playback policy (server v2.0.1), a unit of its own: v1's Auth card.
 * The select lists the server's policies; the chosen one's token rule and
 * rules show under it. A stored code the server no longer has stays
 * selected, and the server says why at Save. A server older than v2.0.1
 * has no policies, and the section says so.
 */
export function PolicySection({ model }: { model: EditorModel }) {
  const has = useV201();
  const read = usePolicies({ enabled: has });
  const v = model.unitView(UNIT);
  return (
    <SectionCard id="policy" head={<UnitHead model={model} unit={UNIT} />}>
      {!has ? (
        <p className="text-secondary m-0">{NO_POLICIES}</p>
      ) : (
        <>
          {read.data === undefined && read.error !== null && (
            <ErrorBanner error={read.error} onRetry={() => void read.refetch()} />
          )}
          {v.kind === 'after-save' ? (
            <>
              <AfterSave model={model} unit={UNIT} undo={v.undo} />
              <Links />
            </>
          ) : (
            <Choice model={model} list={read.data?.policies} />
          )}
        </>
      )}
    </SectionCard>
  );
}

/** The way to the chosen policy's page, when there is one, and to the list. */
function Links({ code }: { code?: string | undefined }) {
  return (
    <p className="editor-links m-0">
      {code !== undefined && <Link href={`/policies/${encodeURIComponent(code)}`}>{`Open policy ${code}`}</Link>}
      <Link href="/policies">Edit policies</Link>
    </p>
  );
}

/** The select and what the chosen policy holds; list is undefined until the policies are read. */
function Choice({ model, list }: { model: EditorModel; list: readonly Policy[] | undefined }) {
  const draft = model.view<PolicyDraft>(UNIT);
  const code = draft?.code ?? '';
  const chosen = list?.find((p) => p.code === code);
  // A new stream's template may give a policy that is not known here: that is not "None".
  const unknown = draft === undefined && !model.shown(UNIT).known;
  const options =
    list === undefined
      ? [code === '' ? NONE : { value: code, label: code }]
      : withStored([NONE, ...[...list].sort(byCode).map(optionOf)], code, 'no such policy');
  if (unknown) options.unshift({ value: FROM_TEMPLATE, label: `From ${model.template}` });
  const playAuth = model.view<OutputsDraft>('outputs')?.play_auth === true;
  return (
    <>
      <SelectField
        label="Playback policy"
        error={errAt(model, UNIT)}
        ekey={UNIT}
        className="editor-select"
        value={unknown ? FROM_TEMPLATE : code}
        options={options}
        onChange={(c) => model.edit<PolicyDraft>(UNIT, UNIT, () => ({ code: c }))}
      />
      {chosen !== undefined && (
        <div className="datagrid">
          <div className="datagrid-item">
            <div className="datagrid-title">Token</div>
            <div className="datagrid-content">{tokenText(chosen)}</div>
          </div>
          <div className="datagrid-item">
            <div className="datagrid-title">Rules</div>
            <div className="datagrid-content">{redactText(rulesSummary(chosen))}</div>
          </div>
        </div>
      )}
      {code !== '' && playAuth && <p className="field-hint m-0">{PLAY_AUTH_TOO}</p>}
      <Links code={chosen?.code} />
    </>
  );
}
