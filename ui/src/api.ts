/** 与 server.py 的接口约定，字段和 Python 返回一一对应。 */

export type Collection = { id: string; name: string; count: number; local: number };

export type Settings = {
  workers: number;
  retries: number;
  limit: number;
  auto: boolean;
  reorg: boolean;
  dry_run: boolean;
  warm_thumbs: boolean;
  last_collection: string;
  theme: string;
  log_open: boolean;
};

export type Work = {
  work_id: string;
  title: string;
  kind: string;
  kind_label: string;
  files: string[];
  completed_at: number;
  author: string;
};

export type LibraryItem = {
  work_id: string;
  title: string;
  author: string;
  kind: "video" | "album";
  files: number;
  cover: string;
  folder: string;
  size: number;
  mtime: number;
  items: { name: string; path: string }[];
};

export type LibraryAuthor = {
  name: string;
  works: number;
  videos: number;
  albums: number;
  files: number;
  size: number;
  cover: string;
  cover_work_id: string;
  folder: string;
  mtime: number;
};

export type LibraryPage = {
  mode: "works" | "authors";
  total: number;
  offset: number;
  limit: number;
  authors: { name: string; works: number }[];
  items: (LibraryItem | LibraryAuthor)[];
};

export type LogEntry = { seq: number; time: string; level: string; text: string };
export type TaskItem = {
  seq: number;
  action: string;
  work_id: string;
  title: string;
  kind: string;
  detail: string;
};

export type TaskState = {
  running: boolean;
  kind: string;
  status: string;
  progress: { done: number; total: number };
  stop_requested: boolean;
  logs: LogEntry[];
  items: TaskItem[];
  log_cursor: number;
  item_cursor: number;
};

export type Bootstrap = {
  title: string;
  output_dir: string;
  data_dir: string;
  settings: Settings;
  collections: Collection[];
  totals: { works: number; collections: number };
  limits: {
    limit_max: number;
    limit_step: number;
    known_streak: number;
    page_size: number;
  };
};

/** Electron 通过 ?api=http://127.0.0.1:PORT 传进来；浏览器里开发时用默认端口。 */
const BASE =
  new URLSearchParams(location.search).get("api")?.replace(/\/$/, "") ||
  "http://127.0.0.1:8765";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(BASE + path, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  const text = await response.text();
  const data = text ? JSON.parse(text) : {};
  if (!response.ok) throw new Error(data.error || `请求失败（${response.status}）`);
  return data as T;
}

export const api = {
  bootstrap: () => request<Bootstrap>("/api/bootstrap"),
  task: (logCursor: number, itemCursor: number) =>
    request<TaskState>(`/api/task?log_cursor=${logCursor}&item_cursor=${itemCursor}`),
  works: (q: string, offset: number, limit: number) =>
    request<{ total: number; offset: number; limit: number; works: Work[] }>(
      `/api/works?q=${encodeURIComponent(q)}&offset=${offset}&limit=${limit}`,
    ),
  libraryItem: (workId: string) =>
    request<LibraryItem>(`/api/library/item?work_id=${encodeURIComponent(workId)}`),
  favorites: () => request<{ work_ids: string[] }>("/api/favorites"),
  setFavorite: (workId: string, favorite: boolean) =>
    request<{ ok: boolean; work_id: string; favorite: boolean }>("/api/favorite", {
      method: "POST",
      body: JSON.stringify({ work_id: workId, favorite }),
    }),
  library: (params: {    q?: string;
    kind?: string;
    mode?: string;
    author?: string;
    sort?: string;
    loose?: boolean;
    offset?: number;
    limit?: number;
  }) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== "") search.set(key, String(value));
    }
    return request<LibraryPage>(`/api/library?${search.toString()}`);
  },
  post: <T = { ok: boolean }>(path: string, body: object = {}) =>
    request<T>(path, { method: "POST", body: JSON.stringify(body) }),
};

export function formatTime(epochSeconds: number): string {
  const date = new Date(epochSeconds * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

export function limitText(value: number): string {
  return value > 0 ? `最近 ${value} 条` : "全部作品";
}

export function parentDir(path: string): string {
  return path.replace(/[\\/][^\\/]+$/, "");
}

/** 下载目录里的真实文件：让 <img>/<video> 直接吃，界面内预览不用开系统程序。 */
export function fileUrl(path: string): string {
  return `${BASE}/api/file?path=${encodeURIComponent(path)}`;
}

export function formatSize(bytes: number): string {  if (!bytes) return "—";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 100 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}
