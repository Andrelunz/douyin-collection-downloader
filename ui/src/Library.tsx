import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  IconArrowLeft,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconCopy,
  IconFolderOpen,
  IconGrid,
  IconHeart,
  IconLayers,
  IconList,
  IconPlay,
  IconRefresh,
  IconSearch,
  IconShuffle,
  IconX,
} from "./Icons";
import {
  api,
  fileUrl,
  formatSize,
  formatTime,
  type LibraryAuthor,
  type LibraryItem,
  type LibraryPage,
} from "./api";

const IMAGE_EXT = /\.(jpe?g|png|webp|bmp|gif|heic|avif)$/i;
const VIDEO_EXT = /\.(mp4|webm|mov|m4v)$/i;
const AUDIO_EXT = /\.(mp3|m4a|wav|aac|ogg|flac)$/i;

export type LibraryFilter = {
  mode: "works" | "authors";
  kind: "all" | "video" | "album";
  onlyFavorite: boolean;
  loose: boolean;
  author: string;
};

export type LibrarySidebarMeta = {
  totalWorks: number;
  favoriteCount: number;
  topAuthors: { name: string; works: number }[];
};

type AuthorSort = "works" | "updated";
type WorkSort = "latest" | "size" | "random";
type ViewMode = "grid" | "list";

/** 确定性伪随机打乱，换 seed 即换一批 */
function seededShuffle<T>(list: T[], seed: number): T[] {
  const copy = list.slice();
  let s = seed || 1;
  for (let i = copy.length - 1; i > 0; i -= 1) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const j = s % (i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

/** 网格里的封面：一律让主进程出 480px 缩略图（视频取首帧、图片缩放），
 *  存过盘的直接读缓存。不要直接 <img> 拉原图 —— 一张几 MB 的高清图解码就会卡一帧。 */
function Cover(props: { path: string; workId?: string; className?: string; alt?: string }) {
  const [src, setSrc] = useState("");
  const [failed, setFailed] = useState(false);
  const [visible, setVisible] = useState(false);
  const holder = useRef<HTMLDivElement | null>(null);
  const settle = useRef(0);

  useEffect(() => {
    const node = holder.current;
    setVisible(false);
    if (!node || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting) || settle.current) return;
        settle.current = window.setTimeout(() => setVisible(true), 150);
      },
      { rootMargin: "300px 0px" },
    );
    observer.observe(node);
    return () => {
      observer.disconnect();
      window.clearTimeout(settle.current);
      settle.current = 0;
    };
  }, [props.path]);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    setSrc("");
    setFailed(false);
    const bridge = (
      window as unknown as {
        dsh?: { thumb?: (p: string, s?: number, w?: string) => Promise<string | null> };
      }
    ).dsh;
    if (!props.path || !bridge?.thumb) {
      setFailed(true);
      return () => {
        alive = false;
      };
    }
    bridge
      .thumb(props.path, 480, props.workId)
      .then((url) => {
        if (!alive) return;
        if (url) setSrc(url);
        else setFailed(true);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [props.path, props.workId, visible]);

  if (src) {
    return (
      <img
        src={src}
        alt={props.alt ?? ""}
        className={props.className}
        draggable={false}
        decoding="async"
        loading="lazy"
      />
    );
  }

  return (
    <div
      ref={holder}
      className={`flex items-center justify-center bg-gradient-to-br from-zinc-200 to-zinc-300 text-zinc-500 dark:from-zinc-800/80 dark:to-zinc-900 dark:text-zinc-600 ${props.className ?? ""}`}
    >
      <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.6">
        {failed ? (
          <>
            <rect x="3" y="5" width="18" height="14" rx="2" />
            <path d="M3 15l4-4 4 4 3-3 4 4" />
          </>
        ) : (
          <circle cx="12" cy="12" r="7" strokeDasharray="3 4" />
        )}
      </svg>
    </div>
  );
}

const GAP = 12;
const MIN_CARD = 172;
const LIST_ROW_H = 48;

/** 虚拟网格：高度由容器写死，5000+ 卡片滚动不掉帧 */
function VirtualGrid(props: {
  count: number;
  square: boolean;
  render: (index: number) => ReactNode;
  stateKey: string;
  scrollStore: { current: Record<string, number> };
  ready: boolean;
}) {
  const box = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [scrollTop, setScrollTop] = useState(0);
  const shownKey = useRef("");

  useEffect(() => {
    const node = box.current;
    if (!node) return;
    const measure = () =>
      setSize((prev) =>
        prev.width === node.clientWidth && prev.height === node.clientHeight
          ? prev
          : { width: node.clientWidth, height: node.clientHeight },
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const node = box.current;
    if (!node) return;
    if (shownKey.current !== props.stateKey) {
      shownKey.current = props.stateKey;
      node.scrollTop = 0;
      setScrollTop(0);
    }
    if (!props.ready) return;
    const target = props.scrollStore.current[props.stateKey] ?? 0;
    node.scrollTop = target;
    const actual = node.scrollTop;
    props.scrollStore.current[props.stateKey] = actual;
    setScrollTop((prev) => (prev === actual ? prev : actual));
  }, [props.stateKey, props.ready, props.scrollStore]);

  const cols = Math.max(1, Math.floor((size.width + GAP) / (MIN_CARD + GAP)));
  const itemW = size.width > 0 ? (size.width - GAP * (cols - 1)) / cols : MIN_CARD;
  const cardH = Math.round(props.square ? itemW : (itemW * 5) / 4);
  const rowH = cardH + GAP;
  const rows = Math.ceil(props.count / cols);
  const firstRow = Math.max(0, Math.min(Math.max(rows - 1, 0), Math.floor(scrollTop / rowH) - 2));
  const lastRow = Math.min(rows, firstRow + Math.ceil((size.height || 600) / rowH) + 3);

  const lineItems: ReactNode[] = [];
  for (let row = firstRow; row < lastRow; row += 1) {
    const cells: ReactNode[] = [];
    for (let col = 0; col < cols; col += 1) {
      const index = row * cols + col;
      if (index >= props.count) break;
      cells.push(
        <div key={index} className="h-full" style={{ width: itemW, flex: "0 0 auto" }}>
          {props.render(index)}
        </div>,
      );
    }
    lineItems.push(
      <div key={row} className="flex" style={{ gap: GAP, height: cardH }}>
        {cells}
      </div>,
    );
  }

  return (
    <div
      ref={box}
      className="min-h-0 flex-1 overflow-y-auto pb-5 pr-1"
      onScroll={(event) => {
        const top = event.currentTarget.scrollTop;
        if (props.ready) props.scrollStore.current[props.stateKey] = top;
        setScrollTop(top);
      }}
    >
      <div style={{ height: rows * rowH, display: "flex", flexDirection: "column", gap: GAP }}>
        <div style={{ height: firstRow * rowH, flex: "0 0 auto" }} />
        {lineItems}
      </div>
    </div>
  );
}

/** 虚拟列表：替代旧的「已下载」分页表，7000+ 条也能丝滑直滚 */
function VirtualList(props: {
  items: LibraryItem[];
  favorites: Set<string>;
  onOpen: (item: LibraryItem) => void;
  onToggleFavorite: (workId: string, favorite: boolean) => void;
}) {
  const box = useRef<HTMLDivElement | null>(null);
  const [height, setHeight] = useState(600);
  const [scrollTop, setScrollTop] = useState(0);

  useEffect(() => {
    const node = box.current;
    if (!node) return;
    const measure = () => setHeight(node.clientHeight || 600);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const total = props.items.length;
  const first = Math.max(0, Math.floor(scrollTop / LIST_ROW_H) - 4);
  const last = Math.min(total, first + Math.ceil(height / LIST_ROW_H) + 8);
  const visibleRows: ReactNode[] = [];

  for (let i = first; i < last; i += 1) {
    const item = props.items[i];
    const fav = props.favorites.has(item.work_id);
    visibleRows.push(
      <div
        key={item.work_id}
        style={{ height: LIST_ROW_H }}
        onClick={() => props.onOpen(item)}
        className="row-hover grid cursor-pointer grid-cols-[1fr_140px_86px_80px_132px_36px] items-center gap-3 border-b border-[var(--surface-border)] px-4 text-[12.5px] last:border-0 hover:bg-[var(--surface-hover)]"
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className="h-8 w-8 shrink-0 overflow-hidden rounded-md bg-zinc-200 dark:bg-zinc-800">
            <Cover path={item.cover} workId={item.work_id} className="h-full w-full object-cover" />
          </div>
          <span className="truncate font-medium" title={item.title}>
            {item.title}
          </span>
        </div>
        <span className="truncate text-zinc-500">{item.author || "—"}</span>
        <span>
          <span className="inline-flex items-center gap-1 rounded-md bg-zinc-500/12 px-1.5 py-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
            {item.kind === "album" ? `图集 ${item.files}` : "视频"}
          </span>
        </span>
        <span className="text-right text-zinc-500 tabular">{formatSize(item.size)}</span>
        <span className="text-right text-zinc-500 tabular">{formatTime(item.mtime)}</span>
        <button
          onClick={(e) => {
            e.stopPropagation();
            props.onToggleFavorite(item.work_id, !fav);
          }}
          title={fav ? "取消收藏" : "收藏"}
          className={`flex h-7 w-7 items-center justify-center rounded-full transition ${
            fav
              ? "text-rose-500 hover:bg-rose-500/15"
              : "text-zinc-400 hover:bg-[var(--surface-hover)] hover:text-zinc-200"
          }`}
        >
          <IconHeart size={13} filled={fav} />
        </button>
      </div>,
    );
  }

  return (
    <div className="mb-4 flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)]">
      <div className="grid shrink-0 grid-cols-[1fr_140px_86px_80px_132px_36px] gap-3 border-b border-[var(--surface-border)] px-4 py-2 text-[11px] font-medium text-zinc-500">
        <span>作品</span>
        <span>作者</span>
        <span>类型</span>
        <span className="text-right">体积</span>
        <span className="text-right">更新时间</span>
        <span />
      </div>
      <div
        ref={box}
        className="min-h-0 flex-1 overflow-y-auto"
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      >
        <div style={{ height: total * LIST_ROW_H }}>
          <div style={{ height: first * LIST_ROW_H }} />
          {visibleRows}
        </div>
      </div>
    </div>
  );
}

/** 资料库：所有查看都在应用里完成，支持网格/列表切换、排序/随机漫游、弹窗连续刷 */
export const LibraryTab = memo(function LibraryTab(props: {
  active: boolean;
  refreshKey: number;
  warmTrigger: number;
  filter: LibraryFilter;
  onFilterChange: (next: LibraryFilter) => void;
  onMetaChange: (meta: LibrarySidebarMeta) => void;
  onError: (message: string) => void;
}) {
  const { mode, kind, onlyFavorite, loose, author } = props.filter;

  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [items, setItems] = useState<(LibraryItem | LibraryAuthor)[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [detail, setDetail] = useState<LibraryItem | null>(null);
  const [lightbox, setLightbox] = useState<{ files: string[]; index: number } | null>(null);
  const [hideSmall, setHideSmall] = useState(false);
  const [authorSort, setAuthorSort] = useState<AuthorSort>("works");
  const [workSort, setWorkSort] = useState<WorkSort>("latest");
  const [shuffleSeed, setShuffleSeed] = useState(() => Date.now() & 0xfffffff);
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [returnToAuthors, setReturnToAuthors] = useState(false);
  const [loadedKey, setLoadedKey] = useState("");
  const [warm, setWarm] = useState<{ running: boolean; message: string }>({
    running: false,
    message: "",
  });
  const [warmStatus, setWarmStatus] = useState<{
    running: boolean;
    pending: number;
    total: number;
    done: number;
    failed: number;
  } | null>(null);
  const [favorites, setFavorites] = useState<Set<string>>(() => new Set());
  const [topAuthors, setTopAuthors] = useState<{ name: string; works: number }[]>([]);
  const [globalWorksCount, setGlobalWorksCount] = useState(0);

  const scrollStore = useRef<Record<string, number>>({});
  const requestId = useRef(0);
  const lastWarmTrigger = useRef(props.warmTrigger);

  const serverKey = `${mode}|${debounced}|${kind}|${author}|${authorSort}|${loose}`;
  const viewKey =
    mode === "authors"
      ? `${serverKey}|${hideSmall}`
      : `${serverKey}|${onlyFavorite}|${workSort}|${workSort === "random" ? shuffleSeed : 0}`;

  const shown = useMemo(() => {
    let list = items;
    if (mode === "works") {
      if (onlyFavorite) {
        list = list.filter((item) => "work_id" in item && favorites.has(item.work_id));
      }
      const works = list as LibraryItem[];
      if (workSort === "size") {
        return works.slice().sort((a, b) => b.size - a.size);
      }
      if (workSort === "random") {
        return seededShuffle(works, shuffleSeed);
      }
      return works;
    }
    if (mode === "authors" && hideSmall) {
      list = list.filter((item) => !("works" in item) || (item as LibraryAuthor).works > 2);
    }
    return list;
  }, [items, mode, hideSmall, onlyFavorite, favorites, workSort, shuffleSeed]);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), 260);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!props.active) return;
    let alive = true;
    api
      .favorites()
      .then((data) => {
        if (alive) setFavorites(new Set(data.work_ids));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [props.active, props.refreshKey]);

  // 同步侧栏统计与热门作者
  useEffect(() => {
    props.onMetaChange({
      totalWorks: globalWorksCount,
      favoriteCount: favorites.size,
      topAuthors,
    });
  }, [globalWorksCount, favorites.size, topAuthors, props.onMetaChange]);

  // 后台抽帧进度轮询
  useEffect(() => {
    const bridge = (
      window as unknown as {
        dsh?: {
          warmStatus?: () => Promise<{
            running: boolean;
            pending: number;
            total: number;
            done: number;
            failed: number;
          }>;
        };
      }
    ).dsh;
    if (!bridge?.warmStatus) return;
    let alive = true;
    const poll = () => {
      bridge
        .warmStatus!()
        .then((status) => {
          if (alive) setWarmStatus(status);
        })
        .catch(() => {});
    };
    poll();
    const timer = setInterval(poll, 2000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    try {
      const page: LibraryPage = await api.library({
        q: debounced,
        kind,
        mode,
        author: mode === "works" ? author : "",
        sort: authorSort,
        loose: mode === "works" ? loose : false,
        offset: 0,
        limit: 0,
      });
      if (id !== requestId.current) return;
      setTotal(page.total);
      setItems(page.items);
      setLoadedKey(serverKey);
      if (page.authors?.length) {
        setTopAuthors(page.authors.slice(0, 15));
      }
      if (mode === "works" && !debounced && kind === "all" && !author && !loose) {
        setGlobalWorksCount(page.total);
      }
    } catch (error) {
      props.onError((error as Error).message);
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [debounced, kind, mode, author, authorSort, loose, props.onError, serverKey]);

  useEffect(() => {
    if (props.active) load().catch(() => {});
  }, [props.active, props.refreshKey, load]);

  const showAuthor = useCallback(
    (name: string, fromAuthors = false) => {
      props.onFilterChange({
        mode: "works",
        kind: "all",
        onlyFavorite: false,
        loose: false,
        author: name,
      });
      setReturnToAuthors(fromAuthors);
    },
    [props.onFilterChange],
  );

  const backToAuthors = useCallback(() => {
    props.onFilterChange({
      mode: "authors",
      kind: "all",
      onlyFavorite: false,
      loose: false,
      author: "",
    });
    setReturnToAuthors(false);
  }, [props.onFilterChange]);

  const toggleFavorite = useCallback(
    async (workId: string, favorite: boolean) => {
      setFavorites((prev) => {
        const next = new Set(prev);
        if (favorite) next.add(workId);
        else next.delete(workId);
        return next;
      });
      try {
        await api.setFavorite(workId, favorite);
      } catch (error) {
        setFavorites((prev) => {
          const next = new Set(prev);
          if (favorite) next.delete(workId);
          else next.add(workId);
          return next;
        });
        props.onError((error as Error).message);
      }
    },
    [props.onError],
  );

  const warmVideoThumbs = useCallback(async () => {
    if (warm.running) return;
    setWarm({ running: true, message: "正在读取视频列表…" });
    try {
      const page = await api.library({
        kind: "video",
        mode: "works",
        sort: "works",
        offset: 0,
        limit: 0,
      });
      const entries = (page.items as LibraryItem[])
        .filter((item) => item.kind === "video")
        .map((item) => ({ workId: item.work_id, path: item.cover }));
      const bridge = (
        window as unknown as {
          dsh?: {
            warmThumbs?: (
              list: { workId: string; path: string }[],
            ) => Promise<{
              total: number;
              queued: number;
              warmed: number;
              skipped: number;
              failed: number;
            }>;
          };
        }
      ).dsh;
      if (!bridge?.warmThumbs) throw new Error("当前版本不支持批量抽帧");
      setWarm({ running: true, message: `正在把 ${entries.length} 个视频交给后台…` });
      const result = await bridge.warmThumbs(entries);
      setWarm({
        running: false,
        message: result.queued
          ? `后台抽取 ${result.queued} 张（跳过 ${result.skipped} 张）`
          : `已全部缓存（${result.skipped} 张）`,
      });
    } catch (error) {
      setWarm({ running: false, message: (error as Error).message });
    }
  }, [warm.running]);

  // 响应顶栏「⋯ 维护工具 → 批量抽取视频首帧」
  useEffect(() => {
    if (props.warmTrigger !== lastWarmTrigger.current) {
      lastWarmTrigger.current = props.warmTrigger;
      warmVideoThumbs();
    }
  }, [props.warmTrigger, warmVideoThumbs]);

  // 连续浏览：定位当前打开作品在 shown 列表中的位置
  const detailIndex = useMemo(() => {
    if (!detail || mode !== "works") return -1;
    return (shown as LibraryItem[]).findIndex((item) => item.work_id === detail.work_id);
  }, [detail, mode, shown]);

  const openPrev = useCallback(() => {
    if (detailIndex > 0) setDetail(shown[detailIndex - 1] as LibraryItem);
  }, [detailIndex, shown]);

  const openNext = useCallback(() => {
    if (detailIndex >= 0 && detailIndex < shown.length - 1) {
      setDetail(shown[detailIndex + 1] as LibraryItem);
    }
  }, [detailIndex, shown]);

  const revealInFolder = useCallback(
    (path: string) => {
      api.post("/api/open", { path, reveal: true }).catch((e) => props.onError((e as Error).message));
    },
    [props.onError],
  );

  const renderCard = useCallback(
    (index: number) => {
      const item = shown[index];
      if (!item) return null;
      return "work_id" in item ? (
        <WorkCard
          key={item.work_id}
          item={item}
          favorite={favorites.has(item.work_id)}
          onOpen={setDetail}
          onToggleFavorite={toggleFavorite}
        />
      ) : (
        <AuthorCard key={item.name} item={item} onOpen={(name) => showAuthor(name, true)} />
      );
    },
    [shown, showAuthor, favorites, toggleFavorite],
  );

  const warmActive = Boolean(warm.running || (warmStatus?.pending ?? 0) > 0);
  const warmTotal = warmStatus?.total ?? 0;
  const warmDone = (warmStatus?.done ?? 0) + (warmStatus?.failed ?? 0);
  const warmPercent = warmTotal > 0 ? Math.min(100, Math.round((warmDone / warmTotal) * 100)) : 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col px-4 pt-3.5">
      {/* 精简统一工具栏（筛选逻辑已与左侧栏联动） */}
      <div className="flex shrink-0 flex-wrap items-center gap-2 pb-4">
        <div className="relative w-60">
          <IconSearch
            size={13}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400"
          />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={mode === "works" ? "搜标题或作者…" : "搜作者…"}
            className="w-full rounded-lg border border-[var(--surface-border)] bg-[var(--surface-card)] py-1.5 pl-8 pr-7 text-[12.5px] outline-none transition placeholder:text-zinc-500 focus:border-emerald-500/60"
          />
          {query && (
            <button
              onClick={() => setQuery("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-200"
            >
              <IconX size={12} />
            </button>
          )}
        </div>

        {mode === "works" && author && returnToAuthors && (
          <button
            onClick={backToAuthors}
            className="flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-[12px] text-emerald-600 transition hover:bg-emerald-500/20 dark:text-emerald-300"
          >
            <IconArrowLeft size={12} />
            <span>作者列表</span>
          </button>
        )}

        {author && (
          <button
            onClick={() => {
              props.onFilterChange({ ...props.filter, author: "" });
              setReturnToAuthors(false);
            }}
            className="flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 text-[12px] text-emerald-600 dark:text-emerald-300"
          >
            <span>@{author}</span>
            <IconX size={11} className="opacity-70" />
          </button>
        )}

        {mode === "authors" && (
          <>
            <div className="flex items-center rounded-lg border border-[var(--surface-border)] bg-[var(--surface-card)] p-0.5">
              {(
                [
                  ["works", "作品数量"],
                  ["updated", "最后更新"],
                ] as [AuthorSort, string][]
              ).map(([value, label]) => (
                <button
                  key={value}
                  onClick={() => setAuthorSort(value)}
                  className={`rounded-md px-2.5 py-1 text-[12px] transition ${
                    authorSort === value
                      ? "bg-emerald-500/15 font-medium text-emerald-600 dark:text-emerald-300"
                      : "text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              onClick={() => setHideSmall((value) => !value)}
              title="只保留有 3 个及以上作品的作者"
              className={`rounded-lg border px-2.5 py-1.5 text-[12px] transition ${
                hideSmall
                  ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                  : "border-[var(--surface-border)] bg-[var(--surface-card)] text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
              }`}
            >
              隐藏 ≤2 作品
            </button>
          </>
        )}

        <div className="ml-auto flex items-center gap-2">
          <span className="text-[11.5px] text-zinc-500 tabular">
            {loading
              ? "读取中…"
              : mode === "works"
                ? `${onlyFavorite ? shown.length : total} 作品`
                : `${shown.length} 作者`}
          </span>

          {warmActive && (
            <div
              className="flex items-center gap-1.5 rounded-lg border border-[var(--surface-border)] bg-[var(--surface-card)] px-2.5 py-1"
              title="正在后台抽取视频首帧"
            >
              <div className="h-1.5 w-20 overflow-hidden rounded-full bg-zinc-500/20">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all"
                  style={{ width: `${warmPercent}%` }}
                />
              </div>
              <span className="text-[11px] text-zinc-500 tabular">
                {warmDone}/{warmTotal}
              </span>
            </div>
          )}

          {/* 排序 + 随机漫游 */}
          {mode === "works" && (
            <>
              <div className="flex items-center rounded-lg border border-[var(--surface-border)] bg-[var(--surface-card)] p-0.5">
                {(
                  [
                    ["latest", "最新"],
                    ["size", "体积"],
                    ["random", "随机"],
                  ] as [WorkSort, string][]
                ).map(([value, label]) => (
                  <button
                    key={value}
                    onClick={() => {
                      setWorkSort(value);
                      if (value === "random") {
                        setShuffleSeed((s) => (s + Date.now()) & 0xfffffff);
                      }
                    }}
                    className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-[12px] transition ${
                      workSort === value
                        ? "bg-emerald-500/15 font-medium text-emerald-600 dark:text-emerald-300"
                        : "text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                    }`}
                  >
                    {value === "random" && <IconShuffle size={11} />}
                    <span>{label}</span>
                  </button>
                ))}
              </div>

              {/* 网格 / 列表视图切换 */}
              <div className="flex items-center rounded-lg border border-[var(--surface-border)] bg-[var(--surface-card)] p-0.5">
                <button
                  onClick={() => setViewMode("grid")}
                  title="封面网格视图"
                  className={`flex h-6 w-7 items-center justify-center rounded-md transition ${
                    viewMode === "grid"
                      ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                      : "text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                  }`}
                >
                  <IconGrid size={13} />
                </button>
                <button
                  onClick={() => setViewMode("list")}
                  title="紧凑列表视图"
                  className={`flex h-6 w-7 items-center justify-center rounded-md transition ${
                    viewMode === "list"
                      ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                      : "text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                  }`}
                >
                  <IconList size={13} />
                </button>
              </div>
            </>
          )}

          <button
            onClick={() => load().catch(() => {})}
            title="重新扫描本地下载目录"
            className="flex h-[30px] w-[30px] items-center justify-center rounded-lg border border-[var(--surface-border)] bg-[var(--surface-card)] text-zinc-500 transition hover:bg-[var(--surface-hover)] hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
          >
            <IconRefresh size={13} />
          </button>
        </div>
      </div>

      {shown.length === 0 && !loading ? (
        <div className="flex h-48 items-center justify-center text-[13px] text-zinc-500">
          {mode === "authors" && hideSmall
            ? "没有 3 个作品以上的作者"
            : onlyFavorite
              ? "还没有收藏的作品，点击卡片右下角心形或按 F 即可收藏"
              : "这里还没有内容，先下载一些作品吧"}
        </div>
      ) : mode === "works" && viewMode === "list" ? (
        <VirtualList
          items={shown as LibraryItem[]}
          favorites={favorites}
          onOpen={setDetail}
          onToggleFavorite={toggleFavorite}
        />
      ) : (
        <VirtualGrid
          count={shown.length}
          square={mode === "authors"}
          render={renderCard}
          stateKey={viewKey}
          scrollStore={scrollStore}
          ready={!loading && loadedKey === serverKey}
        />
      )}

      {detail && (
        <DetailModal
          item={detail}
          favorite={favorites.has(detail.work_id)}
          lightboxOpen={Boolean(lightbox)}
          positionText={detailIndex >= 0 ? `${detailIndex + 1} / ${shown.length}` : ""}
          hasPrev={detailIndex > 0}
          hasNext={detailIndex >= 0 && detailIndex < shown.length - 1}
          onPrev={openPrev}
          onNext={openNext}
          onToggleFavorite={(favorite) => toggleFavorite(detail.work_id, favorite)}
          onReveal={revealInFolder}
          onClose={() => setDetail(null)}
          onAuthor={(name) => {
            setDetail(null);
            showAuthor(name);
          }}
          onZoom={(files, index) => setLightbox({ files, index })}
        />
      )}

      {lightbox && (
        <Lightbox
          files={lightbox.files}
          index={lightbox.index}
          onIndex={(index) => setLightbox({ ...lightbox, index })}
          onClose={() => setLightbox(null)}
        />
      )}
    </div>
  );
});

/* ---------------------------------- 风格一：全出血海报卡片 ---------------------------------- */

const WorkCard = memo(function WorkCard(props: {
  item: LibraryItem;
  favorite: boolean;
  onOpen: (item: LibraryItem) => void;
  onToggleFavorite: (workId: string, favorite: boolean) => void;
}) {
  const { item } = props;
  return (
    <div
      className="group relative h-full cursor-pointer overflow-hidden rounded-xl bg-zinc-200 ring-1 ring-inset ring-black/8 transition duration-200 hover:-translate-y-0.5 hover:ring-emerald-400/60 hover:shadow-xl hover:shadow-black/30 dark:bg-zinc-900 dark:ring-white/8"
      style={{ contain: "layout paint" }}
      onClick={() => props.onOpen(item)}
    >
      <Cover
        path={item.cover}
        workId={item.work_id}
        className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.04]"
        alt={item.title}
      />

      {item.kind === "album" ? (
        <span className="absolute left-2 top-2 flex items-center gap-1 rounded-md bg-black/55 px-1.5 py-0.5 text-[11px] font-medium text-white backdrop-blur-md tabular">
          <IconLayers size={11} />
          <span>{item.files}</span>
        </span>
      ) : (
        <span className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-md bg-black/55 text-white backdrop-blur-md">
          <IconPlay size={11} />
        </span>
      )}

      {item.kind === "video" && (
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition duration-200 group-hover:opacity-100">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/55 text-white shadow-lg ring-1 ring-white/20 backdrop-blur-md">
            <IconPlay size={16} className="translate-x-[1px]" />
          </span>
        </span>
      )}

      <div className="absolute inset-x-0 bottom-0 flex items-end gap-1.5 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-2.5 pb-2.5 pt-10">
        <div className="min-w-0 flex-1">
          <p
            className="truncate text-[12.5px] font-medium leading-snug text-white drop-shadow-sm"
            title={item.title}
          >
            {item.title}
          </p>
          <p className="mt-0.5 truncate text-[11px] text-zinc-300/90">
            @{item.author || "未知作者"} · {formatSize(item.size)}
          </p>
        </div>

        <button
          onClick={(event) => {
            event.stopPropagation();
            props.onToggleFavorite(item.work_id, !props.favorite);
          }}
          title={props.favorite ? "取消收藏" : "收藏"}
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full backdrop-blur-md transition ${
            props.favorite
              ? "bg-rose-500/25 text-rose-400 hover:bg-rose-500/40"
              : "bg-black/35 text-white/80 opacity-0 hover:bg-black/60 hover:text-white group-hover:opacity-100"
          }`}
        >
          <IconHeart size={13} filled={props.favorite} />
        </button>
      </div>
    </div>
  );
});

const AuthorCard = memo(function AuthorCard(props: {
  item: LibraryAuthor;
  onOpen: (name: string) => void;
}) {
  const { item } = props;
  const kindText =
    [
      item.videos ? `${item.videos} 视频` : "",
      item.albums ? `${item.albums} 图集` : "",
    ]
      .filter(Boolean)
      .join(" · ") || "0 作品";
  return (
    <div
      className="group relative h-full cursor-pointer overflow-hidden rounded-xl bg-zinc-200 ring-1 ring-inset ring-black/8 transition duration-200 hover:-translate-y-0.5 hover:ring-emerald-400/60 hover:shadow-xl hover:shadow-black/30 dark:bg-zinc-900 dark:ring-white/8"
      style={{ contain: "layout paint" }}
      onClick={() => props.onOpen(item.name)}
    >
      <Cover
        path={item.cover}
        workId={item.cover_work_id}
        className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.04]"
        alt={item.name}
      />
      <span className="absolute right-2 top-2 rounded-md bg-black/55 px-1.5 py-0.5 text-[11px] font-medium text-white backdrop-blur-md tabular">
        {item.works} 作品
      </span>
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-2.5 pb-2.5 pt-10">
        <p className="truncate text-[13px] font-medium text-white drop-shadow-sm" title={item.name}>
          {item.name}
        </p>
        <p className="mt-0.5 truncate text-[11px] text-zinc-300/90">
          {kindText} · {formatSize(item.size)}
        </p>
      </div>
    </div>
  );
});

/* ---------------------------------- 宽屏左右分栏详情弹窗（支持连续刷 + 定位文件 + 复制标题） ---------------------------------- */

function DetailModal(props: {
  item: LibraryItem;
  favorite: boolean;
  lightboxOpen: boolean;
  positionText: string;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onToggleFavorite: (favorite: boolean) => void;
  onReveal: (path: string) => void;
  onClose: () => void;
  onAuthor: (name: string) => void;
  onZoom: (files: string[], index: number) => void;
}) {
  const { item } = props;
  const [copied, setCopied] = useState(false);

  const images = item.items.filter((file) => IMAGE_EXT.test(file.name)).map((file) => file.path);
  const videos = item.items.filter((file) => VIDEO_EXT.test(file.name)).map((file) => file.path);
  const audios = item.items.filter((file) => AUDIO_EXT.test(file.name)).map((file) => file.path);
  const soleVideo = item.kind === "video" ? item.items[0]?.path : "";
  const hasMedia = images.length > 0 || videos.length > 0 || audios.length > 0;
  const revealTarget = soleVideo || item.items[0]?.path || item.folder;

  // 标签只描述实际存在的文件：图集里的 mp4 是动图，配乐是音频
  const parts = [
    images.length > 0 ? `${images.length} 图` : "",
    videos.length > 0 ? `${videos.length} 动图` : "",
    audios.length > 0 ? `${audios.length} 音频` : "",
  ].filter(Boolean);
  const tag = soleVideo ? "视频" : parts.length > 0 ? parts.join(" · ") : `${item.files} 个文件`;

  useEffect(() => {
    setCopied(false);
  }, [item.work_id]);

  // 键盘快捷键：Esc 关闭、↑↓/←→ 连续切作品、F 一键收藏（看图器打开时暂停响应）
  const handlers = useRef(props);
  handlers.current = props;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const h = handlers.current;
      if (h.lightboxOpen) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;

      if (event.key === "Escape") {
        h.onClose();
      } else if ((event.key === "ArrowUp" || event.key === "ArrowLeft") && h.hasPrev) {
        event.preventDefault();
        h.onPrev();
      } else if ((event.key === "ArrowDown" || event.key === "ArrowRight") && h.hasNext) {
        event.preventDefault();
        h.onNext();
      } else if (event.key === "f" || event.key === "F") {
        event.preventDefault();
        h.onToggleFavorite(!h.favorite);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const copyTitle = () => {
    const text = item.author ? `${item.title} - @${item.author}` : item.title;
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-5 backdrop-blur-md"
      onClick={props.onClose}
    >
      {/* 弹窗外侧左右切换按钮 */}
      {props.hasPrev && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            props.onPrev();
          }}
          title="上一个作品 (↑ / ←)"
          className="fixed left-4 top-1/2 z-50 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur transition hover:bg-white/25"
        >
          <IconChevronLeft size={20} />
        </button>
      )}
      {props.hasNext && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            props.onNext();
          }}
          title="下一个作品 (↓ / →)"
          className="fixed right-4 top-1/2 z-50 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur transition hover:bg-white/25"
        >
          <IconChevronRight size={20} />
        </button>
      )}

      <div
        className="flex h-[84vh] w-full max-w-6xl overflow-hidden rounded-2xl border border-[var(--surface-border-strong)] bg-[var(--surface-elevated)] shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        {/* 左侧媒体大舞台 */}
        <div className="flex min-w-0 flex-1 flex-col bg-black/95">
          {soleVideo ? (
            <div className="flex min-h-0 flex-1 items-center justify-center p-3">
              <video
                key={soleVideo}
                className="max-h-full max-w-full rounded-lg bg-black"
                src={fileUrl(soleVideo)}
                poster={IMAGE_EXT.test(item.cover) ? fileUrl(item.cover) : undefined}
                preload="metadata"
                controls
                autoPlay
                loop
              />
            </div>
          ) : hasMedia ? (
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              {images.length > 0 && (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(145px,1fr))] gap-2.5">
                  {images.map((path, index) => (
                    <button
                      key={path}
                      onClick={() => props.onZoom(images, index)}
                      className="group relative overflow-hidden rounded-xl bg-zinc-900 ring-1 ring-white/10 transition hover:ring-emerald-400/60"
                      title="点击查看大图"
                    >
                      <img
                        src={fileUrl(path)}
                        alt=""
                        loading="lazy"
                        draggable={false}
                        className="aspect-[4/5] w-full object-cover transition duration-300 group-hover:scale-105"
                      />
                      <span className="absolute bottom-1.5 right-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white/80 tabular backdrop-blur">
                        {index + 1}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {/* 图集里夹的实况动图 / 配乐：原地能播 */}
              {videos.length > 0 && (
                <section className={images.length > 0 ? "mt-4" : ""}>
                  <div className="mb-2 flex items-center gap-1.5 text-[11.5px] font-medium text-zinc-400">
                    动图 · {videos.length}
                  </div>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2.5">
                    {videos.map((path) => (
                      <div
                        key={path}
                        className="overflow-hidden rounded-xl bg-black ring-1 ring-white/10"
                      >
                        <video
                          src={fileUrl(path)}
                          controls
                          loop
                          muted
                          playsInline
                          preload="metadata"
                          className="aspect-[4/5] w-full bg-black object-cover"
                        />
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {audios.length > 0 && (
                <section className="mt-4">
                  <div className="mb-2 text-[11.5px] font-medium text-zinc-400">
                    音频 · {audios.length}
                  </div>
                  <div className="space-y-1.5">
                    {audios.map((path) => (
                      <audio
                        key={path}
                        src={fileUrl(path)}
                        controls
                        preload="metadata"
                        className="w-full"
                      />
                    ))}
                  </div>
                </section>
              )}
            </div>
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto p-5">
              <ul className="space-y-1 text-[12.5px] text-zinc-400">
                {item.items.map((file) => (
                  <li key={file.path} className="truncate rounded px-2 py-1 hover:bg-white/5">
                    {file.name}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* 右侧信息与操作栏 */}
        <div className="flex w-[304px] shrink-0 flex-col border-l border-[var(--surface-border)] bg-[var(--surface-elevated)] p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-300">
                {tag}
              </span>
              {props.positionText && (
                <span className="text-[11px] text-zinc-500 tabular">{props.positionText}</span>
              )}
            </div>
            <button
              onClick={props.onClose}
              className="rounded-lg p-1 text-zinc-400 transition hover:bg-[var(--surface-hover)] hover:text-zinc-200"
              title="关闭 (Esc)"
            >
              <IconX size={16} />
            </button>
          </div>

          <h3 className="mt-3 text-[14px] font-medium leading-relaxed break-words">
            {item.title}
          </h3>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            {item.author && (
              <button
                onClick={() => props.onAuthor(item.author)}
                className="rounded-full bg-emerald-500/15 px-3 py-1 text-[12px] font-medium text-emerald-600 transition hover:bg-emerald-500/25 dark:text-emerald-300"
              >
                @{item.author}
              </button>
            )}
            <button
              onClick={() => props.onToggleFavorite(!props.favorite)}
              title="快捷键 F"
              className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-medium transition ${
                props.favorite
                  ? "bg-rose-500/15 text-rose-500 hover:bg-rose-500/25 dark:text-rose-300"
                  : "bg-[var(--surface-hover)] text-zinc-500 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-white"
              }`}
            >
              <IconHeart size={12} filled={props.favorite} />
              <span>{props.favorite ? "已收藏" : "收藏"}</span>
            </button>
          </div>

          <div className="mt-5 space-y-2.5 border-t border-[var(--surface-border)] pt-4 text-[12px]">
            <div className="flex justify-between">
              <span className="text-zinc-500">文件体积</span>
              <span className="tabular">{formatSize(item.size)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">文件数量</span>
              <span className="tabular">{item.files} 个</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">更新时间</span>
              <span className="tabular">{formatTime(item.mtime)}</span>
            </div>
          </div>

          {/* 实用工具行：在文件夹中定位 + 复制标题 */}
          <div className="mt-4 grid grid-cols-2 gap-2 border-t border-[var(--surface-border)] pt-4">
            <button
              onClick={() => revealTarget && props.onReveal(revealTarget)}
              disabled={!revealTarget}
              title="在资源管理器中定位并选中该文件"
              className="flex items-center justify-center gap-1.5 rounded-lg border border-[var(--surface-border)] bg-[var(--surface-card)] py-1.5 text-[12px] text-zinc-600 transition hover:bg-[var(--surface-hover)] hover:text-zinc-900 disabled:opacity-40 dark:text-zinc-300 dark:hover:text-white"
            >
              <IconFolderOpen size={13} />
              <span>定位文件</span>
            </button>
            <button
              onClick={copyTitle}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-[var(--surface-border)] bg-[var(--surface-card)] py-1.5 text-[12px] text-zinc-600 transition hover:bg-[var(--surface-hover)] hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-white"
            >
              {copied ? <IconCheck size={13} className="text-emerald-500" /> : <IconCopy size={13} />}
              <span>{copied ? "已复制" : "复制标题"}</span>
            </button>
          </div>

          <div className="mt-auto space-y-2 pt-4">
            {images.length > 0 && (
              <button
                onClick={() => props.onZoom(images, 0)}
                className="w-full rounded-xl bg-emerald-600 py-2 text-[12.5px] font-medium text-white transition hover:bg-emerald-500"
              >
                全屏看图（共 {images.length} 张）
              </button>
            )}
            {(props.hasPrev || props.hasNext) && (
              <div className="flex items-center justify-between text-[11px] text-zinc-500">
                <span>↑↓ 切作品 · F 收藏</span>
                <div className="flex gap-1">
                  <button
                    disabled={!props.hasPrev}
                    onClick={props.onPrev}
                    className="rounded-md border border-[var(--surface-border)] px-2 py-0.5 transition enabled:hover:text-emerald-500 disabled:opacity-30"
                  >
                    上一个
                  </button>
                  <button
                    disabled={!props.hasNext}
                    onClick={props.onNext}
                    className="rounded-md border border-[var(--surface-border)] px-2 py-0.5 transition enabled:hover:text-emerald-500 disabled:opacity-30"
                  >
                    下一个
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------- 带缩略图胶片条的看图器 ---------------------------------- */

function Lightbox(props: {
  files: string[];
  index: number;
  onIndex: (index: number) => void;
  onClose: () => void;
}) {
  const { files, index, onIndex, onClose } = props;
  const total = files.length;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowLeft" && index > 0) onIndex(index - 1);
      if (event.key === "ArrowRight" && index < total - 1) onIndex(index + 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, onIndex, index, total]);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-black/92 backdrop-blur-md"
      onClick={onClose}
      onWheel={(event) => {
        if (event.deltaY > 0 && index < total - 1) onIndex(index + 1);
        else if (event.deltaY < 0 && index > 0) onIndex(index - 1);
      }}
    >
      <div className="flex shrink-0 items-center justify-between px-5 py-3 text-[12.5px] text-zinc-300">
        <span className="rounded-full bg-white/10 px-2.5 py-0.5 tabular">
          {index + 1} / {total}
        </span>
        <span className="truncate px-4 opacity-70">{files[index].split(/[\\/]/).pop()}</span>
        <button
          className="flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-zinc-200 transition hover:bg-white/20"
          onClick={onClose}
        >
          <IconX size={13} />
          <span>关闭</span>
        </button>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center px-16 pb-3">
        {index > 0 && (
          <button
            onClick={(event) => {
              event.stopPropagation();
              onIndex(index - 1);
            }}
            className="absolute left-4 flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur transition hover:bg-white/20"
          >
            <IconChevronLeft size={20} />
          </button>
        )}
        <img
          src={fileUrl(files[index])}
          alt=""
          className="max-h-full max-w-full rounded-lg object-contain shadow-2xl"
          onClick={(event) => event.stopPropagation()}
          draggable={false}
        />
        {index < total - 1 && (
          <button
            onClick={(event) => {
              event.stopPropagation();
              onIndex(index + 1);
            }}
            className="absolute right-4 flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur transition hover:bg-white/20"
          >
            <IconChevronRight size={20} />
          </button>
        )}
      </div>

      {total > 1 && (
        <div
          className="flex shrink-0 items-center justify-center gap-1.5 overflow-x-auto px-6 pb-4 pt-1"
          onClick={(event) => event.stopPropagation()}
        >
          {files.map((path, i) => (
            <button
              key={path}
              onClick={() => onIndex(i)}
              className={`h-12 w-10 shrink-0 overflow-hidden rounded-md transition ${
                i === index
                  ? "scale-105 opacity-100 ring-2 ring-emerald-400"
                  : "opacity-45 hover:opacity-80"
              }`}
            >
              <img
                src={fileUrl(path)}
                alt=""
                loading="lazy"
                draggable={false}
                className="h-full w-full object-cover"
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
