import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { testModel } from '../../../test/editor';
import { RAW, RESOLVED } from '../../../test/streamServer';
import { fromDoc } from './draft';
import { UnitHead } from './UnitHead';

describe('UnitHead', () => {
  it('inherited shows the mark and the hint; own with a template shows Reset to template; no template shows nothing', async () => {
    const { unmount } = render(<UnitHead model={testModel()} unit="outputs" />);
    expect(screen.getByText('inherited from cams')).toBeInTheDocument();
    expect(
      screen.getByText('Change a value to write this unit here; it then stops following cams.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
    unmount();

    const resetUnit = vi.fn();
    const r2 = render(<UnitHead model={testModel({ resetUnit })} unit="inputs" />);
    expect(screen.getByText('own')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Reset to template' }));
    expect(resetUnit).toHaveBeenCalledWith('inputs');
    r2.unmount();

    // A unit the base inherits and the draft writes: it stops inheriting when saved.
    const draft = { ...fromDoc(RAW), outputs: fromDoc(RESOLVED).outputs };
    const r3 = render(<UnitHead model={testModel({ draft })} unit="outputs" />);
    expect(screen.getByText('stops inheriting from cams when saved')).toBeInTheDocument();
    r3.unmount();

    const own = { name: 'cam1', inputs: [{ url: 'x' }] };
    const r4 = render(<UnitHead model={testModel({ base: own, resolved: own })} unit="inputs" />);
    expect(r4.container).toBeEmptyDOMElement();
    r4.unmount();
    render(<UnitHead model={testModel({ base: own, resolved: own })} unit="dvr" />);
    expect(screen.getByText('not set')).toBeInTheDocument();
  });

  it('a new stream with a template: "Left alone, this comes from {t}."', () => {
    const draft = { name: 'n', template: 't', disabled: false };
    render(<UnitHead model={testModel({ mode: 'new', base: {}, resolved: undefined, draft })} unit="outputs" />);
    expect(screen.getByText('Left alone, this comes from t.')).toBeInTheDocument();
  });

  it('a part of outputs says so, and its reset says it resets the whole unit', () => {
    const draft = { ...fromDoc(RAW), outputs: fromDoc(RESOLVED).outputs };
    render(<UnitHead model={testModel({ draft })} unit="outputs" part />);
    expect(screen.getByText(/^Part of outputs:/)).toBeInTheDocument();
    expect(screen.getByText('Comes from cams again when saved, with the rest of outputs.')).toBeInTheDocument();
  });

  it('a unit whose values show only after the save has its mark and no hint to change a value', () => {
    // A template change: the controls give way to AfterSave, so there is no value here to change.
    const draft = { ...fromDoc(RAW), template: 'prot' };
    const r1 = render(
      <UnitHead model={testModel({ draft, unitView: () => ({ kind: 'after-save', undo: false }) })} unit="outputs" />,
    );
    expect(screen.getByText('from prot after the save')).toBeInTheDocument();
    expect(screen.queryByText(/Change a value/)).toBeNull();
    expect(screen.queryByText(/Left alone/)).toBeNull();
    expect(screen.queryByText(/^inherited from/)).toBeNull();
    r1.unmount();

    // After Reset to template on an own unit: the same, AfterSave holding Undo reset.
    const own = { ...RAW, outputs: { hls: true } };
    render(
      <UnitHead
        model={testModel({
          base: own,
          draft: fromDoc(RAW),
          unitView: () => ({ kind: 'after-save', undo: true }),
        })}
        unit="outputs"
      />,
    );
    expect(screen.getByText('from cams after the save')).toBeInTheDocument();
    expect(screen.queryByText(/Left alone/)).toBeNull();
  });
});
