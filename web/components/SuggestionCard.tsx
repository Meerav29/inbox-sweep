import { destLabel } from './destLabel';
import { matchLine } from './RuleBar';
import type { useSuggestion } from './useSuggestion';

/** A rule suggested from the owner's own past choices. Nothing happens until Apply. */
export function SuggestionCard({ s }: { s: ReturnType<typeof useSuggestion> }) {
  const { current, busy } = s;
  if (!current) return null;
  return (
    <section className="rc prop" aria-label="Suggested rule">
      <p>{`You've filed ${current.count} emails from ${current.domain} to ${current.dest === 'archive' ? 'Archive' : destLabel(current.dest)}. Make it a rule?`}</p>
      <p className="rc-sub">{matchLine(current.matches)}</p>
      <div className="rc-actions">
        <button type="button" className="btn dark" disabled={busy} onClick={() => void s.apply()}>Apply</button>
        <button type="button" className="btn" disabled={busy} onClick={() => void s.notNow()}>Not now</button>
        <button type="button" className="btn" disabled={busy} onClick={() => void s.never()}>Never suggest this</button>
      </div>
    </section>
  );
}
