import { bytes, useStore } from '@sr/client';
import { useAction, useShell, type Shareable } from '@sr/shell';
import { t } from '@sr/text';
import { Button, Dialog, Icon, Problem, Progress, Select, toast } from '@sr/ui';
import { useEffect, useState } from 'preact/hooks';
import { DAY, address, lifetimes, openings, span } from './link';
import { LinkParts } from './link-parts';
import type { Shares } from './shares';

const UNREADABLE = t('Der Inhalt ließ sich nicht vollständig lesen.');

/** Makes a link from something in another app. */
export function ShareDialog({
  shares,
  item,
  onClose,
}: {
  shares: Shares;
  item: Shareable;
  onClose(): void;
}) {
  const { session } = useShell();
  const limits = session.account.share;
  const job = useStore(shares.job);
  const problem = useStore(shares.problem);
  const [maxOpens, setMaxOpens] = useState(1);
  const [wanted, setWanted] = useState(DAY);
  const [link, setLink] = useState<{ share: string; secret: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const { busy, error, run } = useAction(() => UNREADABLE);
  const [abort] = useState(() => new AbortController());
  useEffect(() => {
    shares.problem.set(null);
    void session.refreshAccount().catch(() => {});
    // Closing gives up what is still being read. A link that is being sent has its own button.
    return () => abort.abort();
  }, []);

  const { content } = item;
  const choices = lifetimes(limits.maxDays);
  const lifetime = choices.includes(wanted) ? wanted : choices.at(-1)!;
  const tooLarge = content.kind === 'files' && content.size > limits.maxSize;
  const create = () =>
    run(async () => {
      const files = content.kind === 'files' ? await content.read(abort.signal) : [];
      if (abort.signal.aborted) return;
      const text = content.kind === 'text' ? content.text : '';
      setLink(
        await shares.share({
          kind: content.kind,
          text,
          files,
          maxOpens: maxOpens || null,
          lifetime,
          name: item.title.slice(0, 120),
        }),
      );
    });

  if (link) {
    const visible = address(link.share);
    return (
      <Dialog title={t('Dein Link ist fertig')} onClose={onClose}>
        <LinkParts address={visible} secret={link.secret} small />
        <Button
          kind="primary"
          big
          onClick={() => {
            navigator.clipboard.writeText(`${visible}#${link.secret}`).then(
              () => setCopied(true),
              () => toast(t('Kopieren ist hier nicht erlaubt. Markiere beide Teile von Hand.')),
            );
          }}
        >
          <Icon name="copy" />
          <span role="status">{copied ? t('Link kopiert') : t('Link kopieren')}</span>
        </Button>
        <p class="muted">
          {t('Der rote Teil ist der Schlüssel. Du findest den Link auch in Share.')}
        </p>
        <div class="actions">
          <Button onClick={onClose}>{t('Schließen')}</Button>
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog title={t('Mit Share teilen')} onClose={job ? () => {} : onClose} closable={!job}>
      <p class="muted share-subject">{item.title}</p>
      <Select<number>
        label={t('Wie oft darf der Link geöffnet werden?')}
        value={maxOpens}
        options={openings(limits.requireLimit)}
        onValue={setMaxOpens}
      />
      <Select<number>
        label={t('Spätestens gelöscht nach')}
        value={lifetime}
        options={choices.map((time) => [time, span(time)])}
        onValue={setWanted}
      />
      <p class="muted">
        {t(
          'Geteilt wird eine Kopie. Der Empfänger bekommt keinen Zugang zu deinen anderen Inhalten.',
        )}
      </p>
      {tooLarge && (
        <Problem>
          {t(
            'Zusammen {0}, erlaubt sind {1} pro Link.',
            bytes(content.size),
            bytes(limits.maxSize),
          )}
        </Problem>
      )}
      <Problem>{abort.signal.aborted ? null : (error ?? problem)}</Problem>
      {job ? (
        <>
          <p class="muted" role="status">
            {job.offline
              ? t('Keine Verbindung, es geht gleich weiter.')
              : t('Wird verschlüsselt und hochgeladen. Lass dieses Fenster offen.')}
          </p>
          {job.files && <Progress label={t('Hochladen')} value={job.progress} />}
          <Button big onClick={job.cancel}>
            {t('Abbrechen')}
          </Button>
        </>
      ) : (
        <Button kind="primary" big busy={busy} disabled={tooLarge} onClick={() => void create()}>
          {busy ? t('Wird gelesen') : t('Link erstellen')}
        </Button>
      )}
    </Dialog>
  );
}
