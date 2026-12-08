import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  LibraryTab,
  type LibraryFilter,
  type LibrarySidebarMeta,
} from "./Library";
import {
  IconBookmark,
  IconDownload,
  IconFilm,
  IconFolderOpen,
  IconFolderTree,
  IconGrid,
  IconHeart,
  IconInbox,
  IconLayers,
  IconLogo,
  IconMoon,
  IconMoreHorizontal,
  IconPanelLeft,
  IconPlay,
  IconRefresh,
  IconSearch,
  IconSettings,
  IconStop,
  IconSun,
  IconTerminal,
  IconUsers,
  IconX,
} from "./Icons";
import {
  api,
  limitText,
  type Bootstrap,
  type Collection,
  type LogEntry,
  type Settings,
  type TaskItem,
  type TaskState,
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

const DEFAULT_FILTER: LibraryFilter = {
  mode: "works",
  kind: "all",
  onlyFavorite: false,
  loose: false,
  author: "",
};

const ITEM_STYLE: Record<string, { label: string; chip: string }> = {
  完成: { label: "完成", chip: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" },
  失败: { label: "失败", chip: "bg-rose-500/15 text-rose-600 dark:text-rose-400" },
  已取消: { label: "已取消", chip: "bg-zinc-500/15 text-zinc-500 dark:text-zinc-400" },
  下载中: { label: "下载中", chip: "bg-sky-500/15 text-sky-600 dark:text-sky-400" },
  跳过: { label: "跳过", chip: "bg-amber-500/15 text-amber-600 dark:text-amber-400" },
};

const LEVEL_STYLE: Record<string, string> = {
  info: "text-zinc-600 dark:text-zinc-400",
  ok: "text-emerald-600 dark:text-emerald-400",
  warn: "text-amber-600 dark:text-amber-400",
  err: "text-rose-600 dark:text-rose-400",
};

type TabKey = "library" | "downloads";

export default function App() {
  const [boot, setBoot] = useState<Bootstrap | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [selected, setSelected] = useState<string>("");
  const [task, setTask] = useState<TaskState>(EMPTY_TASK);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [items, setItems] = useState<TaskItem[]>([]);
  const [collectionQuery, setCollectionQuery] = useState("");
  const [tab, setTab] = useState<TabKey>("library");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [logOpen, setLogOpen] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [libraryRefresh, setLibraryRefresh] = useState(0);
  const [warmTrigger, setWarmTrigger] = useState(0);
  const [libraryFilter, setLibraryFilter] = useState<LibraryFilter>(DEFAULT_FILTER);
  const [libraryMeta, setLibraryMeta] = useState<LibrarySidebarMeta>({
    totalWorks: 0,
    favoriteCount: 0,
    topAuthors: [],
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const cursors = useRef({ log: 0, items: 0 });
  const wasRunning = useRef(false);

  const loadBootstrap = useCallback(async () => {
    const data = await api.bootstrap();
    setBoot(data);
    setSettings(data.settings);
    setCollections(data.collections);
    setSelected((current) => current || data.settings.last_collection || data.collections[0]?.id || "");
    setLogOpen(data.settings.log_open);
    return data;
  }, []);

  useEffect(() => {
    loadBootstrap().catch((e) => setError((e as Error).message));
  }, [loadBootstrap]);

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
  }, [loadBootstrap]);

  // 主题跟随设置，并同步给 Electron 原生标题栏覆盖色
  useEffect(() => {
    if (!settings) return;
    const isDark = settings.theme !== "light";
    document.documentElement.classList.toggle("dark", isDark);
    const bridge = (window as unknown as { dsh?: { setTheme?: (theme: string) => void } }).dsh;
    bridge?.setTheme?.(isDark ? "dark" : "light");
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
  const hasErrLog = useMemo(() => logs.some((entry) => entry.level === "err"), [logs]);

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
      setTab("downloads");
      setError("请先在左侧选择一个要下载的收藏夹。");
      return;
    }
    setItems([]);
    setTab("downloads");
    run(() => api.post("/api/download", { collection_id: selected }));
  };
  const stop = () => run(() => api.post("/api/stop"));
  const reorg = () => run(() => api.post("/api/reorg"));
  const openOutput = () => run(() => api.post("/api/open", { path: "output" }));
  const rescanLibrary = () => {
    setTab("library");
    setLibraryRefresh((v) => v + 1);
  };
  const triggerWarmThumbs = () => {
    setTab("library");
    setWarmTrigger((v) => v + 1);
  };

  async function saveSettings(next: Settings) {
    await run(async () => {
      const data = await api.post<{ settings: Settings }>("/api/settings", next);
      setSettings(data.settings);
      setShowSettings(false);
      setLibraryRefresh((v) => v + 1);
    }, "保存设置失败");
  }

  const toggleTheme = () => {
    if (!settings) return;
    const nextTheme = settings.theme === "light" ? "dark" : "light";
    const next = { ...settings, theme: nextTheme };
    setSettings(next);
    api
      .post<{ settings: Settings }>("/api/settings", next)
      .then((data) => setSettings(data.settings))
      .catch((e) => setError(`切换主题失败：${(e as Error).message}`));
  };

  const toggleLog = () => {
    const next = !logOpen;
    setLogOpen(next);
    if (settings) {
      api.post("/api/settings", { ...settings, log_open: next }).catch(() => {});
    }
  };

  return (
    <div className="flex h-full flex-col bg-[var(--surface-canvas)] text-zinc-900 dark:text-zinc-100">
      <Header
        tab={tab}
        onTab={setTab}
        taskCount={items.length}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        running={running}
        busy={busy}
        canDownload={Boolean(selected)}
        selectedName={current?.name ?? ""}
        theme={settings?.theme ?? "dark"}
        onToggleTheme={toggleTheme}
        onRefresh={refresh}
        onDownload={download}
        onStop={stop}
        onReorg={reorg}
        onOpen={openOutput}
        onRescan={rescanLibrary}
        onWarmThumbs={triggerWarmThumbs}
        onSettings={() => setShowSettings(true)}
      />

      <div className="h-[2px] shrink-0 bg-transparent">
        {running && (
          <div
            className={`h-full bg-emerald-500 transition-[width] duration-300 ${
              task.progress.total ? "" : "animate-pulse"
            }`}
            style={{ width: task.progress.total ? `${percent}%` : "100%" }}
          />
        )}
      </div>

      <div className="flex min-h-0 flex-1">
        {sidebarOpen &&
          (tab === "library" ? (
            <LibrarySidebar
              filter={libraryFilter}
              meta={libraryMeta}
              totalFallback={boot?.totals.works ?? 0}
              outputDir={boot?.output_dir ?? ""}
              onFilter={setLibraryFilter}
              onOpenOutput={openOutput}
            />
          ) : (
            <CollectionsSidebar
              collections={filteredCollections}
              selected={selected}
              onSelect={setSelected}
              query={collectionQuery}
              onQuery={setCollectionQuery}
              outputDir={boot?.output_dir ?? ""}
              onOpenCollection={openOutput}
            />
          ))}

        <main className="flex min-w-0 flex-1 flex-col">
          {tab === "downloads" ? (
            <>
              <div className="grid shrink-0 grid-cols-4 gap-3 px-5 pt-4">
                <Stat label="已下载作品" value={boot?.totals.works ?? 0} />
                <Stat label="云端收藏夹" value={collections.length} />
                <Stat label="本次完成" value={done} tone="emerald" />
                <Stat label="本次失败" value={failed} tone={failed ? "rose" : undefined} />
              </div>
              <TasksTab items={items} running={running} kind={task.kind} status={task.status} />
            </>
          ) : (
            <LibraryTab
              active
              refreshKey={libraryRefresh}
              warmTrigger={warmTrigger}
              filter={libraryFilter}
              onFilterChange={setLibraryFilter}
              onMetaChange={setLibraryMeta}
              onError={setError}
            />
          )}
        </main>
      </div>

      {logOpen && <LogDrawer logs={logs} onClose={toggleLog} />}

      <StatusBar
        status={task.status}
        running={running}
        progress={task.progress}
        selectedName={current?.name ?? ""}
        totalWorks={boot?.totals.works ?? 0}
        collectionsCount={collections.length}
        limit={settings?.limit ?? 0}
        logOpen={logOpen}
        logCount={logs.length}
        hasErrLog={hasErrLog}
        onToggleLog={toggleLog}
      />

      {error && (
        <div className="fixed bottom-11 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-xl border border-rose-500/30 bg-rose-600/95 px-4 py-2 text-[13px] text-white shadow-2xl backdrop-blur">
          <span>{error}</span>
          <button
            className="rounded-md p-0.5 opacity-80 transition hover:bg-white/15 hover:opacity-100"
            onClick={() => setError("")}
            title="关闭"
          >
            <IconX size={14} />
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

/* ---------------------------------- 融合顶栏（2 视图 + 更多工具菜单） ---------------------------------- */

function Header(props: {
  tab: TabKey;
  onTab: (tab: TabKey) => void;
  taskCount: number;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  running: boolean;
  busy: boolean;
  canDownload: boolean;
  selectedName: string;
  theme: string;
  onToggleTheme: () => void;
  onRefresh: () => void;
  onDownload: () => void;
  onStop: () => void;
  onReorg: () => void;
  onOpen: () => void;
  onRescan: () => void;
  onWarmThumbs: () => void;
  onSettings: () => void;
}) {
  const isDark = props.theme !== "light";
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const tabs: { key: TabKey; label: string; badge?: number }[] = [
    { key: "library", label: "资料库" },
    { key: "downloads", label: "下载", badge: props.taskCount || undefined },
  ];

  return (
    <header className="titlebar-drag relative flex h-[46px] shrink-0 items-center justify-between border-b border-[var(--surface-border)] bg-[var(--surface-titlebar)] pl-3 pr-[140px]">
      {/* 左侧：侧栏开关 + 品牌 */}
      <div className="titlebar-no-drag flex items-center gap-2">
        <IconButton
          active={props.sidebarOpen}
          onClick={props.onToggleSidebar}
          title={props.sidebarOpen ? "收起侧栏" : "展开侧栏"}
        >
          <IconPanelLeft size={16} />
        </IconButton>
        <div className="flex items-center gap-2 pl-0.5 select-none">
          <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-500">
            <IconLogo size={15} />
          </span>
          <span className="text-[13.5px] font-semibold tracking-tight">抖音收藏夹下载器</span>
        </div>
      </div>

      {/* 中间：极简 2 视图分段切换 */}
      <nav className="titlebar-no-drag flex items-center rounded-lg border border-[var(--surface-border)] bg-[var(--surface-canvas)] p-0.5">
        {tabs.map((item) => {
          const active = props.tab === item.key;
          return (
            <button
              key={item.key}
              onClick={() => props.onTab(item.key)}
              className={`flex items-center gap-1.5 rounded-md px-4 py-1 text-[12.5px] transition ${
                active
                  ? "bg-emerald-500/15 font-medium text-emerald-600 dark:text-emerald-300"
                  : "text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
              }`}
            >
              <span>{item.label}</span>
              {item.key === "downloads" && props.running && (
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
              )}
              {item.badge !== undefined && (
                <span className="rounded-full bg-emerald-500/20 px-1.5 text-[10.5px] tabular">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* 右侧：主操作 + 刷新 + 维护工具折叠菜单 + 主题/设置 */}
      <div className="titlebar-no-drag flex items-center gap-1">
        {props.running ? (
          <button
            onClick={props.onStop}
            className="mr-1 flex items-center gap-1.5 rounded-lg bg-rose-500/15 px-2.5 py-1 text-[12px] font-medium text-rose-600 transition hover:bg-rose-500/25 dark:text-rose-300"
          >
            <IconStop size={12} />
            <span>停止</span>
          </button>
        ) : (
          <button
            onClick={props.onDownload}
            disabled={props.busy || !props.canDownload}
            title={
              props.selectedName
                ? `下载选中的收藏夹：${props.selectedName}`
                : "请先到「下载」页签选择收藏夹"
            }
            className="mr-1 flex items-center gap-1.5 rounded-lg bg-emerald-600 px-2.5 py-1 text-[12px] font-medium text-white shadow-sm transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <IconDownload size={13} />
            <span>下载</span>
          </button>
        )}

        <IconButton
          onClick={props.onRefresh}
          disabled={props.running || props.busy}
          title="刷新抖音云端收藏夹列表"
        >
          <IconRefresh size={15} />
        </IconButton>

        {/* 低频维护工具统一收进「⋯」菜单，避免误触 */}
        <div className="relative" ref={menuRef}>
          <IconButton
            active={menuOpen}
            onClick={() => setMenuOpen((v) => !v)}
            title="维护工具与目录"
          >
            <IconMoreHorizontal size={16} />
          </IconButton>
          {menuOpen && (
            <div className="absolute right-0 top-9 z-50 w-48 overflow-hidden rounded-xl border border-[var(--surface-border-strong)] bg-[var(--surface-elevated)] p-1 shadow-2xl">
              <MenuItem
                icon={<IconFolderOpen size={14} />}
                label="打开下载目录"
                onClick={() => {
                  setMenuOpen(false);
                  props.onOpen();
                }}
              />
              <MenuItem
                icon={<IconRefresh size={14} />}
                label="重新扫描资料库"
                onClick={() => {
                  setMenuOpen(false);
                  props.onRescan();
                }}
              />
              <div className="my-1 h-px bg-[var(--surface-border)]" />
              <MenuItem
                icon={<IconFolderTree size={14} />}
                label="按作者归类文件"
                disabled={props.running || props.busy}
                onClick={() => {
                  setMenuOpen(false);
                  props.onReorg();
                }}
              />
              <MenuItem
                icon={<IconFilm size={14} />}
                label="批量抽取视频首帧"
                onClick={() => {
                  setMenuOpen(false);
                  props.onWarmThumbs();
                }}
              />
            </div>
          )}
        </div>

        <span className="mx-1 h-4 w-px bg-[var(--surface-border)]" />

        <IconButton onClick={props.onToggleTheme} title={isDark ? "切换到浅色模式" : "切换到深色模式"}>
          {isDark ? <IconSun size={15} /> : <IconMoon size={15} />}
        </IconButton>
        <IconButton onClick={props.onSettings} title="设置">
          <IconSettings size={15} />
        </IconButton>
      </div>
    </header>
  );
}

function MenuItem(props: {
  icon: React.ReactNode;
  label: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      disabled={props.disabled}
      onClick={props.onClick}
      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] text-zinc-700 transition hover:bg-[var(--surface-hover)] disabled:cursor-not-allowed disabled:opacity-40 dark:text-zinc-200"
    >
      <span className="text-zinc-400">{props.icon}</span>
      <span>{props.label}</span>
    </button>
  );
}

/* ---------------------------------- 资料库侧栏（本地真实联动筛选） ---------------------------------- */

function LibrarySidebar(props: {
  filter: LibraryFilter;
  meta: LibrarySidebarMeta;
  totalFallback: number;
  outputDir: string;
  onFilter: (next: LibraryFilter) => void;
  onOpenOutput: () => void;
}) {
  const { filter, meta } = props;
  const isAll =
    filter.mode === "works" &&
    filter.kind === "all" &&
    !filter.onlyFavorite &&
    !filter.loose &&
    !filter.author;

  const navItems: {
    key: string;
    label: string;
    icon: React.ReactNode;
    active: boolean;
    badge?: number;
    tone?: "rose";
    onClick: () => void;
  }[] = [
    {
      key: "all",
      label: "全部作品",
      icon: <IconGrid size={14} />,
      active: isAll,
      badge: meta.totalWorks || props.totalFallback || undefined,
      onClick: () =>
        props.onFilter({ mode: "works", kind: "all", onlyFavorite: false, loose: false, author: "" }),
    },
    {
      key: "fav",
      label: "我的收藏",
      icon: <IconHeart size={14} filled={filter.onlyFavorite} />,
      active: filter.mode === "works" && filter.onlyFavorite && !filter.author,
      badge: meta.favoriteCount || undefined,
      tone: "rose",
      onClick: () =>
        props.onFilter({ mode: "works", kind: "all", onlyFavorite: true, loose: false, author: "" }),
    },
    {
      key: "video",
      label: "视频",
      icon: <IconPlay size={13} />,
      active:
        filter.mode === "works" &&
        filter.kind === "video" &&
        !filter.onlyFavorite &&
        !filter.loose &&
        !filter.author,
      onClick: () =>
        props.onFilter({ mode: "works", kind: "video", onlyFavorite: false, loose: false, author: "" }),
    },
    {
      key: "album",
      label: "图集",
      icon: <IconLayers size={14} />,
      active:
        filter.mode === "works" &&
        filter.kind === "album" &&
        !filter.onlyFavorite &&
        !filter.loose &&
        !filter.author,
      onClick: () =>
        props.onFilter({ mode: "works", kind: "album", onlyFavorite: false, loose: false, author: "" }),
    },
    {
      key: "loose",
      label: "未归类",
      icon: <IconInbox size={14} />,
      active: filter.mode === "works" && filter.loose && !filter.author,
      onClick: () =>
        props.onFilter({ mode: "works", kind: "all", onlyFavorite: false, loose: true, author: "" }),
    },
    {
      key: "authors",
      label: "按作者浏览",
      icon: <IconUsers size={14} />,
      active: filter.mode === "authors",
      onClick: () =>
        props.onFilter({ mode: "authors", kind: "all", onlyFavorite: false, loose: false, author: "" }),
    },
  ];

  return (
    <aside className="flex w-[228px] shrink-0 flex-col border-r border-[var(--surface-border)] bg-[var(--surface-sidebar)]">
      <div className="px-2 pt-3 pb-2">
        <div className="px-2.5 pb-1.5 text-[11px] font-medium tracking-wide text-zinc-500">
          本地资料库
        </div>
        {navItems.map((item) => (
          <button
            key={item.key}
            onClick={item.onClick}
            className={`row-hover mb-0.5 flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[12.5px] transition ${
              item.active
                ? item.tone === "rose"
                  ? "bg-rose-500/15 font-medium text-rose-600 dark:text-rose-300"
                  : "bg-emerald-500/15 font-medium text-emerald-600 dark:text-emerald-300"
                : "text-zinc-600 hover:bg-[var(--surface-hover)] hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-white"
            }`}
          >
            <span className={item.active ? "" : "opacity-65"}>{item.icon}</span>
            <span className="min-w-0 flex-1 truncate text-left">{item.label}</span>
            {item.badge !== undefined && (
              <span className="text-[11px] opacity-65 tabular">{item.badge}</span>
            )}
          </button>
        ))}
      </div>

      {/* 热门作者快捷筛选 */}
      <div className="flex min-h-0 flex-1 flex-col border-t border-[var(--surface-border)] pt-2.5">
        <div className="flex items-center justify-between px-4 pb-1.5">
          <span className="text-[11px] font-medium tracking-wide text-zinc-500">热门作者</span>
          {meta.topAuthors.length > 0 && (
            <button
              onClick={() =>
                props.onFilter({
                  mode: "authors",
                  kind: "all",
                  onlyFavorite: false,
                  loose: false,
                  author: "",
                })
              }
              className="text-[11px] text-zinc-500 transition hover:text-emerald-500"
            >
              全部
            </button>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {meta.topAuthors.map((author) => {
            const active = filter.mode === "works" && filter.author === author.name;
            return (
              <button
                key={author.name}
                onClick={() =>
                  props.onFilter({
                    mode: "works",
                    kind: "all",
                    onlyFavorite: false,
                    loose: false,
                    author: active ? "" : author.name,
                  })
                }
                className={`row-hover mb-0.5 flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-[12px] transition ${
                  active
                    ? "bg-emerald-500/15 font-medium text-emerald-600 dark:text-emerald-300"
                    : "text-zinc-600 hover:bg-[var(--surface-hover)] hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                }`}
                title={author.name}
              >
                <span className="min-w-0 flex-1 truncate text-left">{author.name}</span>
                <span className="shrink-0 text-[11px] opacity-55 tabular">{author.works}</span>
              </button>
            );
          })}
          {meta.topAuthors.length === 0 && (
            <p className="px-2.5 py-4 text-[11.5px] text-zinc-500">下载作品后会自动列出作者</p>
          )}
        </div>
      </div>

      <button
        onClick={props.onOpenOutput}
        title={props.outputDir ? `点击打开：${props.outputDir}` : "打开下载目录"}
        className="flex items-center gap-2 border-t border-[var(--surface-border)] px-3 py-2.5 text-left text-[11px] text-zinc-500 transition hover:bg-[var(--surface-hover)] hover:text-zinc-800 dark:hover:text-zinc-200"
      >
        <IconFolderOpen size={13} className="text-emerald-500/80" />
        <span className="min-w-0 flex-1 truncate">{props.outputDir || "打开共用下载目录"}</span>
      </button>
    </aside>
  );
}

/* ---------------------------------- 下载页侧栏（抖音云端收藏夹） ---------------------------------- */

function CollectionsSidebar(props: {
  collections: Collection[];
  selected: string;
  query: string;
  outputDir: string;
  onSelect: (id: string) => void;
  onQuery: (value: string) => void;
  onOpenCollection: () => void;
}) {
  return (
    <aside className="flex w-[256px] shrink-0 flex-col border-r border-[var(--surface-border)] bg-[var(--surface-sidebar)]">
      <div className="px-3 pt-3 pb-2">
        <div className="relative">
          <IconSearch
            size={13}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400"
          />
          <input
            value={props.query}
            onChange={(e) => props.onQuery(e.target.value)}
            placeholder="搜索云端收藏夹…"
            className="w-full rounded-lg border border-[var(--surface-border)] bg-[var(--surface-canvas)] py-1.5 pl-8 pr-7 text-[12.5px] outline-none transition placeholder:text-zinc-500 focus:border-emerald-500/60"
          />
          {props.query && (
            <button
              onClick={() => props.onQuery("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-200"
            >
              <IconX size={12} />
            </button>
          )}
        </div>
        <div className="mt-3 flex items-center justify-between px-1">
          <span className="text-[11px] font-medium tracking-wide text-zinc-500">
            云端收藏夹（用于下载）
          </span>
          <span className="text-[11px] text-zinc-500 tabular">{props.collections.length} 个</span>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {props.collections.map((item) => {
          const active = item.id === props.selected;
          const ratio = item.count > 0 ? Math.min(100, Math.round((item.local / item.count) * 100)) : 0;
          return (
            <button
              key={item.id}
              onClick={() => props.onSelect(item.id)}
              className={`row-hover group mb-1 flex w-full flex-col rounded-lg px-2.5 py-2 text-left ${
                active
                  ? "bg-emerald-500/12 ring-1 ring-inset ring-emerald-500/30"
                  : "hover:bg-[var(--surface-hover)]"
              }`}
            >
              <div className="flex w-full items-center gap-2">
                <IconBookmark
                  size={13}
                  className={
                    active
                      ? "text-emerald-500"
                      : "text-zinc-400 group-hover:text-zinc-600 dark:text-zinc-500 dark:group-hover:text-zinc-300"
                  }
                />
                <span
                  className={`min-w-0 flex-1 truncate text-[13px] ${
                    active ? "font-medium text-emerald-600 dark:text-emerald-300" : ""
                  }`}
                  title={item.name}
                >
                  {item.name}
                </span>
                <span className="shrink-0 text-[11px] text-zinc-500 tabular">
                  <span className={item.local ? "text-emerald-600 dark:text-emerald-400" : ""}>
                    {item.local}
                  </span>
                  <span className="opacity-50"> / {item.count}</span>
                </span>
              </div>
              <div className="mt-1.5 h-[2px] w-full overflow-hidden rounded-full bg-zinc-500/15">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    ratio > 0 ? "bg-emerald-500/80" : "bg-transparent"
                  }`}
                  style={{ width: `${ratio}%` }}
                />
              </div>
            </button>
          );
        })}
        {props.collections.length === 0 && (
          <p className="px-3 py-8 text-center text-[12px] text-zinc-500">
            还没有收藏夹，点右上角刷新按钮拉取
          </p>
        )}
      </div>

      <button
        onClick={props.onOpenCollection}
        title={props.outputDir ? `点击打开：${props.outputDir}` : "打开下载目录"}
        className="flex items-center gap-2 border-t border-[var(--surface-border)] px-3 py-2.5 text-left text-[11px] text-zinc-500 transition hover:bg-[var(--surface-hover)] hover:text-zinc-800 dark:hover:text-zinc-200"
      >
        <IconFolderOpen size={13} className="text-emerald-500/80" />
        <span className="min-w-0 flex-1 truncate">{props.outputDir || "打开共用下载目录"}</span>
      </button>
    </aside>
  );
}

/* ---------------------------------- 下载任务队列 ---------------------------------- */

function TasksTab(props: { items: TaskItem[]; running: boolean; kind: string; status: string }) {
  return (
    <section className="mt-3 flex min-h-0 flex-1 flex-col px-5 pb-4">
      <p className="shrink-0 pb-2 text-[12px] text-zinc-500">
        {props.running ? `${props.kind}中 · ${props.status}` : "没有正在运行的任务"}
      </p>
      <div className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)]">
        {props.items.map((item) => {
          const style = ITEM_STYLE[item.action] ?? {
            label: item.action,
            chip: "bg-zinc-500/15 text-zinc-500",
          };
          return (
            <div
              key={item.seq}
              className="flex items-center gap-3 border-b border-[var(--surface-border)] px-4 py-2 text-[12.5px] last:border-0"
            >
              <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-medium ${style.chip}`}>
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
          <p className="py-12 text-center text-[12.5px] text-zinc-500">
            在左侧选好云端收藏夹，点右上角「下载」，这里会实时列出每个作品
          </p>
        )}
      </div>
    </section>
  );
}

/* ---------------------------------- 日志抽屉与底栏 ---------------------------------- */

function LogDrawer(props: { logs: LogEntry[]; onClose: () => void }) {
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (boxRef.current) {
      boxRef.current.scrollTop = boxRef.current.scrollHeight;
    }
  }, [props.logs]);

  return (
    <section className="shrink-0 border-t border-[var(--surface-border)] bg-[var(--surface-sidebar)]">
      <div className="flex items-center justify-between border-b border-[var(--surface-border)] px-4 py-1.5">
        <span className="flex items-center gap-1.5 text-[11.5px] font-medium text-zinc-500">
          <IconTerminal size={13} />
          运行日志
          <span className="tabular opacity-70">({props.logs.length})</span>
        </span>
        <button
          onClick={props.onClose}
          className="rounded p-1 text-zinc-500 transition hover:bg-[var(--surface-hover)] hover:text-zinc-200"
          title="收起日志"
        >
          <IconX size={13} />
        </button>
      </div>
      <div
        ref={boxRef}
        className="max-h-[175px] overflow-y-auto px-4 py-2 font-mono text-[11.5px] leading-relaxed"
      >
        {props.logs.map((entry) => (
          <div key={entry.seq} className={LEVEL_STYLE[entry.level] ?? LEVEL_STYLE.info}>
            <span className="mr-2 text-zinc-400 dark:text-zinc-600">[{entry.time}]</span>
            {entry.text}
          </div>
        ))}
        {props.logs.length === 0 && <div className="text-zinc-500">（还没有日志）</div>}
      </div>
    </section>
  );
}

function StatusBar(props: {
  status: string;
  running: boolean;
  progress: { done: number; total: number };
  selectedName: string;
  totalWorks: number;
  collectionsCount: number;
  limit: number;
  logOpen: boolean;
  logCount: number;
  hasErrLog: boolean;
  onToggleLog: () => void;
}) {
  return (
    <footer className="flex h-[30px] shrink-0 items-center gap-3 border-t border-[var(--surface-border)] bg-[var(--surface-titlebar)] px-4 text-[11px] text-zinc-500 select-none">
      <span className="flex items-center gap-1.5">
        <span
          className={`h-1.5 w-1.5 rounded-full ${
            props.running ? "animate-pulse bg-emerald-500" : "bg-emerald-500/70"
          }`}
        />
        <span className={props.running ? "text-emerald-600 dark:text-emerald-400" : ""}>
          {props.status}
        </span>
      </span>
      {props.running && props.progress.total > 0 && (
        <span className="tabular">
          {props.progress.done} / {props.progress.total}
        </span>
      )}
      {props.selectedName && (
        <>
          <span className="opacity-30">|</span>
          <span className="max-w-[180px] truncate">下载目标：{props.selectedName}</span>
        </>
      )}
      <span className="opacity-30">|</span>
      <span className="tabular">
        {props.collectionsCount} 个收藏夹 · {props.totalWorks} 个已下载
      </span>

      <div className="ml-auto flex items-center gap-3">
        <span>{limitText(props.limit)}</span>
        <button
          onClick={props.onToggleLog}
          className={`flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] transition ${
            props.logOpen
              ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
              : "hover:bg-[var(--surface-hover)] hover:text-zinc-800 dark:hover:text-zinc-200"
          }`}
        >
          {props.hasErrLog ? (
            <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
          ) : (
            <IconTerminal size={11} />
          )}
          <span>运行日志</span>
          {props.logCount > 0 && <span className="tabular opacity-70">{props.logCount}</span>}
        </button>
      </div>
    </footer>
  );
}

/* ---------------------------------- 设置弹窗 ---------------------------------- */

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
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 backdrop-blur-sm"
      onClick={props.onClose}
    >
      <div
        className="w-[460px] rounded-2xl border border-[var(--surface-border-strong)] bg-[var(--surface-elevated)] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-[15px] font-semibold">设置</h2>
          <button
            onClick={props.onClose}
            className="rounded-lg p-1 text-zinc-400 transition hover:bg-[var(--surface-hover)] hover:text-zinc-200"
          >
            <IconX size={15} />
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <div className="flex items-baseline justify-between">
              <label className="text-[12px] font-medium text-zinc-600 dark:text-zinc-300">
                拉取条数
              </label>
              <span className="text-[12px] text-emerald-600 tabular dark:text-emerald-400">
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
              className="mt-2 w-full accent-emerald-500"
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
              className="rounded-lg border border-[var(--surface-border)] bg-[var(--surface-canvas)] px-2.5 py-1 text-[12px] outline-none"
            >
              <option value="dark">深色</option>
              <option value="light">浅色</option>
            </select>
          </div>

          <div className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-canvas)] p-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[12px] font-medium text-zinc-600 dark:text-zinc-300">账号</p>
                <p className="text-[11px] text-zinc-500">清除后下次运行需要重新扫码</p>
              </div>
              <button
                onClick={props.onClearLogin}
                className="rounded-lg border border-rose-500/35 px-2.5 py-1 text-[12px] text-rose-500 transition hover:bg-rose-500/10"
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

function IconButton(props: {
  children: React.ReactNode;
  onClick: () => void;
  title?: string;
  disabled?: boolean;
  active?: boolean;
}) {
  return (
    <button
      onClick={props.onClick}
      disabled={props.disabled}
      title={props.title}
      className={`flex h-7 w-7 items-center justify-center rounded-lg transition disabled:cursor-not-allowed disabled:opacity-35 ${
        props.active
          ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
          : "text-zinc-500 hover:bg-[var(--surface-hover)] hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
      }`}
    >
      {props.children}
    </button>
  );
}

function Button(props: {
  children: React.ReactNode;
  onClick: () => void;
  primary?: boolean;
  disabled?: boolean;
}) {
  const base =
    "rounded-lg px-3.5 py-1.5 text-[12.5px] font-medium transition disabled:cursor-not-allowed disabled:opacity-40";
  const style = props.primary
    ? "bg-emerald-600 text-white shadow-sm hover:bg-emerald-500 active:bg-emerald-700"
    : "border border-[var(--surface-border)] bg-[var(--surface-card)] text-zinc-700 hover:bg-[var(--surface-hover)] dark:text-zinc-200";
  return (
    <button className={`${base} ${style}`} onClick={props.onClick} disabled={props.disabled}>
      {props.children}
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
    <div className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)] px-4 py-2.5">
      <div className="text-[11px] text-zinc-500">{props.label}</div>
      <div className={`mt-0.5 text-[19px] font-semibold tabular ${tone}`}>{props.value}</div>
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
        className="mt-1 w-full rounded-lg border border-[var(--surface-border)] bg-[var(--surface-canvas)] px-2.5 py-1.5 text-[13px] outline-none focus:border-emerald-500/60"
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
        className="mt-0.5 accent-emerald-500"
      />
      <span>{props.label}</span>
    </label>
  );
}
