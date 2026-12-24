import { count, useStore } from '@sr/client';
import { useAction } from '@sr/shell';
import { t } from '@sr/text';
import { Button, Dialog, Input, Problem, Radio, toast } from '@sr/ui';
import { useState } from 'preact/hooks';
import { textFor, type Files } from './files';
import { LOST, ROOT, isInside, nameProblem, type FolderNode, type Node } from './model';
import type { Incoming, Policy } from './uploads';

export function RenameDialog({
  files,
  node,
  onClose,
}: {
  files: Files;
  node: Node;
  onClose(done: boolean): void;
}) {
  const [name, setName] = useState(node.name);
  const [wrong, setWrong] = useState<string | null>(null);
  const { busy, error, run } = useAction(textFor);
  return (
    <Dialog
      title={node.kind === 'folder' ? t('Ordner umbenennen') : t('Datei umbenennen')}
      onClose={() => onClose(false)}
    >
      <form
        class="stack"
        onSubmit={(event) => {
          event.preventDefault();
          const problem = nameProblem(name);
          setWrong(problem);
          if (problem) return;
          void run(() => files.rename(node.id, name).then(() => onClose(true)));
        }}
      >
        <Input
          label={t('Name')}
          value={name}
          onValue={setName}
          error={wrong ?? error}
          maxLength={200}
          autoComplete="off"
          autoFocus
        />
        <div class="actions">
          <Button onClick={() => onClose(false)}>{t('Abbrechen')}</Button>
          <Button kind="primary" type="submit" busy={busy}>
            {t('Umbenennen')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Moves and offers to undo it. */
export async function moveTo(files: Files, nodes: Node[], target: string): Promise<void> {
  const before = await files.move(
    nodes.map(({ id }) => id),
    target,
  );
  if (before.size === 0) return;
  const name = files.tree.value.folders.get(target)?.name ?? '';
  toast(t('Nach „{0}“ verschoben.', name), {
    label: t('Rückgängig'),
    run: () => void files.attempt(() => files.moveBack(before)),
  });
}

export function MoveDialog({
  files,
  nodes,
  onClose,
}: {
  files: Files;
  nodes: Node[];
  onClose(done: boolean): void;
}) {
  const tree = useStore(files.tree);
  const [target, setTarget] = useState(nodes[0]?.parent ?? ROOT);
  const { busy, error, run } = useAction(textFor);
  const moving = nodes.filter(({ kind }) => kind === 'folder').map(({ id }) => id);
  const row = (folder: FolderNode, level: number): preact.ComponentChildren => {
    if (folder.id === LOST || folder.damaged) return null;
    // A folder cannot go into itself, so it and everything below is not offered.
    if (moving.some((id) => isInside(tree, folder.id, id))) return null;
    return (
      <li key={folder.id}>
        <label class="move-target" style={{ paddingLeft: `${18 + level * 20}px` }}>
          <input
            type="radio"
            name="target"
            checked={target === folder.id}
            onChange={() => setTarget(folder.id)}
          />
          <span>{folder.name}</span>
        </label>
        {folder.folders.length > 0 && (
          <ul>{folder.folders.map((child) => row(child, level + 1))}</ul>
        )}
      </li>
    );
  };
  return (
    <Dialog title={t('Wohin verschieben?')} onClose={() => onClose(false)}>
      <ul class="move-tree">{row(tree.root, 0)}</ul>
      <Problem>{error}</Problem>
      <div class="actions">
        <Button onClick={() => onClose(false)}>{t('Abbrechen')}</Button>
        <Button
          kind="primary"
          busy={busy}
          onClick={() =>
            void run(async () => {
              await moveTo(files, nodes, target);
              onClose(true);
            })
          }
        >
          {t('Hierher verschieben')}
        </Button>
      </div>
    </Dialog>
  );
}

const CHOICES: [value: Policy | 'skip', label: string, hint: string][] = [
  ['version', t('Als neue Version speichern'), t('Die bisherige bleibt eine Zeit lang abrufbar.')],
  ['both', t('Beide behalten'), t('Die neue bekommt eine Zahl hinter den Namen.')],
  ['skip', t('Überspringen'), t('Was schon da ist, wird nicht noch einmal hochgeladen.')],
];

/** Asked once for everything that was chosen together. */
export function ConflictDialog({
  files,
  sources,
  conflicts,
  onClose,
}: {
  files: Files;
  sources: Incoming[];
  conflicts: ReadonlySet<Incoming>;
  onClose(): void;
}) {
  const [choice, setChoice] = useState<Policy | 'skip'>('version');
  const [first] = conflicts;
  const keeps = files.keepsVersions;
  return (
    <Dialog
      title={
        conflicts.size === 1
          ? t('„{0}“ gibt es hier schon', first?.name ?? '')
          : t('{0} gibt es hier schon', count(conflicts.size, '{0} Datei', '{0} Dateien'))
      }
      onClose={onClose}
    >
      <fieldset class="choices">
        <legend class="sr-only">{t('Was soll geschehen?')}</legend>
        {CHOICES.map(([value, label, hint]) => (
          <Radio
            key={value}
            name="conflict"
            label={value === 'version' && !keeps ? t('Ersetzen') : label}
            hint={
              value === 'version' && !keeps
                ? t('Auf diesem Server werden frühere Versionen nicht aufgehoben.')
                : hint
            }
            checked={choice === value}
            onSelect={() => setChoice(value)}
          />
        ))}
      </fieldset>
      <div class="actions">
        <Button onClick={onClose}>{t('Abbrechen')}</Button>
        <Button
          kind="primary"
          onClick={() => {
            files.uploads.add(
              sources
                .filter((source) => choice !== 'skip' || !conflicts.has(source))
                .map((source) =>
                  conflicts.has(source) && choice !== 'skip'
                    ? { ...source, policy: choice }
                    : source,
                ),
            );
            onClose();
          }}
        >
          {t('Weiter')}
        </Button>
      </div>
    </Dialog>
  );
}
