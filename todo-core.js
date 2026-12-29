/*
 * 每日待办的核心数据逻辑。
 * 不依赖 DOM，既可以在浏览器中通过全局 TodoCore 使用，也可以在 Node 中直接测试。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.TodoCore = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var STORAGE_KEY = "daily-todo-app:v1";
  var PRIORITY_VALUES = ["high", "medium", "low"];
  var PRIORITY_LABELS = { high: "高", medium: "中", low: "低" };
  var WEEKDAYS = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
  var DUE_TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/;

  function pad2(value) {
    return String(value).padStart(2, "0");
  }

  /** 返回本地日期键，例如 2026-12-29（不使用 UTC，避免跨时区日期错位）。 */
  function getDateKey(date) {
    var current = date instanceof Date ? date : new Date();
    return (
      current.getFullYear() +
      "-" +
      pad2(current.getMonth() + 1) +
      "-" +
      pad2(current.getDate())
    );
  }

  /** 用于页面头部展示的日期标题。 */
  function getDateTitle(date) {
    var current = date instanceof Date ? date : new Date();
    return (
      current.getFullYear() +
      "年" +
      (current.getMonth() + 1) +
      "月" +
      current.getDate() +
      "日 " +
      WEEKDAYS[current.getDay()]
    );
  }

  function createId() {
    if (
      typeof globalThis !== "undefined" &&
      globalThis.crypto &&
      typeof globalThis.crypto.randomUUID === "function"
    ) {
      return globalThis.crypto.randomUUID();
    }
    return "todo-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
  }

  function toIso(value) {
    var date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) {
      return new Date().toISOString();
    }
    return date.toISOString();
  }

  function normalizeDueTime(value) {
    var text = typeof value === "string" ? value.trim() : "";
    if (!DUE_TIME_PATTERN.test(text)) {
      return null;
    }
    return text.slice(0, 5);
  }

  function normalizePriority(value) {
    return PRIORITY_VALUES.indexOf(value) !== -1 ? value : null;
  }

  /**
   * 清洗表单输入：任何可选项留空或非法时都保存为 null / 空字符串。
   * 这样「清空截止时间或重要程度」会稳定恢复为未填写状态。
   */
  function sanitizeTodoInput(input) {
    var source = input && typeof input === "object" ? input : {};
    var content = typeof source.content === "string" ? source.content.trim() : "";
    var notes = typeof source.notes === "string" ? source.notes.trim() : "";
    return {
      content: content,
      dueTime: normalizeDueTime(source.dueTime),
      priority: normalizePriority(source.priority),
      notes: notes,
    };
  }

  function createEmptyState(dateKey) {
    return {
      date: dateKey || getDateKey(),
      items: [],
    };
  }

  function normalizeStoredItem(raw, nowIso) {
    if (!raw || typeof raw !== "object") {
      return null;
    }
    var content = typeof raw.content === "string" ? raw.content.trim() : "";
    if (!content) {
      return null;
    }
    var completed = raw.completed === true;
    var createdAt = typeof raw.createdAt === "string" ? raw.createdAt : nowIso;
    return {
      id: typeof raw.id === "string" && raw.id.trim() ? raw.id : createId(),
      content: content,
      dueTime: normalizeDueTime(raw.dueTime),
      priority: normalizePriority(raw.priority),
      notes: typeof raw.notes === "string" ? raw.notes.trim() : "",
      completed: completed,
      createdAt: createdAt,
      updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : createdAt,
      completedAt: completed
        ? typeof raw.completedAt === "string"
          ? raw.completedAt
          : nowIso
        : null,
    };
  }

  /**
   * 从 localStorage 读取当天数据。
   * - 没有数据、数据损坏、或保存的日期不是今天时，都返回当天的空清单。
   * - 只管理当天，不做多日期历史。
   */
  function loadState(storage, dateKey, now) {
    var todayKey = dateKey || getDateKey(now);
    var empty = createEmptyState(todayKey);
    if (!storage || typeof storage.getItem !== "function") {
      return empty;
    }

    var raw;
    try {
      raw = storage.getItem(STORAGE_KEY);
    } catch (error) {
      return empty;
    }
    if (!raw) {
      return empty;
    }

    var parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      return empty;
    }
    if (!parsed || typeof parsed !== "object" || parsed.date !== todayKey || !Array.isArray(parsed.items)) {
      return empty;
    }

    var nowIso = toIso(now || new Date());
    var seenIds = {};
    var items = [];
    parsed.items.forEach(function (rawItem) {
      var item = normalizeStoredItem(rawItem, nowIso);
      if (!item) {
        return;
      }
      if (seenIds[item.id]) {
        item.id = createId();
      }
      seenIds[item.id] = true;
      items.push(item);
    });

    return {
      date: todayKey,
      items: items,
    };
  }

  /** 写入 localStorage，失败（如隐私模式禁用存储）时返回 false，由界面层提示。 */
  function saveState(storage, state) {
    if (!storage || typeof storage.setItem !== "function" || !state || !Array.isArray(state.items)) {
      return false;
    }
    try {
      storage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          date: state.date,
          items: state.items,
        })
      );
      return true;
    } catch (error) {
      return false;
    }
  }

  function addTodo(state, input, now) {
    var clean = sanitizeTodoInput(input);
    if (!clean.content) {
      throw new Error("待办内容不能为空");
    }
    var timestamp = toIso(now || new Date());
    var item = {
      id: createId(),
      content: clean.content,
      dueTime: clean.dueTime,
      priority: clean.priority,
      notes: clean.notes,
      completed: false,
      createdAt: timestamp,
      updatedAt: timestamp,
      completedAt: null,
    };
    return {
      date: state.date,
      items: [item].concat(state.items),
    };
  }

  function updateTodo(state, id, input, now) {
    var clean = sanitizeTodoInput(input);
    if (!clean.content) {
      throw new Error("待办内容不能为空");
    }
    var timestamp = toIso(now || new Date());
    var found = false;
    var items = state.items.map(function (item) {
      if (item.id !== id) {
        return item;
      }
      found = true;
      return {
        id: item.id,
        content: clean.content,
        dueTime: clean.dueTime,
        priority: clean.priority,
        notes: clean.notes,
        completed: item.completed,
        createdAt: item.createdAt,
        updatedAt: timestamp,
        completedAt: item.completedAt,
      };
    });
    if (!found) {
      return state;
    }
    return { date: state.date, items: items };
  }

  function toggleTodo(state, id, completed, now) {
    var nextCompleted = Boolean(completed);
    var timestamp = toIso(now || new Date());
    var found = false;
    var items = state.items.map(function (item) {
      if (item.id !== id) {
        return item;
      }
      found = true;
      if (item.completed === nextCompleted) {
        return item;
      }
      return {
        id: item.id,
        content: item.content,
        dueTime: item.dueTime,
        priority: item.priority,
        notes: item.notes,
        completed: nextCompleted,
        createdAt: item.createdAt,
        updatedAt: timestamp,
        completedAt: nextCompleted ? timestamp : null,
      };
    });
    if (!found) {
      return state;
    }
    return { date: state.date, items: items };
  }

  function deleteTodo(state, id) {
    var items = state.items.filter(function (item) {
      return item.id !== id;
    });
    if (items.length === state.items.length) {
      return state;
    }
    return { date: state.date, items: items };
  }

  function getCounts(state) {
    var items = state && Array.isArray(state.items) ? state.items : [];
    var completed = 0;
    items.forEach(function (item) {
      if (item.completed) {
        completed += 1;
      }
    });
    return {
      total: items.length,
      completed: completed,
      active: items.length - completed,
    };
  }

  return {
    STORAGE_KEY: STORAGE_KEY,
    PRIORITY_VALUES: PRIORITY_VALUES,
    PRIORITY_LABELS: PRIORITY_LABELS,
    getDateKey: getDateKey,
    getDateTitle: getDateTitle,
    createId: createId,
    sanitizeTodoInput: sanitizeTodoInput,
    createEmptyState: createEmptyState,
    loadState: loadState,
    saveState: saveState,
    addTodo: addTodo,
    updateTodo: updateTodo,
    toggleTodo: toggleTodo,
    deleteTodo: deleteTodo,
    getCounts: getCounts,
  };
});
