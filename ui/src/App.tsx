import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LibraryTab } from "./Library";
import {
  api,
  formatTime,
  limitText,
  type Bootstrap,
  type Collection,
  type LogEntry,
  type Settings,
  type TaskItem,
  type TaskState,
  type Work,
} from "./api";

const EMPTY_TASK: TaskState = {
  running: false,
  kind: "",
  status: "就绪",
  progress: { done: 0, total: 0 },
  stop_requested: false,
  logs: [],
  items: [],
  log_cursor: 0,
  item_cursor: 0,
};

const ITEM_STYLE: Record<string, { label: string; chip: string }> = {
  完成: { label: "完成", chip: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" },
  失败: { label: "失败", chip: "bg-rose-500/15 text-rose-600 dark:text-rose-400" },
  已取消: { label: "已取消", chip: "bg-zinc-500/15 text-zinc-500 dark:text-zinc-400" },
  下载中: { label: "下载中", chip: "bg-indigo-500/15 text-indigo-600 dark:text-indigo-400" },
  跳过: { label: "跳过", chip: "bg-amber-500/15 text-amber-600 dark:text-amber-400" },
};

const LEVEL_STYLE: Record<string, string> = {
  info: "text-zinc-600 dark:text-zinc-400",
  ok: "text-emerald-600 dark:text-emerald-400",
  warn: "text-amber-600 dark:text-amber-400",
  err: "text-rose-600 dark:text-rose-400",
};

export default function App() {
  const [boot, setBoot] = useState<Bootstrap | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [selected, setSelected] = useState<string>("");
  const [task, setTask] = useState<TaskState>(EMPTY_TASK);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [items, setItems] = useState<TaskItem[]>([]);
  const [works, setWorks] = useState<Work[]>([]);
  const [worksTotal, setWorksTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [collectionQuery, setCollectionQuery] = useState("");
  const [tab, setTab] = useState<"works" | "tasks" | "library">("works");
  const [focusWork, setFocusWork] = useState<{ workId: string; nonce: number } | null>(null);
  const [logOpen, setLogOpen] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [libraryRefresh, setLibraryRefresh] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const cursors = useRef({ log: 0, items: 0 });
  const wasRunning = useRef(false);
  const pageSize = boot?.limits.page_size ?? 300;

  const loadWorks = useCallback(async () => {
    const data = await api.works(debouncedQuery, offset, pageSize);
    setWorks(data.works);
    setWorksTotal(data.total);
  }, [debouncedQuery, offset, pageSize]);

  const loadBootstrap = useCallback(async () => {
    const data = await api.bootstrap();
    setBoot(data);
    setSettings(data.settings);
    setCollections(data.collections);
    setSelected((current) => current || data.settings.last_collection || data.collections[0]?.id || "");
    setLogOpen(data.settings.log_open);
    return data;
  }, []);

  const reload = useCallback(async () => {
    try {
      await loadBootstrap();
      await loadWorks();
    } catch (e) {
      setError((e as Error).message);
    }
  }, [loadBootstrap, loadWorks]);

  // 首次启动
  useEffect(() => {
    reload();
  }, [reload]);

  // 任务轮询：日志/进度/条目增量拉取
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const next = await api.task(cursors.current.log, cursors.current.items);
        if (!alive) return;
        setTask(next);
        if (next.logs.length) {
          setLogs((prev) => [...prev, ...next.logs].slice(-2000));
        }
        if (next.items.length) {
          setItems((prev) => [...next.items, ...prev].slice(0, 500));
        }
        cursors.current = { log: next.log_cursor, items: next.item_cursor };
        if (wasRunning.current && !next.running) {
          loadBootstrap().catch(() => {});
          loadWorks().catch(() => {});
          setLibraryRefresh((value) => value + 1);
        }
        wasRunning.current = next.running;
      } catch {
        /* 服务还没起来时忽略 */
      }
    };
    tick();
    const id = window.setInterval(tick, 700);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [loadBootstrap, loadWorks]);

  // 搜索防抖
  useEffect(() => {
    const id = window.setTimeout(() => setDebouncedQuery(query.trim()), 250);
    return () => window.clearTimeout(id);
  }, [query]);

  useEffect(() => {
    setOffset(0);
  }, [debouncedQuery]);

  useEffect(() => {
    if (tab === "works") loadWorks().catch((e) => setError(e.message));
  }, [tab, loadWorks]);

  // 主题跟随设置
  useEffect(() => {
    if (!settings) return;
    document.documentElement.classList.toggle("dark", settings.theme === "dark");
  }, [settings]);

  const running = task.running;
  const percent = task.progress.total
    ? Math.round((task.progress.done / task.progress.total) * 100)
    : 0;

  const current = collections.find((item) => item.id === selected);
  const filteredCollections = useMemo(() => {
    const needle = collectionQuery.trim().toLowerCase();
    if (!needle) return collections;
    return collections.filter((item) => item.name.toLowerCase().includes(needle));
  }, [collections, collectionQuery]);

  const done = items.filter((item) => item.action === "完成").length;
  const failed = items.filter((item) => item.action === "失败").length;

  async function run(action: () => Promise<unknown>, message?: string) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(message ? `${message}：${(e as Error).message}` : (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const refresh = () => run(() => api.post("/api/refresh"));
  const download = () => {
    if (!selected) {
      setError("请先在左侧选择一个收藏夹。");
      return;
    }
    setItems([]);
    setTab("tasks");
    run(() => api.post("/api/download", { collection_id: selected }));
  };
  const stop = () => run(() => api.post("/api/stop"));
  const reorg = () => run(() => api.post("/api/reorg"));
  const openOutput = () => run(() => api.post("/api/open", { path: "output" }));
  const openWork = (work: Work) => {
    // 一律在应用内看：切到资料库并直接打开这个作品的详情，不再拉资源管理器
    setFocusWork({ workId: work.work_id, nonce: Date.now() });
    setTab("library");
  };

  async function saveSettings(next: Settings) {
    await run(async () => {
      const data = await api.post<{ settings: Settings }>("/api/settings", next);
      setSettings(data.settings);
      setShowSettings(false);
      await loadWorks();
    }, "保存设置失败");
  }

  return (
    <div className="flex h-full flex-col bg-zinc-100 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <Header
        running={running}
        busy={busy}
        canDownload={Boolean(selected)}
        onRefresh={refresh}
        onDownload={download}
        onStop={stop}
        onReorg={reorg}
        onOpen={openOutput}
        onSettings={() => setShowSettings(true)}
        subtitle={
          boot
            ? `下载目录 ${boot.output_dir}`
            : "所有收藏夹共用一个下载目录，同一个作品只存一份"
        }
      />

      <div className="h-[3px] shrink-0 bg-transparent">
        {running && (
          <div
            className={`h-full bg-indigo-500 transition-[width] duration-300 ${
              task.progress.total ? "" : "animate-pulse"
            }`}
            style={{ width: task.progress.total ? `${percent}%` : "100%" }}
          />
        )}
      </div>

      <div className="flex min-h-0 flex-1">
        <Sidebar
          collections={filteredCollections}
          selected={selected}
          onSelect={setSelected}
          query={collectionQuery}
          onQuery={setCollectionQuery}
          onOpenCollection={() => run(() => api.post("/api/open", { path: "output" }))}
        />

        <main className="flex min-w-0 flex-1 flex-col">
          <div className="grid shrink-0 grid-cols-4 gap-3 px-5 pt-4">
            <Stat label="已下载作品" value={boot?.totals.works ?? 0} />
            <Stat label="收藏夹" value={collections.length} />
            <Stat label="本次完成" value={done} tone="emerald" />
            <Stat label="本次失败" value={failed} tone={failed ? "rose" : undefined} />
          </div>

          <div className="flex shrink-0 items-center gap-1 px-5 pt-4">
            <Tab active={tab === "works"} onClick={() => setTab("works")}>
              已下载作品
            </Tab>
            <Tab active={tab === "tasks"} onClick={() => setTab("tasks")}>
              下载任务
              {items.length > 0 && (
                <span className="ml-2 rounded-full bg-zinc-500/15 px-1.5 text-[11px] tabular">
                  {items.length}
                </span>
              )}
            </Tab>
            <Tab active={tab === "library"} onClick={() => setTab("library")}>
              资料库
            </Tab>
          </div>

          {tab === "works" ? (
            <WorksTab
              works={works}
              total={worksTotal}
              offset={offset}
              pageSize={pageSize}
              query={query}
              onQuery={setQuery}
              onOffset={setOffset}
              onOpen={openWork}
            />
          ) : tab === "tasks" ? (
            <TasksTab items={items} running={running} kind={task.kind} status={task.status} />
          ) : (
            <LibraryTab active refreshKey={libraryRefresh} focus={focusWork} onError={setError} />
          )}
        </main>
      </div>

      <LogPanel
        open={logOpen}
        logs={logs}
        onToggle={() => {
          const next = !logOpen;
          setLogOpen(next);
          api.post("/api/settings", { ...settings, log_open: next }).catch(() => {});
        }}
      />

      <StatusBar
        status={task.status}
        running={running}
        progress={task.progress}
        selectedName={current?.name ?? ""}
        limit={settings?.limit ?? 0}
      />

      {error && (
        <div className="absolute bottom-14 left-1/2 -translate-x-1/2 rounded-lg bg-rose-600 px-4 py-2 text-sm text-white shadow-lg">
          <span>{error}</span>
          <button className="ml-3 opacity-70 hover:opacity-100" onClick={() => setError("")}>
            关闭
          </button>
        </div>
      )}

      {showSettings && settings && (
        <SettingsModal
          settings={settings}
          max={boot?.limits.limit_max ?? 5000}
          step={boot?.limits.limit_step ?? 50}
          knownStreak={boot?.limits.known_streak ?? 36}
          onClose={() => setShowSettings(false)}
          onSave={saveSettings}
          onClearLogin={() => {
            if (window.confirm("清除登录数据后，下次运行需要重新扫码登录。继续？")) {
              run(() => api.post("/api/clear-login"));
            }
          }}
        />
      )}
    </div>
  );
}

/* ---------------------------------- 组件 ---------------------------------- */

function Header(props: {
  running: boolean;
  busy: boolean;
  canDownload: boolean;
  subtitle: string;
  onRefresh: () => void;
  onDownload: () => void;
  onStop: () => void;
  onReorg: () => void;
  onOpen: () => void;
  onSettings: () => void;
}) {
  return (
    <header className="flex shrink-0 items-center gap-4 border-b border-zinc-200 bg-white/70 px-5 py-3 backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/50">
      <div className="min-w-0">
        <h1 className="truncate text-[15px] font-semibold tracking-tight">抖音收藏夹下载器</h1>
        <p className="truncate text-[11px] text-zinc-500">{props.subtitle}</p>
      </div>
      <div className="ml-auto flex items-center gap-2">
        <Button onClick={props.onRefresh} disabled={props.running || props.busy}>
          刷新收藏夹
        </Button>
        <Button
          primary
          onClick={props.onDownload}
          disabled={props.running || props.busy || !props.canDownload}
        >
          开始下载
        </Button>
        <Button onClick={props.onStop} disabled={!props.running}>
          停止
        </Button>
        <span className="mx-1 h-5 w-px bg-zinc-200 dark:bg-zinc-700" />
        <Button onClick={props.onReorg} disabled={props.running || props.busy}>
          按作者归类
        </Button>
        <Button onClick={props.onOpen}>打开目录</Button>
        <Button onClick={props.onSettings}>设置</Button>
      </div>
    </header>
  );
}

function Sidebar(props: {
  collections: Collection[];
  selected: string;
  query: string;
  onSelect: (id: string) => void;
  onQuery: (value: string) => void;
  onOpenCollection: () => void;
}) {
  return (
    <aside className="flex w-[300px] shrink-0 flex-col border-r border-zinc-200 bg-white/50 dark:border-zinc-800 dark:bg-zinc-900/30">
      <div className="px-4 pt-4">
        <div className="flex items-baseline justify-between">
          <h2 className="text-[13px] font-medium text-zinc-700 dark:text-zinc-300">收藏夹</h2>
          <span className="text-[11px] text-zinc-500 tabular">{props.collections.length} 个</span>
        </div>
        <input
          value={props.query}
          onChange={(e) => props.onQuery(e.target.value)}
          placeholder="筛选收藏夹"
          className="mt-2 w-full rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-[13px] outline-none transition placeholder:text-zinc-400 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-900"
        />
      </div>

      <div className="mt-3 min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {props.collections.map((item) => {
          const active = item.id === props.selected;
          return (
            <button
              key={item.id}
              onClick={() => props.onSelect(item.id)}
              className={`row-hover mb-0.5 flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left ${
                active
                  ? "bg-indigo-500/12 ring-1 ring-inset ring-indigo-400/40"
                  : "hover:bg-zinc-500/10"
              }`}
            >
              <div className="min-w-0 flex-1">
                <div
                  className={`truncate text-[13px] ${
                    active ? "font-medium text-indigo-600 dark:text-indigo-300" : ""
                  }`}
                  title={item.name}
                >
                  {item.name}
                </div>
                <div className="mt-0.5 flex gap-3 text-[11px] text-zinc-500 tabular">
                  <span>作品 {item.count}</span>
                  <span className={item.local ? "text-emerald-600 dark:text-emerald-400" : ""}>
                    已下载 {item.local}
                  </span>
                </div>
              </div>
            </button>
          );
        })}
        {props.collections.length === 0 && (
          <p className="px-3 py-6 text-center text-[12px] text-zinc-500">
            还没有收藏夹，点右上角「刷新收藏夹」
          </p>
        )}
      </div>

      <button
        onClick={props.onOpenCollection}
        className="m-2 rounded-lg border border-dashed border-zinc-300 px-3 py-2 text-[11px] text-zinc-500 transition hover:border-indigo-400 hover:text-indigo-500 dark:border-zinc-700"
      >
        所有收藏夹共用一个下载目录 · 点此打开
      </button>
    </aside>
  );
}

function WorksTab(props: {
  works: Work[];
  total: number;
  offset: number;
  pageSize: number;
  query: string;
  onQuery: (value: string) => void;
  onOffset: (value: number) => void;
  onOpen: (work: Work) => void;
}) {
  const pages = Math.max(1, Math.ceil(props.total / props.pageSize));
  const page = Math.floor(props.offset / props.pageSize) + 1;
  return (
    <section className="mt-3 flex min-h-0 flex-1 flex-col px-5 pb-4">
      <div className="flex shrink-0 items-center gap-3 pb-2">
        <input
          value={props.query}
          onChange={(e) => props.onQuery(e.target.value)}
          placeholder="按标题或作者搜索"
          className="w-64 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-[13px] outline-none transition placeholder:text-zinc-400 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-900"
        />
        <span className="text-[12px] text-zinc-500">
          全部收藏夹 · 共 {props.total} 个作品{props.total ? "（双击行在应用内查看）" : ""}
        </span>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900/60">
        <div className="grid shrink-0 grid-cols-[1fr_150px_70px_60px_140px] gap-3 border-b border-zinc-200 px-4 py-2 text-[11px] font-medium text-zinc-500 dark:border-zinc-800">
          <span>标题</span>
          <span>作者</span>
          <span>类型</span>
          <span className="text-right">文件</span>
          <span className="text-right">完成时间</span>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {props.works.map((work) => (
            <div
              key={work.work_id}
              onDoubleClick={() => props.onOpen(work)}
              title={`${work.work_id}\n双击在应用内查看`}
              className="row-hover grid cursor-default grid-cols-[1fr_150px_70px_60px_140px] gap-3 border-b border-zinc-100 px-4 py-1.5 text-[13px] last:border-0 hover:bg-zinc-500/8 dark:border-zinc-800/60"
            >
              <span className="truncate">{work.title}</span>
              <span className="truncate text-zinc-500">{work.author || "—"}</span>
              <span>
                <span className="rounded bg-zinc-500/10 px-1.5 py-0.5 text-[11px] text-zinc-500">
                  {work.kind_label}
                </span>
              </span>
              <span className="text-right text-zinc-500 tabular">{work.files.length}</span>
              <span className="text-right text-zinc-500 tabular">
                {formatTime(work.completed_at)}
              </span>
            </div>
          ))}
          {props.works.length === 0 && (
            <p className="py-10 text-center text-[12px] text-zinc-500">没有符合条件的作品</p>
          )}
        </div>
        <div className="flex shrink-0 items-center justify-between border-t border-zinc-200 px-4 py-2 text-[11px] text-zinc-500 dark:border-zinc-800">
          <span className="tabular">
            第 {page} / {pages} 页
          </span>
          <div className="flex gap-2">
            <button
              disabled={props.offset === 0}
              onClick={() => props.onOffset(Math.max(0, props.offset - props.pageSize))}
              className="rounded-md border border-zinc-200 px-2 py-0.5 transition enabled:hover:border-indigo-400 enabled:hover:text-indigo-500 disabled:opacity-40 dark:border-zinc-700"
            >
              上一页
            </button>
            <button
              disabled={page >= pages}
              onClick={() => props.onOffset(props.offset + props.pageSize)}
              className="rounded-md border border-zinc-200 px-2 py-0.5 transition enabled:hover:border-indigo-400 enabled:hover:text-indigo-500 disabled:opacity-40 dark:border-zinc-700"
            >
              下一页
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

function TasksTab(props: { items: TaskItem[]; running: boolean; kind: string; status: string }) {
  return (
    <section className="mt-3 flex min-h-0 flex-1 flex-col px-5 pb-4">
      <p className="shrink-0 pb-2 text-[12px] text-zinc-500">
        {props.running ? `${props.kind}中 · ${props.status}` : "没有正在运行的任务"}
      </p>
      <div className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900/60">
        {props.items.map((item) => {
          const style = ITEM_STYLE[item.action] ?? {
            label: item.action,
            chip: "bg-zinc-500/15 text-zinc-500",
          };
          return (
            <div
              key={item.seq}
              className="flex items-center gap-3 border-b border-zinc-100 px-4 py-1.5 text-[13px] last:border-0 dark:border-zinc-800/60"
            >
              <span className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] ${style.chip}`}>
                {style.label}
              </span>
              <span className="truncate">{item.title || item.work_id}</span>
              {item.detail && (
                <span className="ml-auto shrink-0 text-[11px] text-zinc-500">{item.detail}</span>
              )}
            </div>
          );
        })}
        {props.items.length === 0 && (
          <p className="py-10 text-center text-[12px] text-zinc-500">
            选好收藏夹点「开始下载」，这里会实时列出每个作品
          </p>
        )}
      </div>
    </section>
  );
}

function LogPanel(props: { open: boolean; logs: LogEntry[]; onToggle: () => void }) {
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (props.open && boxRef.current) {
      boxRef.current.scrollTop = boxRef.current.scrollHeight;
    }
  }, [props.logs, props.open]);

  return (
    <section className="shrink-0 border-t border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900/40">
      <button
        onClick={props.onToggle}
        className="flex w-full items-center gap-2 px-5 py-2 text-left text-[12px] text-zinc-500 transition hover:text-zinc-800 dark:hover:text-zinc-200"
      >
        <span className={`transition ${props.open ? "rotate-90" : ""}`}>▶</span>
        运行日志
        <span className="ml-auto text-[11px]">{props.open ? "收起" : "展开"}</span>
      </button>
      {props.open && (
        <div
          ref={boxRef}
          className="max-h-[190px] overflow-y-auto border-t border-zinc-100 px-5 py-2 font-mono text-[12px] leading-relaxed dark:border-zinc-800/60"
        >
          {props.logs.map((entry) => (
            <div key={entry.seq} className={LEVEL_STYLE[entry.level] ?? LEVEL_STYLE.info}>
              <span className="mr-2 text-zinc-400 dark:text-zinc-600">[{entry.time}]</span>
              {entry.text}
            </div>
          ))}
          {props.logs.length === 0 && <div className="text-zinc-500">（还没有日志）</div>}
        </div>
      )}
    </section>
  );
}

function StatusBar(props: {
  status: string;
  running: boolean;
  progress: { done: number; total: number };
  selectedName: string;
  limit: number;
}) {
  return (
    <footer className="flex shrink-0 items-center gap-4 border-t border-zinc-200 bg-white px-5 py-1.5 text-[11px] text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900">
      <span className={props.running ? "text-indigo-600 dark:text-indigo-400" : ""}>
        {props.status}
      </span>
      {props.running && props.progress.total > 0 && (
        <span className="tabular">
          {props.progress.done} / {props.progress.total}
        </span>
      )}
      {props.selectedName && <span>已选：{props.selectedName}</span>}
      <span className="ml-auto">{limitText(props.limit)}</span>
    </footer>
  );
}

function SettingsModal(props: {
  settings: Settings;
  max: number;
  step: number;
  knownStreak: number;
  onClose: () => void;
  onSave: (settings: Settings) => void;
  onClearLogin: () => void;
}) {
  const [draft, setDraft] = useState<Settings>({ ...props.settings });
  const patch = (value: Partial<Settings>) => setDraft({ ...draft, ...value });

  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/40 backdrop-blur-sm">
      <div className="w-[460px] rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xl dark:border-zinc-700 dark:bg-zinc-900">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-[15px] font-semibold">设置</h2>
          <button
            onClick={props.onClose}
            className="rounded p-1 text-zinc-400 transition hover:bg-zinc-500/10 hover:text-zinc-700 dark:hover:text-zinc-200"
          >
            ✕
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <div className="flex items-baseline justify-between">
              <label className="text-[12px] font-medium text-zinc-600 dark:text-zinc-300">
                拉取条数
              </label>
              <span className="text-[12px] text-indigo-600 tabular dark:text-indigo-400">
                {limitText(draft.limit)}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={props.max}
              step={props.step}
              value={draft.limit}
              onChange={(e) => patch({ limit: Number(e.target.value) })}
              className="mt-2 w-full accent-indigo-500"
            />
            <p className="mt-1 text-[11px] text-zinc-500">
              0–{props.max}，步长 {props.step}；拖到最左端 = 全部作品（较慢）
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <NumberField
              label="并发数"
              hint="1–6"
              value={draft.workers}
              min={1}
              max={6}
              onChange={(value) => patch({ workers: value })}
            />
            <NumberField
              label="失败重试"
              hint="1–10"
              value={draft.retries}
              min={1}
              max={10}
              onChange={(value) => patch({ retries: value })}
            />
          </div>

          <div className="space-y-2">
            <Check
              checked={draft.auto}
              onChange={(value) => patch({ auto: value })}
              label={`只下没下载的（连续 ${props.knownStreak} 个作品都已下载就停止翻页）`}
            />
            <Check
              checked={draft.reorg}
              onChange={(value) => patch({ reorg: value })}
              label="下载后按作者归类"
            />
            <Check
              checked={draft.warm_thumbs}
              onChange={(value) => patch({ warm_thumbs: value })}
              label="下载时自动缓存视频首帧（边下边抽，浏览时不用等）"
            />
            <Check
              checked={draft.dry_run}
              onChange={(value) => patch({ dry_run: value })}
              label="只统计不下载（仅预览有多少作品）"
            />
          </div>

          <div className="flex items-center justify-between">
            <label className="text-[12px] font-medium text-zinc-600 dark:text-zinc-300">外观</label>
            <select
              value={draft.theme}
              onChange={(e) => patch({ theme: e.target.value })}
              className="rounded-lg border border-zinc-200 bg-white px-2 py-1 text-[12px] outline-none dark:border-zinc-700 dark:bg-zinc-800"
            >
              <option value="dark">深色</option>
              <option value="light">浅色</option>
            </select>
          </div>

          <div className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-700">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[12px] font-medium text-zinc-600 dark:text-zinc-300">账号</p>
                <p className="text-[11px] text-zinc-500">清除后下次运行需要重新扫码</p>
              </div>
              <button
                onClick={props.onClearLogin}
                className="rounded-lg border border-rose-300 px-2.5 py-1 text-[12px] text-rose-600 transition hover:bg-rose-500/10 dark:border-rose-500/40 dark:text-rose-400"
              >
                清除登录数据
              </button>
            </div>
          </div>
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <Button onClick={props.onClose}>取消</Button>
          <Button primary onClick={() => props.onSave(draft)}>
            保存
          </Button>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------- 零件 ---------------------------------- */

function Button(props: {
  children: React.ReactNode;
  onClick: () => void;
  primary?: boolean;
  disabled?: boolean;
}) {
  const base =
    "rounded-lg px-3 py-1.5 text-[12px] font-medium transition disabled:cursor-not-allowed disabled:opacity-40";
  const style = props.primary
    ? "bg-indigo-500 text-white shadow-sm hover:bg-indigo-600 active:bg-indigo-700"
    : "border border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-200 dark:hover:bg-zinc-800";
  return (
    <button className={`${base} ${style}`} onClick={props.onClick} disabled={props.disabled}>
      {props.children}
    </button>
  );
}

function Tab(props: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={props.onClick}
      className={`relative px-3 py-2 text-[13px] transition ${
        props.active
          ? "font-medium text-indigo-600 dark:text-indigo-400"
          : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
      }`}
    >
      {props.children}
      {props.active && (
        <span className="absolute inset-x-2 -bottom-[1px] h-[2px] rounded-full bg-indigo-500" />
      )}
    </button>
  );
}

function Stat(props: { label: string; value: number; tone?: "emerald" | "rose" }) {
  const tone =
    props.tone === "emerald"
      ? "text-emerald-600 dark:text-emerald-400"
      : props.tone === "rose"
        ? "text-rose-600 dark:text-rose-400"
        : "";
  return (
    <div className="rounded-xl border border-zinc-200 bg-white px-4 py-2.5 dark:border-zinc-800 dark:bg-zinc-900/60">
      <div className="text-[11px] text-zinc-500">{props.label}</div>
      <div className={`mt-0.5 text-[20px] font-semibold tabular ${tone}`}>{props.value}</div>
    </div>
  );
}

function NumberField(props: {
  label: string;
  hint: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="block">
      <span className="text-[12px] font-medium text-zinc-600 dark:text-zinc-300">{props.label}</span>
      <span className="ml-1 text-[11px] text-zinc-500">{props.hint}</span>
      <input
        type="number"
        min={props.min}
        max={props.max}
        value={props.value}
        onChange={(e) => {
          const next = Number(e.target.value);
          if (Number.isFinite(next)) props.onChange(Math.min(props.max, Math.max(props.min, next)));
        }}
        className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-2 py-1 text-[13px] outline-none focus:border-indigo-400 dark:border-zinc-700 dark:bg-zinc-800"
      />
    </label>
  );
}

function Check(props: { checked: boolean; label: string; onChange: (value: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-start gap-2 text-[12px] text-zinc-600 dark:text-zinc-300">
      <input
        type="checkbox"
        checked={props.checked}
        onChange={(e) => props.onChange(e.target.checked)}
        className="mt-0.5 accent-indigo-500"
      />
      <span>{props.label}</span>
    </label>
  );
}
