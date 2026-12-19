export const START_PANEL_COPY = {
  heading: 'Can you break a factory that rewrites its own code?',
  line: 'Three disruptions. Three minutes. How low can you push its output?',
  primary: 'Start chaos round',
  secondary: 'Free play',
  note:
    "An open model writes the factory's control code while you play. Every rewrite is tested in simulation before it is deployed.",
} as const;

export function sidePanelHeading(roundActive: boolean, interventionsLeft: number): string {
  if (!roundActive) return 'Pick something to disrupt';
  return `Your move · ${interventionsLeft} disruption${interventionsLeft === 1 ? '' : 's'} left`;
}

export function StartPanel({
  onStartRound,
  onFreePlay,
}: {
  onStartRound: () => void;
  onFreePlay: () => void;
}): React.ReactElement {
  return (
    <div className="start-panel-backdrop">
      <section className="start-panel" role="dialog" aria-label="Chaos round challenge">
        <div className="start-panel-eyebrow">ENTROPY · Split River Works</div>
        <h1 className="start-panel-heading">{START_PANEL_COPY.heading}</h1>
        <p className="start-panel-line">{START_PANEL_COPY.line}</p>
        <div className="start-panel-actions">
          <button type="button" className="start-primary" onClick={onStartRound}>
            {START_PANEL_COPY.primary}
          </button>
          <button type="button" className="start-secondary" onClick={onFreePlay}>
            {START_PANEL_COPY.secondary}
          </button>
        </div>
        <p className="start-panel-note">{START_PANEL_COPY.note}</p>
      </section>
    </div>
  );
}
