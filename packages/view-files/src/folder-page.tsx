import { bytes, count, messageFor, saveCollected, useStore, when } from '@sr/client';
import { Link, useAction, useTitle, useKeys, useNavigate, usePane } from '@sr/shell';
import { number, t } from '@sr/text';
import { Button, Dialog, Icon, Input, Problem, SearchField, toast } from '@sr/ui';
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { collectNodes, follow, fromFile, readDrop } from './archive';
import { ConflictDialog, MoveDialog, RenameDialog, moveTo } from './dialogs';
import { textFor, type Files } from './files';
import {
  LOST,
  ROOT,
  canMove,
  childCount,
  nameKey,
  nameProblem,
  pathOf,
  pathText,
  search,
  shownFiles,
  type FileNode,
  type FolderNode,
  type Node,
  type Tree,
} from './model';
import { Tray } from './tray';
import { interrupted, type Incoming } from './uploads';

/** Longer lists are extended on demand. */
const ROWS = 500;
/** With more folders than this only the way to the open one is unfolded. */
const UNFOLDED = 60;

export const linkTo = (node: { kind: Node['kind']; id: string }): string =>
  node.id === ROOT ? '/' : `/${node.kind === 'folder' ? 'ordner' : 'datei'}/${node.id}`;

export const elements = (folder: FolderNode): string =>
  count(childCount(folder), '{0} Element', '{0} Elemente');

const changedAt = (node: Node): number =>
  node.kind === 'folder' ? node.at : (node.current?.modified ?? 0);

export function FolderPage({ files, id }: { files: Files; id: string }) {
  const navigate = useNavigate();
  const pane = usePane();
  const tree = useStore(files.tree);
  const query = useStore(files.query);
  const loaded = useStore(files.collection.loaded);
  const offline = useStore(files.fresh.problem);
  useStore(files.uploads.entries);
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [incoming, setIncoming] = useState<{
    sources: Incoming[];
    conflicts: Set<Incoming>;
  } | null>(null);
  const [over, setOver] = useState(false);
  const last = useRef<string | null>(null);
  /** Entered minus left elements. Has to outlast the drawing that a change of `over` causes. */
  const depth = useRef(0);
  const folder = tree.folders.get(id);
  const searching = query.trim() !== '';
  const nodes = useMemo<Node[]>(() => {
    if (searching) return search(tree, query);
    return folder ? [...folder.folders, ...shownFiles(folder)] : [];
  }, [tree, query, folder]);
  const chosen = nodes.filter((node) => selected.has(node.id));
  const cut = interrupted(folder && !searching ? folder.files : [], files.uploads);
  const writable = !!folder && !folder.damaged && id !== LOST;
  useTitle(searching ? t('Suche') : (folder?.name ?? t('Ordner')));

  const none = () => setSelected(new Set());

  useKeys((event) => {
    if (event.key === 'Escape') none();
  });

  /** Asks first if something would get into the way of what is there. */
  const take = (sources: Incoming[]) => {
    if (!folder) return;
    const conflicts = new Set(
      sources.filter((source) => {
        const place = follow(folder, source.path);
        return (
          place && shownFiles(place).some(({ name }) => nameKey(name) === nameKey(source.name))
        );
      }),
    );
    if (conflicts.size > 0) setIncoming({ sources, conflicts });
    else files.uploads.add(sources);
  };

  const drop = async (data: DataTransfer) => {
    try {
      const { files: dropped, folders } = await readDrop(data);
      if (folders.length > 0) await files.createPaths(id, folders);
      take(dropped.map(({ file, path }) => fromFile(file, id, 'both', path)));
    } catch (error) {
      toast(messageFor(error));
    }
  };

  useEffect(() => {
    if (!writable) return;
    const has = (event: DragEvent) =>
      event.dataTransfer?.types.includes('Files') && pane.contains(event.target);
    const enter = (event: DragEvent) => {
      if (has(event)) setOver(++depth.current > 0);
    };
    const leave = (event: DragEvent) => {
      if (has(event)) setOver(--depth.current > 0);
    };
    const move = (event: DragEvent) => {
      if (has(event)) event.preventDefault();
    };
    const end = (event: DragEvent) => {
      if (!event.dataTransfer || !has(event)) return;
      event.preventDefault();
      depth.current = 0;
      setOver(false);
      void drop(event.dataTransfer);
    };
    addEventListener('dragenter', enter);
    addEventListener('dragleave', leave);
    addEventListener('dragover', move);
    addEventListener('drop', end);
    return () => {
      removeEventListener('dragenter', enter);
      removeEventListener('dragleave', leave);
      removeEventListener('dragover', move);
      removeEventListener('drop', end);
    };
  });

  const toggle = (node: Node, range: boolean) => {
    const next = new Set(selected);
    const from = nodes.findIndex((one) => one.id === last.current);
    const to = nodes.indexOf(node);
    if (range && from >= 0) {
      for (const one of nodes.slice(Math.min(from, to), Math.max(from, to) + 1)) next.add(one.id);
    } else if (!next.delete(node.id)) next.add(node.id);
    // Finds are only a place, not a folder.
    next.delete(LOST);
    last.current = node.id;
    setCreating(false);
    setSelected(next);
  };

  let content: ComponentChildren;
  if (!folder && !searching && loaded) {
    content = (
      <>
        <h1 class="h1">{t('Diesen Ordner gibt es nicht mehr')}</h1>
        <p class="muted">{t('Er wurde gelöscht oder liegt im Papierkorb.')}</p>
        <div>
          <Button onClick={() => navigate('/')}>{t('Zu den Dateien')}</Button>
        </div>
      </>
    );
  } else {
    content = (
      <>
        <div class="folder-title">
          {!searching && <Crumbs files={files} tree={tree} id={id} onMoved={none} />}
          <h1>{searching ? t('Suche') : (folder?.name ?? t('Dateien'))}</h1>
          {id === LOST && !searching && (
            <p class="muted">
              {t(
                'Hier liegt, was in keinem Ordner mehr stand. Verschiebe es an einen Ort deiner Wahl.',
              )}
            </p>
          )}
        </div>
        {folder?.damaged && !searching && (
          <p class="notice" role="alert">
            {t(
              'Das Verzeichnis dieses Ordners ist beschädigt. Was sich von seinem Inhalt noch lesen lässt, liegt unter „Wiedergefunden“.',
            )}
          </p>
        )}
        <Interrupted files={files} list={cut} />
        {id === ROOT && tree.unknown.length > 0 && <Unknown files={files} />}
        <Listing
          files={files}
          key={searching ? 'search' : id}
          tree={tree}
          nodes={nodes}
          selected={selected}
          searching={searching}
          onToggle={toggle}
          onMoved={none}
        />
        <p class="muted" role="status">
          {!loaded && !offline && t('Dateien werden geladen und entschlüsselt.')}
          {loaded &&
            nodes.length === 0 &&
            cut.length === 0 &&
            (searching
              ? t('Nichts gefunden. Gesucht wird nur in deinem Browser, nicht auf dem Server.')
              : folder?.damaged
                ? ''
                : t('Hier ist noch nichts. Lade Dateien hoch oder ziehe sie in dieses Fenster.'))}
        </p>
      </>
    );
  }

  return (
    <div class="files">
      <Sidebar files={files} tree={tree} current={searching ? null : id} onMoved={none} />
      <div class="files-main">
        {chosen.length > 0 ? (
          <SelectionBar files={files} nodes={chosen} onEnd={none} />
        ) : (
          <div class="files-tools">
            <SearchField
              label={t('Alle Dateien durchsuchen')}
              value={query}
              onValue={(value) => {
                none();
                files.query.set(value);
              }}
            />
            <label class={writable ? 'button primary with-icon pick' : 'button with-icon pick off'}>
              <Icon name="upload" />
              {t('Hochladen')}
              <input
                class="sr-only"
                type="file"
                multiple
                disabled={!writable}
                onChange={(event) => {
                  const picked = [...(event.currentTarget.files ?? [])];
                  event.currentTarget.value = '';
                  take(picked.map((file) => fromFile(file, id)));
                }}
              />
            </label>
            <div class="new-folder-box">
              <Button
                class="with-icon new-folder"
                aria-label={t('Neuer Ordner')}
                aria-expanded={creating}
                disabled={!writable}
                onClick={() => {
                  files.query.set('');
                  setCreating(!creating);
                }}
              >
                <Icon name="newFolder" />
                <span>{t('Neuer Ordner')}</span>
              </Button>
              {creating && (
                <NewFolder files={files} parent={id} onClose={() => setCreating(false)} />
              )}
            </div>
          </div>
        )}
        <Problem>{offline}</Problem>
        <UploadNote files={files} />
        {content}
      </div>
      <Tray uploads={files.uploads} />
      {over && <div class="drop-over">{t('Loslassen, um hier hochzuladen')}</div>}
      {incoming && <ConflictDialog files={files} {...incoming} onClose={() => setIncoming(null)} />}
    </div>
  );
}

function UploadNote({ files }: { files: Files }) {
  const entries = useStore(files.uploads.entries);
  const saved = useStore(files.uploads.saved);
  const shown = useStore(files.uploads.shown);
  if (shown || !files.uploads.active) return null;
  return (
    <p class="notice plain damaged">
      <span>{t('Wird hochgeladen, {0} von {1} gespeichert.', saved, entries.length)}</span>
      <Button kind="text" onClick={() => files.uploads.shown.set(true)}>
        {t('Ansehen')}
      </Button>
    </p>
  );
}

/** Lets files and folders be dropped on a folder. */
function useDrop(files: Files, folder: FolderNode | null, onMoved: () => void) {
  const [over, setOver] = useState(false);
  const fits = () => folder !== null && canMove(files.tree.value, files.dragged, folder);
  return {
    over: over ? ' drop-target' : '',
    onDragOver(event: DragEvent) {
      if (!fits()) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      setOver(true);
    },
    onDragLeave: () => setOver(false),
    onDrop(event: DragEvent) {
      setOver(false);
      if (!folder || !fits()) return;
      event.preventDefault();
      const nodes = files.dragged;
      files.dragged = [];
      void files.attempt(() => moveTo(files, nodes, folder.id).then(onMoved));
    },
  };
}

/** What sticks to the pointer while dragging. */
function dragImage(transfer: DataTransfer, text: string): void {
  const label = document.createElement('div');
  label.className = 'drag-label';
  label.textContent = text;
  document.body.append(label);
  transfer.setDragImage(label, -12, -8);
  // The browser takes its picture after this event.
  setTimeout(() => label.remove());
}

function Crumb({ files, folder, onMoved }: { files: Files; folder: FolderNode; onMoved(): void }) {
  const { over, ...drop } = useDrop(files, folder, onMoved);
  return (
    <span class={`crumb${over}`} {...drop}>
      <Link to={linkTo(folder)}>{folder.name}</Link>
      <Icon name="next" size={14} />
    </span>
  );
}

function Crumbs({
  files,
  tree,
  id,
  onMoved,
}: {
  files: Files;
  tree: Tree;
  id: string;
  onMoved(): void;
}) {
  const path = pathOf(tree, id).slice(0, -1);
  if (path.length === 0) return null;
  return (
    <nav class="crumbs" aria-label={t('Pfad')}>
      {path.map((folder) => (
        <Crumb key={folder.id} files={files} folder={folder} onMoved={onMoved} />
      ))}
    </nav>
  );
}

function TreeLink({
  files,
  folder,
  level,
  current,
  onMoved,
}: {
  files: Files;
  folder: FolderNode;
  level: number;
  current: boolean;
  onMoved(): void;
}) {
  const { over, ...drop } = useDrop(files, folder, onMoved);
  return (
    <div class={`tree-row${over}`} {...drop}>
      <Link
        to={linkTo(folder)}
        class={`tree-node level-${Math.min(level, 8)}`}
        aria-current={current ? 'page' : undefined}
      >
        <Icon name="folder" size={16} filled />
        <span>{folder.name}</span>
      </Link>
    </div>
  );
}

function Sidebar({
  files,
  tree,
  current,
  onMoved,
}: {
  files: Files;
  tree: Tree;
  current: string | null;
  onMoved(): void;
}) {
  const usage = useStore(files.usage);
  const all = tree.folders.size <= UNFOLDED;
  const way = new Set(pathOf(tree, current).map(({ id }) => id));
  const branch = (folder: FolderNode, level: number): ComponentChildren => (
    <li key={folder.id}>
      <TreeLink
        files={files}
        folder={folder}
        level={level}
        current={folder.id === current}
        onMoved={onMoved}
      />
      {folder.folders.length > 0 && (all || level === 0 || way.has(folder.id)) && (
        <ul>{folder.folders.map((child) => branch(child, level + 1))}</ul>
      )}
    </li>
  );
  return (
    <div class="files-side">
      <nav aria-label={t('Ordner')}>
        <ul>{branch(tree.root, 0)}</ul>
      </nav>
      {usage && (
        <div class="files-usage">
          <p>
            {usage.quota
              ? t('{0} von {1} belegt', bytes(usage.total), bytes(usage.quota))
              : t('{0} belegt', bytes(usage.total))}
          </p>
          {usage.quota && (
            <div class="files-usage-bar" aria-hidden="true">
              <span style={{ width: `${Math.min(100, (usage.total / usage.quota) * 100)}%` }} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function NewFolder({ files, parent, onClose }: { files: Files; parent: string; onClose(): void }) {
  const [name, setName] = useState('');
  const [wrong, setWrong] = useState<string | null>(null);
  const { busy, error, run } = useAction(textFor);
  const form = useRef<HTMLFormElement>(null);
  const close = () => {
    // Back to the button it hangs on.
    form.current?.parentElement?.querySelector('button')?.focus();
    onClose();
  };
  useEffect(() => {
    const press = (event: PointerEvent) => {
      const box = form.current?.parentElement;
      if (event.target instanceof Element && !box?.contains(event.target)) onClose();
    };
    addEventListener('pointerdown', press);
    return () => removeEventListener('pointerdown', press);
  }, []);
  return (
    <form
      ref={form}
      class="new-folder-form"
      aria-label={t('Neuer Ordner')}
      onSubmit={(event) => {
        event.preventDefault();
        const problem = nameProblem(name);
        setWrong(problem);
        if (!problem) {
          void run(() => files.createFolder(parent, name).then(close));
        }
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') close();
      }}
    >
      <Input
        label={t('Name des Ordners')}
        value={name}
        onValue={setName}
        error={wrong ?? error}
        maxLength={200}
        autoComplete="off"
        autoFocus
      />
      <div class="buttons">
        <Button kind="primary" type="submit" busy={busy}>
          {t('Anlegen')}
        </Button>
        <Button onClick={close}>{t('Abbrechen')}</Button>
      </div>
    </form>
  );
}

function Listing({
  files,
  tree,
  nodes,
  selected,
  searching,
  onToggle,
  onMoved,
}: {
  files: Files;
  tree: Tree;
  nodes: Node[];
  selected: ReadonlySet<string>;
  searching: boolean;
  onToggle(node: Node, range: boolean): void;
  onMoved(): void;
}) {
  const [limit, setLimit] = useState(ROWS);
  const { share } = usePane();
  /** All chosen ones go along if this is one of them. */
  const drag = (event: DragEvent, node: Node) => {
    const { dataTransfer } = event;
    if (!dataTransfer) return;
    const along = selected.has(node.id) ? nodes.filter(({ id }) => selected.has(id)) : [node];
    files.dragged = along;
    dataTransfer.effectAllowed = 'move';
    // Something has to be in it, but no name, because other programs could read it.
    dataTransfer.setData('application/x-secure-rust', 'files');
    dragImage(dataTransfer, along.length === 1 ? node.name : t('{0} Elemente', along.length));
  };
  if (nodes.length === 0) return null;
  return (
    <>
      <div class={share ? 'listing shares' : 'listing'}>
        <Heads />
        <ul class="listing-rows">
          {nodes.slice(0, limit).map((node) => {
            const size = node.kind === 'folder' ? elements(node) : bytes(node.current?.size ?? 0);
            const at = changedAt(node);
            const date = at > 0 ? when(at) : '';
            return (
              <Row
                key={node.id}
                files={files}
                node={node}
                selected={selected.has(node.id)}
                onDrag={drag}
                onMoved={onMoved}
              >
                <label class="entry-check">
                  <input
                    type="checkbox"
                    aria-label={t('{0} auswählen', node.name)}
                    checked={selected.has(node.id)}
                    disabled={node.id === LOST}
                    onClick={(event) => {
                      onToggle(node, event.shiftKey);
                    }}
                  />
                </label>
                <Link class="entry-link" to={linkTo(node)} draggable={false}>
                  <NodeIcon kind={node.kind} />
                  <span class="entry-name">
                    <span>{node.name}</span>
                    {searching && node.parent && (
                      <span class="small">{t('In {0}', pathText(tree, node.parent))}</span>
                    )}
                    {node.damaged && <span class="small bad">{t('Beschädigt')}</span>}
                    <span class="small entry-meta">{[date, size].filter(Boolean).join(', ')}</span>
                  </span>
                </Link>
                <span class="entry-date">{date}</span>
                <span class="entry-size">{size}</span>
                {share && node.kind === 'file' && (
                  <Button
                    kind="text"
                    square
                    class="entry-share"
                    aria-label={t('{0} teilen', node.name)}
                    onClick={() => share(files.toShare([node]))}
                  >
                    <Icon name="send" />
                  </Button>
                )}
              </Row>
            );
          })}
        </ul>
      </div>
      <More total={nodes.length} limit={limit} onMore={() => setLimit(limit + ROWS)} />
    </>
  );
}

function Row({
  files,
  node,
  selected,
  onDrag,
  onMoved,
  children,
}: {
  files: Files;
  node: Node;
  selected: boolean;
  onDrag(event: DragEvent, node: Node): void;
  onMoved(): void;
  children: ComponentChildren;
}) {
  const { over, ...drop } = useDrop(files, node.kind === 'folder' ? node : null, onMoved);
  return (
    <li
      class={`entry${selected ? ' selected' : ''}${over}`}
      draggable={node.id !== LOST}
      onDragStart={(event) => onDrag(event, node)}
      onDragEnd={() => {
        files.dragged = [];
      }}
      {...drop}
    >
      {children}
    </li>
  );
}

const Heads = () => (
  <div class="listing-heads" aria-hidden="true">
    <span>{t('Name')}</span>
    <span>{t('Geändert')}</span>
    <span>{t('Größe')}</span>
  </div>
);

export const NodeIcon = ({ kind }: { kind: Node['kind'] }) => (
  <span class={kind === 'folder' ? 'node-icon folder' : 'node-icon'}>
    <Icon name={kind} size={kind === 'folder' ? 22 : 24} filled={kind === 'folder'} />
  </span>
);

function More({ total, limit, onMore }: { total: number; limit: number; onMore(): void }) {
  if (total <= limit) return null;
  return (
    <div class="page-head">
      <p class="muted">{t('{0} von {1} werden gezeigt.', limit, number(total))}</p>
      <Button onClick={onMore}>{t('Weitere anzeigen')}</Button>
    </div>
  );
}

function SelectionBar({ files, nodes, onEnd }: { files: Files; nodes: Node[]; onEnd(): void }) {
  const [open, setOpen] = useState<'move' | 'rename' | null>(null);
  const { busy, run } = useAction(textFor);
  const [only] = nodes.length === 1 ? nodes : [];
  const { share } = usePane();
  const plain = nodes.filter((node) => node.kind === 'file');
  const act = (action: () => Promise<unknown>) => void run(() => files.attempt(action));
  const finish = (done: boolean) => {
    setOpen(null);
    if (done) onEnd();
  };
  return (
    <>
      <div class="files-selection">
        <div class="selection">
          <Button kind="text" square aria-label={t('Auswahl aufheben')} onClick={onEnd}>
            <Icon name="close" />
          </Button>
          <p role="status">{t('{0} ausgewählt', number(nodes.length))}</p>
        </div>
        <div class="dark-actions">
          <Button
            kind="text"
            busy={busy}
            onClick={() =>
              act(async () => {
                if (only?.kind === 'file' && only.current) {
                  await files.download(only, only.current);
                } else
                  toast(
                    await saveCollected(only?.name ?? t('dateien'), [collectNodes(files, nodes)]),
                  );
              })
            }
          >
            <Icon name="download" />
            <span>{t('Laden')}</span>
          </Button>
          {share && plain.length === nodes.length && (
            <Button kind="text" busy={busy} onClick={() => share(files.toShare(plain))}>
              <Icon name="send" />
              <span>{t('Teilen')}</span>
            </Button>
          )}
          {only && (
            <Button kind="text" busy={busy} onClick={() => setOpen('rename')}>
              <Icon name="edit" />
              <span>{t('Umbenennen')}</span>
            </Button>
          )}
          <Button kind="text" busy={busy} onClick={() => setOpen('move')}>
            <Icon name="move" />
            <span>{t('Verschieben')}</span>
          </Button>
          <Button
            kind="text"
            busy={busy}
            onClick={() =>
              act(async () => {
                await discard(files, nodes);
                onEnd();
              })
            }
          >
            <Icon name="trash" />
            <span>{t('Löschen')}</span>
          </Button>
        </div>
      </div>
      {open === 'move' && <MoveDialog files={files} nodes={nodes} onClose={finish} />}
      {open === 'rename' && only && <RenameDialog files={files} node={only} onClose={finish} />}
    </>
  );
}

export async function discard(files: Files, nodes: Node[]): Promise<void> {
  const ids = nodes.map(({ id }) => id);
  await files.discard(ids);
  const text =
    nodes.length === 1
      ? t('„{0}“ liegt im Papierkorb.', nodes[0]!.name)
      : t('{0} Elemente liegen im Papierkorb.', nodes.length);
  toast(text, {
    label: t('Rückgängig'),
    run: () => void files.attempt(() => files.restore(ids)),
  });
}

/** Uploads that were cut off, for example because the window was closed. */
function Interrupted({ files, list }: { files: Files; list: FileNode[] }) {
  const { busy, error, run } = useAction(textFor);
  return (
    <>
      {list.slice(0, 5).map((file) => {
        const version = file.open.find(({ id }) => !files.uploads.isClaimed(id))!;
        return (
          <div class="notice plain damaged" key={version.id}>
            <span>
              {t(
                '„{0}“ ist noch nicht vollständig hochgeladen. Läuft das nicht gerade auf einem anderen Gerät, dann wähle dieselbe Datei noch einmal, und es geht an derselben Stelle weiter.',
                file.name,
              )}
            </span>
            <div class="buttons">
              <label class="button pick">
                {t('Datei wählen')}
                <input
                  class="sr-only"
                  type="file"
                  aria-label={t('Datei für „{0}“ wählen', file.name)}
                  onChange={(event) => {
                    const [picked] = event.currentTarget.files ?? [];
                    event.currentTarget.value = '';
                    if (!picked) return;
                    const source = fromFile(picked, file.parent, 'version');
                    files.uploads.add([{ ...source, name: file.name, resume: version.id }]);
                  }}
                />
              </label>
              <Button
                kind="text"
                busy={busy}
                aria-label={t('Upload von „{0}“ verwerfen', file.name)}
                onClick={() => void run(() => files.dropVersion(file.id, version.id))}
              >
                {t('Verwerfen')}
              </Button>
            </div>
          </div>
        );
      })}
      {list.length > 5 && (
        <p class="muted">
          {t(
            'Dazu {0}, die nicht vollständig sind. Nach zwei Tagen räumt der Server sie auf.',
            count(list.length - 5, '{0} weiterer Upload', '{0} weitere Uploads'),
          )}
        </p>
      )}
      <Problem>{error}</Problem>
    </>
  );
}

function Unknown({ files }: { files: Files }) {
  const { unknown } = useStore(files.tree);
  const [asking, setAsking] = useState(false);
  const { busy, error, run } = useAction(textFor);
  return (
    <div class="notice damaged">
      <span>
        {t(
          '{0} Alles, was du hier siehst, ist davon nicht betroffen.',
          unknown.length === 1
            ? t('Ein Eintrag auf dem Server ist beschädigt und lässt sich keiner Datei zuordnen.')
            : t(
                '{0} Einträge auf dem Server sind beschädigt und lassen sich keiner Datei zuordnen.',
                unknown.length,
              ),
        )}
      </span>
      <Button kind="text" onClick={() => setAsking(true)}>
        {t('Entfernen')}
      </Button>
      {asking && (
        <Dialog title={t('Beschädigte Einträge entfernen?')} onClose={() => setAsking(false)}>
          <p class="muted">
            {t(
              'Vielleicht gibt es eine Sicherung des Servers, in der sie noch heil sind. Nach dem Entfernen sind sie hier endgültig weg.',
            )}
          </p>
          <Problem>{error}</Problem>
          <div class="actions">
            <Button onClick={() => setAsking(false)}>{t('Abbrechen')}</Button>
            <Button
              kind="primary"
              busy={busy}
              onClick={() => void run(() => files.removeUnknown())}
            >
              {t('Entfernen')}
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
