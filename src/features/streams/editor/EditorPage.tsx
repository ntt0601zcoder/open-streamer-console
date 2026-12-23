import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { Button } from '../../../ui/Button';
import { PageHeader } from '../../../ui/PageHeader';
import { SECTIONS, sectionOf } from '../config/sections';
import { EditorDialogs } from '../SaveFlow';
import { toDoc } from './draft';
import { ErrorSummary } from './ErrorSummary';
import type { EditorModel } from './model';
import { ReviewStep } from './ReviewStep';
import { SaveBar } from './SaveBar';
import { type NavId, SectionNav } from './SectionNav';
import { AdvancedSection } from './sections/Advanced';
import { DvrSection } from './sections/Dvr';
import { GeneralSection } from './sections/General';
import { InputsSection } from './sections/Inputs';
import { LiveSection } from './sections/Live';
import { OutputsSection } from './sections/Outputs';
import { PolicySection } from './sections/Policy';
import { ProtectionSection } from './sections/Protection';
import { PushSection } from './sections/Push';
import { ThumbnailSection } from './sections/Thumbnail';
import { TracksSection } from './sections/Tracks';
import { TranscoderSection } from './sections/Transcoder';
import { WatermarkSection } from './sections/Watermark';
import { UnknownKeys } from './UnknownKeys';

const seg = encodeURIComponent;

/** The page's status line: where the unsaved changes are, in words. */
export function statusText(model: EditorModel): string {
  if (!model.dirty) return 'No unsaved changes';
  if (model.surface === 'json') return 'Unsaved changes in Advanced (JSON)';
  const titles = SECTIONS.filter((s) => model.edited.has(s.id)).map((s) => s.title);
  return titles.length === 0 ? 'Unsaved changes' : `Unsaved changes in ${titles.join(', ')}`;
}

const NAV_IDS = new Set<string>([...SECTIONS.map((s) => s.id), 'advanced']);

function cardTitle(id: NavId): HTMLElement | null {
  return document.querySelector<HTMLElement>(`#sec-${id} .card-title`);
}

/** Focuses a section's card title, scrolled into view. */
function jumpTo(id: NavId) {
  const h = cardTitle(id);
  if (h === null) return;
  // focus() after a scroll would cut Tabler's smooth scroll short: the scroll moves the page, focus does not.
  h.scrollIntoView?.({ block: 'start' });
  h.focus({ preventScroll: true });
}

/** The control a draft key names: itself, its group's tab stop, the first control under it, or its card's title. */
function controlOf(key: string): HTMLElement | null {
  const k = CSS.escape(key);
  return (
    document.querySelector<HTMLElement>(`[data-ekey="${k}"]`) ??
    document.querySelector<HTMLElement>(`[data-ekey-group="${k}"] [tabindex="0"]`) ??
    document.querySelector<HTMLElement>(`[data-ekey^="${k}."]`)
  );
}

/**
 * The stream editor (#/streams/<name>/edit and #/new-stream, Task 8b): a
 * local draft in section cards with a nav, checks at Save only, a review
 * with the diff before anything is sent, and Advanced (JSON) as a second
 * way to edit the same draft.
 */
export function EditorPage({ model, banner }: { model: EditorModel; banner?: ReactNode }) {
  const isNew = model.mode === 'new';
  const search = useSearch();
  const [, navigate] = useLocation();
  const [current, setCurrent] = useState<NavId | null>(null);
  const summary = useRef<HTMLDivElement>(null);
  const reviewTitle = useRef<HTMLHeadingElement>(null);
  const saveBtn = useRef<HTMLButtonElement>(null);
  const path = isNew ? '/new-stream' : `/streams/${seg(model.name)}/edit`;

  // ?section=<id> on arrival: that card's title, in view.
  // biome-ignore lint/correctness/useExhaustiveDependencies: on mount only.
  useEffect(() => {
    const id = new URLSearchParams(search).get('section');
    if (id === null || !NAV_IDS.has(id)) return;
    setCurrent(id as NavId);
    jumpTo(id as NavId);
  }, []);

  const f = model.focus;
  useEffect(() => {
    if (f === null) return;
    const el =
      f.target === 'summary'
        ? summary.current
        : f.target === 'review'
          ? reviewTitle.current
          : f.target === 'save'
            ? saveBtn.current
            : document.querySelector<HTMLElement>('.editor-json .cm-content');
    if (f.target === 'review') el?.scrollIntoView?.({ block: 'start' });
    el?.focus({ preventScroll: f.target === 'review' });
  }, [f]);

  const onJump = (id: NavId) => {
    setCurrent(id);
    jumpTo(id);
    navigate(`${path}?section=${id}`, { replace: true });
  };

  const onError = (key: string) => {
    const el = controlOf(key);
    if (el !== null) {
      el.closest('details')?.setAttribute('open', '');
      el.scrollIntoView?.({ block: 'center' });
      el.focus({ preventScroll: true });
      return;
    }
    const sec = sectionOf(key);
    if (sec !== null) jumpTo(sec);
  };

  const title = isNew ? 'New stream' : `Edit ${model.name}`;
  const pretitle = isNew ? (
    <Link href="/streams" className="pretitle-link">
      Streams
    </Link>
  ) : (
    <Link href={`/streams/${seg(model.name)}`} className="pretitle-link">
      <span className="font-monospace">{model.name}</span>
    </Link>
  );

  const reviewing = model.review !== null;
  const json = model.surface === 'json';

  return (
    <section className="os-page sd-editor">
      <PageHeader
        pretitle={pretitle}
        title={title}
        actions={
          isNew ? undefined : (
            <Link href={`/streams/${seg(model.name)}`} className="btn">
              View stream
            </Link>
          )
        }
      >
        <p className="editor-status text-secondary m-0" role="status">
          {statusText(model)}
        </p>
      </PageHeader>
      {banner}
      {isNew && !reviewing && (
        <p className="text-secondary editor-intro">
          Name it, give it an input and turn on its outputs. With a template, every unit you leave alone comes from the
          template.
        </p>
      )}
      <div className="row g-3 editor-layout">
        {!reviewing && (
          <div className="col-lg-3 col-xxl-2">
            <SectionNav model={model} current={current} onJump={onJump} />
          </div>
        )}
        <div className={reviewing ? 'col-12' : 'col-lg-9 col-xxl-10'}>
          <div className="editor-column">
            {reviewing ? (
              <ReviewStep model={model} titleRef={reviewTitle} />
            ) : (
              <>
                <ErrorSummary model={model} onJump={onError} ref={summary} />
                {json ? (
                  <p className="text-secondary">
                    Editing as JSON. The sections come back when you go back to the form.
                  </p>
                ) : (
                  <>
                    <UnknownKeys of="stream" keys={model.unknown} given={model.unknownInherited}>
                      <Button onClick={model.toJson}>
                        {model.unknown.length === 1 ? 'Edit it as JSON' : 'Edit them as JSON'}
                      </Button>
                    </UnknownKeys>
                    <GeneralSection model={model} />
                    <InputsSection model={model} />
                    <TracksSection model={model} />
                    <OutputsSection model={model} />
                    <ProtectionSection model={model} />
                    <PolicySection model={model} />
                    <PushSection model={model} />
                    <TranscoderSection model={model} />
                    <WatermarkSection model={model} />
                    <DvrSection model={model} />
                    {model.ctx.v201 !== false && <LiveSection model={model} />}
                    <ThumbnailSection model={model} />
                  </>
                )}
                <AdvancedSection model={model} />
                <SaveBar model={model} saveRef={saveBtn} />
              </>
            )}
          </div>
        </div>
      </div>
      {model.editor !== undefined && <EditorDialogs ed={model.editor} current={toDoc(model.draft, model.base)} />}
    </section>
  );
}
